import { Buffer } from 'node:buffer';

// Speech providers. synth(text, voice) -> { audio: Buffer, seconds, words: [[charIndex, second], ...] | null }
// Google is the default. Another provider also brings what differs from it: label, voices, tierOf(voice), split(text),
// billable(text), and `folder`, which keeps its clips apart when its voice names could clash with another's.

const ENDPOINT = 'https://texttospeech.googleapis.com/v1beta1/text:synthesize';   // v1beta1: the one with timepoints
const MAX_BYTES = 4800;   // the API takes 5,000 bytes per request, SSML tags included

// Free characters per month (cloud.google.com/text-to-speech/pricing, read 2026-12-24). Standard and WaveNet share a SKU.
const TIERS = [
  { name: 'wavenet', match: /-(Wavenet|Standard)-/, free: 4_000_000 },
  { name: 'neural2', match: /-Neural2-/, free: 1_000_000 },
  { name: 'chirp3-hd', match: /-Chirp3-HD-/, free: 1_000_000 },
];
export function tierOf(voice) {
  const tier = TIERS.find(t => t.match.test(voice));
  if (!tier) throw new Error(`no free quota known for the voice ${voice}`);
  return tier;
}

const escapeXml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Only the older families accept <mark>, which is what yields the time of each word.
const hasMarks = voice => /-(Wavenet|Standard|Neural2)-/.test(voice);
function toSsml(text) {
  return '<speak>' + text.replace(/\S+/g, (word, at) => `<mark name="${at}"/>${escapeXml(word)}`) + '</speak>';
}
const payload = (text, voice) => hasMarks(voice) ? toSsml(text) : text;

// What the provider counts: every character sent, tags included, except the <mark> ones.
export function billable(text, voice) {
  return split(text, voice).reduce((sum, piece) => sum + payload(piece, voice).replace(/<mark [^>]*>/g, '').length, 0);
}

// Cut at sentence ends when the request would be too large, at spaces if one sentence alone is, and anywhere if one word is.
export function split(text, voice) {
  return cut(text, s => Buffer.byteLength(payload(s, voice)) <= MAX_BYTES);
}
function cut(text, fits) {
  if (fits(text)) return [text];
  const out = [];
  let current = '';
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*|[.!?]+\s*/g)) {
    for (const piece of fits(sentence) ? [sentence] : sentence.match(/\S+\s*/g).flatMap(word => halve(word, fits))) {
      if (current && !fits(current + piece)) { out.push(current); current = ''; }
      current += piece;
    }
  }
  if (current) out.push(current);
  return out;
}
function halve(word, fits) {
  const letters = [...word];   // whole characters, never half of a surrogate pair
  if (fits(word) || letters.length < 2) return [word];
  const half = letters.length >> 1;
  return [letters.slice(0, half), letters.slice(half)].flatMap(part => halve(part.join(''), fits));
}

// The sound frames of an MP3 (MPEG-1/2/2.5 Layer III). Tags are not frames, and the frame some encoders write first, with
// the length of the file and no sound, is left out.
function* frames(buf) {
  const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const KBPS = {
    3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  };
  let i = buf.toString('latin1', 0, 3) === 'ID3'
    ? 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]) : 0;
  let first = true;
  while (i + 4 <= buf.length) {
    const version = (buf[i + 1] >> 3) & 3, layer = (buf[i + 1] >> 1) & 3;
    const kbps = (KBPS[version === 3 ? 3 : 2])[buf[i + 2] >> 4], rate = RATES[version]?.[(buf[i + 2] >> 2) & 3];
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0 || layer !== 1 || !kbps || !rate) { i++; continue; }
    const samples = version === 3 ? 1152 : 576;
    const size = Math.floor((samples / 8) * kbps * 1000 / rate) + ((buf[i + 2] >> 1) & 1);
    if (!first || !/Xing|Info|VBRI/.test(buf.toString('latin1', i + 4, i + 44))) yield { at: i, size, seconds: samples / rate };
    first = false;
    i += size;
  }
}
export function mp3Seconds(buf) {
  let seconds = 0;
  for (const frame of frames(buf)) seconds += frame.seconds;
  return seconds;
}

// Frames can be laid end to end, but not whole files: the length written at the top of the first would stand for all of
// them, and a browser would seek to the wrong place.
function joinMp3(parts) {
  if (parts.length === 1) return parts[0];
  return Buffer.concat(parts.flatMap(p => [...frames(p)].map(f => p.subarray(f.at, f.at + f.size))));
}

export function google(apiKey, fetchImpl = fetch) {
  return {
    ext: 'mp3',
    async synth(text, voice) {
      const marks = hasMarks(voice);
      const r = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
        body: JSON.stringify({
          input: marks ? { ssml: toSsml(text) } : { text },
          voice: { languageCode: voice.split('-').slice(0, 2).join('-'), name: voice },
          audioConfig: { audioEncoding: 'MP3' },
          ...(marks && { enableTimePointing: ['SSML_MARK'] }),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(`Google TTS ${r.status}: ${j.error?.message || 'no detail'}`), { status: r.status });
      const audio = Buffer.from(j.audioContent, 'base64');
      const words = (j.timepoints || []).map(p => [Number(p.markName), p.timeSeconds]);
      return { audio, seconds: mp3Seconds(audio), words: marks && words.length ? words : null };
    },
  };
}

/*
 * Azure AI Speech. The free resource (F0) gives 500,000 characters a month, accepts 20 requests a minute and refuses
 * the rest, so `patience` is how many times a refused request waits and tries again.
 */
export function azure(apiKey, region, { fetchImpl = fetch, patience = 0, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (!/^[a-z0-9]+$/.test(region || '')) throw new Error('invalid Azure region (example: brazilsouth)');
  return {
    ext: 'mp3',
    label: 'Azure',
    voices: { pt: 'pt-BR-FranciscaNeural', en: 'en-US-AvaMultilingualNeural' },
    tierOf(voice) {
      if (!/^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$/.test(voice)) throw new Error(`no free quota known for the voice ${voice}`);
      return { name: 'azure-neural', free: 500_000 };
    },
    split: text => cut(text, s => s.length <= 3000),   // well under the 10 minutes of audio allowed per request
    billable: text => escapeXml(text).length,
    async synth(text, voice) {
      const lang = voice.split('-').slice(0, 2).join('-');
      for (let attempt = 0; ; attempt++) {
        const r = await fetchImpl(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': apiKey, 'Content-Type': 'application/ssml+xml', 'User-Agent': 'quarto-tts-reader',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          },
          body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}">${escapeXml(text)}</voice></speak>`,
        });
        if (r.status === 429 && attempt < patience) {
          await wait(Math.min(60, Number(r.headers.get('Retry-After')) || 15) * 1000);
          continue;
        }
        return clip(r, 'Azure');
      }
    },
  };
}

/*
 * Kokoro, or any server that answers POST <url>/audio/speech in the format OpenAI made common. On this computer nothing
 * is charged and no text leaves it. Elsewhere the price is unknown, so there is no free tier to rely on.
 */
export function kokoro({ url = 'http://localhost:8880/v1', model = 'kokoro', apiKey, fetchImpl = fetch } = {}) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  const safe = model.replace(/[^\w.-]+/g, '_');
  const label = safe === 'kokoro' ? 'Kokoro' : safe;
  return {
    ext: 'mp3',
    label,
    folder: `${safe}/`,
    voices: safe === 'kokoro' ? { pt: 'pf_dora', en: 'af_heart' } : {},
    tierOf(voice) {
      if (!/^\w[\w-]*$/.test(voice)) throw new Error(`invalid voice name: ${voice}`);
      return { name: local ? 'local' : safe, free: local ? Infinity : 0 };
    },
    split: text => cut(text, s => s.length <= 600),   // a slow computer must answer within the 5 minutes Node waits
    billable: text => text.length,
    async synth(text, voice) {
      const r = await fetchImpl(`${url.replace(/\/+$/, '')}/audio/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey && { Authorization: `Bearer ${apiKey}` }) },
        body: JSON.stringify({ model, input: text, voice, response_format: 'mp3' }),
      }).catch(() => { throw Object.assign(new Error(`${label} did not answer at ${url}; is the server on?`), { status: 0 }); });
      return clip(r, label);
    },
  };
}

// The voices of local-voices.py: Piper and Kokoro behind one address, chosen by name.
export function local(options = {}) {
  return { ...kokoro({ ...options, model: 'local' }), label: 'Local', voices: { pt: 'faber', en: 'af_heart' } };
}

async function clip(r, name) {
  if (!r.ok) throw Object.assign(new Error(`${name} ${r.status}: ${(await r.text()).slice(0, 200) || 'no detail'}`), { status: r.status });
  const audio = Buffer.from(await r.arrayBuffer());
  return { audio, seconds: mp3Seconds(audio), words: null };
}

const round = s => Math.round(s * 1000) / 1000;

/*
 * One block of text -> { audio, entry }, where `entry` is what the player needs: d (seconds), t ([character, second]
 * anchors) and w when those anchors are measured words. `onSent(chars)` runs after each request the provider accepted.
 */
export async function record(provider, text, voice, onSent = () => {}) {
  const audio = [], words = [], joins = [];
  let seconds = 0, at = 0, measured = true;
  for (const piece of (provider.split || split)(text, voice)) {
    const clip = await provider.synth(piece, voice);
    await onSent((provider.billable || billable)(piece, voice));
    if (!(clip.seconds > 0)) throw new Error('the service returned empty audio');
    joins.push([at, round(seconds)]);
    if (clip.words) for (const [c, s] of clip.words) words.push([at + c, round(seconds + s)]);
    else measured = false;
    audio.push(clip.audio);
    seconds += clip.seconds;
    at += piece.length;
  }
  // WAV is the simulation.
  return {
    audio: (provider.ext === 'wav' ? joinWav : joinMp3)(audio),
    entry: { d: round(seconds), t: measured ? words : joins, ...(measured && { w: 1 }) },
  };
}

function joinWav(parts) {
  const data = Buffer.concat(parts.map(p => p.subarray(44)));
  const head = Buffer.from(parts[0].subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

export const DEFAULT_VOICES = { pt: 'pt-BR-Chirp3-HD-Kore', en: 'en-US-Chirp3-HD-Kore' };

// Chirp 3 HD voices the reader may choose from; every one exists in pt-BR and en-US.
export const CHOICES = ['Kore', 'Aoede', 'Leda', 'Charon', 'Puck', 'Orus'];

// 45% of the free quota for each of the two recorders (generate.mjs and the Worker), which keep separate counts of the
// same quota. The remaining 10% covers races and the time zone in which Google turns the month.
export const ceiling = tier => Math.floor(tier.free * 0.45);

// SIMULATED: a soft beep per word, 15 characters per second. Exercises everything except the voice.
export function mock() {
  const RATE = 8000, CPS = 15;
  return {
    ext: 'wav',
    simulated: true,
    async synth(text, voice) {
      const seconds = text.length / CPS, n = Math.round(seconds * RATE);
      const data = Buffer.alloc(n, 128);
      const words = [...text.matchAll(/\S+/g)].map(m => [m.index, m.index / CPS]);
      for (const [, at] of words) {
        for (let k = 0; k < RATE * 0.05; k++) {
          const i = Math.floor(at * RATE) + k;
          if (i < n) data[i] = 128 + Math.round(12 * Math.sin(2 * Math.PI * 440 * k / RATE));
        }
      }
      const head = Buffer.alloc(44);
      head.write('RIFF', 0); head.writeUInt32LE(36 + n, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
      head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE, 28);
      head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(n, 40);
      return { audio: Buffer.concat([head, data]), seconds, words: hasMarks(voice) ? words : null };
    },
  };
}
