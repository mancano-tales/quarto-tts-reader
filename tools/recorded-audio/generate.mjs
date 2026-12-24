#!/usr/bin/env node
// Records the audio of rendered pages, once, for the player to use in place of the browser voice. See README.md.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { extract } from './extract.mjs';
import { DEFAULT_VOICES, billable, ceiling, google, mock, record, tierOf } from './providers.mjs';

// Written aside and renamed, so an interruption never leaves half a file.
function save(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', content);
  renameSync(file + '.tmp', file);
}

/*
 * out/state.json remembers every clip ever recorded (hashes and timings, never text) and the characters sent per
 * month, so nothing is paid for twice and the free quota is not exceeded by this tool. It cannot see other uses of the
 * same Google project.
 */
export async function generate({ files, out, voices = DEFAULT_VOICES, provider, limit, send = false, log = console.log, now = new Date() }) {
  const stateFile = join(out, 'state.json');
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { clips: {}, usage: {} };
  const usage = state.usage[now.toISOString().slice(0, 7)] ??= {};
  const planned = {};
  const jobs = new Map();
  const pages = [];

  for (const file of files) {
    const { page, blocks } = await extract(readFileSync(file, 'utf8'));
    if (!page) throw new Error(`${file}: sem <meta name="tts-reader-audio">; defina tts-reader-audio e renderize de novo`);
    if (page.split('/').includes('..')) throw new Error(`${file}: caminho de página inválido (${page})`);
    const clips = {};
    let chars = 0, fresh = 0;
    for (const { text, key, lang } of blocks) {
      const voice = voices[lang];
      if (!voice || !/[\p{L}\p{N}]/u.test(text)) continue;   // left to the browser voice
      const src = `${provider.simulated ? 'simulated/' : ''}${voice}/${key}.${provider.ext}`;
      clips[key] = src;
      chars += text.length;
      if (!state.clips[src] && !jobs.has(src)) {
        jobs.set(src, { text, voice });
        const tier = tierOf(voice).name;
        planned[tier] = (planned[tier] || 0) + billable(text, voice);
        fresh += text.length;
      }
    }
    pages.push({ page, clips });
    log(`${page}: ${blocks.length} blocos, ${chars} caracteres, ${fresh} a gravar`);
  }

  const tiers = Object.values(voices).map(tierOf);
  for (const [name, chars] of Object.entries(planned)) {
    const cap = limit ?? ceiling(tiers.find(t => t.name === name));
    const used = usage[name] || 0;
    log(`${name}: ${chars} a enviar + ${used} já usados no mês, teto ${cap}`);
    if (!provider.simulated && used + chars > cap) throw new Error(`passaria do teto mensal de ${name}; nada foi enviado`);
  }
  if (!send) { log('Simulação de custo: nada foi enviado. Repita com --send para gravar.'); return { pages, planned }; }

  const failed = [];
  for (const [src, { text, voice }] of jobs) {
    try {
      const { audio, entry } = await record(provider, text, voice, chars => {
        if (provider.simulated) return;
        const tier = tierOf(voice).name;
        usage[tier] = (usage[tier] || 0) + chars;
        save(stateFile, JSON.stringify(state));   // at once: an interrupted run has still spent it
      });
      save(join(out, src), audio);
      state.clips[src] = entry;
      save(stateFile, JSON.stringify(state));
    } catch (e) {
      // One refused block must not hide the ones already recorded. A bad key or a spent quota refuses them all.
      failed.push(src);
      log(`falhou ${src}: ${e.message}`);
      if ([401, 403, 429].includes(e.status)) break;
    }
  }

  const name = Object.values(voices)[0].replace(/^[a-z]+-[A-Z]+-/, '');
  const label = provider.simulated ? 'ÁUDIO SIMULADO (bipes)' : `Google ${name}`;
  for (const { page, clips } of pages) {
    const entries = Object.entries(clips).filter(([, src]) => state.clips[src]).map(([key, src]) => [key, { src, ...state.clips[src] }]);
    save(join(out, `${page}.json`), JSON.stringify({ version: 1, label, simulated: !!provider.simulated, clips: Object.fromEntries(entries) }));
  }
  const pending = [...jobs.keys()].filter(src => !state.clips[src]).length;
  log(`${jobs.size - pending} blocos gravados em ${out}`);
  if (failed.length) throw new Error(`${pending} blocos ficaram sem gravação (a voz do navegador os lê); rode de novo para tentar`);
  return { pages, planned };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: o, positionals: files } = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: 'string' }, pt: { type: 'string' }, en: { type: 'string' }, 'max-chars': { type: 'string' },
        send: { type: 'boolean' }, mock: { type: 'boolean' },
      },
    });
    if (!files.length || !o.out) throw new Error('uso: generate.mjs <página.html>... --out <pasta> [--pt VOZ] [--en VOZ] [--max-chars N] [--mock] [--send]');
    const limit = o['max-chars'] === undefined ? undefined : Number(o['max-chars']);
    if (limit !== undefined && !(limit >= 0)) throw new Error('--max-chars precisa ser um número');
    const key = process.env.GOOGLE_TTS_API_KEY;
    if (o.send && !o.mock && !key) throw new Error('falta GOOGLE_TTS_API_KEY no ambiente (ver README.md)');
    await generate({
      files, out: o.out, send: !!o.send, limit,
      voices: { pt: o.pt || DEFAULT_VOICES.pt, en: o.en || DEFAULT_VOICES.en },
      provider: o.mock ? mock() : google(key),
    });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
