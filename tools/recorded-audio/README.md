# Add a premium voice to your site

Out of the box, tts-reader speaks with whatever voice your reader's browser has. This guide replaces it with a Google Cloud voice, using your own key. You record each paragraph once; visitors play the recording. Anything you have not recorded, or have edited since, still plays with the browser voice.

**Cost.** Google gives 1 million characters a month free for its Chirp 3 HD voices, roughly 18 hours of speech, then charges US$30 per million ([prices](https://cloud.google.com/text-to-speech/pricing), read on 2026-12-27). You need billing turned on even to use the free part. The tool stops by itself at 450,000 characters a month, but it cannot see other uses of the same Google project.

**Privacy.** The text you record is sent to Google. Your key never reaches the page, and visitors can never spend your quota.

**Languages.** Portuguese and English, detected paragraph by paragraph. Text in any other language stays with the browser voice.

**Which setup?**

- Public site: follow the steps below. You record on your computer, before publishing.
- Private site behind a login: paragraphs can be recorded the first time someone plays them. See [Private sites](#private-sites-record-on-demand).

## Before you start

- A Quarto website that already uses tts-reader 2.5.1 or later ([how to install](../../README.md)).
- [Node.js](https://nodejs.org/) 24.15 or later.
- [Git](https://git-scm.com/).
- For step 3 onwards, a Google account with a payment method.

`quarto add` installs only the player; the recording tool is a separate download. Open a terminal in the folder that **contains** your site's folder, not inside the site, and run this once:

```bash
git clone https://github.com/mancano-tales/quarto-tts-reader
npm --prefix quarto-tts-reader/tools/recorded-audio ci
```

The two folders should now be side by side:

```text
parent-folder/
├── your-site/
└── quarto-tts-reader/
```

## 1. Tell the site where the recordings are

In your site's `_quarto.yml`, add the `resources` lines inside the `project` section you already have, and `tts-reader-audio` at the left margin. Do not create a second `project` section:

```yaml
project:
  type: website
  resources:
    - "audio/**"            # publishes the recordings
    - "!audio/state.json"   # keeps the tool's own record out of the site

tts-reader-audio: audio/
```

The `audio` folder does not exist yet; the tool creates it in step 4. Open a terminal **inside** your site's folder and run `quarto render`, so the pages know where to look for it.

## 2. Check the cost, without sending anything

You need no key and no Google account for this step. In the same terminal, list the pages you want to record. Replace the two in the example with your own; if your site renders to another folder, such as `docs`, use it instead of `_site`:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html _site/posts/one.html --out audio
```

The tool's messages are in Portuguese. This one means that 121 characters would be sent, none has been used this month, and the limit is 450,000:

```text
chirp3-hd: 121 a enviar + 0 já usados no mês, teto 450000
```

To rehearse everything with beeps instead of a voice, and no key, add `--mock --send`, run `quarto render` and preview the site with `quarto preview`. Do not publish the beeps: record with the real voice first (step 4).

## 3. Get a Google key

In the [Google Cloud console](https://console.cloud.google.com/):

1. Create a project and turn on billing.
2. Enable the **Cloud Text-to-Speech API**.
3. Under *APIs & Services > Credentials*, create an API key and restrict it to that API.
4. Under *Billing > Budgets & alerts*, create an alert. It warns you; it does not stop the spending.

Treat the key like a password: keep it out of your site's files and out of git.

## 4. Record

Load the key, then record **in the same terminal window**. The key is forgotten when you close it. Each command below waits for you to paste the key and press Enter, so the key stays out of your command history.

Windows (PowerShell). The key shows on the screen, so do not do this while sharing your screen:

```powershell
$env:GOOGLE_TTS_API_KEY = Read-Host "Google key"
```

macOS or Linux. Nothing appears while you paste; that is normal:

```bash
read -rs GOOGLE_TTS_API_KEY && export GOOGLE_TTS_API_KEY
```

Now repeat the command from step 2 with `--send` at the end:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html _site/posts/one.html --out audio --send
```

## 5. Publish

Run `quarto render` again, so the recordings are copied into the site. Open a page, press play, and publish as usual.

Do not delete `audio/state.json`: the rule in step 1 only keeps it off the published site. It remembers what you have already recorded, so you never pay twice for the same paragraph. After editing a page, render, record and render again: only the changed paragraphs are sent.

## Choose another voice

Pick a full voice name, such as `en-US-Neural2-F`, from [Google's voice list](https://cloud.google.com/text-to-speech/docs/list-voices-and-types). Pass it with `--en` for English or `--pt` for Portuguese, and add `--send` when you are ready to record:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html --out audio --en en-US-Neural2-F
```

| Voice family | Free characters per month | Highlighting |
|---|---|---|
| `Chirp3-HD` (default) | 1 million | by sentence, estimated |
| `Neural2` | 1 million | word by word |
| `Wavenet` | 4 million | word by word |

Google is the only service supported today.

## If something goes wrong

| What you see | What to do |
|---|---|
| `sem <meta name="tts-reader-audio">` | The page was rendered before step 1. Render it again. |
| `falta GOOGLE_TTS_API_KEY` | The key is not loaded in this terminal window. Repeat step 4. |
| `passaria do teto mensal` | The recording would pass the monthly limit; nothing was sent. Record fewer pages, or raise the limit with `--max-chars`, knowing that Google may charge you. |
| `falhou …: Google TTS 403` | Check that billing and the API are on, and that the key is restricted to the right API. |
| The page plays the browser voice | Run `quarto render` after recording. If the reader changed the listening options in the ⚙ menu, the browser voice is expected. |

## Storing the audio elsewhere

If the recordings live on another domain, upload everything in `audio` except `state.json`, set `tts-reader-audio` to that address and allow `GET` requests from your site (CORS).

## Private sites: record on demand

This path is for developers. It needs a Cloudflare Worker, a login checked by Cloudflare Access and a private R2 bucket. Never use it on a public site: without a verified login the server answers 403, by design.

`worker-route.mjs` exports two functions: `makeAudio` records a paragraph on demand and `serveAudio` plays it back. The comment at the top of the file shows the lines to add to your Worker. You also need:

- the private R2 bucket bound to the Worker as `AUDIO`;
- `"compatibility_flags": ["nodejs_compat"]`;
- the key stored as a secret: `npx wrangler secret put GOOGLE_TTS_API_KEY`;
- `user` taken from the login your Worker has **verified**, never from a header or cookie read as is.

In the page:

```yaml
tts-reader-audio: /audio/
tts-reader-live: /api/tts
tts-reader-voices: "Kore (female), Charon (male)"   # optional: voices offered in the player
```

The voices on offer are those in `CHOICES`, in `providers.mjs`, and each one is recorded and counted separately. While playing, the player prepares the next two minutes, about 1,800 characters, so a phone can go on with its screen locked.

To delete old audio automatically (it is recorded again when someone plays it):

```bash
npx wrangler r2 bucket lifecycle add <bucket> delete-old-audio live/ --expire-days 365
```

On a page not made with Quarto, load `tts-reader.js` and `tts-reader.css`, keep the text inside `<main>`, and add this to `<head>`:

```html
<meta name="tts-reader-audio" content="/audio/" data-live="/api/tts">
```

## For contributors

The recorded text is the [listening version](../../README.md#the-listening-version) of the page, produced by the player itself: no citations, page numbers, URLs or BibTeX, and tables read as sentences. Run the tests with `npm --prefix tools/recorded-audio test`.
