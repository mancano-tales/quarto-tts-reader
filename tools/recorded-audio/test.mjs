import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extract } from './extract.mjs';
import { generate } from './generate.mjs';
import { google, mock, mp3Seconds, split } from './providers.mjs';
import { makeAudio, serveAudio } from './worker-route.mjs';

const PT = 'A política de educação não é uma escolha do governo, mas uma disputa que envolve os estados e os municípios para definir o papel da União.';
const EN = 'The politics of education is not a choice of the government but a dispute that involves the states and the cities.';
const page = (body, lang = 'en') => `<!DOCTYPE html><html lang="${lang}"><head><meta name="tts-reader-audio" content="/audio" data-page="posts/x"></head><body><main>${body}</main></body></html>`;

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const html = (name, body) => { const f = join(dir, name); writeFileSync(f, page(body)); return f; };
  return { dir, html, out: join(dir, 'audio') };
}
const quiet = { log() {} };
// One valid MPEG-2 Layer III frame: 32 kbps, 24 kHz, 24 ms, 96 bytes.
const frame = Buffer.alloc(96); frame.set([0xff, 0xf3, 0x44, 0xc4]);
const mp3 = Buffer.concat(Array(100).fill(frame));

test('extracts what the player speaks: language per block, no citations, no maths source', async () => {
  const r = await extract(page(`<p>${PT} <span class="citation">(Silva, 2020)</span></p><blockquote><p>${EN}</p></blockquote><p>${PT}</p><p>Curto <span class="math inline">\\(x^2\\)</span></p>`));
  assert.equal(r.page, 'posts/x');
  assert.deepEqual([...r.blocks].map(b => b.lang), ['pt', 'en', 'pt', 'pt']);
  assert.equal(r.blocks[0].text, PT);
  assert.equal(r.blocks[3].text, 'Curto');
});

test('without --send nothing is synthesised or written', async t => {
  const s = sandbox(t);
  const provider = { ext: 'mp3', synth: () => assert.fail('enviou') };
  const r = await generate({ files: [s.html('a.html', `<p>${PT}</p>`)], out: s.out, provider, ...quiet });
  assert.equal(r.planned['chirp3-hd'], PT.length);
  assert.ok(!existsSync(s.out));
});

test('records only what changed, and never the text itself', async t => {
  const s = sandbox(t);
  let calls = 0;
  const provider = { ...google('k', async () => { calls++; return Response.json({ audioContent: mp3.toString('base64') }); }) };
  await generate({ files: [s.html('a.html', `<p>${PT}</p><p>${EN}</p>`)], out: s.out, provider, send: true, ...quiet });
  assert.equal(calls, 2);
  await generate({ files: [s.html('a.html', `<p>${PT}</p><p>${EN} Edited.</p>`)], out: s.out, provider, send: true, ...quiet });
  assert.equal(calls, 3);
  const manifest = readFileSync(join(s.out, 'posts/x.json'), 'utf8'), state = readFileSync(join(s.out, 'state.json'), 'utf8');
  assert.equal(Object.keys(JSON.parse(manifest).clips).length, 2);
  assert.ok(!/educa|politics/.test(manifest + state));
  assert.equal(Object.values(JSON.parse(state).usage)[0]['chirp3-hd'], PT.length + EN.length * 2 + ' Edited.'.length);
});

test('refuses to pass the monthly ceiling before sending anything', async t => {
  const s = sandbox(t);
  const provider = { ext: 'mp3', synth: () => assert.fail('enviou') };
  await assert.rejects(generate({ files: [s.html('a.html', `<p>${PT}</p>`)], out: s.out, provider, limit: 10, send: true, ...quiet }), /teto mensal/);
});

test('Google request: key in the header, marks only for families that accept them', async () => {
  const seen = [];
  const g = google('segredo', async (url, o) => { seen.push({ url, ...o, body: JSON.parse(o.body) }); return Response.json({ audioContent: mp3.toString('base64'), timepoints: [{ markName: '0', timeSeconds: 0.1 }, { markName: '4', timeSeconds: 0.5 }] }); });
  assert.deepEqual((await g.synth('Uma <b>', 'pt-BR-Wavenet-A')).words, [[0, 0.1], [4, 0.5]]);
  assert.equal(seen[0].body.input.ssml, '<speak><mark name="0"/>Uma <mark name="4"/>&lt;b&gt;</speak>');
  assert.ok(!seen[0].url.includes('segredo'));
  assert.equal((await g.synth('Uma', 'pt-BR-Chirp3-HD-Kore')).words, null);
  assert.deepEqual(seen[1].body.input, { text: 'Uma' });
  assert.equal(seen[1].body.enableTimePointing, undefined);
});

test('long blocks are split within the request limit without losing a character', () => {
  const text = (PT + ' ').repeat(80);
  for (const voice of ['pt-BR-Chirp3-HD-Kore', 'pt-BR-Wavenet-A']) {
    const parts = split(text, voice);
    assert.ok(parts.length > 1);
    assert.equal(parts.join(''), text);
    assert.ok(parts.every(p => Buffer.byteLength(p) <= 4800));
  }
});

test('mp3 length', () => assert.ok(Math.abs(mp3Seconds(mp3) - 2.4) < 1e-6));

test('simulated audio is labelled and does not count against the quota', async t => {
  const s = sandbox(t);
  await generate({ files: [s.html('a.html', `<p>${PT}</p>`)], out: s.out, provider: mock(), limit: 0, send: true, ...quiet });
  const m = JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8'));
  assert.ok(m.simulated && /SIMULADO/.test(m.label) && Object.values(m.clips)[0].src.startsWith('simulated/'));
  assert.deepEqual(Object.values(JSON.parse(readFileSync(join(s.out, 'state.json'), 'utf8')).usage), [{}]);
});

test('worker route: whole file, ranges, and nothing it should not serve', async () => {
  const data = Buffer.from('0123456789');
  const bucket = {
    head: async k => (k === 'v/a.mp3' || k === 'state.json' ? { size: 10 } : null),
    get: async (k, { range: r }) => ({ body: data.subarray(r.offset, r.offset + r.length) }),
  };
  const ask = (path, range, method) => serveAudio(new Request('https://x.test/audio/' + path, { method, headers: range ? { Range: range } : {} }), bucket);
  const full = await ask('v/a.mp3');
  assert.equal(full.status, 200); assert.equal(await full.text(), '0123456789');
  const part = await ask('v/a.mp3', 'bytes=2-4');
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 2-4/10'); assert.equal(await part.text(), '234');
  assert.equal(await (await ask('v/a.mp3', 'bytes=-3')).text(), '789');
  assert.equal((await ask('v/a.mp3', 'bytes=50-')).status, 416);
  assert.equal((await ask('state.json')).status, 404);
  assert.equal((await ask('nada.mp3')).status, 404);
  assert.equal((await ask('v/a.mp3', null, 'POST')).status, 405);
  assert.match(full.headers.get('cache-control'), /^private/);
});

test('words shared with Spanish do not turn a Portuguese heading Spanish', async () => {
  const heading = '8.3 O que isso sugere para analisar migração para a EJA por rede e por UF';
  const r = await extract(page(`<p>${PT}</p><p>${PT}</p><h3>${heading}</h3>`));
  assert.equal(r.blocks[2].lang, 'pt');
});

function fakeBucket() {
  const m = new Map(), etags = new Map();
  let n = 0;
  return {
    m,
    get: async k => (m.has(k) ? { etag: etags.get(k), json: (v => async () => JSON.parse(v))(m.get(k)) } : null),
    put: async (k, v, o) => {
      if (o?.onlyIf && o.onlyIf.etagMatches !== etags.get(k)) return null;
      m.set(k, v); etags.set(k, String(++n));
      return {};
    },
  };
}
const post = body => new Request('https://x.test/api/tts', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('on demand: made once per text and voice, in the language asked for', async () => {
  const bucket = fakeBucket();
  const calls = [];
  const provider = google('k', async (u, o) => { calls.push(JSON.parse(o.body).voice.name); return Response.json({ audioContent: mp3.toString('base64') }); });
  const a = await (await makeAudio(post({ text: PT, lang: 'pt' }), { bucket, provider })).json();
  const again = await (await makeAudio(post({ text: ` ${PT} `, lang: 'pt' }), { bucket, provider })).json();
  await makeAudio(post({ text: EN, lang: 'en' }), { bucket, provider });
  assert.deepEqual(again, a);
  assert.deepEqual(calls, ['pt-BR-Chirp3-HD-Kore', 'en-US-Chirp3-HD-Kore']);
  assert.ok(bucket.m.has(a.src) && Math.abs(a.d - 2.4) < 1e-6);
});

test('on demand: ceiling, bad input and provider failure never leave a broken clip', async () => {
  const bucket = fakeBucket();
  const never = { ext: 'mp3', synth: () => assert.fail('enviou') };
  assert.equal((await makeAudio(post({ text: PT, lang: 'pt' }), { bucket, provider: never, limit: 10 })).status, 429);
  assert.equal((await makeAudio(post('{'), { bucket, provider: never })).status, 400);
  assert.equal((await makeAudio(post({ text: 'Bonjour', lang: 'fr' }), { bucket, provider: never })).status, 422);
  assert.equal((await makeAudio(post({ text: 'x'.repeat(20001) }), { bucket, provider: never })).status, 400);
  assert.equal(bucket.m.size, 0);
  const broken = google('k', async () => Response.json({ error: { message: 'segredo interno' } }, { status: 403 }));
  const r = await makeAudio(post({ text: PT, lang: 'pt' }), { bucket, provider: broken });
  assert.equal(r.status, 502);
  assert.ok(!(await r.text()).includes('segredo'));
  assert.deepEqual([...bucket.m.keys()].map(k => k.split('/')[0]), ['usage']);
});

test('on demand: simultaneous requests all count', async () => {
  const bucket = fakeBucket();
  const provider = google('k', async () => Response.json({ audioContent: mp3.toString('base64') }));
  await makeAudio(post({ text: 'início', lang: 'pt' }), { bucket, provider });
  const texts = ['um', 'dois', 'três'];
  await Promise.all(texts.map(text => makeAudio(post({ text, lang: 'pt' }), { bucket, provider })));
  const key = [...bucket.m.keys()].find(k => k.startsWith('usage/'));
  assert.equal(JSON.parse(bucket.m.get(key))['chirp3-hd'], ['início', ...texts].join('').length);
});

test('a page declared in a language the detector does not know is taken at its word', async () => {
  const fr = '<p>Il est venu en ville avec son frère et son père, et en hiver il est resté en France avec un ami.</p>'.repeat(3);
  assert.equal((await extract(page(fr, 'fr'))).lang, 'fr');
});

test('one refused block does not hide the others', async t => {
  const s = sandbox(t);
  const provider = google('k', async (u, o) => (/politics/.test(o.body) ? Response.json({}, { status: 400 }) : Response.json({ audioContent: mp3.toString('base64') })));
  await assert.rejects(generate({ files: [s.html('a.html', `<p>${EN}</p><p>${PT}</p>`)], out: s.out, provider, send: true, ...quiet }), /1 blocos ficaram sem/);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8')).clips).length, 1);
});
