# tts-reader

A read-aloud player for Quarto HTML documents. Click any word and it reads from there, lighting each word as it is spoken when the voice allows it, and the paragraph when it does not.

**[Try it on the project's page](https://tales.mancano.org/quarto-tts-reader/)**, which reads itself, or on the [example document](https://tales.mancano.org/quarto-tts-reader/example.html).

![A Quarto page being read: the current word is highlighted in orange and its sentence in a paler tone, with the player bar at the bottom](site/assets/player.png)

- **No account and no key.** It speaks with the voice that each reader's browser already has.
- **Made for the ear.** Citations in parentheses, page numbers, web addresses and BibTeX are seen and not heard, and tables are read as sentences.
- **Better voices when you want them.** Record a page once with your own Google or Azure key, or with free voices that run on your computer, and every visitor hears the recording.
- **Works from the keyboard**, remembers where each reader stopped, and can be closed.

It is meant for authors who proofread by ear, and for readers who have dyslexia, tired eyes or a second language, or who would rather listen.

> [!NOTE]
> This is not a screen reader. People who use NVDA, JAWS or VoiceOver already have a better one, and two voices at once help nobody. They can close the player with ×.

## Install

You need Quarto 1.4 or later. In your project's folder:

```bash
quarto add mancano-tales/quarto-tts-reader
```

This creates an `_extensions` folder. If you use Git, commit it. To update later, run `quarto update mancano-tales/quarto-tts-reader`.

## Use

Add the filter to a document, or to `_quarto.yml` for a whole site:

```yaml
title: "My chapter"
format: html
filters:
  - tts-reader
```

Render, open the page and press Play. [`example.qmd`](example.qmd) shows everything the player does.

To render without the player, set `tts-reader-enabled: false`, or decide it on the command line:

```bash
quarto render chapter.qmd --to html -M tts-reader-enabled=false
```

PDF, Word and RevealJS outputs never get the player, whatever the options say.

## Options

None is required. They go in the document or in `_quarto.yml`.

| Option | Default | What it does |
|---|---|---|
| `tts-reader-enabled` | `true` | `false` leaves the player out |
| `tts-reader-skip` | none | CSS selector of what is seen and not heard, such as `"#appendix, .sidebar-note"` |
| `tts-reader-audio` | none | Address of the [recordings](#recorded-voices), such as `audio/` |
| `tts-reader-live` | none | Only for sites behind a login: address that records missing paragraphs on demand. Needs `tts-reader-audio` |
| `tts-reader-voices` | none | Voices that address offers in the menu, such as `"Kore (female), Charon (male)"`. Needs `tts-reader-live` |

In a single document, they can also be written together, without the prefix:

```yaml
extensions:
  tts-reader:
    skip: "#appendix"
    audio: audio/
```

This is the form that [Quarto Wizard](https://m.canouil.dev/quarto-wizard/), an extension for VS Code and Positron, completes, explains and checks as you type. It also offers snippets for the markup below. If an option is written both ways, the one with the prefix wins.

> [!IMPORTANT]
> In `_quarto.yml`, use the names with the prefix. Quarto does not merge `extensions:`: a page that has its own, even for another extension, ignores the whole group of `_quarto.yml`, including `enabled: false`.

## In the text

The player leaves out what only the eye needs. The rules are automatic, and careful: when in doubt, the text is read.

| On the page | What is heard |
|---|---|
| `(Silva & Souza, 2019)`, `[pp. 797–798]`, `(§3)`, web addresses and DOIs | Nothing |
| `Silva and Souza (2019) argue`, `(after 1989)` | Everything: the sentence needs it |
| BibTeX entries, dates under the title, section numbers | Nothing |
| A table | One sentence per row, with the names of the columns |
| Formulas drawn by MathJax or KaTeX | Nothing |

When the rules get it wrong, or a passage deserves its own wording, say so in the document:

```markdown
The rate fell by [7.3 p.p.]{tts="seven point three percentage points"}.

::: {tts="The table shows that the effect exists only among appointees."}
| ... |
:::

::: {.tts-skip}
Seen, not heard.
:::
```

Open **⚙ → Reading** to turn off **Adapt for listening** or include citations.

## Controls

| | Mouse or touch | Keyboard |
|---|---|---|
| Play, pause and resume | ▶ | `Alt` + `P` |
| Start at a point | Click the word | `Tab` into the text, `↑` `↓` to choose the paragraph, `Enter` |
| Previous or next paragraph | ⏮ ⏭ | `Alt` + `Shift` + `←` or `→` |
| Stop, and go back to the top | ⏹ | `Alt` + `.` |
| Slower or faster, from 0.75× to 2× | Speed | `Alt` + `↓` or `↑` |
| Choose a language, a voice or device-only voices | ⚙ → Voice | `Tab` to the controls |
| Choose what is read | ⚙ → Reading | `Enter` or `Space` opens a section |
| Turn click-to-read on or off | ⚙ → Interaction | `Esc` closes the panel and returns focus to ⚙ |
| Close the player | × | `Tab` to × |

Speed, voice, options and the place where the reading stopped are remembered in the reader's browser. The buttons are in English or Portuguese, following the text.

The shortcuts use `Alt` because screen readers take single letters for themselves, and `Alt` + `←` alone is the browser's Back.

## Voices

| | Browser's voice | Recorded, Google or Azure | Recorded, on your computer |
|---|---|---|---|
| To set up | Nothing | A key of your own | A program, about 1 GB |
| Cost | Nothing | Free up to a monthly limit | Nothing |
| Languages | Those of the browser | Portuguese and English | Portuguese and English |
| Highlights | Each word with voices that report it (device voices, Edge's Natural); the paragraph with those that do not, such as Chrome's "Google" voices | The sentence; each word with some Google voices | The sentence |
| Phone with the screen locked | Stops | Designed to keep playing | Designed to keep playing |

The player picks the best browser voice for the language of the text. Microsoft Edge has the most natural ones, called "Natural".

### Recorded voices

You record each paragraph once, on your computer, before publishing. Visitors play the files, so they never use your key or your quota. A paragraph that you edit afterwards goes back to the browser's voice until you record it again, so a recording never says something the page no longer says.

**[Step-by-step guide](tools/recorded-audio/README.md)**: Google and Azure keys, free voices, cost control, private sites.

## Privacy

| | Where the text goes |
|---|---|
| Browser's voice on the device | Nowhere |
| Browser's voice marked "online" | To the company that makes the voice, such as Microsoft or Google |
| Recorded with Google or Azure | To that company, once, when you record |
| Recorded on your computer | Nowhere |

The player itself has no tracking and no cookies, and makes no request except for your own recordings. Readers can keep to the voices of their device with "Only voices on this device", in the ⚙ menu.

## Compatibility

| | |
|---|---|
| Quarto | 1.4 or later, HTML documents, websites and books. Not RevealJS |
| `embed-resources: true` | Works, except for recordings, which stay outside the file |
| Browsers | Every change is tested in Chromium, Firefox and WebKit (Safari's engine), and at the size of an iPhone and an Android phone |
| No voice in the browser | The player does not appear, unless the page has recordings |
| Content-Security-Policy | The site must allow its own scripts and styles; for recordings, also `media-src 'self' blob: data:` |

The automatic tests use a pretend voice: they check what is said and highlighted, not how it sounds.

### Known limits

- **Highlighting depends on the voice.** A ¶ beside ⚙ means the player is shading the paragraph while it waits for word positions. Some voices, including Chrome's "Google" voices, never send them. Open **⚙ → Voice** and try a voice installed on your device. The ¶ disappears when the browser reports a word.
- **Pausing is approximate** with browser voices, because the browsers' own pause is unreliable. You may hear a word twice.
- **A voice can fail.** The player tries again, then pauses and says so. It does not jump over text in silence.
- **Formulas are not read.**

## Other tools

If this one does not fit: [quarto_tts](https://github.com/nikitoshina/quarto_tts) records HTML pages with ElevenLabs; [quarto-tts](https://github.com/parmsam/quarto-tts) and [quarto-read-aloud](https://github.com/IndrajeetPatil/quarto-read-aloud) read RevealJS slides and speaker notes; [audio-slideshow](https://github.com/kapsner/audio-slideshow) plays your own voice over slides.

## Contributing

Problems and ideas are welcome in the [issues](https://github.com/mancano-tales/quarto-tts-reader/issues). To test a change:

```bash
quarto render example.qmd --to html          # then listen to it
npm --prefix tests ci && npm --prefix tests test
npm --prefix tools/recorded-audio ci && npm --prefix tools/recorded-audio test
```

The first run of the browser tests needs `npx playwright install` inside `tests`. To use a browser you already have, set `BROWSER_CHANNEL` to `chrome` or `msedge`.

The player is plain JavaScript, with nothing to build. To translate the buttons, copy the `en` block of `UI` in [`tts-reader.js`](_extensions/tts-reader/tts-reader.js).

## Licence

[MIT](LICENSE). The voices have [licences of their own](tools/recorded-audio/README.md#use-free-voices-on-your-own-computer).
