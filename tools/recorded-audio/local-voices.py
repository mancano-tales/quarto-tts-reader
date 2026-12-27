# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["kokoro-onnx==0.7.0", "piper-tts==1.9.2", "soundfile==0.14.0", "numpy>=2,<3"]
# ///
"""Free voices on your own computer, for generate.mjs --service local.

    uv run local-voices.py            start the server and leave it open
    uv run local-voices.py --list     show the voices and their licences

Voices are downloaded the first time they are used, to the folder in TTS_VOICES (default: quarto-tts-voices, in your
home folder). No text leaves this computer. Only one voice stays in memory at a time.
"""
import argparse
import io
import json
import os
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

FOLDER = Path(os.environ.get("TTS_VOICES") or Path.home() / "quarto-tts-voices")
MAX_BYTES = 100_000

HF = "https://huggingface.co"
KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
# Exact versions, so that a file changed upstream never runs here unseen.
OFFICIAL = f"{HF}/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/pt/pt_BR"
OPEN = f"{HF}/OpenVoiceOS"


def piper(url, licence):
    return {"engine": "piper", "lang": "pt-br", "url": url, "licence": licence}


def kokoro(lang):
    return {"engine": "kokoro", "lang": lang, "licence": "Apache 2.0"}


VOICES = {
    "faber": piper(f"{OFFICIAL}/faber/medium/pt_BR-faber-medium.onnx", "CC0"),
    "cadu": piper(f"{OFFICIAL}/cadu/medium/pt_BR-cadu-medium.onnx", "CC0"),
    "dii": piper(f"{OPEN}/pipertts_pt-BR_dii/resolve/f44c9fc612d6e27a847b57bb042c1ef67f07cd2e/dii_pt-BR.onnx", "CC BY-NC-ND 4.0, non-commercial"),
    "miro": piper(f"{OPEN}/pipertts_pt-BR_miro/resolve/bb3c79a323d3538b528df60508343cfdf37f3def/miro_pt-BR.onnx", "CC BY-NC-ND 4.0, non-commercial"),
    "helena": piper(f"{HF}/brunodbarros/piper-tts-pt_BR-helena-medium/resolve/6788f423a3b8af669f19b7155b5070df3d35c00e/pt_BR-helena-medium.onnx", "MIT"),
    "pf_dora": kokoro("pt-br"), "pm_alex": kokoro("pt-br"), "pm_santa": kokoro("pt-br"),
    "af_heart": kokoro("en-us"), "af_bella": kokoro("en-us"), "am_michael": kokoro("en-us"), "bf_emma": kokoro("en-gb"),
}


def fetch(url, name):
    """The file, downloaded once. Written aside and renamed, so an interruption never leaves half a model."""
    path = FOLDER / name
    if not path.exists():
        FOLDER.mkdir(parents=True, exist_ok=True)
        print(f"downloading {name}...", flush=True)
        part = path.with_name(path.name + ".part")
        with urllib.request.urlopen(url, timeout=60) as source, open(part, "wb") as target:
            expected, size = int(source.headers.get("Content-Length") or 0), 0
            while block := source.read(1 << 20):
                size += target.write(block)
        if expected and size != expected:
            raise OSError(f"{name}: incomplete download")
        part.replace(path)
    return str(path)


def load(voice):
    """A function text -> (samples, rate)."""
    import numpy as np
    spec = VOICES[voice]
    if spec["engine"] == "piper":
        from piper import PiperVoice
        fetch(spec["url"] + ".json", f"{voice}.onnx.json")
        model = PiperVoice.load(fetch(spec["url"], f"{voice}.onnx"))

        def speak(text):
            chunks = list(model.synthesize(text))
            if not chunks:
                raise ValueError("nothing in this text can be spoken")
            return np.concatenate([c.audio_float_array for c in chunks]), chunks[0].sample_rate
        return speak
    from kokoro_onnx import Kokoro
    model = Kokoro(fetch(f"{KOKORO}/kokoro-v1.0.onnx", "kokoro.onnx"), fetch(f"{KOKORO}/voices-v1.0.bin", "voices.bin"))
    return lambda text: model.create(text, voice=voice, speed=1.0, lang=spec["lang"])


def mp3(samples, rate):
    import soundfile
    out = io.BytesIO()
    # Constant bitrate: a long paragraph is recorded in pieces, joined later, and only then can a browser seek in it exactly.
    soundfile.write(out, samples, rate, format="MP3", bitrate_mode="CONSTANT", compression_level=0.7)
    return out.getvalue()


class Speaker:
    def __init__(self):
        self.lock, self.voice, self.speak = threading.Lock(), None, None

    def __call__(self, text, voice):
        with self.lock:
            if voice != self.voice:
                self.voice = self.speak = None   # frees the previous model before loading the next
                self.speak, self.voice = load(voice), voice
            return mp3(*self.speak(text))


class Handler(BaseHTTPRequestHandler):
    speaker = None

    def reply(self, status, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        # A page open in the browser must not use this server, not even through a domain that points here.
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in ("localhost", "127.0.0.1") and not self.headers.get("Origin")

    def do_GET(self):
        if not self.local():
            return self.reply(403, {"error": "only programs on this computer"})
        if self.path != "/v1/audio/voices":
            return self.reply(404, {"error": "not found"})
        self.reply(200, {"voices": [{"id": name} for name in VOICES]})

    def do_POST(self):
        if not self.local():
            return self.reply(403, {"error": "only programs on this computer"})
        if self.path != "/v1/audio/speech":
            return self.reply(404, {"error": "not found"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 < size <= MAX_BYTES:
                raise ValueError
            body = json.loads(self.rfile.read(size))
            text, voice = body["input"].strip(), body["voice"]
            if not text or not isinstance(voice, str):
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.reply(400, {"error": "send JSON with input and voice"})
        if voice not in VOICES:
            return self.reply(400, {"error": f"unknown voice; choose one of: {', '.join(VOICES)}"})
        try:
            audio = self.speaker(text, voice)
        except Exception as e:   # the recorder shows this message
            print(f"{voice}: {e!r}", flush=True)
            return self.reply(500, {"error": f"{voice}: {e}"})
        self.reply(200, audio, "audio/mpeg")

    def log_message(self, *args):
        pass   # never print the text being read


def main():
    parser = argparse.ArgumentParser(description="Free voices on your own computer.")
    parser.add_argument("--port", type=int, default=8880)
    parser.add_argument("--list", action="store_true", help="show the voices and their licences")
    options = parser.parse_args()
    if options.list:
        for name, v in VOICES.items():
            print(f"{name:12}{v['engine']:8}{v['lang']:7}{v['licence']}")
        return
    Handler.speaker = Speaker()
    server = ThreadingHTTPServer(("127.0.0.1", options.port), Handler)
    print(f"Voices ready at http://localhost:{options.port}/v1 (files in {FOLDER}). Leave this window open; Ctrl+C stops it.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
