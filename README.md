# tts-reader

A read-aloud player for Quarto HTML documents. It speaks the document with the
browser's built-in speech synthesis, highlights the word and sentence being
read, and lets you click any word to start from exactly there.

It is designed for **auditory reading and text review**: helping authors listen
to their own prose while drafting, as well as assisting dyslexic readers,
second-language learners, readers with visual fatigue or ADHD, and anyone who
prefers listening to long-form articles.

> [!NOTE]
> **Screen Readers Notice**: This extension is not a replacement for native
> screen readers (such as NVDA or JAWS) used by visually impaired users.
> Synthesizing speech over a running screen reader creates conflicting dual
> audio. Users of dedicated screen readers should keep their assistive software
> active instead.

## Install

```bash
quarto add mancano-tales/quarto-tts-reader
```

Then update later with:

```bash
quarto update mancano-tales/quarto-tts-reader
```

## Use

Add the filter to your document:

```yaml
---
title: "My chapter"
format: html
filters:
  - tts-reader
---
```

Starting in v2.0.0, registering `tts-reader` in `filters:` enables the player by default in HTML output.

### Disabling on publication (Kill Switch)

If you register `tts-reader` globally in `_quarto.yml` but want to exclude the player from a published site, use `tts-reader-enabled: false` or pass the command-line flag `-M tts-reader-enabled=false`:

```yaml
---
title: "Published Chapter"
format: html
filters:
  - tts-reader
tts-reader-enabled: false
---
```

```bash
# publish command with kill switch:
quarto render chapter.qmd --to html -M tts-reader-enabled=false
```

The filter also refuses to load outside HTML formats that support JavaScript,
so PDF and DOCX output is untouched whatever the flag says.

## Controls

| Control | What it does |
|---|---|
| Play / Pause | Starts, or pauses and resumes near the word where you stopped |
| ⏮ / ⏭ | Previous / next block |
| ⏹ | Stop and clear highlighting |
| Speed | 0.75× to 2×, keeps your place when changed, remembered per browser |
| Lang | Narrows the voice list to one language; `Todos` shows every voice |
| Voice | Any voice the browser exposes; keeps your place when changed, remembered per browser |
| Click a word | Starts reading from that word — can be switched off in the ⚙ menu |

The language filter groups by the primary subtag, so choosing `pt` shows both
`pt-BR` and `pt-PT` voices. It starts on the language the text is actually
written in (Portuguese, English and Spanish are recognised; any other declared
`lang` is trusted), because a document that never declared `lang:` gets
`lang="en"` from Quarto. Until you pick a voice, the player takes the best one
for that language: Microsoft Natural first, then other online voices. Online
voices send the text to their maker; pick a local one for confidential pages.
Changing the filter never interrupts
what is playing: the voice being spoken stays in the list even when the filter
excludes it, until you pick a different one.

Turning **click a word** off in the ⚙ menu lets you double-click to select and
copy text without the first click of the pair starting the reader. The keyboard
cursor keeps working either way.

Citation links, footnote markers and other interactive elements stay clickable —
clicking a link navigates, it does not start the reader. Footnote reference
numbers are excluded from the spoken text, so you will not hear a stray digit
read out mid-sentence.

### Keyboard

The whole player works without a mouse, including starting from a chosen point
in the text.

| Key | What it does |
|---|---|
| `Tab` into the text | Lands on the **reading cursor** — one stop for the whole document, not one per paragraph |
| `↑` / `↓` | Move the cursor to the previous / next paragraph (only while the cursor holds focus) |
| `Enter` | Start reading from the paragraph under the cursor |
| `Alt` + `P` | Play / Pause |
| `Alt` + `Shift` + `←` / `→` | Previous / next block |
| `Alt` + `.` | Stop |
| `Alt` + `↑` / `↓` | Faster / slower |
| `Esc` | Close the ⚙ menu and return focus to its button |

Two choices worth knowing about, because they are not the obvious ones. The
shortcuts use `Alt` rather than bare letters (`j`/`k`/`l`) because NVDA and JAWS
treat single letters as quick-navigation keys in browse mode and swallow them
before a page ever sees them — bare-letter shortcuts would be dead keys for
part of the intended audience. And previous/next is `Alt`+`Shift`+arrow rather
than `Alt`+arrow because `Alt`+`←` is Back in Chrome, Edge and Firefox, which
would navigate away from the page mid-sentence.

The reading cursor is a single Tab stop by design: a chapter holds thousands of
words and hundreds of paragraphs, and making each one focusable would bury the
page under Tab stops for the people who navigate by keyboard.

## Recorded audio (optional)

Pages can also play premium audio made once per paragraph and stored, with the
browser voice as the fallback for anything not recorded. The voice comes
from Google or Azure, with a key of your own that never reaches the page, or from
free voices that run on your own computer. Step-by-step guide:
[tools/recorded-audio](tools/recorded-audio/README.md).

| Metadata | What it does |
|---|---|
| `tts-reader-audio` | Address where the recordings live |
| `tts-reader-live` | Address, on the same site and **behind a login**, that records missing paragraphs on demand |
| `tts-reader-voices` | Voices that server offers in the menu, such as `"Kore (feminina), Charon (masculina)"` |

On a phone, recorded audio is meant to go on with the screen locked, with pause and
previous/next block on the lock screen: the next two minutes are kept in memory.
The browser's own voices stop when the screen locks, and closing the page always
stops the reading.

Without them, nothing changes. **Natural voices exist only in Microsoft Edge**;
Chrome lists Windows' and Google's own.

## The listening version

A page made to be read is not a script to be heard. By default the player
adapts what it says, and changes nothing on screen. "Adaptar para ouvir", in the
⚙ menu, turns this off.

| On the page | What is heard |
|---|---|
| `[pp. 797–798]`, `(§3)`, URLs and DOIs | Nothing |
| `(Muller & Kogan, 2010)` typed as plain text | Nothing, unless "Citações" is on |
| `Evans (1995) argues`, `(after 1989)` | Read: the sentence needs them |
| BibTeX entry and its callout, date, section number | Nothing |
| A full reference as the subtitle | Author and year |
| A table | One row at a time, as sentences. Column names in the first row; afterwards only before numbers and long cells |

A folded callout opens when the reading reaches it. Tables with merged cells are
read cell by cell. The rules can be wrong: `(Diadema, 1982)` looks like a
citation. When they are, or when a passage deserves its own wording, say so in
the document:

```markdown
A drop of [7.3 p.p.]{tts="seven point three percentage points"}.

::: {tts="The table shows that the effect exists only among appointees."}
| ... |
:::

::: {.tts-skip}
Seen, not heard.
:::
```

The words of `tts=` replace the ones on screen, so there the whole passage
lights up instead of each word. For a whole site, `tts-reader-skip` takes a CSS
selector, in `_quarto.yml` or a folder's `_metadata.yml`:

```yaml
tts-reader-skip: "#mapa-argumentativo"
```

## Known limitations

**Word-level highlighting depends on the voice.** Browsers expose two kinds:
local voices, which run on your machine, and remote ones (Microsoft "Natural"
and "Online", Google voices) which stream from the network. Remote voices sound
considerably better, and some **do not report word boundaries at all** —
the browser simply never fires the event the highlighting depends on. (Edge's
Portuguese Natural voices did report every word when measured in Edge 159, in
December 2026.) When that happens the player detects it and shades the whole block instead of the current
word, and reading continues normally. This is a limitation of the speech API,
not something this extension can fix. If per-word highlighting matters more to
you than voice quality, pick a local voice.

**Pause is approximate.** Chromium's native pause/resume is unreliable, so the
player cancels and re-speaks the remainder from the last confirmed word instead.
You may hear a word repeat or get skipped at the seam. With a voice that does
not report boundaries (see above), resume restarts the current block.

**Browser support.** Developed and tested against Chromium browsers, Microsoft
Edge in particular, for its voice quality. It should degrade gracefully
elsewhere and does nothing at all in browsers without `speechSynthesis`.

## Verifying a change

Render the bundled example and follow the checks written into it:

```bash
quarto render example.qmd --to html
```

`example.qmd` doubles as the test bench and the manual verification script — it
walks through the failure modes that actually happened during development
(markup destroyed by word-wrapping, epigraphs read twice, the line reflowing on
every word, remote voices stalling).

## License

MIT — see [LICENSE](LICENSE).
