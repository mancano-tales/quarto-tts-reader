#!/usr/bin/env node
// Records the audio of rendered pages, once, for the player to use in place of the browser voice. See README.md.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { extract } from './extract.mjs';
import { DEFAULT_VOICES, azure, billable, ceiling, google, kokoro, local, mock, record, tierOf } from './providers.mjs';

// Written aside and renamed, so an interruption never leaves half a file.
function save(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', content);
  renameSync(file + '.tmp', file);
}

/*
 * out/state.json remembers every clip ever recorded (hashes and timings, never text) and the characters sent per
 * month, so nothing is paid for twice and the free quota is not exceeded by this tool. It cannot see other uses of the
 * same account.
 */
export async function generate({ files, out, voices, provider, limit, send = false, log = console.log, now = new Date() }) {
  voices ??= provider.voices ?? DEFAULT_VOICES;
  const tierFor = provider.tierOf || tierOf, charge = provider.billable || billable;
  const stateFile = join(out, 'state.json');
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { clips: {}, usage: {} };
  const usage = state.usage[now.toISOString().slice(0, 7)] ??= {};
  const planned = {};
  const jobs = new Map();
  const pages = [];

  for (const file of files) {
    const { page, blocks } = await extract(readFileSync(file, 'utf8'));
    if (!page) throw new Error(`${file}: no <meta name="tts-reader-audio">; set tts-reader-audio and render again`);
    if (page.split('/').includes('..')) throw new Error(`${file}: invalid page path (${page})`);
    if (page === 'state') throw new Error(`${file}: a page called "state" would overwrite state.json, the record of what was already paid for; rename the page`);
    const clips = {}, spoken = {};
    let chars = 0, fresh = 0, lost = 0;
    for (const { text, key, lang } of blocks) {
      const voice = voices[lang];
      if (!voice || !/[\p{L}\p{N}]/u.test(text)) continue;   // left to the browser voice
      const src = `${provider.simulated ? 'simulated/' : ''}${provider.folder || ''}${voice}/${key}.${provider.ext}`;
      clips[key] = src;
      chars += text.length;
      spoken[voice] = (spoken[voice] || 0) + text.length;
      // The record alone is not a recording: the file may have been deleted, or left behind when the folder was copied.
      if (state.clips[src] && !existsSync(join(out, src))) { delete state.clips[src]; lost++; }
      if (!state.clips[src] && !jobs.has(src)) {
        jobs.set(src, { text, voice });
        const tier = tierFor(voice).name;
        planned[tier] = (planned[tier] || 0) + charge(text, voice);
        fresh += text.length;
      }
    }
    pages.push({ page, clips, voice: Object.keys(spoken).sort((a, b) => spoken[b] - spoken[a])[0] });
    log(`${page}: ${blocks.length} blocks, ${chars} characters, ${fresh} to record${lost ? ` (${lost} recordings are missing from ${out})` : ''}`);
  }

  const tiers = Object.values(voices).filter(Boolean).map(v => tierFor(v));
  for (const [name, chars] of Object.entries(planned)) {
    const { free } = tiers.find(t => t.name === name);
    const cap = limit ?? ceiling({ free });
    const used = usage[name] || 0;
    log(`${name}: ${chars} to send + ${used} already used this month, ${cap === Infinity ? 'no limit (nothing is charged)' : `limit ${cap}`}`);
    if (!provider.simulated && send && !free && limit === undefined) throw new Error(`${name} has no free quota known to this tool: say how much you accept to send in a month with --max-chars`);
    if (!provider.simulated && (free || limit !== undefined) && used + chars > cap) throw new Error(`this would pass the monthly limit of ${name}; nothing was sent`);
  }
  if (!send) { log('Cost estimate: nothing was sent. Repeat with --send to record.'); return { pages, planned }; }

  const failed = [];
  for (const [src, { text, voice }] of jobs) {
    try {
      const { audio, entry } = await record(provider, text, voice, chars => {
        if (provider.simulated) return;
        const tier = tierFor(voice).name;
        usage[tier] = (usage[tier] || 0) + chars;
        save(stateFile, JSON.stringify(state));   // at once: an interrupted run has still spent it
      });
      save(join(out, src), audio);
      state.clips[src] = entry;
      save(stateFile, JSON.stringify(state));
    } catch (e) {
      // One refused block must not hide the ones already recorded. A bad key, a spent quota or a server that is off (0) refuses them all.
      failed.push(src);
      log(`failed ${src}: ${e.message}`);
      if ([0, 401, 403, 429].includes(e.status)) break;
    }
  }

  for (const { page, clips, voice = '' } of pages) {
    // The name shown in the player: the voice that reads most of the page.
    const label = provider.simulated ? 'SIMULATED AUDIO (beeps)' : `${provider.label || 'Google'} ${voice.replace(/^[a-z]+-[A-Z]+-/, '')}`;
    const entries = Object.entries(clips).filter(([, src]) => state.clips[src]).map(([key, src]) => [key, { src, ...state.clips[src] }]);
    save(join(out, `${page}.json`), JSON.stringify({ version: 1, label, simulated: !!provider.simulated, clips: Object.fromEntries(entries) }));
  }
  const pending = [...jobs.keys()].filter(src => !state.clips[src]).length;
  log(`${jobs.size - pending} blocks recorded in ${out}`);
  if (failed.length) throw new Error(`${pending} blocks were not recorded (the browser voice reads them); run again to retry`);
  return { pages, planned };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // That version overruns a buffer in its network code (nodejs/node#62991) and dies without a word, so warn beforehand.
  if (process.platform === 'win32' && process.version.startsWith('v24.15.')) console.error('Warning: Node.js 24.15 sometimes stops without a message on Windows. Install a newer version, or run this again if it stops: it goes on from there.');
  try {
    const { values: o, positionals: files } = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: 'string' }, pt: { type: 'string' }, en: { type: 'string' }, 'max-chars': { type: 'string' },
        service: { type: 'string', default: 'google' }, url: { type: 'string' }, model: { type: 'string' },
        send: { type: 'boolean' }, mock: { type: 'boolean' },
      },
    });
    if (!files.length || !o.out) throw new Error('usage: generate.mjs <page.html>... --out <folder> [--service google|azure|local|kokoro] [--url URL] [--model NAME] [--pt VOICE] [--en VOICE] [--max-chars N] [--mock] [--send]');
    const limit = o['max-chars'] === undefined ? undefined : Number(o['max-chars']);
    if (limit !== undefined && !(limit >= 0)) throw new Error('--max-chars must be a number');
    const real = o.send && !o.mock;
    const need = name => { if (real && !process.env[name]) throw new Error(`${name} is not loaded in this terminal (see README.md)`); return process.env[name]; };
    const services = {
      google: () => google(need('GOOGLE_TTS_API_KEY')),
      azure: () => azure(need('AZURE_SPEECH_KEY'), need('AZURE_SPEECH_REGION') || 'eastus', { patience: 6 }),
      local: () => local({ url: o.url }),
      kokoro: () => kokoro({ url: o.url, model: o.model, apiKey: process.env.SPEECH_API_KEY }),
    };
    if (!Object.hasOwn(services, o.service)) throw new Error(`unknown service: ${o.service} (use google, azure, local or kokoro)`);
    if (o.model && o.service !== 'kokoro') throw new Error('--model only works with --service kokoro');
    if (o.url && !['local', 'kokoro'].includes(o.service)) throw new Error('--url only works with --service local or kokoro');
    const provider = services[o.service]();
    const defaults = provider.voices ?? DEFAULT_VOICES;
    const voices = { pt: o.pt || defaults.pt, en: o.en || defaults.en };
    if (!voices.pt && !voices.en) throw new Error('this model has no default voice: choose one with --pt, --en or both');
    await generate({
      files, out: o.out, send: !!o.send, limit,
      voices,
      provider: o.mock ? { ...provider, ...mock() } : provider,
    });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
