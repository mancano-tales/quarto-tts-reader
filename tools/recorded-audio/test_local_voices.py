"""python -m unittest discover -s tools/recorded-audio   (no model and no download: the voices are stand-ins)"""
import importlib.util
import io
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

spec = importlib.util.spec_from_file_location("local_voices", Path(__file__).with_name("local-voices.py"))
lv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lv)


class Server(unittest.TestCase):
    def setUp(self):
        self.loaded = []
        load = lambda voice: (self.loaded.append(voice), lambda text: (f"{voice}:{text}", 1))[1]
        for name, fake in (("load", load), ("mp3", lambda samples, rate: samples.encode())):
            patch = mock.patch.object(lv, name, fake)
            patch.start()
            self.addCleanup(patch.stop)
        lv.Handler.speaker = lv.Speaker()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), lv.Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, body, **headers):
        url = f"http://127.0.0.1:{self.server.server_port}/v1/audio/speech"
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=10) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()

    def test_speaks_and_keeps_one_voice_loaded(self):
        for _ in range(2):
            self.assertEqual(self.ask({"input": "Olá", "voice": "faber"}), (200, "faber:Olá"))
        self.assertEqual(self.ask({"input": "Olá", "voice": "pf_dora"})[0], 200)
        self.assertEqual(self.loaded, ["faber", "pf_dora"])

    def test_refuses_web_pages_and_bad_requests(self):
        good = {"input": "Olá", "voice": "faber"}
        self.assertEqual(self.ask(good, Origin="https://evil.test")[0], 403)
        self.assertEqual(self.ask(good, Host="evil.test")[0], 403)
        for bad in (b"{", {"voice": "faber"}, {"input": " ", "voice": "faber"}, {"input": "x", "voice": "../x"}, {"input": "x", "voice": []}, [1]):
            self.assertEqual(self.ask(bad)[0], 400)
        self.assertEqual(self.loaded, [])


class Download(unittest.TestCase):
    def test_incomplete_download_is_not_kept(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(lv, "FOLDER", Path(folder)), mock.patch("builtins.print"):
            def answer(length):
                r = io.BytesIO(b"abc")
                r.headers = {"Content-Length": length}
                return r
            with mock.patch("urllib.request.urlopen", side_effect=lambda *a, **k: answer("9")):
                self.assertRaises(OSError, lv.fetch, "u", "x.onnx")
            self.assertFalse((Path(folder) / "x.onnx").exists())
            with mock.patch("urllib.request.urlopen", side_effect=lambda *a, **k: answer("3")) as opened:
                lv.fetch("u", "x.onnx")
                lv.fetch("u", "x.onnx")
                self.assertEqual(opened.call_count, 1)


if __name__ == "__main__":
    unittest.main()
