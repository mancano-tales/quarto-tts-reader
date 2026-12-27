import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { extract } from './extract.mjs';
import { generate } from './generate.mjs';
import { azure, google, kokoro, local, mock, mp3Seconds, record, split } from './providers.mjs';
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
  await assert.rejects(generate({ files: [s.html('a.html', `<p>${PT}</p>`)], out: s.out, provider, limit: 10, send: true, ...quiet }), /monthly limit/);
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

test('Azure: key in the header, text escaped, waits when told to slow down, own monthly ceiling', async t => {
  const s = sandbox(t), seen = [], waits = [];
  const fetchImpl = async (url, o) => {
    seen.push({ url, ...o });
    return seen.length === 1 ? new Response('devagar', { status: 429, headers: { 'Retry-After': '7' } }) : new Response(mp3);
  };
  const provider = azure('segredo', 'brazilsouth', { fetchImpl, patience: 1, wait: async ms => waits.push(ms) });
  await generate({ files: [s.html('a.html', `<p>${PT} A &amp; B</p>`)], out: s.out, provider, send: true, ...quiet });
  assert.deepEqual(waits, [7000]);
  assert.equal(seen[1].headers['Ocp-Apim-Subscription-Key'], 'segredo');
  assert.ok(!(seen[1].url + seen[1].body).includes('segredo'));
  assert.ok(seen[1].url.startsWith('https://brazilsouth.tts.speech.microsoft.com/') && seen[1].body.includes('A &amp; B</voice>'));
  const m = JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8')), clip = Object.values(m.clips)[0];
  assert.ok(m.label === 'Azure FranciscaNeural' && clip.src.startsWith('pt-BR-FranciscaNeural/') && Math.abs(clip.d - 2.4) < 1e-6);
  assert.deepEqual(Object.values(JSON.parse(readFileSync(join(s.out, 'state.json'), 'utf8')).usage), [{ 'azure-neural': PT.length + ' A &amp; B'.length }]);
  const never = azure('k', 'eastus', { fetchImpl: () => assert.fail('enviou') });
  await assert.rejects(generate({ files: [s.html('b.html', `<p>${EN}</p>`)], out: s.out, provider: never, limit: 10, send: true, ...quiet }), /monthly limit/);
  assert.throws(() => never.tierOf('pt-BR-Thalita:DragonHDLatestNeural'), /free quota/);
  assert.throws(() => azure('k', 'evil.test/x'), /region/);
});

test('Kokoro: free on this computer, never silently paid elsewhere, clips kept apart', async t => {
  const s = sandbox(t), seen = [];
  const fetchImpl = async (url, o) => { seen.push({ url, ...o, body: JSON.parse(o.body) }); return new Response(mp3); };
  const files = [s.html('a.html', `<p>${PT}</p><p>${EN}</p>`)];
  await generate({ files, out: s.out, provider: kokoro({ fetchImpl }), send: true, ...quiet });
  assert.deepEqual(seen.map(x => [x.url, x.body.voice, x.headers.Authorization]), [
    ['http://localhost:8880/v1/audio/speech', 'pf_dora', undefined], ['http://localhost:8880/v1/audio/speech', 'af_heart', undefined]]);
  const m = JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8'));
  assert.ok(Object.values(m.clips).every(c => c.src.startsWith('kokoro/')));
  await generate({ files, out: join(s.dir, 'local'), provider: local({ fetchImpl }), send: true, ...quiet });
  assert.deepEqual(seen.splice(2).map(x => x.body.voice), ['faber', 'af_heart']);
  const long = 'Uma frase de tamanho comum para ler. '.repeat(80).trim();
  const pieces = local().split(long);
  assert.ok(pieces.length > 4 && pieces.every(p => p.length <= 600));
  assert.equal(pieces.join('').replace(/\s/g, ''), long.replace(/\s/g, ''));
  const mine = JSON.parse(readFileSync(join(s.dir, 'local', 'posts/x.json'), 'utf8'));
  assert.ok(mine.label === 'Local faber' && Object.values(mine.clips).every(c => c.src.startsWith('local/')));
  const paid = kokoro({ url: 'https://voz.test/v1/', model: 'a/b', apiKey: 'k', fetchImpl });
  const ask = limit => generate({ files, out: s.out, provider: paid, voices: { pt: 'x', en: undefined }, limit, send: true, ...quiet });
  await assert.rejects(ask(), /--max-chars/);
  await assert.rejects(ask(10), /monthly limit/);
  assert.equal(seen.length, 2);
  await ask(1000);
  assert.deepEqual([seen.length, seen[2].url, seen[2].headers.Authorization, seen[2].body.model], [3, 'https://voz.test/v1/audio/speech', 'Bearer k', 'a/b']);
  let tries = 0;
  const off = kokoro({ fetchImpl: async () => { tries++; throw new TypeError('fetch failed'); } });
  await assert.rejects(generate({ files, out: join(s.dir, 'off'), provider: off, send: true, ...quiet }), /were not recorded/);
  assert.equal(tries, 1);
  for (const bad of ['../x', 'a/b', '']) assert.throws(() => paid.tierOf(bad), /invalid/);
});

test('every provider splits long blocks without losing a character', () => {
  const text = (PT + ' ').repeat(80);
  for (const p of [azure('k', 'eastus'), kokoro()]) {
    const parts = p.split(text);
    assert.ok(parts.length > 1 && parts.join('') === text && parts.every(x => x.length <= 3000));
  }
});

test('mp3 length', () => assert.ok(Math.abs(mp3Seconds(mp3) - 2.4) < 1e-6));

test('simulated audio is labelled and does not count against the quota', async t => {
  const s = sandbox(t);
  await generate({ files: [s.html('a.html', `<p>${PT}</p>`)], out: s.out, provider: mock(), limit: 0, send: true, ...quiet });
  const m = JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8'));
  assert.ok(m.simulated && /SIMULATED/.test(m.label) && Object.values(m.clips)[0].src.startsWith('simulated/'));
  assert.deepEqual(Object.values(JSON.parse(readFileSync(join(s.out, 'state.json'), 'utf8')).usage), [{}]);
});

const OWNER = 'dono@x.test';

test('worker route: whole file, ranges, and nothing it should not serve', async () => {
  const data = Buffer.from('0123456789');
  const bucket = {
    head: async k => (k === 'v/a.mp3' || k === 'state.json' ? { size: 10 } : null),
    get: async (k, { range: r }) => ({ body: data.subarray(r.offset, r.offset + r.length) }),
  };
  const ask = (path, range, method, user = OWNER) => serveAudio(new Request('https://x.test/audio/' + path, { method, headers: range ? { Range: range } : {} }), { user, bucket });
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
  assert.equal((await ask('v/a.mp3', null, 'GET', null)).status, 403);
});

test('words shared with Spanish do not turn a Portuguese heading Spanish', async () => {
  const heading = '8.3 O que isso sugere para analisar migração para a EJA por rede e por UF';
  const r = await extract(page(`<p>${PT}</p><p>${PT}</p><h3>${heading}</h3>`));
  assert.equal(r.blocks[2].lang, 'pt');
});

// R2 as far as the route uses it: a conditional write answers null when the condition fails.
function fakeBucket() {
  const m = new Map(), etags = new Map();
  let n = 0;
  return {
    m,
    get: async k => (m.has(k) ? { etag: etags.get(k), json: (v => async () => JSON.parse(v))(m.get(k)), text: (v => async () => String(v))(m.get(k)) } : null),
    delete: async k => { m.delete(k); },
    put: async (k, v, o) => {
      const absent = o?.onlyIf instanceof Headers && o.onlyIf.get('If-None-Match') === '*';
      if (absent ? m.has(k) : o?.onlyIf && o.onlyIf.etagMatches !== etags.get(k)) return null;
      m.set(k, v); etags.set(k, String(++n));
      return {};
    },
  };
}
const post = (body, headers = { Origin: 'https://x.test' }) => new Request('https://x.test/api/tts', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('a visitor never spends the quota: no verified login, nothing read, reserved or sent', async () => {
  const untouchable = new Proxy({}, { get: (_, name) => assert.fail(`tocou no bucket: ${String(name)}`) });
  const provider = { ext: 'mp3', synth: () => assert.fail('enviou') };
  const body = { text: PT, lang: 'pt' };
  // The last two: a forgotten `await verifyAccess(…)`, and a check that answers true instead of who.
  for (const user of [undefined, null, '', ' ', false, Promise.resolve(OWNER), true]) {
    assert.equal((await makeAudio(post(body), { user, bucket: untouchable, provider })).status, 403);
  }
  // Another site using the owner's own session, or a request that does not say where it comes from.
  for (const headers of [{ Origin: 'https://outro.test' }, { Origin: 'null' }, {}]) {
    assert.equal((await makeAudio(post(body, headers), { user: OWNER, bucket: untouchable, provider })).status, 403);
  }
});

// The player in a page, with a browser voice that speaks at once and audio that never loads. Reads it to the end.
async function listen(metaTag) {
  const dom = new JSDOM(`<!DOCTYPE html><html lang="pt"><head>${metaTag}</head><body><main><p>${PT}</p><p>${EN}</p></main></body></html>`, { url: 'https://publico.test/posts/x.html', runScripts: 'outside-only' });
  const { window } = dom;
  const requests = [], spoken = [];
  window.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { if (u.text) { spoken.push(u.text); setTimeout(() => { u.onstart?.(); u.onend?.(); }, 1); } } };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.Audio = class { play() { return Promise.reject(new Error('sem áudio')); } pause() {} };
  window.Element.prototype.scrollIntoView = () => {};
  window.fetch = async (url, o) => { requests.push(`${o?.method || 'GET'} ${url}`); return { ok: false }; };
  window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  if (window.document.readyState === 'loading') await new Promise(r => window.addEventListener('load', r));
  window.document.getElementById('tts-play').click();
  for (let i = 0; i < 100 && spoken.length < 2; i++) await new Promise(r => setTimeout(r, 20));
  window.close();
  return { requests, spoken };
}

test('a public page never asks for a recording, not even for blocks that have none', async () => {
  const audio = '<meta name="tts-reader-audio" content="/audio/" data-page="posts/x"';
  for (const tag of ['', `${audio}>`, `${audio} data-live="https://workstation.test/api/tts">`]) {
    const { requests, spoken } = await listen(tag);
    assert.deepEqual(spoken, [PT, EN]);
    assert.deepEqual(requests, tag ? ['GET https://publico.test/audio/posts/x.json'] : []);
  }
  // The same harness does see a request when a page has a server of its own, so the zeros above mean something.
  assert.ok((await listen(`${audio} data-live="/api/tts">`)).requests.includes('POST https://publico.test/api/tts'));
});

test('changing the speed reaches the browser voice after a recorded paragraph', async () => {
  const { blocks } = await extract(page(`<p>${PT}</p>`));
  const dom = new JSDOM(page(`<p>${PT}</p><p>${EN}</p>`), { url: 'https://x.test/', runScripts: 'outside-only' });
  const { window } = dom, rates = [];
  const later = f => setTimeout(f, 1);
  window.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { if (u.text) { rates.push(u.rate); later(() => u.onstart?.()); } } };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.Audio = class { play() { if (/\.mp3$/.test(this.src)) later(() => { this.onplaying?.(); later(() => this.onended?.()); }); return Promise.resolve(); } pause() {} };
  window.Element.prototype.scrollIntoView = () => {};
  window.fetch = async () => ({ ok: true, json: async () => ({ version: 1, label: '', clips: { [blocks[0].key]: { src: 'a.mp3', d: 1, t: [[0, 0]] } } }) });
  window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  await new Promise(r => setTimeout(r, 50));
  const until = async n => { for (let i = 0; i < 100 && rates.length < n; i++) await new Promise(r => setTimeout(r, 20)); };
  window.document.getElementById('tts-play').click();
  await until(1);
  const speed = window.document.getElementById('tts-rate');
  speed.value = '2';
  speed.dispatchEvent(new window.Event('change'));
  await until(2);
  window.close();
  assert.deepEqual(rates, [1, 2]);
});

test('a block heard in other words lights up whole, even with a voice that reports words', async () => {
  const dom = new JSDOM(page('<p data-tts="Escrito para ouvir.">Na tela</p>', 'pt'), { url: 'https://x.test/', runScripts: 'outside-only' });
  const { window } = dom;
  const done = new Promise(resolve => {
    window.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { setTimeout(() => { u.onstart?.(); u.onboundary?.({ name: 'word', charIndex: 8 }); resolve(u.text); }, 1); } };
  });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.Element.prototype.scrollIntoView = () => {};
  window.fetch = async () => ({ ok: false });
  window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  await new Promise(r => setTimeout(r, 50));
  window.document.getElementById('tts-play').click();
  assert.equal(await done, 'Escrito para ouvir.');
  assert.ok(window.document.querySelector('p').classList.contains('tts-block-active'));
  window.close();
});

const heard = async body => [...(await extract(page(body))).blocks].map(b => b.text);   // an array of this realm, not jsdom's

test('listening version: references are not heard, and everything the text says is', async () => {
  const cases = {
    'O problema de pesquisa [pp. 797–798]': 'O problema de pesquisa',
    'Introdução (pp. 797–799)': 'Introdução',
    'Síntese [Cap.2 §3–§5]': 'Síntese',
    'O efeito é local (Muller e Kogan, 2010; Lafleur e Stanek 2017, p. 110).': 'O efeito é local.',
    'Isso muda (ver Häusermann et al., 2022; van der Berg & Silva 1998: 97) o debate.': 'Isso muda o debate.',
    'Dados em https://osf.io/kdrp7/, abertos.': 'Dados em, abertos.',
    'Evans (1995) discorda (o Ideb cresceu em 2015).': 'Evans (1995) discorda (o Ideb cresceu em 2015).',
    'Arrozeiros (São Paulo, 1851–1892) e a crise (após 1989) [sic]': 'Arrozeiros (São Paulo, 1851–1892) e a crise (após 1989) [sic]',
    'O intervalo [-3,10; -1,06] e a escola (escola especializada)': 'O intervalo [-3,10; -1,06] e a escola (escola especializada)',
  };
  assert.deepEqual(await heard(Object.keys(cases).map(t => `<p>${t}</p>`).join('')), Object.values(cases));
  assert.deepEqual(await heard('<p class="subtitle">Toral, G. (2024). How patronage delivers. <em>AJPS</em>, 68(2). https://doi.org/10.1/x</p><p>A lei (<em>Silva</em>, 2020) vale.</p>'),
    ['Toral, G. (2024)', 'A lei vale.']);
});

test('listening version: technical data and what the author marked are not heard', async () => {
  assert.deepEqual(await heard(`
    <div class="quarto-title-meta"><p>December 21, 2026</p></div>
    <h2><span class="header-section-number">1.2</span> Entrada BibTeX</h2>
    <div class="callout"><p>Entrada BibTeX → X</p><div class="sourceCode"><pre class="sourceCode bibtex"><code>@article{X}</code></pre></div></div>
    <h2><span class="header-section-number">2</span> Teoria</h2>
    <div class="tts-skip"><p>Fora.</p></div>
    <section data-tts="Título falado"><h2>Título na tela</h2><p>Dentro.</p></section>
    <div data-tts="Escrito para ouvir."><table><tr><td>1</td></tr></table><p>x</p></div>
    <p>Queda de <span data-tts="sete pontos percentuais">7 <em>p.p.</em></span> no ano.</p>`),
  ['Teoria', 'Título falado', 'Dentro.', 'Escrito para ouvir.', 'Queda de sete pontos percentuais no ano.']);
});

test('listening version: a table is heard row by row, with the column names where they help', async () => {
  const row = (tag, ...cells) => `<tr>${cells.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  const table = (head, ...rows) => `<table><thead>${row('th', ...head)}</thead><tbody>${rows.map(r => row('td', ...r)).join('')}</tbody></table>`;
  const long = 'Uma frase bem mais longa do que o nome da coluna.';
  assert.deepEqual(await heard(table(['Dimensão', 'Função', 'Conteúdo'], ['Métodos', 'Prova', long], ['Dados', 'Base', `<p>${long}</p><p>Outra</p>`], ['Vazia', '', '−0,28'])), [
    `Métodos. Função: Prova. Conteúdo: ${long}`,
    `Dados. Base. Conteúdo: ${long} Outra.`,
    'Vazia. Conteúdo: −0,28.',
  ]);
  // Merged cells: no guessing which column is which.
  assert.deepEqual(await heard('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td colspan="2">Junta</td></tr></tbody></table>'), ['A', 'B', 'Junta']);
});

test('listening version: every highlighted word still sits at its place in the spoken text', async () => {
  const dom = new JSDOM(page(`<p>O efeito (Silva, 2020) é <em>local</em> [p. 3].</p><table><thead><tr><th>Dimensão</th><th>Conteúdo</th></tr></thead><tbody><tr><td>Métodos</td><td>Duas <b>pesquisas</b> (Ma, 2010) e 121 entrevistas</td></tr></tbody></table>`), { url: 'http://localhost/', runScripts: 'outside-only' });
  const { window } = dom;
  window.speechSynthesis = { getVoices: () => [], cancel() {} };
  const before = window.document.querySelector('main').textContent;
  const texts = await new Promise(resolve => {
    window.ttsReaderExtract = resolve;
    window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  });
  assert.equal(window.document.querySelector('main').textContent, before);   // nothing changes on screen
  const blocks = [...window.document.querySelectorAll('.tts-readable')];
  assert.deepEqual([...texts], ['O efeito é local.', 'Métodos. Conteúdo: Duas pesquisas e 121 entrevistas.']);
  blocks.forEach((el, i) => {
    const words = [...el.querySelectorAll('.tts-word')];
    assert.ok(words.length > 3);
    for (const w of words) assert.equal(texts[i].substr(Number(w.dataset.offset), w.textContent.length), w.textContent);
  });
  // Turned off in the menu, the page is read as it is on screen.
  const box = window.document.getElementById('tts-opt-listening');
  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  assert.equal(window.document.querySelectorAll('.tts-readable').length, 5);
  assert.equal(window.document.querySelectorAll('tr.tts-readable').length, 0);
  window.close();
});

test('on demand: made once per text and voice, in the language asked for', async () => {
  const bucket = fakeBucket();
  const calls = [];
  const provider = google('k', async (u, o) => { calls.push(JSON.parse(o.body).voice.name); return Response.json({ audioContent: mp3.toString('base64') }); });
  const a = await (await makeAudio(post({ text: PT, lang: 'pt' }), { user: OWNER, bucket, provider })).json();
  const again = await (await makeAudio(post({ text: ` ${PT} `, lang: 'pt' }), { user: OWNER, bucket, provider })).json();
  await makeAudio(post({ text: EN, lang: 'en' }), { user: OWNER, bucket, provider });
  assert.deepEqual(again, a);
  assert.deepEqual(calls, ['pt-BR-Chirp3-HD-Kore', 'en-US-Chirp3-HD-Kore']);
  assert.ok(bucket.m.has(a.src) && Math.abs(a.d - 2.4) < 1e-6);
});

test('on demand: ceiling, bad input and provider failure never leave a broken clip', async () => {
  const bucket = fakeBucket();
  const never = { ext: 'mp3', synth: () => assert.fail('enviou') };
  assert.equal((await makeAudio(post({ text: PT, lang: 'pt' }), { user: OWNER, bucket, provider: never, limit: 10 })).status, 429);
  assert.equal((await makeAudio(post('{'), { user: OWNER, bucket, provider: never })).status, 400);
  assert.equal((await makeAudio(post({ text: 'Bonjour', lang: 'fr' }), { user: OWNER, bucket, provider: never })).status, 422);
  assert.equal((await makeAudio(post({ text: 'x'.repeat(20001) }), { user: OWNER, bucket, provider: never })).status, 400);
  assert.equal(bucket.m.size, 0);
  const broken = google('k', async () => Response.json({ error: { message: 'segredo interno' } }, { status: 403 }));
  const r = await makeAudio(post({ text: PT, lang: 'pt' }), { user: OWNER, bucket, provider: broken });
  assert.equal(r.status, 502);
  assert.ok(!(await r.text()).includes('segredo'));
  assert.deepEqual([...bucket.m.keys()].map(k => k.split('/')[0]), ['usage']);
});

test('on demand: another provider uses its own voice, count and folder, and Google\'s menu does not apply', async () => {
  const bucket = fakeBucket();
  const provider = azure('k', 'eastus', { fetchImpl: async () => new Response(mp3) });
  const ask = extra => makeAudio(post({ text: PT, lang: 'pt', ...extra }), { user: OWNER, bucket, provider });
  assert.ok((await (await ask()).json()).src.startsWith('live/pt-BR-FranciscaNeural/'));
  assert.equal((await ask({ voice: 'Kore' })).status, 422);
  assert.equal(JSON.parse(bucket.m.get([...bucket.m.keys()].find(k => k.startsWith('usage/'))))['azure-neural'], PT.length);
});

test('on demand: simultaneous requests all count', async () => {
  const bucket = fakeBucket();
  const provider = google('k', async () => Response.json({ audioContent: mp3.toString('base64') }));
  const texts = ['um', 'dois', 'três'];
  await Promise.all(texts.map(text => makeAudio(post({ text, lang: 'pt' }), { user: OWNER, bucket, provider })));
  const key = [...bucket.m.keys()].find(k => k.startsWith('usage/'));
  assert.equal(JSON.parse(bucket.m.get(key))['chirp3-hd'], texts.join('').length);
});

test('on demand: the same paragraph asked for twice at once is paid for once', async () => {
  const bucket = fakeBucket();
  let calls = 0;
  const provider = google('k', async () => { calls++; await new Promise(r => setTimeout(r, 50)); return Response.json({ audioContent: mp3.toString('base64') }); });
  const ask = () => makeAudio(post({ text: PT, lang: 'pt' }), { user: OWNER, bucket, provider });
  const answers = await Promise.all((await Promise.all([ask(), ask(), ask()])).map(r => r.json()));
  assert.equal(calls, 1);
  assert.deepEqual(answers[1], answers[0]);
  assert.deepEqual(answers[2], answers[0]);
  assert.equal(JSON.parse(bucket.m.get([...bucket.m.keys()].find(k => k.startsWith('usage/'))))['chirp3-hd'], PT.length);
  assert.ok(![...bucket.m.keys()].some(k => k.endsWith('.lock')));
});

test('on demand: the reader chooses among known voices only', async () => {
  const bucket = fakeBucket(), used = [];
  const provider = google('k', async (u, o) => { used.push(JSON.parse(o.body).voice.name); return Response.json({ audioContent: mp3.toString('base64') }); });
  const ask = voice => makeAudio(post({ text: PT, lang: 'pt', voice }), { user: OWNER, bucket, provider });
  assert.equal((await ask('Charon')).status, 200);
  assert.equal((await ask('Aoede')).status, 200);
  for (const bad of ['Studio-A', '', null, 'kore']) assert.equal((await ask(bad)).status, 422);
  assert.deepEqual(used, ['pt-BR-Chirp3-HD-Charon', 'pt-BR-Chirp3-HD-Aoede']);
});

test('recordings are not served to other sites, even with the owner logged in', async () => {
  const bucket = { head: async () => ({ size: 1 }), get: async () => ({ body: 'x' }) };
  const ask = headers => serveAudio(new Request('https://x.test/audio/a.mp3', { headers }), { user: OWNER, bucket }).then(r => r.status);
  assert.deepEqual(await Promise.all([{ 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { Origin: 'https://outro.test' }].map(ask)), [403, 403, 403]);
  assert.deepEqual(await Promise.all([{}, { 'Sec-Fetch-Site': 'same-origin' }, { 'Sec-Fetch-Site': 'none' }, { Origin: 'https://x.test' }].map(ask)), [200, 200, 200, 200]);
});

test('the menu lists the voices the server offers, and each has its own clips', async () => {
  const dom = new JSDOM(page(`<p>${PT}</p>`).replace('data-page="posts/x"', 'data-live="/api/tts" data-voices="Kore (feminina), Charon (masculina)"'), { url: 'https://x.test/', runScripts: 'outside-only' });
  const { window } = dom, asked = [];
  window.speechSynthesis = { getVoices: () => [], cancel() {}, speak() {} };
  window.SpeechSynthesisUtterance = class {};
  window.Audio = class { play() { if (/\.mp3$/.test(this.src)) setTimeout(() => this.onplaying?.(), 1); return Promise.resolve(); } pause() {} };
  window.Element.prototype.scrollIntoView = () => {};
  window.fetch = async (u, o) => { asked.push(JSON.parse(o.body).voice); return { ok: true, json: async () => ({ src: 'a.mp3', d: 9, t: [[0, 0]] }) }; };
  window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  await new Promise(r => setTimeout(r, 50));
  const menu = window.document.getElementById('tts-voice');
  assert.deepEqual([...menu.options].map(o => o.textContent), ['★ Google Kore (feminina)', '★ Google Charon (masculina)']);
  const until = async n => { for (let i = 0; i < 100 && asked.length < n; i++) await new Promise(r => setTimeout(r, 20)); };
  window.document.getElementById('tts-play').click();
  await until(1);
  await new Promise(r => setTimeout(r, 50));
  menu.value = 'recorded:Charon';
  menu.dispatchEvent(new window.Event('change'));   // while playing: goes on in the other voice
  await until(2);
  assert.deepEqual(asked, ['Kore', 'Charon']);
  assert.equal(window.localStorage.getItem('tts-reader-recorded'), 'recorded:Charon');
  window.close();
});

// A page with N paragraphs on a phone, the server and the <audio> under the test's control.
async function phone(n) {
  const paragraphs = Array.from({ length: n }, (_, i) => `<p>Este é o parágrafo de número ${i} do texto que se ouve.</p>`).join('');
  const { window } = new JSDOM(page(paragraphs).replace('data-page="posts/x"', 'data-live="/api/tts" data-voices="Kore (feminina)"'), { url: 'https://x.test/', runScripts: 'outside-only' });
  const it = { window, made: 0, spoken: [], played: [], keys: {}, online: true, hidden: false, status: 200 };
  Object.defineProperty(window.document, 'hidden', { get: () => it.hidden });
  window.matchMedia = q => ({ matches: q === '(pointer: coarse)' });
  window.MediaMetadata = class { constructor(m) { Object.assign(this, m); } };
  Object.defineProperty(window.navigator, 'mediaSession', { value: it.media = { setActionHandler: (k, f) => { it.keys[k] = f; } } });
  window.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { if (u.text) it.spoken.push(u.text); } };
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  window.Element.prototype.scrollIntoView = () => {};
  window.URL.createObjectURL = b => `blob:${b.of}`;
  window.URL.revokeObjectURL = () => {};
  window.Audio = class {
    constructor() { it.audio = this; }
    play() {
      if (this.src.startsWith('data:')) return Promise.resolve();
      if (!it.online && !this.src.startsWith('blob:')) return Promise.reject(new Error('offline'));
      it.played.push(this.src);
      setTimeout(() => this.onplaying?.(), 0);
      return Promise.resolve();
    }
    pause() {}
  };
  window.fetch = async (u, o) => {
    if (!it.online) throw new Error('offline');
    if (o?.method !== 'POST') return { ok: true, blob: async () => ({ of: String(u).split('/').pop() }) };
    it.made++;
    return { ok: it.status === 200, json: async () => ({ src: `${JSON.parse(o.body).text.match(/\d+/)[0]}.mp3`, d: 10, t: [[0, 0]] }) };
  };
  window.eval(readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8'));
  it.until = async (ok, ms = 3000) => { for (const t = Date.now(); !ok() && Date.now() - t < ms;) await new Promise(r => setTimeout(r, 10)); return ok(); };
  it.label = () => window.document.querySelector('#tts-play .tts-label').textContent;
  window.document.getElementById('tts-play').click();
  assert.ok(await it.until(() => it.played.length === 1));
  return it;
}

test('locked phone: goes on through the prepared blocks without network, and prepares no more than two minutes', async () => {
  const it = await phone(30);
  assert.ok(await it.until(() => it.made === 13));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(it.made, 13);            // the first one and 12 of 10 s
  it.online = false; it.hidden = true;
  for (let i = 2; i <= 10; i++) { it.audio.onended(); assert.equal(it.played.length, i); await new Promise(r => setTimeout(r, 5)); }
  assert.ok(it.played.slice(1).every((s, i) => s === `blob:${i + 1}.mp3`), it.played.join());
  assert.deepEqual(it.spoken, []);
  it.window.close();
});

test('locked phone: controls on the lock screen', async () => {
  const it = await phone(5);
  assert.ok(await it.until(() => it.keys.stop));   // set when the sound starts
  assert.equal(it.media.playbackState, 'playing');
  it.keys.pause(); assert.equal(it.label(), 'Continuar'); assert.equal(it.media.playbackState, 'paused');
  it.keys.pause(); assert.equal(it.label(), 'Continuar');
  it.keys.play(); assert.equal(it.label(), 'Pausar');
  assert.ok(await it.until(() => it.played.length === 2));
  it.keys.nexttrack(); assert.ok(await it.until(() => /1\.mp3$/.test(it.played.at(-1))));
  it.keys.previoustrack(); assert.ok(await it.until(() => /0\.mp3$/.test(it.played.at(-1))));
  it.keys.stop(); assert.equal(it.label(), 'Ouvir'); assert.equal(it.media.playbackState, 'none');
  it.window.document.getElementById('tts-close').click();
  const before = it.played.length;
  it.keys.play(); it.keys.nexttrack(); it.keys.previoustrack();
  await new Promise(r => setTimeout(r, 200));
  assert.equal(it.played.length, before);
  assert.equal(it.label(), 'Ouvir');
  it.window.close();
});

test('locked phone: a failure insists, then pauses where it stopped; in sight, the browser voice reads', async () => {
  const it = await phone(3);
  await it.until(() => it.made === 3);
  it.online = false; it.hidden = true;
  const real = it.window.setTimeout; it.window.setTimeout = (f, ms) => real(f, ms === 2000 ? 20 : ms);
  it.audio.onerror();
  assert.ok(await it.until(() => it.label() === 'Continuar'));
  assert.deepEqual(it.spoken, []);
  it.window.document.getElementById('tts-play').click();
  it.hidden = false;
  assert.ok(await it.until(() => it.spoken.length === 1));
  assert.match(it.spoken[0], /número 0/);
  it.window.close();
});

test('a page declared in a language the detector does not know is taken at its word', async () => {
  const fr = '<p>Il est venu en ville avec son frère et son père, et en hiver il est resté en France avec un ami.</p>'.repeat(3);
  assert.equal((await extract(page(fr, 'fr'))).lang, 'fr');
});

test('one refused block does not hide the others', async t => {
  const s = sandbox(t);
  const provider = google('k', async (u, o) => (/politics/.test(o.body) ? Response.json({}, { status: 400 }) : Response.json({ audioContent: mp3.toString('base64') })));
  await assert.rejects(generate({ files: [s.html('a.html', `<p>${EN}</p><p>${PT}</p>`)], out: s.out, provider, send: true, ...quiet }), /1 blocks were not recorded/);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8')).clips).length, 1);
});

test('a recording whose file is gone is made again, and the page named like the record is refused', async t => {
  const s = sandbox(t);
  let calls = 0;
  const provider = google('k', async () => { calls++; return Response.json({ audioContent: mp3.toString('base64') }); });
  const files = [s.html('a.html', `<p>${PT}</p><p>${EN}</p>`)];
  await generate({ files, out: s.out, provider, send: true, ...quiet });
  const { clips } = JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8'));
  rmSync(join(s.out, Object.values(clips)[0].src));
  const said = [];
  await generate({ files, out: s.out, provider, send: true, log: m => said.push(m) });
  assert.equal(calls, 3);
  assert.match(said[0], /1 recordings are missing/);
  assert.ok(existsSync(join(s.out, Object.values(clips)[0].src)));
  const state = join(s.dir, 'state.html');
  writeFileSync(state, page(`<p>${PT}</p>`).replace('posts/x', 'state'));
  await assert.rejects(generate({ files: [state], out: s.out, provider, send: true, ...quiet }), /state\.json/);
});

test('the name shown is of the voice that reads most of the page', async t => {
  const s = sandbox(t);
  const provider = google('k', async () => Response.json({ audioContent: mp3.toString('base64') }));
  await generate({ files: [s.html('a.html', `<p>${EN}</p>`)], out: s.out, provider, voices: { pt: 'pt-BR-Chirp3-HD-Kore', en: 'en-US-Neural2-F' }, send: true, ...quiet });
  assert.equal(JSON.parse(readFileSync(join(s.out, 'posts/x.json'), 'utf8')).label, 'Google Neural2-F');
});

test('a word longer than a request is cut too, between whole characters', () => {
  for (const [p, size] of [[azure('k', 'eastus'), 3000], [kokoro(), 600]]) {
    const text = `Antes ${'𝒙'.repeat(4000)} depois.`, parts = p.split(text);
    assert.ok(parts.join('') === text && parts.every(x => x.length <= size && x.isWellFormed()));
  }
  assert.ok(split('a'.repeat(6000), 'pt-BR-Chirp3-HD-Kore').every(p => p.length <= 4800));
});

test('pieces of a long paragraph are joined without the header that carries the length of one piece', async () => {
  const header = Buffer.from(frame); header.write('Info', 13, 'latin1');
  const whole = Buffer.concat([Buffer.from('ID3\x04\0\0\0\0\0\x05hello', 'latin1'), header, mp3]);
  assert.ok(Math.abs(mp3Seconds(whole) - 2.4) < 1e-6);
  const provider = { split: () => ['um ', 'dois'], billable: x => x.length, synth: async () => ({ audio: whole, seconds: mp3Seconds(whole), words: null }) };
  const { audio, entry } = await record(provider, 'um dois', 'v');
  assert.ok(audio.equals(Buffer.concat([mp3, mp3])));
  assert.deepEqual(entry, { d: 4.8, t: [[0, 0], [3, 2.4]] });
});

test('maths drawn by KaTeX is not sent to be recorded; maths that stays as text is', async () => {
  const body = '<p>Vale <span class="math inline">x^2</span> aqui.</p>';
  const text = async html => [...(await extract(html)).blocks][0].text;
  assert.equal(await text(page(body).replace('</head>', '<script src="libs/katex.min.js"></script></head>')), 'Vale aqui.');
  assert.equal(await text(page(body)), 'Vale x^2 aqui.');
});

test('what the page hides is neither heard nor sent; navigation is not text; a table title is', async () => {
  assert.deepEqual(await heard(`
    <nav id="TOC"><ul><li><a href="#a">Sumário</a></li></ul></nav>
    <div hidden><p>Resposta reservada.</p></div>
    <div class="callout"><div class="callout-header"><div class="callout-title-container flex-fill"><span class="screen-reader-only">Note</span>Um aviso</div></div><div class="callout-collapse collapse"><p>Recolhido. <a class="footnote-back" href="#x">↩︎</a></p></div></div>
    <div class="tab-pane"><p>Outra aba.</p></div>
    <table><caption>Título da tabela</caption><tbody><tr><td>1</td></tr></tbody></table>
    <p>* * *</p>`).then(texts => texts.filter(t => /\p{L}/u.test(t))),
  ['Um aviso', 'Recolhido.', 'Outra aba.', 'Título da tabela']);
});

test('listening version: a bracket or a line that says something is read', async () => {
  const says = ['A regra [o §3 foi revogado] mudou.', 'Veja [Tabela p. 3 mostra o caso].', 'O BibTeX não representa bem esses dados.'];
  const { blocks } = await extract(page(says.map(t => `<p>${t}</p>`).join('') + '<pre class="bibtex"><code>@a{b}</code></pre><p>Texto [Breen, p. 23] e [cap. 2, p. 4].</p><p>Baixe os dados (https://example.org/a.csv) ou veja https://example.org.</p>'));
  assert.deepEqual([...blocks].map(b => b.text), [...says, 'Texto e.', 'Baixe os dados ou veja.']);
});

test('on demand: a recording that takes long keeps its lock, and never frees the one of another', async () => {
  const bucket = fakeBucket(), seen = [];
  const lockOf = () => [...bucket.m].find(([k]) => k.endsWith('.lock'));
  const provider = { ext: 'mp3', voices: { pt: 'v' }, split: () => ['a', 'b'], billable: () => 1, tierOf: () => ({ name: 't', free: 1000 }),
    async synth(piece) {
      const [key, value] = lockOf();
      if (piece === 'a') bucket.m.set(key, value.replace(/^\d+/, '1'));   // as if it had begun long ago
      else { seen.push(parseInt(value, 10)); bucket.m.set(key, `${Date.now()} another`); }
      return { audio: mp3, seconds: 2.4, words: null };
    } };
  assert.equal((await makeAudio(post({ text: PT, lang: 'pt' }), { user: OWNER, bucket, provider })).status, 200);
  assert.ok(seen[0] > 1);
  assert.match(lockOf()[1], /another$/);
});
