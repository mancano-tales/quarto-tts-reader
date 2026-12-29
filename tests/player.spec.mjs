// What the player does in a real browser, with a pretend voice: no agent or CI machine can hear, so this checks what
// is sent to the voice, what is highlighted and what the controls do. How it sounds still needs a person.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const ext = (file) => fileURLToPath(new URL(`../_extensions/tts-reader/${file}`, import.meta.url));

const ENGLISH = `<h1>The title</h1>
<p id="first">The reader says the words of this text, and the page is not changed by it.</p>
<p id="second">This is the <em>second</em> block of the page, with a <a href="#there">link</a> in it.</p>
<p id="third">And the third is the last of the blocks that are in this page for the test.</p>`;
const PORTUGUESE = `<h1>O título</h1>
<p id="first">O leitor diz as palavras do texto em voz alta, e a página não é alterada por uma leitura.</p>
<p id="second">Este é um dos blocos da página, com os textos em português e uma das vozes do navegador.</p>`;

// A voice that reports each word every 20 ms and remembers what it was asked to say. With window.voiceDown it fails;
// with window.voiceLost the request disappears, as Chromium sometimes does; window.voiceDelay is how long it takes to begin;
// with window.holdAt it stays on that word, so that a slow machine sees the same as a fast one.
function pretendVoice() {
  const voices = [{ name: 'Test English', lang: 'en-US', localService: true, default: true, voiceURI: 'en' },
    { name: 'Teste Português', lang: 'pt-BR', localService: true, default: false, voiceURI: 'pt' },
    { name: 'Far Away', lang: 'fr-FR', localService: false, default: false, voiceURI: 'fr' }];
  window.said = [];
  let timer = null;
  const synth = {
    speaking: false, paused: false, pending: false, onvoiceschanged: null,
    getVoices: () => voices,
    pause() {}, resume() {},
    cancel() { clearInterval(timer); synth.speaking = false; },
    speak(u) {
      if (!u.text) return;
      window.said.push({ text: u.text, voice: u.voice && u.voice.name, rate: u.rate });
      if (window.voiceDown) { setTimeout(() => u.onerror && u.onerror({ error: 'network' }), 5); return; }
      if (window.voiceLost) return;
      synth.speaking = true;
      const begins = Date.now() + (window.voiceDelay || 0);
      const words = [...u.text.matchAll(/\S+/g)];
      let i = -1;
      timer = setInterval(() => {
        if (Date.now() < begins) return;
        if (i === -1) { i = 0; if (u.onstart) u.onstart({}); return; }
        if (window.waitForWords) return;
        if (window.holdAt && i > 0 && words[i - 1][0] === window.holdAt) return;
        if (i < words.length) {
          const w = words[i++];
          if (u.onboundary) u.onboundary({ name: 'word', charIndex: w.index, charLength: w[0].length });
          return;
        }
        clearInterval(timer); synth.speaking = false;
        if (u.onend) u.onend({});
      }, 20);
    },
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
}

async function open(page, body, lang = 'en') {
  await page.addInitScript(pretendVoice);
  await page.route('https://reader.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/tts-reader.js' || pathname === '/tts-reader.css') return route.fulfill({ path: ext(pathname.slice(1)) });
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/tts-reader.css">
      <script src="/tts-reader.js" defer></script></head><body><main>${body}</main></body></html>` });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://reader.test/');
  await expect(page.locator('#tts-reader-bar, #tts-reopen').filter({ visible: true })).toBeVisible();
  return errors;
}
const said = (page) => page.evaluate(() => window.said);
const hold = (page, word) => page.evaluate((w) => { window.holdAt = w; }, word);

test('reads block after block and leaves the page as it was', async ({ page }) => {
  const errors = await open(page, ENGLISH);
  await hold(page, 'words');
  await page.locator('#tts-play').click();
  await expect(page.locator('.tts-word-active')).toHaveText('words');
  await hold(page, null);
  await expect.poll(async () => (await said(page)).length, { timeout: 15000 }).toBeGreaterThanOrEqual(4);
  expect((await said(page)).map((s) => s.text).slice(0, 3)).toEqual(['The title',
    'The reader says the words of this text, and the page is not changed by it.',
    'This is the second block of the page, with a link in it.']);
  await expect(page.locator('#second em')).toHaveText('second');
  await expect(page.locator('#second a')).toHaveAttribute('href', '#there');
  expect(errors).toEqual([]);
});

test('starts at the word that was clicked, and a link still works as a link', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('#third').hover();
  await page.locator('#third .tts-word', { hasText: 'last' }).click();
  await expect.poll(async () => (await said(page))[0]?.text).toMatch(/^last of the blocks/);
  await page.locator('#tts-stop').click();
  const before = (await said(page)).length;
  await page.locator('#second a').click();
  await expect(page).toHaveURL(/#there$/);
  expect((await said(page)).length).toBe(before);
});

test('pauses and goes on near the same word', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('#first').hover();
  await hold(page, 'words');
  await page.locator('#first .tts-word').first().click();
  await expect(page.locator('#first .tts-word-active')).toHaveText('words');
  await page.locator('#tts-play').click();
  await expect(page.locator('#tts-play')).toHaveText(/Resume/);
  await hold(page, null);
  const before = (await said(page)).length;
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page)).length).toBe(before + 1);
  const { text } = (await said(page)).at(-1);
  expect(text.length).toBeLessThan(60);
  expect('The reader says the words of this text, and the page is not changed by it.').toContain(text);
});

test('the interface follows the language of the text, even when the page declares another', async ({ page }) => {
  await open(page, PORTUGUESE, 'en');
  await expect(page.locator('#tts-play')).toHaveText(/Ouvir/);
  await expect(page.locator('#tts-voice option:checked')).toHaveText(/Português/);
  await page.locator('.tts-opts > button').click();
  await expect(page.getByLabel('Idioma')).toBeVisible();
  await page.locator('summary', { hasText: 'Leitura' }).click();
  await expect(page.getByLabel('Notas de rodapé')).toBeVisible();
});

test('in English no Portuguese is left in the interface', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('.tts-opts > button').click();
  await expect(page.locator('.tts-opts-panel')).toContainText('Footnotes');
  const words = await page.locator('#tts-reader-bar').evaluate((bar) => bar.textContent + [...bar.querySelectorAll('[title],[aria-label]')]
    .map((el) => el.title + el.getAttribute('aria-label')).join(' '));
  expect(words.replace('Teste Português (pt-BR)', '')).not.toMatch(/[ãõçáéíóú]/i);
});

test('settings keep keyboard focus and separate content from interaction', async ({ page }) => {
  await open(page, ENGLISH);
  const button = page.getByRole('button', { name: 'Reading options' });
  await expect(page.locator('#tts-lang')).toBeHidden();
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('Language')).toBeVisible();
  await page.locator('summary', { hasText: 'Reading' }).press('Space');
  await expect(page.locator('#tts-voice')).toBeHidden();
  await page.locator('#tts-opt-listening').uncheck();
  await page.locator('summary', { hasText: 'Interaction' }).click();
  await page.locator('#tts-opt-click').uncheck();
  await page.locator('#tts-opt-click').press('Escape');
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  await page.locator('#tts-close').click();
  await page.locator('#tts-reopen').click();
  await expect(page.locator('.tts-opts-panel')).toBeHidden();
});

test('paragraph cue follows the probe and gives way to a late word or Stop', async ({ page }) => {
  await open(page, ENGLISH);
  await page.evaluate(() => { window.waitForWords = true; });
  await hold(page, 'The');
  await page.locator('#tts-play').click();
  await expect(page.locator('h1')).toHaveClass(/tts-block-active/);
  const button = page.locator('#tts-options');
  await expect(button).toHaveAccessibleName(/Paragraph highlighting/);
  await expect(page.locator('#tts-notice')).toBeHidden();
  await button.click();
  await expect(page.locator('#tts-paragraph-help')).toHaveText(/installed on this device/);
  await expect(page.locator('#tts-voice')).toBeVisible();
  await page.evaluate(() => { window.waitForWords = false; });
  await expect(page.locator('.tts-word-active')).toHaveText('The');
  await expect(page.locator('#tts-paragraph-help')).toBeHidden();
  await expect(button).toHaveAccessibleName('Reading options');
  await page.evaluate(() => { window.waitForWords = true; });
  await page.locator('#tts-stop').click();
  await page.locator('#tts-play').click();
  await expect(button).toHaveAccessibleName(/Paragraph highlighting/);
  await page.locator('#tts-stop').click();
  await expect(button).toHaveAccessibleName('Reading options');
});

test('closing silences it, disarms it, is remembered, and can be undone', async ({ page }) => {
  await open(page, ENGLISH);
  await hold(page, 'words');
  await page.locator('#tts-play').click();
  await expect(page.locator('.tts-word-active')).toHaveText('words');
  await page.locator('#tts-close').click();
  await expect(page.locator('#tts-reader-bar')).toBeHidden();
  await expect(page.locator('#tts-reopen')).toBeFocused();
  expect(await page.evaluate(() => speechSynthesis.speaking)).toBe(false);
  const before = (await said(page)).length;
  await page.locator('#third').click();
  await page.keyboard.press('Alt+KeyP');
  await page.waitForTimeout(300);
  expect((await said(page)).length).toBe(before);
  expect(await page.locator('.tts-readable[tabindex="0"]').count()).toBe(0);
  await page.reload();
  await expect(page.locator('#tts-reader-bar')).toBeHidden();
  expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe('');
  await page.locator('#tts-reopen').click();
  await expect(page.locator('#tts-reader-bar')).toBeVisible();
  await expect(page.locator('#tts-play')).toBeFocused();
  expect(await page.locator('.tts-readable[tabindex="0"]').count()).toBe(1);
});

test('one Tab stop for the text; arrows move it and Enter reads from it', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('.tts-readable[tabindex="0"]').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#second')).toBeFocused();
  expect(await page.locator('.tts-readable[tabindex="0"]').count()).toBe(1);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await said(page))[0]?.text).toMatch(/^This is the second/);
});

test('the bar fits a narrow screen and hides no text', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, ENGLISH);
  const outside = () => page.evaluate(() => [...document.querySelectorAll('#tts-reader-bar button, #tts-reader-bar select, #tts-reader-bar .tts-opts-panel')]
    .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > 360 || r.top < 0); }).map((el) => el.id || el.className || el.title));
  expect(await outside()).toEqual([]);
  await page.locator('.tts-opts > button').click();
  expect(await outside()).toEqual([]);
  const { wide, bar, padding } = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth, bar: document.getElementById('tts-reader-bar').offsetHeight,
    padding: parseFloat(document.body.style.paddingBottom) }));
  expect(wide).toBeLessThanOrEqual(360);
  expect(padding).toBeGreaterThanOrEqual(bar);
  expect(bar).toBeLessThan(80);
});

test('a phone keeps the counter and speed in one row during playback', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, PORTUGUESE);
  await hold(page, 'título');
  await page.locator('#tts-play').click();
  await expect(page.locator('.tts-word-active')).toHaveText('título');
  await expect(page.locator('#tts-status')).toHaveText('1/3');
  const counter = await page.locator('#tts-status').boundingBox();
  const rate = await page.locator('#tts-rate').boundingBox();
  expect(counter.y + counter.height).toBeLessThanOrEqual(rate.y + rate.height);
  expect(counter.width).toBeGreaterThan(30);
  expect((await page.locator('#tts-reader-bar').boundingBox()).height).toBeLessThan(80);
  await page.locator('#tts-rate').selectOption('1.25');
  await expect.poll(async () => (await said(page)).at(-1).rate).toBe(1.25);
});

test('Enter and the arrows on a link inside the text belong to the link', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('#second a').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#second a')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#there$/);
  expect(await said(page)).toEqual([]);
});

test('a voice that fails is tried again, then the reading stops there and says why', async ({ page }) => {
  await open(page, ENGLISH);
  await page.evaluate(() => { window.voiceDown = true; });
  await page.locator('#tts-play').click();
  await expect(page.locator('#tts-notice')).toHaveText(/did not answer/);
  await expect(page.locator('#tts-play')).toHaveText(/Resume/);
  expect((await said(page)).map((s) => s.text)).toEqual(['The title', 'The title']);
  await page.evaluate(() => { window.voiceDown = false; });
  await page.locator('#tts-play').click();
  await expect(page.locator('#tts-notice')).toBeHidden();
  await expect.poll(async () => (await said(page)).at(-1).text).toMatch(/^The reader says/);
});

test('a voice that is slow to begin is waited for, and a request that the browser lost is made again', async ({ page }) => {
  await open(page, ENGLISH);
  await hold(page, 'The');
  await page.evaluate(() => { window.voiceDelay = 2500; });   // the voices of Windows were measured at up to 3.1 s
  await page.locator('#tts-play').click();
  await expect(page.locator('.tts-word-active')).toHaveText('The');
  await expect(page.locator('#tts-notice')).toBeHidden();
  expect((await said(page)).map((s) => s.text)).toEqual(['The title']);
  await page.locator('#tts-stop').click();
  await page.evaluate(() => { window.said = []; window.voiceDelay = 0; window.voiceLost = true; });
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page)).length).toBe(1);
  await page.evaluate(() => { window.voiceLost = false; });
  await expect(page.locator('.tts-word-active')).toHaveText('The');
  expect((await said(page)).map((s) => s.text)).toEqual(['The title', 'The title']);
});

test('the state is announced as it is, and the speed set by keyboard is remembered', async ({ page }) => {
  await open(page, ENGLISH);
  await hold(page, 'words');
  await page.keyboard.press('Alt+KeyP');
  await expect(page.locator('.tts-word-active')).toHaveText('words');
  await expect(page.locator('#tts-announcer')).toHaveText('Reading');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#tts-announcer')).toHaveText('Speed 1.15×');
  await expect.poll(async () => (await said(page)).at(-1).rate).toBe(1.15);
  await page.keyboard.press('Alt+Period');
  await expect(page.locator('#tts-announcer')).toHaveText('Stopped');
  await page.reload();
  await expect(page.locator('#tts-rate')).toHaveValue('1.15');
});

test('goes on another day from the same block, and Stop goes back to the top', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('#second').hover();
  await hold(page, 'block');
  await page.locator('#second em').click();
  await expect(page.locator('#second .tts-word-active')).toHaveText('block');
  await page.reload();
  await expect(page.locator('#tts-play')).toHaveText(/Resume/);
  expect(await said(page)).toEqual([]);
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page))[0]?.text).toMatch(/^This is the second/);
  await page.locator('#tts-stop').click();
  await expect(page.locator('#tts-play')).toHaveText(/Play/);
  await page.reload();
  await expect(page.locator('#tts-play')).toHaveText(/Play/);
});

test('only the words being said light up: not those of a list inside the item, all those of a replaced stretch', async ({ page }) => {
  await open(page, `<ul><li id="outer">Outer words here.<ul><li id="inner">Inner words here.</li></ul></li></ul>
    <p id="other"><span data-tts="seven percentage points">7 <em>p.p.</em></span> is the fall.</p>`);
  await page.locator('#inner').hover();
  await page.locator('#outer').hover({ position: { x: 5, y: 5 } });
  await page.evaluate(() => {
    window.lit = { outer: 0, stray: 0, most: 0 };
    new MutationObserver(() => {
      const on = [...document.querySelectorAll('.tts-word-active, .tts-sentence-active')];
      const reading = document.getElementById('tts-status').textContent.split('/')[0];
      if (reading === '1') { window.lit.outer++; if (on.some((w) => w.closest('#inner'))) window.lit.stray++; }
      window.lit.most = Math.max(window.lit.most, document.querySelectorAll('#other .tts-word-active').length);
    }).observe(document.querySelector('main'), { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page)).map((s) => s.text), { timeout: 15000 })
    .toEqual(['Outer words here.', 'Inner words here.', 'seven percentage points is the fall.']);
  await expect(page.locator('#tts-play')).toHaveText(/Play/, { timeout: 15000 });
  const lit = await page.evaluate(() => window.lit);
  expect(lit.outer).toBeGreaterThan(0);
  expect(lit).toMatchObject({ stray: 0, most: 2 });
});

test('hidden text is not read until it is shown; a folded or tabbed one opens', async ({ page }) => {
  await open(page, `<p>First.</p><div id="answer" hidden><p>Secret.</p></div><p style="display:none">Never shown.</p>
    <details><summary>More</summary><p id="folded">Folded.</p></details><p>Last.</p>`);
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page)).map((s) => s.text)).toEqual(['First.', 'Folded.', 'Last.']);
  await expect(page.locator('#folded')).toBeVisible();
  await expect(page.locator('#tts-play')).toHaveText(/Play/);
  await page.evaluate(() => { document.getElementById('answer').hidden = false; window.said = []; });
  await page.locator('#tts-play').click();
  await expect.poll(async () => (await said(page)).map((s) => s.text)).toEqual(['First.', 'Secret.', 'Folded.', 'Last.']);
});

test('online voices say so, and can be left out', async ({ page }) => {
  await open(page, ENGLISH);
  await page.locator('.tts-opts > button').click();
  await page.locator('#tts-lang').selectOption('all');
  await expect(page.locator('#tts-voice option', { hasText: 'Far Away' })).toHaveText('Far Away (fr-FR) · online');
  await page.locator('#tts-voice').selectOption({ label: 'Far Away (fr-FR) · online' });
  await page.locator('#tts-opt-local').check();
  await expect(page.locator('#tts-voice option', { hasText: 'Far Away' })).toHaveCount(0);
  await expect(page.locator('#tts-voice option:checked')).toHaveText(/Test English/);
  await page.reload();
  await expect(page.locator('#tts-voice option', { hasText: 'Far Away' })).toHaveCount(0);
});

test('without speech in the browser: no player, unless the page has recordings', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
  });
  const html = (head) => `<!doctype html><html lang="en"><head><meta charset="utf-8">${head}<script src="/tts-reader.js" defer></script></head><body><main>${ENGLISH}</main></body></html>`;
  await page.route('https://reader.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/tts-reader.js') return route.fulfill({ path: ext('tts-reader.js') });
    if (pathname === '/audio/x.json') return route.fulfill({ json: { version: 1, label: 'Test', clips: {} } });
    return route.fulfill({ contentType: 'text/html', body: html(pathname === '/with' ? '<meta name="tts-reader-audio" content="/audio/" data-page="x">' : '') });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://reader.test/without');
  await expect(page.locator('#tts-reader-bar')).toHaveCount(0);
  await page.goto('https://reader.test/with');
  expect(errors).toEqual([]);
  await expect(page.locator('#tts-voice')).toContainText('Recorded: Test');
  await page.locator('#tts-play').click();
  await expect(page.locator('#tts-notice')).toHaveText(/no voice/);
});
