/*!
 * tts-reader — read-aloud player for Quarto HTML documents
 * MIT License. https://github.com/mancano-tales/quarto-tts-reader
 *
 * Reads the document aloud with the browser's Web Speech API, highlighting the
 * current word and sentence, and lets the reader click any word to start from
 * exactly there.
 *
 * Three properties of the Web Speech API shape almost every design decision in
 * this file, and none of them are obvious:
 *
 *   1. `speechSynthesis.pause()/.resume()` is unreliable in Chromium. We cancel
 *      and re-speak the remainder from the last confirmed word instead.
 *   2. `speak()` issued right after `cancel()` is sometimes silently dropped —
 *      no `onstart`, no `onerror`, nothing. Long utterances can also stall
 *      mid-way without ever firing `onend`. Both need watchdogs.
 *   3. Some remote voices never fire `onboundary`, so word-level highlighting
 *      is simply unavailable with them. (Edge's Natural voices used to be among
 *      them; Francisca and Thalita reported every word when measured in Edge 159,
 *      2026-12-24.) We detect that and degrade to block-level highlighting.
 *
 * Since v2.4.0 a page may also ship RECORDED audio, made once at publication by
 * tools/recorded-audio/ and announced by <meta name="tts-reader-audio">, or made
 * on demand by a private site's own server (data-live). It is
 * played per block; any block without a matching recording falls back to the
 * browser voice, so a stale recording can never read text that has changed.
 */
(function () {
  'use strict';

  var synth = window.speechSynthesis;
  var Utterance = window.SpeechSynthesisUtterance;
  if (!synth) {
    // Some Android browsers have no voice at all. Recordings need none, so a page
    // that has them keeps its player; a block without one says that it cannot be read.
    if (!document.querySelector('meta[name="tts-reader-audio"]')) return;
    Utterance = function (text) { this.text = text; };
    synth = {
      getVoices: function () { return []; },
      cancel: function () {},
      speak: function (u) { setTimeout(function () { if (u.onerror) u.onerror({ error: 'synthesis-unavailable' }); }, 0); }
    };
  }

  /*
   * Every element that can hold readable text of its own.
   *
   * Two entries were missing until v1.1.1, and both were silent: `h1` (Quarto
   * renders every chapter title as <h1 class="title">, so the reader skipped
   * the title of each chapter) and table cells (Pandoc puts cell text directly
   * in <td>, with no <p> to catch it, so entire tables were never spoken).
   * Adding a heading level or a container here without checking its siblings is
   * how both got lost: h2–h5 were listed and h1 forgotten, li and figcaption
   * listed and td/th forgotten. `caption` was the next one, until v2.6.0: Pandoc
   * uses it for the title of a table that has no cross-reference. The title of a
   * callout, a <div>, came with it.
   */
  var BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, li, figcaption, caption, td, th, dt, dd, .callout-title-container';
  // A block of only dashes or asterisks has nothing to be said, and waiting for a
  // voice to say it would look like a failure.
  var SAYABLE = /[0-9A-Za-z\u00C0-\u1FFF\u2C00-\uD7FF\uF900-\uFFDC]/;
  var SENTENCE_RE = /[^.!?;:—]+[.!?;:—]*/g;

  /*
   * What gets spoken. Every one of these is content the reader can legitimately
   * want either way, so none is decided in the code: they are choices, exposed
   * in the ⚙ menu and remembered per browser.
   *
   * `citations` defaults to OFF, and it is the only one that does. In academic
   * prose a parenthetical citation lands in the middle of nearly every
   * sentence, and "(Breen, Luijkx, Müller and Pollak, 2009)" read aloud
   * destroys the rhythm of the sentence carrying it. Everything else defaults
   * to ON, because silently dropping content is the failure mode this project
   * has already had to fix twice.
   */
  var DEFAULT_OPTS = {
    listening: true,    // adapt the page to the ear — see "the listening version"
    citations: false,   // parenthetical citations — (Author, 2020)
    parens: true,       // any other parenthetical aside
    tables: true,       // table cells
    captions: true,     // figure captions
    footnotes: true     // the notes section at the end of the document
  };

  /*
   * Every word of the interface, in English and Portuguese. The bar speaks the
   * language of the text (see documentLang), not of the browser: someone reading
   * a Portuguese chapter gets Portuguese buttons. Any other language gets English.
   * To add one, copy the `en` block and translate it.
   */
  var UI = {
    en: {
      bar: 'Read aloud controls', play: 'Play', pause: 'Pause', resume: 'Resume', stop: 'Stop',
      prev: 'Previous block', next: 'Next block', rate: 'Speed', lang: 'Language', voice: 'Voice',
      paragraph: 'Paragraph highlighting',
      paragraphHelp: '¶ The voice has not reported individual words. For word highlighting, try a voice installed on this device.',
      close: 'Close the reader', reopen: 'Read this page aloud',
      allLangs: 'All', recording: 'Recorded: ', onDemand: 'made as you listen',
      reading: 'Reading', paused: 'Paused', resuming: 'Resuming', stopped: 'Stopped', rateNow: 'Speed ',
      menu: 'Reading options', whatToRead: 'Reading',
      listening: 'Adapt for listening', citations: 'Citations', parens: 'Parentheses',
      tables: 'Tables', captions: 'Captions', footnotes: 'Footnotes',
      citationsNote: 'Narrative citations ("Author (2020) shows…") are always read: the sentence needs its subject.',
      interaction: 'Interaction', click: 'Start reading at the word I click',
      clickNote: 'Turn off to select and copy text without a double-click starting the reader.',
      online: 'online', onlyLocal: 'Only voices on this device',
      onlyLocalNote: 'Voices marked "online" send the text to the company that makes them.',
      failed: 'The voice did not answer. Press Play to try again, or choose another voice.',
      noVoice: 'This browser has no voice to read this passage.'
    },
    pt: {
      bar: 'Controles da leitura em voz alta', play: 'Ouvir', pause: 'Pausar', resume: 'Continuar', stop: 'Parar',
      prev: 'Bloco anterior', next: 'Próximo bloco', rate: 'Ritmo', lang: 'Idioma', voice: 'Voz',
      paragraph: 'Destaque por parágrafo',
      paragraphHelp: '¶ A voz ainda não indicou cada palavra. Para destacar palavra por palavra, experimente uma voz instalada neste aparelho.',
      close: 'Fechar o leitor', reopen: 'Ouvir esta página',
      allLangs: 'Todos', recording: 'Gravada: ', onDemand: 'gerada ao ouvir',
      reading: 'Lendo', paused: 'Leitura pausada', resuming: 'Retomando a leitura', stopped: 'Leitura parada', rateNow: 'Ritmo ',
      menu: 'Opções de leitura', whatToRead: 'Leitura',
      listening: 'Adaptar para ouvir', citations: 'Citações', parens: 'Parênteses',
      tables: 'Tabelas', captions: 'Legendas', footnotes: 'Notas de rodapé',
      citationsNote: 'Citações narrativas ("Autor (2020) mostra…") são sempre lidas: sem elas a frase perde o sujeito.',
      interaction: 'Interação', click: 'Iniciar a leitura ao clicar numa palavra',
      clickNote: 'Desligue para selecionar e copiar texto sem que o primeiro clique de um duplo-clique comece a leitura.',
      online: 'on-line', onlyLocal: 'Só vozes deste aparelho',
      onlyLocalNote: 'As vozes marcadas como "on-line" enviam o texto à empresa que as faz.',
      failed: 'A voz não respondeu. Aperte Continuar para tentar de novo ou escolha outra voz.',
      noVoice: 'Este navegador não tem voz para ler este trecho.'
    }
  };
  function uiLang() { return documentLang() === 'pt' ? 'pt' : 'en'; }
  function ui(key) { return UI[uiLang()][key]; }
  var STORAGE_KEY = 'tts-reader-opts';

  /*
   * Preferences that are NOT part of the ⚙ menu, and must not be.
   *
   * `DEFAULT_OPTS` above answers one question — what gets SPOKEN — and changing
   * any of its keys costs a full re-preparation of the document (applyOpts:
   * stop, unwrap every span, re-collect). These three answer different
   * questions and cost nothing, so they live apart. Folding them into
   * DEFAULT_OPTS would also put them in the ⚙ menu automatically, since it
   * iterates that object's keys, and they would appear there under the heading
   * "read aloud:" — which is not what any of them means.
   */
  var VOICE_KEY = 'tts-reader-voice';
  var RECORDED_KEY = 'tts-reader-recorded';   // the recorded voice; 'false' = prefers a browser one
  var RATE_KEY = 'tts-reader-rate';
  var LANG_KEY = 'tts-reader-lang';
  var CLICK_KEY = 'tts-reader-click-to-read';
  var DISMISSED_KEY = 'tts-reader-dismissed';
  var LOCAL_KEY = 'tts-reader-only-local';
  var PLACES_KEY = 'tts-reader-places';

  function readStored(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function writeStored(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) {}
  }

  // Click-to-read is ON unless the reader turned it off: only the exact string
  // 'false' counts, so a cleared or unreadable store falls back to the default.
  var clickToRead = readStored(CLICK_KEY) !== 'false';
  var dismissed = readStored(DISMISSED_KEY) === 'true';
  var onlyLocal = readStored(LOCAL_KEY) === 'true';

  var opts = loadOpts();

  function loadOpts() {
    var o = {};
    for (var k in DEFAULT_OPTS) o[k] = DEFAULT_OPTS[k];
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        for (var j in DEFAULT_OPTS) {
          if (typeof saved[j] === 'boolean') o[j] = saved[j];
        }
      }
    } catch (e) { /* storage blocked or corrupt: defaults are fine */ }
    return o;
  }

  function saveOpts() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(opts)); } catch (e) {}
  }

  var blocks = [];
  var blockText = new WeakMap();   // element -> canonical string handed to speak()
  var blockWords = new WeakMap();  // element -> its own words: { span, start, end } in that string
  var voices = [];

  var activeUtterance = null;
  var currentIndex = 0;
  var isSpeaking = false;
  var isPaused = false;
  var utteranceStarted = false;
  var sawBoundary = false;

  var startTimer = null;      // debounce for rapid clicks
  var watchdogTimer = null;   // utterance never started
  var stallInterval = null;   // utterance stalled mid-way
  var boundaryProbe = null;   // voice does not report word boundaries

  var baseOffset = 0;             // where the active utterance starts in the block
  var lastCharIndex = 0;          // last reported boundary, in block coordinates
  var sentenceStart = -1;
  var sentenceEnd = -1;

  // Recorded audio (see loadRecorded). `recorded` stays null on pages without it,
  // and then nothing below behaves differently from a browser-voice-only player.
  var RECORDED = 'recorded';      // value of its entry in the voice list
  var recorded = null;            // { base, label, clips, live, voices }
  var requested = {};             // text key -> promise of a clip made on demand
  var player = null;              // ONE <audio>, reused: iOS only lets an element
                                  // play unprompted after a tap has played it once
  var unlocked = false;           // that tap has happened
  // A locked phone may cut the page's network, so the audio of the next minutes is
  // already in memory. What is made and never heard costs quota: keep it modest.
  var AHEAD_SECONDS = 120;
  var AHEAD_BLOCKS = 20;
  var buffering = null;           // identity token of the run that fills the buffer
  var held = [];                  // clips whose audio is in memory, oldest first
  var activeClip = null;          // identity token, the counterpart of activeUtterance
  var clipTimer = null;

  // ---------------------------------------------------------------- utilities

  function voiceKey(v) {
    // Identify a voice by name+lang, never by array index: getVoices() may be
    // re-fetched (onvoiceschanged can fire more than once) and come back in a
    // different order, silently repointing a stored index at another voice.
    return v.name + '|' + v.lang;
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function isRemoteVoice(v) {
    return !!v && (v.localService === false ||
      v.name.indexOf('Online') !== -1 ||
      v.name.indexOf('Natural') !== -1);
  }

  // 'recorded', or 'recorded:Kore' where the page's server offers several voices.
  function isRecorded(value) {
    return value === RECORDED || String(value).indexOf(RECORDED + ':') === 0;
  }

  function usingRecorded() {
    var sel = document.getElementById('tts-voice');
    return !!recorded && !!sel && isRecorded(sel.value);
  }

  // The name after the colon: what the server is asked for. '' = its default.
  function recordedVoice() {
    return document.getElementById('tts-voice').value.slice(RECORDED.length + 1);
  }

  function selectedVoice() {
    var sel = document.getElementById('tts-voice');
    if (!sel || !sel.value) return null;
    // Blocks without a recording still need a voice of the right language; null
    // would hand them to the system default.
    var standIn = isRecorded(sel.value);
    var wanted = standIn ? chosenVoice : sel.value;
    for (var i = 0; i < voices.length; i++) {
      if (voiceKey(voices[i]) === wanted &&
          (!standIn || primaryLang(voices[i].lang) === documentLang())) return voices[i];
    }
    if (standIn) return bestVoice(voices);
    return null;
  }

  function clearHandlers(u) {
    if (!u) return;
    u.onstart = null;
    u.onend = null;
    u.onerror = null;
    u.onboundary = null;
  }

  function stopTimers() {
    if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
    if (stallInterval) { clearInterval(stallInterval); stallInterval = null; }
    if (boundaryProbe) { clearTimeout(boundaryProbe); boundaryProbe = null; }
    if (clipTimer) { clearInterval(clipTimer); clipTimer = null; }
  }

  function silence() {
    synth.cancel();
    activeClip = null;            // before pause(): its handlers check this token
    if (player) player.pause();
  }

  // ------------------------------------------------------ document preparation

  /*
   * The text nodes a block OWNS: those not sitting inside a nested block.
   *
   * Blocks nest, and the two ways of coping with that are both wrong. Reading
   * every matching element duplicates content — Quarto renders each epigraph as
   * <blockquote><p>…</p></blockquote>, so the passage would be spoken twice.
   * Discarding every element that contains another silently loses text: in
   * `<li>parent text<ul><li>child</li></ul></li>` the parent's own words belong
   * to no block at all and are never read, never clickable.
   *
   * Ownership settles both. The blockquote owns nothing (all its text lives in
   * the <p>), so it drops out on its own; the outer <li> owns "parent text" and
   * keeps exactly that.
   */
  /*
   * Text that is never spoken, whatever the settings say.
   *
   * Footnote markers are a bare digit inside <a class="footnote-ref">; hearing
   * "one" mid-sentence is noise. Rendered maths is skipped whole because KaTeX
   * and MathJax each emit the expression twice — an accessible MathML copy plus
   * visual glyph spans — so reading the subtree gives the formula duplicated,
   * with the visual half arriving as loose characters. Silence beats nonsense;
   * speaking maths properly is a separate problem, recorded in TODO.md.
   */
  var ALWAYS_SKIP = '.footnote-ref, .footnote-back, .callout-title-container > .screen-reader-only, .katex, mjx-container, .MathJax, mjx-assistive-mml';

  /*
   * A parenthetical citation can be dropped; a narrative one cannot.
   *
   * Citeproc wraps both in <span class="citation">, but they play different
   * grammatical roles. "…eroded (Jackson, 2021)." survives losing the
   * parenthesis intact. "Jackson (2021) argues that…" does not — remove it and
   * the sentence loses its subject. The rendered text tells them apart: the
   * parenthetical form opens with the bracket, the narrative form with a name.
   */
  function isDroppableCitation(el) {
    var t = (el.textContent || '').trim();
    return t.charAt(0) === '(' || t.charAt(0) === '[';
  }

  function isSkippedText(n) {
    var parent = n.parentElement;
    if (!parent) return false;
    if (parent.closest(ALWAYS_SKIP)) return true;
    if (opts.listening && parent.closest(listeningSkip())) return true;
    if (!opts.citations) {
      var cite = parent.closest('.citation');
      if (cite && isDroppableCitation(cite)) return true;
    }
    return false;
  }

  // ------------------------------------------------------ the listening version

  /*
   * A page made to be read is not a script to be heard. With opts.listening the
   * spoken text is DERIVED from the page, by rules, and nothing on screen
   * changes: what is skipped stays visible, and what is added (a column name, a
   * full stop) exists only in the canonical string. Because wrapWords records
   * offsets while building that string, the word highlight stays exact.
   *
   * The rules only drop references to other places (a page number, a citation,
   * an address, a BibTeX entry), never something the text says. Two marks let
   * the author overrule them, and both live in the document:
   *   `::: {.tts-skip}`          not heard
   *   `::: {tts="other words"}`  heard in these words instead (highlights as a
   *                              block; the words on screen are not the ones said)
   * and `tts-reader-skip`, a CSS selector, does the first for a whole site.
   */
  var skipSelector = null;
  function listeningSkip() {
    if (skipSelector === null) {
      skipSelector = '.tts-skip, .tts-technical, .header-section-number, .quarto-title-meta';
      var meta = document.querySelector('meta[name="tts-reader-skip"]');
      if (meta && meta.content) {
        try {
          document.querySelector(meta.content);
          skipSelector += ', ' + meta.content;
        } catch (e) { console.warn('tts-reader-skip: invalid selector: ' + meta.content); }
      }
      // A BibTeX entry is for copying. Its callout is technical data, and so is
      // the heading or caption line that does nothing but introduce it.
      var entries = document.querySelectorAll('pre.bibtex');
      for (var i = 0; i < entries.length; i++) {
        var box = entries[i].closest('.callout');
        if (box) box.classList.add('tts-technical');
        var outer = box || entries[i].closest('.code-copy-outer-scaffold') ||
          entries[i].closest('div.sourceCode') || entries[i];
        var before = outer.previousElementSibling;
        // A line that introduces it, not a sentence that mentions it.
        if (before && /bibtex/i.test(before.textContent) && before.textContent.length < 80 &&
            !/[.!?]\s*$/.test(before.textContent)) {
          before.classList.add('tts-technical');
        }
      }
    }
    return skipSelector;
  }

  /*
   * References typed as plain text, which citeproc never saw: "[pp. 797–798]",
   * "[§3–§5]", "(Muller e Kogan, 2010; Lafleur 2017, p. 110)". An aside counts as
   * a citation only if EVERY part of it is names followed by a year; "(Ideb
   * cresceu em 2015)" and "Evans (1995)" are the sentence speaking, and stay.
   */
  var CAP = '[A-Z\\u00C0-\\u00DE\\u0100-\\u017F]';
  var NAME = '(?:(?:de|da|do|dos|das|di|del|van|von|der|den|la|le)\\s)*' + CAP + "[A-Za-z\\u00C0-\\u024F.'’‑-]*";
  var YEAR = '(?:1[5-9]|20)\\d\\d[a-z]?(?:/\\d{4})?';
  var CITATION_RE = new RegExp(
    '^(?:(?:ver|ver também|see|see also|cf\\.|e\\.g\\.,?|p\\. ex\\.,?|citando|apud|conforme)\\s)?' +
    NAME + '(?:(?:,\\s(?:(?:e|and|&)\\s)?|\\s(?:(?:e|and|&)\\s)?)' + NAME + ')*(?:,?\\set al\\.?)?' +
    ',?\\s' + YEAR + '(?:,\\s' + YEAR + ')*(?:(?:,\\s|:\\s?)(?:pp?\\.|cap\\.|§)?\\s?[\\d–-]+(?:,\\s[\\d–-]+)*)?$');
  var LOCATOR_RE = /^(?:(?:pp?|págs?|caps?|chs?|vol|n)\.\s?|§+\s?|seç(?:ão|ões)\s)[\dxvi.,;:§–‑\s-]*\d[\dxvi.,;:§p–‑\s-]*$/i;
  var URL_RE = /(?:https?:\/\/|www\.|doi:\s?10\.)\S*[^\s.,;:)\]]/gi;
  var ONLY_URL_RE = /^(?:https?:\/\/|www\.|doi:\s?10\.)\S+$/i;

  var LOCATOR_WORDS = /(?:págs?|caps?|chaps?|chapter|seç(?:ão|ões)|sections?|secs?|vols?|figs?|tabs?|notas?|notes?|and)(?![a-z\u00E0-\u00FF])/g;

  function isReference(aside) {
    var text = aside.slice(1, -1).replace(/\s+/g, ' ').trim();
    if (LOCATOR_RE.test(text) || ONLY_URL_RE.test(text)) return true;
    // "[Cap.2 §3–§5]", "[Breen, p. 23]"; but "[o §3 foi revogado]" says something.
    if (aside.charAt(0) === '[') {
      return text.length < 40 && /§|\bpp?\.\s?\d/.test(text) &&
        !/(?:^|[^A-Za-z\u00C0-\u00FF])[a-z\u00E0-\u00FF]{3,}/.test(text.replace(LOCATOR_WORDS, ''));
    }
    return !opts.citations && text.length < 1000 && text.split(/\s*;\s*/).every(function (part) {
      return CITATION_RE.test(part);
    });
  }

  // [start, end) ranges of `raw`, the block's text as it stands on the page,
  // that are not spoken. Sorted and never overlapping.
  function silentRanges(el, raw) {
    var out = [];
    if (!opts.listening) return out;
    // Quarto prints the full reference as the subtitle of a reading note. Said
    // after the title, only the author and the year are news.
    if (el.classList.contains('subtitle')) {
      var ref = /^.{3,200}?\(\d{4}[a-z]?\)(?=\..*(?:doi|https?:))/i.exec(raw.replace(/\s/g, ' '));
      if (ref) return [[ref[0].length, raw.length]];
    }
    var m, asides = /\([^()]*\)|\[[^\[\]]*\]/g;
    while ((m = asides.exec(raw))) if (isReference(m[0])) out.push([m.index, m.index + m[0].length]);
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(raw))) out.push([m.index, m.index + m[0].length]);
    out.sort(function (a, b) { return a[0] - b[0]; });
    var end = 0;
    out = out.filter(function (r) { return r[0] >= end && (end = r[1]); });
    // The space before goes too, or the full stop after it would stand alone.
    out.forEach(function (r) { while (r[0] > 0 && /\s/.test(raw.charAt(r[0] - 1))) r[0]--; });
    return out;
  }

  /*
   * Tables are heard one ROW at a time, as sentences: "Métodos. Raciocínio
   * analítico: … Conteúdo: …". Cell by cell, the listener would have to hold the
   * grid in mind. The first cell names the row and needs no label. The first row
   * says the name of every column; after that a name is repeated only where it
   * helps: before a bare number, or in a column whose cells are much longer than
   * their heading. Repeating it before three-word cells buries the content.
   *
   * null = not a plain grid (merged cells, a table inside another, layout
   * tables), which is read cell by cell as before.
   */
  var tableLabels = new WeakMap();
  function labelsOf(table) {
    if (tableLabels.has(table)) return tableLabels.get(table);
    var rows = Array.prototype.slice.call(table.rows);
    var head = table.tHead && table.tHead.rows.length === 1 ? table.tHead.rows[0] : null;
    var plain = head && !table.querySelector('table') && !table.parentElement.closest('table') &&
      rows.every(function (r) {
        return r.cells.length === head.cells.length && Array.prototype.every.call(r.cells, function (c) {
          return c.colSpan === 1 && c.rowSpan === 1;
        });
      });
    var labels = null;
    if (plain) {
      var body = rows.filter(function (r) { return r !== head; });
      labels = Array.prototype.map.call(head.cells, function (th, i) {
        var name = th.textContent.replace(/\s+/g, ' ').trim();
        var sizes = body.map(function (r) { return r.cells[i].textContent.trim().length; })
          .sort(function (a, b) { return a - b; });
        return { name: name, always: sizes[sizes.length >> 1] >= 3 * name.length };
      });
      labels.first = body[0];
    }
    tableLabels.set(table, labels);
    return labels;
  }

  // Cells of a row that is spoken as one block, or null.
  function rowCells(el) {
    if (el.tagName !== 'TR' || !opts.listening) return null;
    var table = el.closest('table');
    return table && labelsOf(table) && el.parentElement !== table.tHead ? el.cells : null;
  }

  function ownText(el) {
    if (!opts.listening) return '';
    var words = el.getAttribute('data-tts');
    // Pandoc moves a heading's attributes to the <section> that it opens.
    var section = el.parentElement;
    if (!words && section && section.tagName === 'SECTION' && section.firstElementChild === el) {
      words = section.getAttribute('data-tts');
    }
    return words && words.trim() ? words.replace(/\s+/g, ' ').trim() : '';
  }

  function ownedTextNodes(el) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var out = [];
    var n;
    while ((n = walker.nextNode())) {
      if (isSkippedText(n)) continue;
      var p = n.parentElement;
      while (p && p !== el) {
        if (p.matches && p.matches(BLOCK_SELECTOR)) break;
        p = p.parentElement;
      }
      if (p === el) out.push(n);
    }
    return out;
  }

  /*
   * The reading cursor: which block the keyboard is pointing at.
   *
   * It exists so the document can be read from an arbitrary point WITHOUT a
   * mouse. Kept as a roving tabindex — exactly one block carries tabindex="0"
   * and every other carries "-1" — because the obvious alternative, marking
   * every word (or every block) focusable, would add thousands of Tab stops to
   * a chapter and make the page unusable for the very people who navigate by
   * keyboard. One stop for the whole prose; the arrows move it from there.
   */
  var keyboardBlockIndex = 0;

  /*
   * Say something to a screen reader without printing it on the page.
   *
   * DELIBERATELY not wired to #tts-status: that element shows "12/318" and
   * changes at every block, which through a live region becomes a voice
   * interrupting itself every few seconds. This one is only ever given state
   * changes the reader caused — playing, paused, stopped, speed — because those
   * have no other audible or focus-visible signal.
   */
  function announce(msg) {
    var a = document.getElementById('tts-announcer');
    if (a) a.textContent = msg;
  }

  function setKeyboardCursor(index, moveFocus) {
    if (!blocks.length) return;
    if (index < 0) index = 0;
    if (index >= blocks.length) index = blocks.length - 1;
    var previous = blocks[keyboardBlockIndex];
    if (previous) previous.setAttribute('tabindex', '-1');
    keyboardBlockIndex = index;
    var el = blocks[index];
    el.setAttribute('tabindex', '0');
    if (moveFocus) {
      // Focusing the block is what makes a screen reader read it, which is the
      // whole point of moving the cursor. preventScroll is off: the reader has
      // to see where the cursor went.
      el.focus();
    }
  }

  // The block itself, never the one around whatever has focus: Enter on a link or
  // on the header of a callout belongs to the link or the header.
  function focusedBlockIndex() {
    return blocks.indexOf(document.activeElement);
  }

  /*
   * Hidden from the page, hidden from the ear: an answer behind a button must not
   * be read out, nor sent to be recorded. Asked at the moment of reading, because
   * the reader may have revealed it since the page loaded. What Quarto folds
   * (callouts, tabs) is another matter: it is read, and opened as the reading
   * gets there (see unfold).
   */
  function isHidden(el) {
    if (el.closest('[hidden], [inert], .d-none')) return true;
    if (!el.checkVisibility || el.checkVisibility()) return false;
    return !el.closest('.callout-collapse, .tab-pane, details');
  }

  function collectBlocks() {
    var root = document.querySelector('main') || document.body;
    var all = Array.prototype.slice.call(root.querySelectorAll(BLOCK_SELECTOR + ', tr, div[data-tts]'));
    blocks = all.filter(function (el) {
      // A table of contents in the body of the page is for clicking.
      if (el.closest('#tts-reader-bar, nav, body > footer')) return false;
      if (!opts.tables && el.closest('table')) return false;
      if (!opts.captions && el.closest('figcaption, caption')) return false;
      if (!opts.footnotes && el.closest('.footnotes')) return false;
      if (opts.listening) {
        if (el.closest(listeningSkip())) return false;
        // Spoken by an ancestor: words written for a whole div, or a table row.
        for (var up = el.parentElement; up && up !== root; up = up.parentElement) {
          if (up.tagName === 'DIV' ? ownText(up) : rowCells(up)) return false;
        }
        if (ownText(el)) return true;
        if (rowCells(el)) return /\S/.test(el.textContent);
        var table = /^T[HD]$/.test(el.tagName) && el.closest('table');
        if (table && labelsOf(table)) return false;     // the heading row: its names are said in the rows
      }
      if (el.tagName === 'TR' || (el.tagName === 'DIV' && !el.matches(BLOCK_SELECTOR))) return false;
      return ownedTextNodes(el).some(function (n) {
        return n.nodeValue && n.nodeValue.trim().length > 0;
      });
    });
    if (keyboardBlockIndex >= blocks.length) keyboardBlockIndex = 0;
    blocks.forEach(function (el, idx) {
      el.classList.add('tts-readable');
      el.setAttribute('tabindex', idx === keyboardBlockIndex && !dismissed ? '0' : '-1');
    });
  }

  /*
   * Undo the wrapping so the document can be re-prepared under new settings.
   *
   * Every span is replaced by a plain text node and the element normalised,
   * which merges the pieces back together. Text that was skipped was never
   * wrapped, so it is already sitting there as plain text — nothing to undo.
   * Re-preparation then happens lazily, as usual.
   */
  function unprepareAll() {
    blocks.forEach(function (el) {
      if (!el.dataset.ttsPrepared) return;
      var spans = el.querySelectorAll('.tts-word');
      for (var i = 0; i < spans.length; i++) {
        spans[i].parentNode.replaceChild(
          document.createTextNode(spans[i].textContent), spans[i]);
      }
      el.normalize();
      delete el.dataset.ttsPrepared;
      blockText['delete'](el);
      blockWords['delete'](el);
    });
    // Another setting may make another set of blocks.
    blocks.forEach(function (el) {
      el.classList.remove('tts-readable');
      el.removeAttribute('tabindex');
    });
  }

  function applyOpts() {
    stop();
    unprepareAll();
    collectBlocks();
    recallPlace();
    saveOpts();
  }

  /*
   * Wrap each word of `el` in a <span class="tts-word"> WITHOUT rebuilding the
   * element, and return the canonical string that will be handed to speak().
   *
   * Rebuilding from innerText (the obvious approach) destroys every citation
   * link, italic and footnote marker in the block. A TreeWalker over text nodes
   * leaves all existing markup exactly where it is.
   *
   * Each span records its ABSOLUTE offset within the returned string, and that
   * string is built by this very traversal — so the coordinates `onboundary`
   * reports and the coordinates the spans carry agree BY CONSTRUCTION. Deriving
   * offsets afterwards by summing span lengths does not work: whitespace lives
   * outside the spans, so such a sum drifts one character per word.
   *
   * Whitespace runs collapse to a single space in the canonical string. That
   * keeps the spoken text free of the newlines Quarto inserts when wrapping
   * HTML source lines — which would otherwise be read as sentence breaks and
   * fragment the sentence highlighting at meaningless points.
   */
  function wrapWords(el) {
    var made = [];
    blockWords.set(el, made);
    if (ownText(el)) return ownText(el);

    var canonical = '';
    var offset = 0;
    // A parenthetical aside can span several text nodes and cross element
    // boundaries — "(see <em>ibid.</em>, p. 4)" — so the depth counter lives
    // outside the per-node loop. It resets with each block, which also bounds
    // the damage of an unbalanced bracket to the paragraph containing it.
    var depth = 0;

    function pushSpace() {
      if (canonical.length > 0 && canonical.charAt(canonical.length - 1) !== ' ') {
        canonical += ' ';
        offset += 1;
      }
    }

    // Words that are heard and not shown.
    function say(words) { canonical += words; offset += words.length; }

    function wrapNodes(nodes) {
      var ranges = silentRanges(el, nodes.map(function (n) { return n.nodeValue; }).join(''));
      var at = 0;
      nodes.forEach(function (node) {
        var value = node.nodeValue;
        if (!value) return;
        var frag = document.createDocumentFragment();
        var own = node.parentElement.closest('[data-tts]');
        if (own && own !== el && el.contains(own) && ownText(own)) {
          // Other words for a stretch of the sentence: said once, all of it lit.
          if (own !== lastOwn) { ownStart = offset; say(ownText(own)); lastOwn = own; }
          frag.appendChild(wordSpan(value, ownStart, offset - ownStart));
        } else {
          var from = 0;
          ranges.forEach(function (r) {
            var a = Math.max(r[0] - at, from), b = Math.min(r[1] - at, value.length);
            if (b <= a) return;
            wrapText(value.slice(from, a), frag);
            frag.appendChild(document.createTextNode(value.slice(a, b)));
            from = b;
          });
          wrapText(value.slice(from), frag);
        }
        at += value.length;
        node.parentNode.replaceChild(frag, node);
      });
    }

    var lastOwn = null, ownStart = 0;

    function wordSpan(text, start, length) {
      var span = document.createElement('span');
      span.className = 'tts-word';
      span.textContent = text;
      span.dataset.offset = String(start);
      made.push({ span: span, start: start, end: start + length });
      return span;
    }

    function wrapText(value, frag) {
      // Brackets are split out as their own tokens so depth changes land on
      // boundaries. Splitting on whitespace alone would speak "(Author," and
      // drop "2020)", cutting the aside in half.
      var parts = value.split(/(\s+|[()])/);

      parts.forEach(function (part) {
        if (part === '') return;

        if (part === '(' || part === ')') {
          frag.appendChild(document.createTextNode(part));
          if (opts.parens) { canonical += part; offset += part.length; }
          depth = (part === '(') ? depth + 1 : Math.max(0, depth - 1);
          return;
        }

        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
          if (opts.parens || depth === 0) pushSpace();
          return;
        }

        if (!opts.parens && depth > 0) {
          // Inside a skipped aside: stays on the page, out of the audio.
          frag.appendChild(document.createTextNode(part));
          return;
        }

        frag.appendChild(wordSpan(part, offset, part.length));
        say(part);
      });
    }

    var cells = rowCells(el);
    if (!cells) {
      // Only the block's own text — never a nested block's, which belongs to that
      // block and is spoken when the reader reaches it. See ownedTextNodes.
      wrapNodes(ownedTextNodes(el));
      return canonical;
    }

    var labels = labelsOf(el.closest('table'));
    Array.prototype.forEach.call(cells, function (cell, i) {
      var text = cell.textContent.trim();
      if (!text) return;
      var label = labels[i], bare = !/[A-Za-z\u00C0-\u024F]{3}/.test(text);
      if (i && label.name && (bare || label.always || labels.first === el)) say(label.name + ': ');
      // Paragraphs and list items inside the cell are part of its sentence.
      [cell].concat(Array.prototype.slice.call(cell.querySelectorAll(BLOCK_SELECTOR))).forEach(function (part) {
        depth = 0;
        wrapNodes(ownedTextNodes(part));
        pushSpace();
      });
      canonical = canonical.replace(/\s+$/, '');
      if (canonical && !/[.!?;:…]["”’)]?$/.test(canonical)) canonical += '.';
      offset = canonical.length;
      pushSpace();
    });
    return canonical.trim();
  }

  /*
   * Prepare on demand, never up front.
   *
   * A MutationObserver would be the intuitive way to cope with Quarto mutating
   * the DOM after load (Bootstrap, lightbox, footnote popovers), but it is a
   * trap: wrapping words IS a DOM mutation, so the observer would fire on its
   * own writes, forever. Preparing a block the moment it is actually needed
   * sidesteps that entirely, and costs nothing at page load.
   */
  function ensurePrepared(el) {
    if (!el || el.dataset.ttsPrepared) return;
    blockText.set(el, wrapWords(el));
    el.dataset.ttsPrepared = '1';
  }

  function textOf(el) {
    if (isHidden(el)) return '';
    ensurePrepared(el);
    var t = blockText.get(el);
    return t === undefined ? (el.textContent || '') : t;
  }

  // ------------------------------------------------------------- highlighting

  function clearWordHighlight() {
    var els = document.querySelectorAll('.tts-word-active');
    for (var i = 0; i < els.length; i++) els[i].classList.remove('tts-word-active');
  }

  function clearAllHighlight() {
    clearWordHighlight();
    var s = document.querySelectorAll('.tts-sentence-active');
    for (var i = 0; i < s.length; i++) s[i].classList.remove('tts-sentence-active');
    var b = document.querySelectorAll('.tts-block-active');
    for (var j = 0; j < b.length; j++) b[j].classList.remove('tts-block-active');
  }

  function highlight(el, charIndex, sentenceOnly) {
    clearWordHighlight();

    // The block's own words: those of a list inside this item count from zero again.
    var words = blockWords.get(el) || [];
    if (!words.length) {
      // Heard in other words (see ownText): there is no word to light, so all of it is.
      if (ownText(el)) el.classList.add('tts-block-active');
      return;
    }

    var text = blockText.get(el);
    // Brackets are said and stand outside the spans; the word is the one after.
    while (text.charAt(charIndex) === '(') charIndex++;

    // Exact lookup against each word's recorded place. If the index lands on
    // whitespace between words, fall back to the last word that started at or
    // before it, so the highlight never blanks out mid-sentence.
    var current = null;
    for (var i = 0; i < words.length; i++) {
      if (words[i].start > charIndex) break;
      current = words[i];
      if (charIndex < current.end) break;
    }
    if (!current) return;
    // Several pieces when other words are heard for "7 <em>p.p.</em>": all of them.
    if (!sentenceOnly) {
      words.forEach(function (w) { if (w.start === current.start) w.span.classList.add('tts-word-active'); });
    }

    // Recompute the sentence only when leaving the cached range — otherwise the
    // shading is rebuilt on every word and visibly flickers.
    if (charIndex >= sentenceStart && charIndex < sentenceEnd) return;

    var sEls = document.querySelectorAll('.tts-sentence-active');
    for (var k = 0; k < sEls.length; k++) sEls[k].classList.remove('tts-sentence-active');

    var sentences = text.match(SENTENCE_RE) || [text];
    var pos = 0;
    sentenceStart = -1;
    sentenceEnd = -1;
    for (var m = 0; m < sentences.length; m++) {
      var a = pos;
      var b = pos + sentences[m].length;
      if (charIndex >= a && charIndex < b) { sentenceStart = a; sentenceEnd = b; break; }
      pos = b;
    }
    if (sentenceStart === -1) return;

    words.forEach(function (w) {
      if (w.start >= sentenceStart && w.start < sentenceEnd) w.span.classList.add('tts-sentence-active');
    });
  }

  // ------------------------------------------------------------ recorded audio

  /*
   * The key that ties a block to its recording: a hash of the exact string that
   * would be spoken (cyrb53, public domain). Not a security measure. Edit the
   * paragraph, or change what is read in the ⚙ menu, and the key no longer
   * matches, so the browser voice takes over instead of playing the wrong words.
   */
  function textKey(text) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    text = text.trim();
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  function loadRecorded() {
    var meta = document.querySelector('meta[name="tts-reader-audio"]');
    if (!meta || !meta.content || !window.fetch) return;
    var base = new URL(meta.content.replace(/\/?$/, '/'), document.baseURI).href;
    // Same origin only. The text of the page is sent there, so an address on
    // another site is ignored, whoever wrote it.
    var live = meta.getAttribute('data-live');
    live = live ? new URL(live, document.baseURI) : null;
    if (live && live.origin === window.location.origin) {
      recorded = { base: base, label: ui('onDemand'), clips: {}, live: live.href,
        voices: (meta.getAttribute('data-voices') || '').split(',').map(function (v) { return v.trim(); }).filter(Boolean) };
      populateVoices();
    }
    if (!meta.getAttribute('data-page')) return;
    window.fetch(base + meta.getAttribute('data-page') + '.json').then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (m) {
      if (!m || m.version !== 1 || !m.clips) return;
      var made = recorded ? recorded.clips : {};
      for (var k in made) m.clips[k] = made[k];
      recorded = { base: base, label: String(m.label || ''), clips: m.clips, live: recorded && recorded.live,
        voices: recorded ? recorded.voices : [], made: true };
      populateVoices();
    })['catch'](function () { /* no recording: the browser voice is the player */ });
  }

  // Each voice has its own clips of the same text.
  function clipKey(text) {
    var name = recordedVoice();
    return (name ? name + '/' : '') + textKey(text);
  }

  function clipFor(index) {
    if (!usingRecorded() || !blocks[index]) return null;
    var key = clipKey(textOf(blocks[index]));
    return Object.prototype.hasOwnProperty.call(recorded.clips, key) ? recorded.clips[key] : null;
  }

  /*
   * Ask the site's server to make a block's recording. Resolves to null on any
   * failure (quota used up, offline, logged out) and the browser voice reads the
   * block. A failure is forgotten, so the next attempt asks again.
   */
  function requestClip(index) {
    if (!usingRecorded() || !recorded.live || !blocks[index]) return Promise.resolve(null);
    var ready = clipFor(index);
    if (ready) return Promise.resolve(ready);
    var text = textOf(blocks[index]).trim();
    var key = clipKey(text);
    var asked = { text: text, lang: guessLang(text) || documentLang() };
    if (recordedVoice()) asked.voice = recordedVoice();
    if (!text) return Promise.resolve(null);
    if (!requested[key]) {
      requested[key] = window.fetch(recorded.live, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(asked)
      }).then(function (r) { return r.ok ? r.json() : null; }).then(function (clip) {
        if (!clip || !clip.src || !(clip.d > 0) || !clip.t) throw new Error('no clip');
        recorded.clips[key] = clip;
        return clip;
      })['catch'](function () { delete requested[key]; return null; });
    }
    return requested[key];
  }

  // Brings a clip's audio into memory. Resolves in any case: without the copy, the
  // clip plays from its address.
  function hold(clip) {
    if (clip.local || !window.URL || !URL.createObjectURL) return Promise.resolve();
    return window.fetch(recorded.base + clip.src).then(function (r) {
      if (!r.ok) throw new Error('no audio');
      return r.blob();
    }).then(function (blob) {
      if (clip.local) return;             // two runs fetched it at once
      clip.local = URL.createObjectURL(blob);
      held.push(clip);
      if (held.length <= 2 * AHEAD_BLOCKS) return;
      // Never the one being played, which is the oldest after a jump backwards.
      var old = held.splice(player && held[0].local === player.src ? 1 : 0, 1)[0];
      URL.revokeObjectURL(old.local);
      old.local = null;
    })['catch'](function () {});
  }

  // One at a time, in reading order. Runs again at every block, which keeps the
  // distance constant; what is already there resolves at once.
  function bufferAhead(from) {
    var run = buffering = {};
    var voice = recordedVoice();
    var seconds = 0;
    function step(index) {
      if (buffering !== run || !isSpeaking || isPaused || !usingRecorded() || recordedVoice() !== voice) return;
      if (index >= blocks.length || index > from + AHEAD_BLOCKS || seconds >= AHEAD_SECONDS) return;
      if (!textOf(blocks[index]).trim()) { step(index + 1); return; }
      var ready = clipFor(index);
      (ready ? Promise.resolve(ready) : requestClip(index)).then(function (clip) {
        // Quota used up or offline: asking for the following ones would fail too.
        if (!clip) return;
        seconds += clip.d;
        hold(clip).then(function () { step(index + 1); });
      });
    }
    step(from + 1);
  }

  // A phone with the screen off or another app in front. The browser voice stops
  // there, and its stall recovery would then skip block after block in silence.
  function outOfSight() {
    return document.hidden && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }

  /*
   * What to do when a recording fails. In sight, the browser voice reads the
   * block. Out of sight, insist on the recording, then pause where it stopped.
   */
  function withoutClip(index, offset, attempt) {
    if (!outOfSight()) { speakBlock(index, offset, 0, true); return; }
    lastCharIndex = offset;
    if (attempt >= 3) { pauseAt(index, offset); return; }
    var token = activeClip = {};
    watchdogTimer = setTimeout(function () {
      if (activeClip !== token) return;
      activeClip = null;
      speakBlock(index, offset, attempt + 1);
    }, 2000);
  }

  function pauseAt(index, offset, message) {
    currentIndex = index;
    lastCharIndex = offset;
    isSpeaking = true;
    isPaused = false;
    togglePlay();
    if (message) notify(message);
  }

  /*
   * The browser voice refused a block or never began it. Going on to the next one
   * would drop text the listener believes to have heard, and with a voice that is
   * down the whole document would go by in silence. Try again, then stop and say so.
   */
  function voiceFailed(index, offset, attempt, noClip) {
    if (attempt < 1) { synth.cancel(); speakBlock(index, offset, attempt + 1, noClip); return; }
    pauseAt(index, offset, ui(voices.length ? 'failed' : 'noVoice'));
  }

  function advance(index) {
    currentIndex = index + 1;
    if (currentIndex < blocks.length) speakBlock(currentIndex, 0);
    else finish();
  }

  function waitForClip(index, offset, attempt) {
    var token = {};
    activeClip = token;
    activeUtterance = null;
    isSpeaking = true;
    isPaused = false;
    setPlayButton('playing');
    stopTimers();
    function go(noClip) {
      // Pause, stop and any jump replace the token, which cancels this wait.
      if (activeClip !== token) return;
      activeClip = null;
      stopTimers();
      if (noClip) withoutClip(index, offset, attempt);
      else speakBlock(index, offset, attempt);
    }
    watchdogTimer = setTimeout(function () { go(true); }, 20000);
    requestClip(index).then(function (clip) { go(!clip); });
  }

  /*
   * Safari lets a page start audio only shortly after a tap. A recording made on
   * demand may arrive too late for that, so the tap itself plays an empty file,
   * which leaves the element allowed to play from then on.
   */
  function unlockPlayer() {
    if (unlocked || !usingRecorded()) return;
    if (!player) player = new Audio();
    // The browser voice has a permission of its own, and it is what reads any
    // block whose recording is missing, possibly minutes after the tap.
    synth.speak(new Utterance(''));
    player.onloadedmetadata = player.onplaying = player.onended = player.onerror = player.onpause = null;
    player.src = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';
    var p = player.play();
    if (p) p.then(function () { unlocked = true; })['catch'](function () {});
  }

  /*
   * Character <-> second, by interpolating between a clip's anchors.
   *
   * `clip.t` is a list of [character, second]. With `clip.w` there is one per
   * word, measured by the provider. Without it there are only the joins between
   * requests and everything in between is an ESTIMATE — good enough to shade the
   * sentence and to seek, not to claim which word is being said.
   */
  function convert(clip, length, value, from) {
    var pts = clip.t.concat([[length, clip.d]]);
    var to = 1 - from;
    for (var i = 1; i < pts.length; i++) {
      if (value < pts[i][from] || i === pts.length - 1) {
        var a = pts[i - 1], b = pts[i];
        if (clip.w) return a[to];
        var span = b[from] - a[from];
        return a[to] + (b[to] - a[to]) * (span > 0 ? Math.min(1, (value - a[from]) / span) : 0);
      }
    }
    return 0;
  }

  function currentRate() {
    var sel = document.getElementById('tts-rate');
    return (sel && parseFloat(sel.value)) || 1;
  }

  // Reading inside a folded callout lit up words nobody could see. Classes and not
  // a click on its header: no animation, so the scrolling below lands right.
  function unfold(el) {
    for (var p = el.parentElement; p; p = p.parentElement) {
      if (p.tagName === 'DETAILS') p.open = true;
      if (p.classList.contains('tab-pane') && !p.classList.contains('active')) {
        var tab = document.querySelector('[data-bs-target="#' + p.id + '"], [role="tab"][href="#' + p.id + '"]');
        if (tab) tab.click();        // Quarto also turns the other tabsets of the group
      }
      if (!p.classList.contains('callout-collapse') || p.classList.contains('show')) continue;
      p.classList.add('show');
      var header = p.previousElementSibling;
      if (header) {
        header.classList.remove('collapsed');
        header.setAttribute('aria-expanded', 'true');
      }
    }
  }

  function enterBlock(index, el) {
    clearAllHighlight();
    unfold(el);
    // Respect prefers-reduced-motion: smooth scrolling on every block is
    // exactly the kind of unrequested motion that triggers vestibular
    // discomfort. Jump instead of animating when the reader asked for that.
    el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    updateStatus();
    rememberPlace(index);
    // Drag the keyboard cursor along with the voice, but WITHOUT moving focus:
    // stealing focus every few seconds would yank the page around and make a
    // screen reader read the paragraph over the speech already reading it.
    // Moving the cursor silently is what makes pause-then-arrow continue from
    // where the listening stopped rather than from wherever Tab was left.
    setKeyboardCursor(index, false);
  }

  // Lock screen, notification, headphones and watch.
  function connectMediaKeys() {
    var media = navigator.mediaSession;
    if (!media || !window.MediaMetadata) return;
    media.metadata = new window.MediaMetadata({ title: document.title, artist: window.location.hostname });
    function on(action, run) {
      try { media.setActionHandler(action, run); } catch (e) { /* unknown to this browser */ }
    }
    on('play', function () { if (!isSpeaking || isPaused) togglePlay(); });
    on('pause', function () { if (isSpeaking && !isPaused) togglePlay(); });
    on('stop', finish);
    on('previoustrack', function () { startFrom(Math.max(0, currentIndex - 1), 0, true); });
    on('nexttrack', function () { startFrom(Math.min(blocks.length - 1, currentIndex + 1), 0, true); });
  }

  function playClip(index, el, text, offset, clip, attempt) {
    showParagraphMode(false);
    var token = {};
    activeClip = token;
    activeUtterance = null;
    if (!player) player = new Audio();

    function mine() { return activeClip === token && isSpeaking && !isPaused && currentIndex === index; }
    function fallBack() {
      if (!mine()) return;
      stopTimers();
      var at = lastCharIndex;
      silence();
      withoutClip(index, at, attempt);
    }

    player.onloadedmetadata = function () {
      if (activeClip === token && offset > 0) player.currentTime = convert(clip, text.length, offset, 0);
    };
    player.onplaying = function () {
      if (!mine()) { player.pause(); return; }    // a media key revived a stopped clip
      if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
      if (utteranceStarted) return;      // also fires after every rebuffering
      utteranceStarted = true;
      unlocked = true;
      enterBlock(index, el);
      connectMediaKeys();
      bufferAhead(index);
    };
    player.onended = function () {
      if (!mine()) return;
      stopTimers();
      activeClip = null;        // the next block may belong to the browser voice
      advance(index);
    };
    player.onerror = fallBack;
    // Paused from outside the page: headphones, lock screen, a phone call.
    player.onpause = function () {
      if (mine() && utteranceStarted && player.paused && !player.ended) togglePlay();
    };

    isSpeaking = true;
    isPaused = false;
    setPlayButton('playing');
    stopTimers();

    player.src = clip.local || recorded.base + clip.src;
    // Loading a source resets playbackRate to defaultPlaybackRate.
    player.defaultPlaybackRate = player.playbackRate = currentRate();
    var started = player.play();
    if (started) started['catch'](fallBack);

    watchdogTimer = setTimeout(function () { if (!utteranceStarted) fallBack(); }, 10000);

    var shown = -1;
    clipTimer = setInterval(function () {
      if (!mine() || !utteranceStarted) return;
      var at = Math.floor(convert(clip, text.length, player.currentTime, 1));
      // Back to the start of the word: this position may be handed to the
      // browser voice, which would otherwise begin in the middle of one.
      at = Math.max(offset, text.lastIndexOf(' ', at) + 1);
      if (at === shown) return;
      shown = lastCharIndex = at;
      highlight(el, at, !clip.w);
    }, 80);
  }

  // ------------------------------------------------------------------ speaking

  function speakBlock(index, offset, attempt, noClip) {
    offset = offset || 0;
    var thisAttempt = attempt || 0;

    var el = blocks[index];
    var full = textOf(el);
    var text = offset > 0 ? full.slice(offset) : full;

    if (!SAYABLE.test(text)) { advance(index); return; }
    notify('');

    baseOffset = offset;
    lastCharIndex = offset;
    utteranceStarted = false;
    sawBoundary = false;
    // The cached sentence range is in THIS block's coordinates, so it must die
    // with the block. Advancing normally (onend -> next block) never goes
    // through stop(), and a stale range starting at 0 — which every heading and
    // single-sentence block leaves behind — would swallow the recompute.
    sentenceStart = -1;
    sentenceEnd = -1;

    var clip = noClip ? null : clipFor(index);
    if (clip) { playClip(index, el, full, offset, clip, thisAttempt); return; }
    if (!noClip && usingRecorded() && recorded.live) { waitForClip(index, offset, thisAttempt); return; }
    // Locked phone and no recording of this block: the browser voice would be mute.
    if (!noClip && usingRecorded() && outOfSight()) { pauseAt(index, offset); return; }

    // Without a voice of its own the browser would use the system's, which may be online.
    if (onlyLocal && !voices.length) { pauseAt(index, offset, ui('noVoice')); return; }

    var u = new Utterance(text);
    activeUtterance = u;

    var voice = selectedVoice();
    if (voice) { u.voice = voice; u.lang = voice.lang; }

    var rateSel = document.getElementById('tts-rate');
    if (rateSel) u.rate = parseFloat(rateSel.value);

    u.onstart = function () {
      utteranceStarted = true;
      if (currentIndex !== index) return;
      enterBlock(index, el);
      // If no word boundary arrives shortly, this voice does not report them
      // (typical of remote voices). Shade the whole block so the reader still
      // shows where it is instead of looking frozen.
      if (boundaryProbe) clearTimeout(boundaryProbe);
      boundaryProbe = setTimeout(function () {
        if (!sawBoundary && isSpeaking && !isPaused && activeUtterance === u) {
          el.classList.add('tts-block-active');
          showParagraphMode(true);
        }
      }, 800);
    };

    u.onboundary = function (ev) {
      if (activeUtterance !== u || (ev.name && ev.name !== 'word')) return;
      if (!sawBoundary) showParagraphMode(false);
      sawBoundary = true;
      if (boundaryProbe) { clearTimeout(boundaryProbe); boundaryProbe = null; }
      el.classList.remove('tts-block-active');
      lastCharIndex = baseOffset + ev.charIndex;
      highlight(el, lastCharIndex);
    };

    // A cancelled utterance can still deliver a LATE onend/onerror after we have
    // moved on to a new one (watchdog retry, stall recovery, rate change).
    // Without this identity check the stale handler passes the guards below —
    // same block, still speaking — and advances the index, skipping a block.
    u.onend = function () {
      if (activeUtterance !== u) return;
      stopTimers();
      if (!isSpeaking || isPaused || currentIndex !== index) return;
      advance(index);
    };

    u.onerror = function (ev) {
      if (activeUtterance !== u) return;
      stopTimers();
      // The browser wants a tap first. Pause and wait for it: moving on would
      // drop this block, and then every one after it, in silence.
      if (ev && ev.error === 'not-allowed' && isSpeaking && !isPaused) { togglePlay(); return; }
      if (!isSpeaking || isPaused || currentIndex !== index) return;
      clearHandlers(u);
      // From the last word that was heard, if any was.
      voiceFailed(index, lastCharIndex, lastCharIndex > offset ? 0 : thisAttempt, noClip);
    };

    isSpeaking = true;
    isPaused = false;
    setPlayButton('playing');
    synth.speak(u);

    stopTimers();

    // Slow is not lost. An Edge Natural voice was measured at 2.9 s
    // (2026-12-24) and the voices of Windows at up to 3.1 s (2026-12-27);
    // cancelling them at 0.8 s, as this used to do, starts the wait again and
    // the voice never begins. While it prepares, the browser says that it is
    // speaking or pending. When it says neither, Chromium has dropped the
    // request, and only making it again helps.
    var waited = 0, remote = isRemoteVoice(voice);

    watchdogTimer = setTimeout(function check() {
      if (utteranceStarted || activeUtterance !== u || !isSpeaking || isPaused) return;
      waited += 800;
      if (waited < 8000 && (remote || synth.speaking || synth.pending)) { watchdogTimer = setTimeout(check, 800); return; }
      clearHandlers(u);
      // The retry count travels as an ARGUMENT. A module-level flag would be
      // reset by the very speakBlock call it is meant to limit, turning
      // "retry once, then stop" into an endless retry loop.
      voiceFailed(index, offset, thisAttempt, noClip);
    }, 800);

    // The id is captured in a local, not read back from the module variable: a
    // later utterance reassigns `stallInterval`, and a stale callback clearing
    // the module variable would kill the CURRENT timer while leaving its own
    // running. Unreachable today, because stopTimers() runs before each new
    // pair is armed, but it is the kind of coupling that breaks on the next
    // edit rather than on this one.
    var myStall = setInterval(function () {
      if (!isSpeaking || isPaused || activeUtterance !== u) { clearInterval(myStall); return; }
      if (!utteranceStarted || synth.speaking || synth.pending) return;
      clearInterval(myStall);
      clearHandlers(u);
      // Only resume mid-block if a boundary actually reported progress. With a
      // voice that never fires onboundary, lastCharIndex still equals
      // baseOffset, and resuming there would replay this block every few
      // seconds, forever.
      if (lastCharIndex > baseOffset) {
        speakBlock(index, lastCharIndex, 0, noClip);
      } else {
        advance(index);
      }
    }, 3000);
    stallInterval = myStall;   // so stopTimers() can still cancel it
  }

  function startFrom(index, offset, now) {
    if (dismissed) return;   // closed is closed: a button on the headphones still gets here
    var off = offset || 0;
    stop(false);
    unlockPlayer();        // after stop(), which would abort it
    lastCharIndex = off;   // stop() cleared it; a pause inside the debounce
                           // window must resume at the requested word
    if (!blocks.length) collectBlocks();
    if (index < 0) index = 0;
    if (index >= blocks.length) { currentIndex = 0; setPlayButton('idle'); return; }
    currentIndex = index;
    setPlayButton('playing');      // at once: the voice may take seconds to begin

    if (startTimer) clearTimeout(startTimer);
    // From the lock screen: a phone may suspend the page during a silent wait.
    if (now) { speakBlock(currentIndex, off); return; }
    // Small debounce: rapid clicks on next/prev otherwise pile cancel+speak
    // pairs onto the Chromium queue, which is exactly what makes it drop them.
    startTimer = setTimeout(function () {
      startTimer = null;
      speakBlock(currentIndex, off);
    }, 100);
  }

  function togglePlay() {
    if (dismissed) return;
    // A start scheduled by the debounce counts as playing: otherwise a click
    // inside that window sees isSpeaking === false, falls through to the else
    // branch, and silently discards the word the reader had clicked.
    var pending = startTimer !== null;

    if ((isSpeaking || pending) && !isPaused) {
      isPaused = true;
      if (startTimer) { clearTimeout(startTimer); startTimer = null; }
      stopTimers();
      clearHandlers(activeUtterance);
      silence();
      setPlayButton('paused');
      announce(ui('paused'));
    } else if (isPaused) {
      isPaused = false;
      announce(ui('resuming'));
      unlockPlayer();
      speakBlock(currentIndex, lastCharIndex);
    } else {
      announce(ui('reading'));
      startFrom(currentIndex, 0);
    }
  }

  function stop(resetIndex) {
    showParagraphMode(false);
    if (resetIndex === undefined) resetIndex = true;
    var wasReading = isSpeaking || startTimer !== null;
    isSpeaking = false;
    isPaused = false;
    stopTimers();
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    clearHandlers(activeUtterance);
    activeUtterance = null;
    silence();
    clearAllHighlight();
    if (resetIndex) currentIndex = 0;
    lastCharIndex = 0;
    baseOffset = 0;
    sentenceStart = -1;
    sentenceEnd = -1;
    setPlayButton('idle');
    updateStatus();
    notify('');
    // Every start and every jump goes through here first (resetIndex false), and
    // "Stopped" would then be the last thing a screen reader is told.
    if (resetIndex && wasReading) announce(ui('stopped'));
  }

  // Stopped by the reader, or at the end of the text: next time, from the top.
  function finish() {
    stop();
    rememberPlace(null);
  }

  /*
   * Where the reading was, so that a long chapter can go on tomorrow. Only a hash
   * and a position per page, in this browser, for the last 50 pages; never text.
   * Nothing moves on arrival: the Play button says "Resume" and starts there, and
   * Stop goes back to the top.
   */
  function rememberPlace(index) {
    var places = {};
    try { places = JSON.parse(readStored(PLACES_KEY)) || {}; } catch (e) {}
    var page = window.location.pathname;
    delete places[page];           // so that it goes back in as the newest
    if (index) places[page] = [index, textKey(textOf(blocks[index]))];
    Object.keys(places).slice(0, -50).forEach(function (old) { delete places[old]; });
    writeStored(PLACES_KEY, JSON.stringify(places));
  }

  function recallPlace() {
    var place = null;
    try { place = JSON.parse(readStored(PLACES_KEY))[window.location.pathname]; } catch (e) {}
    if (!place) return;
    // The page may have been edited since. A few blocks around are tried, not all:
    // each one looked at has its words wrapped.
    for (var d = 0; d <= 10; d++) {
      for (var sign = 1; sign >= -1; sign -= 2) {
        var el = blocks[place[0] + sign * d];
        if (!el || textKey(textOf(el)) !== place[1]) continue;
        currentIndex = place[0] + sign * d;
        setKeyboardCursor(currentIndex, false);
        setPlayButton('idle');
        return;
      }
    }
  }

  function restartHere() {
    // Rate and voice can only change by re-speaking. Capture the position
    // first: startFrom -> stop clears lastCharIndex.
    if (!isSpeaking || isPaused) return;
    // A recording changes speed in place, without the seam a restart leaves.
    if (activeClip && player && usingRecorded()) { player.playbackRate = currentRate(); return; }
    startFrom(currentIndex, lastCharIndex);
  }

  // ------------------------------------------------------------------ the bar

  function setPlayButton(state) {
    if (navigator.mediaSession) {
      navigator.mediaSession.playbackState = state === 'idle' ? 'none' : state;
    }
    var btn = document.getElementById('tts-play');
    if (!btn) return;
    var icon = btn.querySelector('.tts-icon');
    var label = btn.querySelector('.tts-label');
    if (state === 'playing') {
      icon.textContent = '⏸'; label.textContent = ui('pause');
      btn.classList.add('tts-playing');
    } else {
      icon.textContent = '▶';
      label.textContent = ui(state === 'paused' || currentIndex > 0 ? 'resume' : 'play');
      btn.classList.remove('tts-playing');
    }
    // The pulsing dot marks speech in progress, so it belongs to the bar rather
    // than to the button: pause has to stop it, and pause leaves the button
    // looking like play again.
    var bar = document.getElementById('tts-reader-bar');
    if (bar) bar.classList.toggle('tts-bar-playing', state === 'playing');
  }

  function updateStatus() {
    var s = document.getElementById('tts-status');
    if (!s) return;
    s.textContent = (isSpeaking && blocks.length)
      ? (currentIndex + 1) + '/' + blocks.length
      : '';
  }

  // For everyone, on the bar and aloud: what the reader has to know or do.
  function notify(message) {
    var n = document.getElementById('tts-notice');
    if (!n || n.textContent === message) return;
    n.textContent = message;
    if (message) announce(message);
  }

  function buildBar() {
    if (document.getElementById('tts-reader-bar')) return;

    var bar = document.createElement('div');
    bar.id = 'tts-reader-bar';
    // Not `toolbar`: that role promises arrow keys between the buttons.
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', ui('bar'));
    bar.setAttribute('lang', uiLang());

    var left = document.createElement('div');
    left.className = 'tts-group';

    // Purely decorative, so it is hidden from the accessibility tree: the
    // playing state already reaches a screen reader through the play button's
    // label and the live region.
    var dot = document.createElement('span');
    dot.className = 'tts-dot';
    dot.setAttribute('aria-hidden', 'true');
    left.appendChild(dot);

    var play = document.createElement('button');
    play.id = 'tts-play';
    play.type = 'button';
    ['tts-icon', 'tts-label'].forEach(function (name) {
      var part = document.createElement('span');
      part.className = name;
      play.appendChild(part);
    });
    play.firstChild.textContent = '▶';
    play.firstChild.setAttribute('aria-hidden', 'true');
    play.lastChild.textContent = ui('play');
    play.addEventListener('click', togglePlay);

    var prev = mkButton('⏮', ui('prev'), function () {
      startFrom(Math.max(0, currentIndex - 1), 0);
    });
    var next = mkButton('⏭', ui('next'), function () {
      startFrom(Math.min(blocks.length - 1, currentIndex + 1), 0);
    });
    var stopBtn = mkButton('⏹', ui('stop'), finish);
    stopBtn.id = 'tts-stop';

    left.appendChild(play);
    left.appendChild(prev);
    left.appendChild(next);
    left.appendChild(stopBtn);

    var status = document.createElement('span');
    status.id = 'tts-status';
    status.className = 'tts-status';

    var right = document.createElement('div');
    right.className = 'tts-group';

    var rateLabel = document.createElement('label');
    rateLabel.textContent = ui('rate');
    rateLabel.setAttribute('for', 'tts-rate');
    var rate = document.createElement('select');
    rate.id = 'tts-rate';
    var savedRate = readStored(RATE_KEY);
    ['0.75', '0.85', '1', '1.15', '1.25', '1.5', '1.75', '2'].forEach(function (v) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = (v === '1' ? '1.0' : v) + '×';
      if (v === (savedRate || '1')) o.selected = true;
      rate.appendChild(o);
    });
    rate.addEventListener('change', function () {
      writeStored(RATE_KEY, rate.value);
      restartHere();
    });

    var langLabel = document.createElement('label');
    langLabel.textContent = ui('lang');
    langLabel.setAttribute('for', 'tts-lang');
    var lang = document.createElement('select');
    lang.id = 'tts-lang';
    lang.addEventListener('change', function () {
      writeStored(LANG_KEY, lang.value);
      populateVoices();
    });

    var voiceLabel = document.createElement('label');
    voiceLabel.textContent = ui('voice');
    voiceLabel.setAttribute('for', 'tts-voice');
    var voice = document.createElement('select');
    voice.id = 'tts-voice';
    voice.addEventListener('change', function () {
      // Two separate memories: picking the recording on one page must not erase
      // the browser voice the reader likes on pages that have none.
      if (recorded) writeStored(RECORDED_KEY, isRecorded(voice.value) ? voice.value : 'false');
      if (!isRecorded(voice.value)) {
        chosenVoice = voice.value;
        writeStored(VOICE_KEY, voice.value);
      }
      if (isSpeaking && !isPaused) startFrom(currentIndex, lastCharIndex);
    });

    var pace = document.createElement('div');
    pace.className = 'tts-pace';
    pace.appendChild(status);
    pace.appendChild(rateLabel);
    pace.appendChild(rate);
    right.appendChild(pace);
    right.appendChild(buildOptsMenu(langLabel, lang, voiceLabel, voice));
    var close = mkButton('×', ui('close'), function () { setDismissed(true); });
    close.id = 'tts-close';
    right.appendChild(close);

    /*
     * The live region. Visually hidden, never focusable, `polite` so it waits
     * for a gap instead of cutting the screen reader off mid-word. It carries
     * only state changes (see announce): the block counter next to it is
     * deliberately NOT live.
     */
    var announcer = document.createElement('div');
    announcer.id = 'tts-announcer';
    announcer.className = 'tts-sr-only';
    announcer.setAttribute('aria-live', 'polite');
    announcer.setAttribute('aria-atomic', 'true');
    bar.appendChild(announcer);

    var notice = document.createElement('div');
    notice.id = 'tts-notice';
    bar.appendChild(notice);

    bar.appendChild(left);
    bar.appendChild(right);
    document.body.appendChild(bar);

    var reopen = mkButton('▶', ui('reopen'), function () { setDismissed(false); });
    reopen.id = 'tts-reopen';
    reopen.setAttribute('lang', uiLang());
    document.body.appendChild(reopen);

    /*
     * Trigger the slide-in on the NEXT animation frame.
     *
     * Adding the class in this same frame would not animate: the browser has
     * not recalculated style between appendChild and the class landing, so
     * there is no "before" state to transition from and the bar would simply
     * appear. rAF gives it that frame. Measuring for syncBarPadding above is
     * unaffected — transforms do not change layout metrics.
     */
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () { bar.classList.add('tts-bar-in'); });
    } else {
      bar.classList.add('tts-bar-in');
    }
  }

  /*
   * Visitors did not choose this player, so they must be able to send it away.
   *
   * Closed means inert, not just hidden: no speech behind an invisible bar, no
   * click or shortcut that starts one, no Tab stop on a reading cursor nobody
   * can see. The choice is remembered, and a small button brings the bar back.
   */
  function setDismissed(value) {
    if (value) stop(false);        // keeps the place, for when it comes back
    dismissed = value;
    writeStored(DISMISSED_KEY, value ? 'true' : 'false');
    applyDismissed();
    // The button that was just used is now hidden: hand its focus to the other.
    document.getElementById(value ? 'tts-reopen' : 'tts-play').focus();
  }

  function applyDismissed() {
    document.body.classList.toggle('tts-reader-active', !dismissed);
    document.body.classList.toggle('tts-dismissed', dismissed);
    applyClickMode();
    var cursor = blocks[keyboardBlockIndex];
    if (cursor) cursor.setAttribute('tabindex', dismissed ? '-1' : '0');
    syncBarPadding();
  }

  /*
   * Reserve exactly as much space at the foot of the document as the bar
   * occupies. A fixed value cannot work: the bar wraps its controls, so its
   * height depends on viewport width and font size, and on a narrow phone it
   * grows past any constant and covers the last line of text.
   */
  function syncBarPadding() {
    var bar = document.getElementById('tts-reader-bar');
    if (!bar) return;
    document.body.style.paddingBottom = dismissed ? '' : (bar.offsetHeight + 12) + 'px';
  }

  function watchBarSize() {
    var bar = document.getElementById('tts-reader-bar');
    if (!bar) return;
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(syncBarPadding).observe(bar);
    } else {
      var t = null;
      window.addEventListener('resize', function () {
        if (t) clearTimeout(t);
        t = setTimeout(syncBarPadding, 150);
      });
    }
  }

  // Keep the cue between consecutive blocks: the 800 ms probe runs on each
  // one. A late word, a recording or Stop clears it without touching errors.
  function showParagraphMode(active) {
    var help = document.getElementById('tts-paragraph-help');
    if (!help || help.hidden === !active) return;
    help.hidden = !active;
    var button = document.getElementById('tts-options');
    button.classList.toggle('tts-paragraph', active);
    button.title = ui('menu') + (active ? ' · ' + ui('paragraph') : '');
    button.setAttribute('aria-label', button.title);
  }

  /* The ⚙ menu: one checkbox per kind of content that can be left unspoken. */
  function buildOptsMenu(langLabel, lang, voiceLabel, voice) {
    var wrap = document.createElement('div');
    wrap.className = 'tts-opts';

    var toggle = mkButton('⚙', ui('menu'), function (e) {
      e.stopPropagation();
      var open = wrap.classList.toggle('tts-opts-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && !help.hidden) {
        voicesSection.open = true;
        panel.scrollTop = 0;
      }
    });
    toggle.id = 'tts-options';
    toggle.setAttribute('aria-controls', 'tts-options-panel');
    toggle.setAttribute('aria-expanded', 'false');

    var panel = document.createElement('div');
    panel.id = 'tts-options-panel';
    panel.className = 'tts-opts-panel';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', ui('menu'));

    function section(key) {
      var group = document.createElement('details');
      group.setAttribute('name', 'tts-reader-options');
      var title = document.createElement('summary');
      title.className = 'tts-opts-title';
      title.textContent = ui(key);
      group.appendChild(title);
      panel.appendChild(group);
      return group;
    }

    var help = document.createElement('p');
    help.id = 'tts-paragraph-help';
    help.className = 'tts-opts-note';
    help.textContent = ui('paragraphHelp');
    help.hidden = true;
    panel.appendChild(help);

    var voicesSection = section('voice');
    voicesSection.open = true;
    voicesSection.appendChild(langLabel);
    voicesSection.appendChild(lang);
    voicesSection.appendChild(voiceLabel);
    voicesSection.appendChild(voice);

    var reading = section('whatToRead');

    Object.keys(DEFAULT_OPTS).forEach(function (key) {
      var id = 'tts-opt-' + key;
      var row = document.createElement('label');
      row.setAttribute('for', id);

      var box = document.createElement('input');
      box.type = 'checkbox';
      box.id = id;
      box.checked = !!opts[key];
      box.addEventListener('change', function () {
        opts[key] = box.checked;
        applyOpts();
      });

      row.appendChild(box);
      row.appendChild(document.createTextNode(' ' + ui(key)));
      reading.appendChild(row);
    });

    var note = document.createElement('p');
    note.className = 'tts-opts-note';
    note.textContent = ui('citationsNote');
    reading.appendChild(note);

    /*
     * Click-to-read lives HERE and not on the bar: space is scarce on a
     * narrow screen, and this is a set-once preference, not something
     * touched while reading. It is also separated from the checkboxes above by a
     * rule, because it answers a different question — those say what is spoken,
     * this says how reading starts.
     */
    var interaction = section('interaction');

    var clickRow = document.createElement('label');
    clickRow.setAttribute('for', 'tts-opt-click');
    var clickBox = document.createElement('input');
    clickBox.type = 'checkbox';
    clickBox.id = 'tts-opt-click';
    clickBox.checked = clickToRead;
    clickBox.addEventListener('change', function () {
      clickToRead = clickBox.checked;
      writeStored(CLICK_KEY, clickToRead ? 'true' : 'false');
      applyClickMode();
    });
    clickRow.appendChild(clickBox);
    clickRow.appendChild(document.createTextNode(' ' + ui('click')));
    interaction.appendChild(clickRow);

    var clickNote = document.createElement('p');
    clickNote.className = 'tts-opts-note';
    clickNote.textContent = ui('clickNote');
    interaction.appendChild(clickNote);

    var localRow = document.createElement('label');
    localRow.setAttribute('for', 'tts-opt-local');
    var localBox = document.createElement('input');
    localBox.type = 'checkbox';
    localBox.id = 'tts-opt-local';
    localBox.checked = onlyLocal;
    localBox.addEventListener('change', function () {
      onlyLocal = localBox.checked;
      writeStored(LOCAL_KEY, onlyLocal ? 'true' : 'false');
      var from = selectedVoice();
      populateVoices();
      if (onlyLocal && isRemoteVoice(from)) restartHere();
    });
    localRow.appendChild(localBox);
    localRow.appendChild(document.createTextNode(' ' + ui('onlyLocal')));
    voicesSection.appendChild(localRow);

    var localNote = document.createElement('p');
    localNote.className = 'tts-opts-note';
    localNote.textContent = ui('onlyLocalNote');
    voicesSection.appendChild(localNote);

    wrap.appendChild(toggle);
    wrap.appendChild(panel);

    // Click anywhere else closes it, but not a click inside the panel itself,
    // which would shut the menu on every checkbox tick.
    function closeMenu() {
      wrap.classList.remove('tts-opts-open');
      toggle.setAttribute('aria-expanded', 'false');
    }
    document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) closeMenu(); });
    // Tabbing out of it too: left open, it covers the text.
    wrap.addEventListener('focusout', function (e) {
      if (e.relatedTarget && !wrap.contains(e.relatedTarget)) closeMenu();
    });

    // Escape closes it too, and hands focus BACK to the ⚙ button. Without the
    // focus return, dismissing the menu from the keyboard drops the caret at the
    // top of the document and the reader has to Tab all the way back.
    wrap.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      if (!wrap.classList.contains('tts-opts-open')) return;
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      toggle.focus();
    });

    return wrap;
  }

  function mkButton(glyph, title, handler) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = glyph;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', handler);
    return b;
  }

  /*
   * The PRIMARY subtag of a language code, normalised.
   *
   * Filtering on the full code would split `pt-BR` from `pt-PT` and `en-US`
   * from `en-GB`, leaving the reader of a Portuguese document unable to see
   * half the Portuguese voices. Some engines also report `pt_BR` with an
   * underscore, which no amount of comparing against `pt-BR` will ever match.
   */
  function primaryLang(code) {
    return String(code || '').replace('_', '-').split('-')[0].toLowerCase();
  }

  /*
   * The language a text is actually written in, or '' when unsure.
   *
   * Counting function words is crude and enough: it only has to separate a few
   * languages over a passage, and it says nothing unless one clearly wins. Words
   * Portuguese and Spanish share (que, para, por, se) are left out: they once made
   * a Portuguese heading count as Spanish.
   *
   * A page declared in any OTHER language is taken at its word: French or German
   * share enough of these words to be mistaken for one of the three.
   */
  var FUNCTION_WORDS = {
    pt: /^(não|uma|um|dos|das|do|da|com|os|em|na|nas|nos|ao|são|é|pela|pelo|mais|seu|sua)$/,
    en: /^(the|and|of|to|that|with|is|are|for|this|from|by|which|on|was|not|it)$/,
    es: /^(el|los|las|una|un|del|con|en|es|y|al|más|son|pero|su)$/
  };

  function guessLang(text) {
    var declared = primaryLang(document.documentElement.getAttribute('lang'));
    if (declared && !FUNCTION_WORDS[declared]) return '';
    var words = String(text || '').toLowerCase().split(/[^a-z\u00E0-\u00FF]+/);
    var best = '', top = 0, second = 0;
    Object.keys(FUNCTION_WORDS).forEach(function (code) {
      var hits = 0;
      words.forEach(function (w) { if (FUNCTION_WORDS[code].test(w)) hits++; });
      if (hits > top) { second = top; top = hits; best = code; }
      else if (hits > second) second = hits;
    });
    return (top >= 5 && top >= 1.5 * second) ? best : '';
  }

  /*
   * The text outranks the `lang` attribute. Quarto writes `lang="en"` whenever a
   * document does not declare one, so the attribute is often a default and not a
   * statement: 159 of the 169 pages of the site this player was made for were
   * Portuguese labelled `en`, and opened with an English voice reading them.
   */
  var cachedDocLang = null;
  function documentLang() {
    if (cachedDocLang === null) {
      var root = document.querySelector('main') || document.body;
      cachedDocLang = guessLang((root.textContent || '').slice(0, 20000)) ||
        primaryLang(document.documentElement.getAttribute('lang'));
    }
    return cachedDocLang;
  }

  /*
   * The voice to start with when the reader has not chosen one: the document's
   * language first, then quality. The browser's `default` flag comes last on
   * purpose — it marks the SYSTEM voice, and letting it win is what made Edge
   * open on "Microsoft David" with its Natural voices sitting unused below.
   */
  function bestVoice(list) {
    var region = String(navigator.language || '').replace('_', '-').toLowerCase();
    var best = null, top = -1;
    list.forEach(function (v) {
      var code = String(v.lang).replace('_', '-').toLowerCase();
      var score = (primaryLang(v.lang) === documentLang() ? 100 : 0) +
        (v.name.indexOf('Natural') !== -1 ? 40 : isRemoteVoice(v) ? 20 : 0) +
        (code === region ? 4 : (code === 'pt-br' || code === 'en-us') ? 2 : 0) +
        (v['default'] ? 1 : 0);
      if (score > top) { top = score; best = v; }
    });
    return best;
  }

  /*
   * Fill the language <select> from the voices the browser actually has, and
   * decide which one starts selected.
   *
   * 'all' is not a convenience, it is a safety valve for when the language is
   * detected wrongly or no voice exists for it. The document language is honoured just when voices for it exist; otherwise the
   * filter opens rather than showing an empty list.
   */
  function populateLanguages() {
    var sel = document.getElementById('tts-lang');
    if (!sel) return 'all';

    var seen = {};
    var codes = [];
    voices.forEach(function (v) {
      var code = primaryLang(v.lang);
      if (code && !seen[code]) { seen[code] = true; codes.push(code); }
    });
    codes.sort();

    var stored = readStored(LANG_KEY);
    var chosen = 'all';
    if (stored && (stored === 'all' || seen[stored])) chosen = stored;
    else if (!stored && seen[documentLang()]) chosen = documentLang();

    sel.textContent = '';
    var all = document.createElement('option');
    all.value = 'all';
    all.textContent = ui('allLangs');
    sel.appendChild(all);
    codes.forEach(function (code) {
      var o = document.createElement('option');
      o.value = code;
      o.textContent = code;
      sel.appendChild(o);
    });
    sel.value = chosen;
    return chosen;
  }

  // The reader's own choice, kept apart from the <select>. The list is rebuilt
  // whenever the browser announces more voices, and online ones often arrive
  // late; trusting `sel.value` then would turn the stand-in picked for the first,
  // incomplete list into the choice, and the remembered voice would be lost.
  var chosenVoice = readStored(VOICE_KEY) || '';

  function populateVoices() {
    voices = synth.getVoices().filter(function (v) { return !onlyLocal || !isRemoteVoice(v); });
    var sel = document.getElementById('tts-voice');
    if (!sel) return;

    var filter = populateLanguages();
    // What the reader is hearing right now outranks anything stored: a voice
    // change is only wanted when the reader asks for one.
    var active = '';
    if (isSpeaking && !isPaused) {
      if (usingRecorded()) active = sel.value;
      else if (activeUtterance && activeUtterance.voice) active = voiceKey(activeUtterance.voice);
    }

    var shown = voices.filter(function (v) {
      return filter === 'all' || primaryLang(v.lang) === filter;
    });

    /*
     * The voice being spoken stays listed even when the filter excludes it.
     *
     * Narrowing the language while a pt-BR voice is mid-paragraph would
     * otherwise drop it from the list, and the <select> would fall to whatever
     * option happened to be first — silently reassigning the voice under a
     * running utterance. Filtering is a browsing action; it must never
     * interrupt or change what is being read.
     */
    var keepsActive = shown.some(function (v) { return voiceKey(v) === active; });
    if (active && !isRecorded(active) && !keepsActive) {
      voices.forEach(function (v) { if (voiceKey(v) === active) shown.unshift(v); });
    }

    // Voices of the document's language first — the old rule put English first
    // unconditionally, which stopped making sense once the language could be
    // chosen. Within a group the browser's own order is kept.
    var docLang = documentLang();
    var preferred = shown.filter(function (v) { return primaryLang(v.lang) === docLang; });
    var rest = shown.filter(function (v) { return primaryLang(v.lang) !== docLang; });
    var ordered = preferred.concat(rest);

    sel.textContent = '';
    // The recording is listed whatever the language filter says: it belongs to
    // this page, so it is already in the page's language.
    function offer(value, label) {
      var rec = document.createElement('option');
      rec.value = value;
      rec.textContent = '★ ' + label;
      sel.appendChild(rec);
    }
    if (recorded) {
      if (recorded.made || !recorded.voices.length) offer(RECORDED, ui('recording') + recorded.label);
      // "Kore (feminina)": the first word is the name, all of it is the label.
      recorded.voices.forEach(function (v) { offer(RECORDED + ':' + v.split(' ')[0], 'Google ' + v); });
    }
    ordered.forEach(function (v) {
      var o = document.createElement('option');
      o.value = voiceKey(v);
      o.textContent = v.name + ' (' + v.lang + ')' +
        (isRemoteVoice(v) && !/online/i.test(v.name) ? ' · ' + ui('online') : '');
      sel.appendChild(o);
    });

    var fallback = bestVoice(ordered);
    var candidates = [active,
      recorded && isRecorded(readStored(RECORDED_KEY)) ? readStored(RECORDED_KEY) : '',
      recorded && readStored(RECORDED_KEY) !== 'false' ? sel.options[0].value : '',
      chosenVoice, fallback ? voiceKey(fallback) : ''];
    for (var i = 0; i < candidates.length; i++) {
      if (!candidates[i]) continue;
      sel.value = candidates[i];              // stays '' if it is not in the list
      if (sel.value === candidates[i]) break;
    }
  }

  // ------------------------------------------------------------------- events

  function onPointerOver(e) {
    // Prepare the block under the pointer so that, by the time a click lands,
    // its words already carry offsets and click-to-word is an exact lookup.
    if (!clickToRead || dismissed) return;
    var el = e.target.closest ? e.target.closest('.tts-readable') : null;
    if (el && !el.dataset.ttsPrepared && blocks.indexOf(el) !== -1) ensurePrepared(el);
  }

  /*
   * Reflect click-to-read in the cursor.
   *
   * A class on <body> and not a change to `.tts-readable`: collectBlocks()
   * re-adds that class on every re-collection, so removing it would be a fix
   * that quietly undoes itself the next time a ⚙ option changes. The body class
   * survives because nothing else touches it.
   *
   * This deliberately does NOT go through applyOpts(): what starts the reading
   * has no bearing on what gets spoken, and running the full stop + unwrap +
   * re-collect cycle would kill playback to change a cursor.
   */
  function applyClickMode() {
    document.body.classList.toggle('tts-click-disabled', !clickToRead || dismissed);
  }

  function onClick(e) {
    if (!clickToRead || dismissed) return;

    // Never hijack interactive elements — citation links above all, which must
    // navigate to the bibliography rather than start the reader.
    //
    // `summary`, NOT `details`: a collapsible Quarto callout is a <details>
    // wrapping its whole body, so excluding the container swallowed every word
    // inside it. Only the disclosure control itself must be left alone.
    // `code` is likewise absent: inline code sits in ordinary prose and should
    // be clickable like any other word. `pre` stays, for code blocks.
    if (e.target.closest('#tts-reader-bar, a, button, input, select, textarea, summary, pre')) return;

    var sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;   // user is selecting text

    var el = e.target.closest('.tts-readable');
    if (!el) return;
    var index = blocks.indexOf(el);
    if (index === -1) return;

    ensurePrepared(el);
    // Without a pointer passing over it first, the words did not exist when the
    // click was aimed: ask again what is under it.
    var word = e.target.closest('.tts-word') || document.elementFromPoint(e.clientX, e.clientY);
    word = word && word.closest('.tts-word');
    var offset = (word && el.contains(word)) ? (parseInt(word.dataset.offset, 10) || 0) : 0;
    // A click also plants the reading cursor, so switching from mouse to
    // keyboard mid-document continues from the paragraph just clicked.
    setKeyboardCursor(index, false);
    startFrom(index, offset);
  }

  function isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' ||
      tag === 'OPTION' || !!el.isContentEditable;
  }

  function adjustRate(step) {
    var sel = document.getElementById('tts-rate');
    if (!sel) return;
    var i = sel.selectedIndex + step;
    if (i < 0 || i >= sel.options.length) return;
    sel.selectedIndex = i;
    writeStored(RATE_KEY, sel.value);
    announce(ui('rateNow') + sel.options[i].textContent);
    restartHere();
  }

  /*
   * Keyboard control, in two layers.
   *
   * Bare arrows and Enter act ONLY while a readable block holds focus — that is
   * the composite-widget contract: the reader deliberately Tabbed into the
   * prose, so the arrows belong to the cursor there and to the page everywhere
   * else. preventDefault matters on those: without it the block scrolls under
   * the cursor AND the page scrolls too, moving twice per press.
   *
   * Everything else is Alt-based, and the modifier choice is not cosmetic.
   * Single-letter shortcuts (j/k/l, the usual choice in reading apps) are
   * swallowed whole by NVDA and JAWS in browse mode, where letters are
   * quick-navigation keys — the handler never sees the event, so they would be
   * dead keys for exactly the audience this is meant to serve. Space is the
   * page-scroll key and hijacking it breaks ordinary reading.
   *
   * Alt+Shift+Arrow, NOT Alt+Arrow, for previous/next: Alt+Left and Alt+Right
   * are Back and Forward in Chrome, Edge and Firefox on Windows, so binding
   * them would navigate away from the page mid-sentence. Shift takes the combo
   * out of the browser's reach.
   *
   * `e.code` rather than `e.key` for the letter and the full stop: Alt rewrites
   * `e.key` on several layouts (Alt+P is "π" on macOS), while `code` names the
   * physical key and stays put.
   */
  function onKeyDown(e) {
    if (dismissed || e.defaultPrevented || isTypingTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey) return;

    if (!e.altKey) {
      var focused = focusedBlockIndex();
      if (focused === -1 || e.shiftKey) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); setKeyboardCursor(focused + 1, true); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setKeyboardCursor(focused - 1, true); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        announce(ui('reading'));
        startFrom(focused, 0);
      }
      return;
    }

    if (!blocks.length) collectBlocks();

    if (e.shiftKey) {
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        setKeyboardCursor(keyboardBlockIndex + 1, false);
        startFrom(keyboardBlockIndex, 0);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setKeyboardCursor(keyboardBlockIndex - 1, false);
        startFrom(keyboardBlockIndex, 0);
      }
      return;
    }

    if (e.code === 'KeyP') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'Period' || e.code === 'NumpadDecimal') { e.preventDefault(); finish(); }
    else if (e.code === 'ArrowUp') { e.preventDefault(); adjustRate(1); }
    else if (e.code === 'ArrowDown') { e.preventDefault(); adjustRate(-1); }
  }

  /*
   * Tabbing or clicking into a different block moves the cursor with it, so the
   * arrows always continue from where the reader actually is rather than from
   * wherever the cursor was last parked.
   */
  function onFocusIn(e) {
    if (dismissed) return;
    var index = e.target && e.target.closest ? blocks.indexOf(e.target.closest('.tts-readable')) : -1;
    if (index !== -1 && index !== keyboardBlockIndex) setKeyboardCursor(index, false);
  }

  function init() {
    buildBar();
    watchBarSize();
    populateVoices();
    if (typeof synth.onvoiceschanged !== 'undefined') {
      synth.onvoiceschanged = populateVoices;
    }
    collectBlocks();
    recallPlace();
    applyDismissed();
    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    // Chromium keeps speaking after navigation unless told otherwise.
    // `pagehide`, not `beforeunload`, which also fires for downloads and mailto:
    // links, where the page stays.
    window.addEventListener('pagehide', function () { if (isSpeaking && !isPaused) togglePlay(); });
    // Back from the lock screen: show where the reading is by now.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || !isSpeaking || !blocks[currentIndex]) return;
      blocks[currentIndex].scrollIntoView({ behavior: 'auto', block: 'center' });
    });
    loadRecorded();
    // For tools/recorded-audio: it runs THIS file to find out what is spoken, so
    // the text sent to the provider and the text on the page cannot drift apart.
    if (typeof window.ttsReaderExtract === 'function') {
      window.ttsReaderExtract(blocks.map(textOf), { key: textKey, guessLang: guessLang, lang: documentLang() });
    }
  }

  // `defer` scripts are guaranteed to run before DOMContentLoaded, so the
  // listener alone would be enough today. The readyState check costs three
  // lines and makes the player immune to ever being loaded dynamically, where
  // the event would already have fired and the listener would never run.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
