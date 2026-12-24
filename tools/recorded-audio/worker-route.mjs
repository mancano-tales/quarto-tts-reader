// Recordings for PRIVATE pages, from a private R2 bucket, in a Cloudflare Worker that has ALREADY checked the visitor's
// login and, for POST, the Origin header: nothing here does. Needs the nodejs_compat flag and the bucket bound as AUDIO.
//
//   if (url.pathname === '/api/tts') return harden(await makeAudio(req, { bucket: env.AUDIO, provider: google(env.GOOGLE_TTS_API_KEY) }));
//   if (url.pathname.startsWith('/audio/')) return harden(await serveAudio(req, env.AUDIO));
//
import { DEFAULT_VOICES, billable, ceiling, record, tierOf } from './providers.mjs';

const answer = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const MAX_CHARS = 20_000;   // the longest block measured in the reading notes has 3,372

async function reserve(bucket, key, name, chars, cap) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await bucket.get(key);
    const usage = saved ? await saved.json() : {};
    const total = (usage[name] || 0) + chars;
    if (total > cap) return false;
    // R2 answers null when the condition fails: someone else wrote in between, so read again.
    const done = await bucket.put(key, JSON.stringify({ ...usage, [name]: total }), saved ? { onlyIf: { etagMatches: saved.etag } } : {});
    if (done) return true;
  }
  throw new Error('contador de uso ocupado');
}

/*
 * POST { text, lang } -> { src, d, t, w }. Made once per text and voice, then read from the bucket.
 *
 * The characters are reserved in usage/<month>.json before the provider is called, and never given back: a request that
 * failed may still have been billed. The write is conditional, so simultaneous requests do not erase each other. It is a
 * brake, not accounting: other uses of the same Google project are not seen.
 */
export async function makeAudio(req, { bucket, provider, voices = DEFAULT_VOICES, limit, now = new Date() }) {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  let input;
  try { input = await req.json(); } catch { return answer({ error: 'JSON inválido' }, 400); }
  const text = typeof input?.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > MAX_CHARS) return answer({ error: 'texto vazio ou longo demais' }, 400);
  if (!Object.hasOwn(voices, input.lang)) return answer({ error: 'sem voz para esse idioma' }, 422);
  const voice = voices[input.lang];

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const name = `live/${voice}/${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
  const made = await bucket.get(`${name}.json`);
  if (made) return answer(await made.json());

  try {
    const tier = tierOf(voice);
    if (!await reserve(bucket, `usage/${now.toISOString().slice(0, 7)}.json`, tier.name, billable(text, voice), limit ?? ceiling(tier))) {
      return answer({ error: `teto mensal de ${tier.name} atingido` }, 429);
    }
    const { audio, entry } = await record(provider, text, voice);
    const src = `${name}.${provider.ext}`;
    await bucket.put(src, audio);
    await bucket.put(`${name}.json`, JSON.stringify({ src, ...entry }));   // last: its presence means the audio is there
    return answer({ src, ...entry });
  } catch (e) {
    console.error(e.message);   // the provider's own message stays in the log
    return answer({ error: 'não foi possível gravar' }, 502);
  }
}

// Range support is not optional: Safari on iOS refuses to play audio from a server without it.
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json; charset=utf-8' };

export async function serveAudio(req, bucket, prefix = '/audio/') {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  let key;
  try { key = decodeURIComponent(new URL(req.url).pathname.slice(prefix.length)); } catch { return new Response(null, { status: 400 }); }
  const type = TYPES[key.split('.').pop()];
  if (!type || key === 'state.json' || key.startsWith('usage/')) return new Response(null, { status: 404 });

  const head = await bucket.head(key);
  if (!head) return new Response(null, { status: 404 });
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    // Clips are named after their content; the manifest changes whenever the page does. Never in a shared cache.
    'Cache-Control': type.startsWith('audio/') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
  let start = 0, end = head.size - 1, status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, head.size - Number(range[2]));
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${head.size}`;
  }
  headers['Content-Length'] = String(end - start + 1);
  if (req.method === 'HEAD') return new Response(null, { status, headers });
  const object = await bucket.get(key, { range: { offset: start, length: end - start + 1 } });
  return object ? new Response(object.body, { status, headers }) : new Response(null, { status: 404 });
}
