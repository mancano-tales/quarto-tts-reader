// What the player would speak on a rendered page, block by block.
// It runs the player itself (tts-reader.js) in jsdom instead of imitating it: the recordings are matched to the
// page by a hash of the spoken text, so a second implementation would silently orphan them.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const PLAYER = readFileSync(new URL('../../_extensions/tts-reader/tts-reader.js', import.meta.url), 'utf8');

export async function extract(html) {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  const meta = document.querySelector('meta[name="tts-reader-audio"]');
  const page = meta && meta.getAttribute('data-page');
  // MathJax and KaTeX replace this source in the browser, where the player then skips the result. Only MathJax's source
  // has delimiters. Other ways of showing maths leave text that is read, here as there.
  const katex = document.querySelector('script[src*="katex" i], link[href*="katex" i]');
  for (const el of document.querySelectorAll('.math')) if (katex || /^\s*\\[([]/.test(el.textContent)) el.textContent = '';

  window.speechSynthesis = { getVoices: () => [], cancel() {} };
  const result = new Promise(resolve => {
    window.ttsReaderExtract = (texts, api) => resolve({
      page,
      lang: api.lang,
      blocks: texts.map(t => ({ text: t.trim(), key: api.key(t), lang: api.guessLang(t) || api.lang })),
    });
  });
  window.eval(PLAYER);
  const out = await result;
  window.close();
  return out;
}
