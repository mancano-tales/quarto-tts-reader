// Recordings for PRIVATE pages, from a private R2 bucket, in a Cloudflare Worker. Needs the nodejs_compat flag and the
// bucket bound as AUDIO.
//
// CLOSED BY DEFAULT: visitors must never spend the owner's quota. Both routes answer 403 unless they receive `user`, the
// identity that the Worker took from a login it VERIFIED (the e-mail inside a checked Cloudflare Access token, never a
// header or a cookie read as is). Without it nothing is read, reserved or sent to the provider.
//
//   const user = await verifyAccess(req, env);
//   if (url.pathname === '/api/tts') return makeAudio(req, { user, bucket: env.AUDIO, provider: google(env.GOOGLE_TTS_API_KEY) });
//   if (url.pathname.startsWith('/audio/')) return serveAudio(req, { user, bucket: env.AUDIO });
//
import { CHOICES, DEFAULT_VOICES, billable, ceiling, record, tierOf } from './providers.mjs';

const answer = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
// A string and nothing else: a forgotten `await` would hand over a Promise, which is truthy.
const loggedIn = user => typeof user === 'string' && user.trim() !== '';
const MAX_CHARS = 20_000;   // the longest block measured in the reading notes has 3,372

async function reserve(bucket, key, name, chars, cap) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await bucket.get(key);
    const usage = saved ? await saved.json() : {};
    const total = (usage[name] || 0) + chars;
    if (total > cap) return false;
    // R2 answers null when the condition fails: someone else wrote in between, so read again.
    const done = await bucket.put(key, JSON.stringify({ ...usage, [name]: total }), {
      onlyIf: saved ? { etagMatches: saved.etag } : new Headers({ 'If-None-Match': '*' }),   // '*': only if still absent
    });
    if (done) return true;
  }
  throw new Error('usage counter busy');
}

/*
 * POST { text, lang, voice? } -> { src, d, t, w }. Made once per text and voice, then read from the bucket.
 *
 * The characters are reserved in usage/<month>.json before the provider is called, and never given back: a request that
 * failed may still have been billed. The write is conditional, so simultaneous requests do not erase each other. It is a
 * brake, not accounting: other uses of the same Google project are not seen.
 */
export async function makeAudio(req, { user, bucket, provider, voices = provider?.voices ?? DEFAULT_VOICES, limit, now = new Date() }) {
  if (!loggedIn(user)) return answer({ error: 'login required' }, 403);
  // The login cookie also travels with a request that another site makes the owner's browser send.
  if (req.method === 'POST' && req.headers.get('Origin') !== new URL(req.url).origin) return answer({ error: 'origin not allowed' }, 403);
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  let input;
  try { input = await req.json(); } catch { return answer({ error: 'invalid JSON' }, 400); }
  const text = typeof input?.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > MAX_CHARS) return answer({ error: 'text empty or too long' }, 400);
  if (!Object.hasOwn(voices, input.lang)) return answer({ error: 'no voice for this language' }, 422);
  // The menu of voices is Google's; another provider speaks with the voice set for the language.
  if (input.voice !== undefined && (provider.voices || !CHOICES.includes(input.voice))) return answer({ error: 'unknown voice' }, 422);
  const voice = input.voice ? `${voices[input.lang].split('-').slice(0, 2).join('-')}-Chirp3-HD-${input.voice}` : voices[input.lang];

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const name = `live/${provider.folder || ''}${voice}/${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
  const made = await bucket.get(`${name}.json`);
  if (made) return answer(await made.json());
  const me = crypto.randomUUID();
  const other = await lock(bucket, name, me);
  if (other) return other === 'busy' ? answer({ error: 'being recorded' }, 503) : answer(other);
  // The lock may have been taken over if one request to the provider lasted more than a minute.
  const mine = async () => (await (await bucket.get(`${name}.lock`))?.text())?.endsWith(me);

  try {
    const tier = (provider.tierOf || tierOf)(voice);
    if (!await reserve(bucket, `usage/${now.toISOString().slice(0, 7)}.json`, tier.name, (provider.billable || billable)(text, voice), limit ?? ceiling(tier))) {
      return answer({ error: `monthly limit of ${tier.name} reached` }, 429);
    }
    const { audio, entry } = await record(provider, text, voice, async () => {   // a long block is several requests
      if (await mine()) await bucket.put(`${name}.lock`, `${Date.now()} ${me}`);
    });
    const src = `${name}.${provider.ext}`;
    await bucket.put(src, audio);
    await bucket.put(`${name}.json`, JSON.stringify({ src, ...entry }));   // last: its presence means the audio is there
    return answer({ src, ...entry });
  } catch (e) {
    console.error(e.message);   // the provider's own message stays in the log
    return answer({ error: 'could not record' }, 502);
  } finally {
    if (await mine()) await bucket.delete(`${name}.lock`);
  }
}

/*
 * Two tabs asking for the same paragraph at once must not pay for it twice. The first writes a lock; the others wait for
 * its result. Answers null (the caller holds the lock and records), the finished entry, or 'busy'.
 */
async function lock(bucket, name, me, patience = 15_000) {
  const until = Date.now() + patience;
  while (Date.now() < until) {
    const held = await bucket.get(`${name}.lock`);
    // A Worker that died left its lock behind.
    const stale = held && Date.now() - parseInt(await held.text(), 10) > 60_000;
    if (!held || stale) {
      const got = await bucket.put(`${name}.lock`, `${Date.now()} ${me}`, {
        onlyIf: stale ? { etagMatches: held.etag } : new Headers({ 'If-None-Match': '*' }),
      });
      if (got) {
        // Finished between the caller's look and this lock?
        const done = await bucket.get(`${name}.json`);
        if (!done) return null;
        await bucket.delete(`${name}.lock`);
        return done.json();
      }
    }
    await new Promise(r => setTimeout(r, 300));
    const done = await bucket.get(`${name}.json`);
    if (done) return done.json();
  }
  return 'busy';
}

// Range support is not optional: Safari on iOS refuses to play audio from a server without it.
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json; charset=utf-8' };

export async function serveAudio(req, { user, bucket, prefix = '/audio/' }) {
  if (!loggedIn(user)) return new Response(null, { status: 403 });
  // <audio> sends no Origin, but browsers say where the request comes from. 'none' is an address typed by the owner.
  const site = req.headers.get('Sec-Fetch-Site'), origin = req.headers.get('Origin');
  if ((site && site !== 'same-origin' && site !== 'none') || (origin && origin !== new URL(req.url).origin)) return new Response(null, { status: 403 });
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
