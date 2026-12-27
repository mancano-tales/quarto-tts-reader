# Add a premium voice to your site

Out of the box, tts-reader speaks with whatever voice your reader's browser has. This guide replaces it with a better voice: Google's or Microsoft's, using your own key, or a free voice that runs on your own computer. You record each paragraph once; visitors play the recording. Anything you have not recorded, or have edited since, still plays with the browser voice.

**Which service?** Prices read on 2026-12-27. A million characters is roughly 18 hours of speech.

| | Free every month | After that | What you need |
|---|---|---|---|
| Google (default) | 1 million characters | [US$30 per million](https://cloud.google.com/text-to-speech/pricing) | An account with billing turned on |
| [Azure](#use-azure-instead) | 500,000 characters | [US$15 per million](https://azure.microsoft.com/en-us/pricing/details/speech/) | An Azure account |
| [Your computer](#use-free-voices-on-your-own-computer) | No limit | Nothing | About 1 GB of disk and some patience |

The steps below use Google. For the other two, read their section first: only the key and one option change.

**Cost control.** The tool stops by itself at 45% of the free amount, which is 450,000 characters a month for Google's default voices. It cannot see other uses of the same account.

**Privacy.** The text you record is sent to Google or Microsoft; with the voices on your computer it goes nowhere. Your key never reaches the page, and visitors can never spend your quota.

**Languages.** Portuguese and English, detected paragraph by paragraph. Text in any other language stays with the browser voice.

**Which setup?**

- Public site: follow the steps below. You record on your computer, before publishing.
- Private site behind a login: paragraphs can be recorded the first time someone plays them. See [Private sites](#private-sites-record-on-demand).

## Before you start

- A Quarto website that already uses tts-reader 2.6.0 or later ([how to install](../../README.md)).
- [Node.js](https://nodejs.org/) 24.16 or later.
- [Git](https://git-scm.com/).
- For step 3 onwards, an account with the service you chose (not needed for the voices on your computer).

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

You need no key and no account for this step. In the same terminal, list the pages you want to record. Replace the two in the example with your own; if your site renders to another folder, such as `docs`, use it instead of `_site`:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html _site/posts/one.html --out audio
```

It answers with what it would send and what is left of the month:

```text
chirp3-hd: 121 to send + 0 already used this month, limit 450000
Cost estimate: nothing was sent. Repeat with --send to record.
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

Do not delete `audio/state.json`: the rule in step 1 only keeps it off the published site. It remembers what you have already recorded, so you never pay twice for the same paragraph. After editing a page, render, record and render again: only the changed paragraphs are sent. Two warnings: a page called `state.qmd` cannot be recorded, because its list of recordings would take the place of that file; and if you delete a recording, the tool makes it again, which counts as new.

## Choose another Google voice

Pick a full voice name, such as `en-US-Neural2-F`, from [Google's voice list](https://cloud.google.com/text-to-speech/docs/list-voices-and-types). Pass it with `--en` for English or `--pt` for Portuguese, and add `--send` when you are ready to record:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html --out audio --en en-US-Neural2-F
```

| Voice family | Free characters per month | Highlighting |
|---|---|---|
| `Chirp3-HD` (default) | 1 million | by sentence, estimated |
| `Neural2` | 1 million | word by word |
| `Wavenet` | 4 million | word by word |

## Use Azure instead

In step 3, create the key in the [Azure portal](https://portal.azure.com/): add a **Speech service** resource and choose the **Free F0** price tier. The free tier does not turn into a paid one by itself: past the limit, requests are refused. Copy *Key 1* and the *region*, such as `brazilsouth`.

In step 4, load both. PowerShell:

```powershell
$env:AZURE_SPEECH_KEY = Read-Host "Azure key"
$env:AZURE_SPEECH_REGION = "brazilsouth"
```

macOS or Linux:

```bash
read -rs AZURE_SPEECH_KEY && export AZURE_SPEECH_KEY
export AZURE_SPEECH_REGION=brazilsouth
```

Then add `--service azure` to the commands of steps 2 and 4:

```bash
node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html --out audio --service azure --send
```

The free tier accepts 20 requests a minute, so a long page takes a while; the tool waits by itself. The default voices are `pt-BR-FranciscaNeural` and `en-US-AvaMultilingualNeural`. To change them, pass another name ending in `Neural` from [Microsoft's list](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts) with `--pt` or `--en`. Highlighting is by sentence.

## Use free voices on your own computer

No key, no account and no graphics card. Your visitors install nothing: they hear the files you recorded.

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/), which runs Python programs. Then open a second terminal inside your site's folder and start the voices:

   ```bash
   uv run ../quarto-tts-reader/tools/recorded-audio/local-voices.py
   ```

   Leave that window open. Each voice is downloaded the first time you use it, always in the same version that was tested here.

2. Skip step 3. In steps 2 and 4, add `--service local`, with no key, and choose a voice with `--pt` or `--en`:

   ```bash
   node ../quarto-tts-reader/tools/recorded-audio/generate.mjs _site/index.html --out audio --service local --pt faber --send
   ```

| Voices | Language | Speed | Licence |
|---|---|---|---|
| `faber` (default), `cadu` | Portuguese | fast | CC0, free for any use |
| `helena` | Portuguese | fast | MIT |
| `dii`, `miro` | Portuguese | fast | CC BY-NC-ND, **non-commercial only** |
| `pf_dora`, `pm_alex`, `pm_santa` | Portuguese | slow | Apache 2.0 |
| `af_heart` (default), `af_bella`, `am_michael`, `bf_emma` | English | slow | Apache 2.0 |

The fast voices come from [Piper](https://github.com/OHF-Voice/piper1-gpl) and the slow ones from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), which many people find more natural. On a busy 2020 laptop, 30 seconds of Portuguese took Piper 11 to 19 seconds and Kokoro one to two minutes. Listen to one page before recording a whole site. Highlighting is by sentence.

The voices are kept in `quarto-tts-voices`, in your home folder. To use another place, set `TTS_VOICES` to its path before starting.

**Another server.** `--service kokoro` works with the [Kokoro server for Docker](https://github.com/remsky/Kokoro-FastAPI) and with any other that offers `/audio/speech` in the OpenAI format: add `--url`, `--model`, and the voice with `--pt` or `--en`. If it asks for a key, load it as `SPEECH_API_KEY`. When the server is not on your computer, the tool does not know its price, so you must say how much you accept to send with `--max-chars`. OpenAI's own speech models are not a good choice: [they shut down on 6 January 2027](https://developers.openai.com/api/docs/deprecations).

## If something goes wrong

| What you see | What to do |
|---|---|
| `no <meta name="tts-reader-audio">` | The page was rendered before step 1. Render it again. |
| `GOOGLE_TTS_API_KEY is not loaded` | The key is not loaded in this terminal window. Repeat step 4. The same goes for `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`. |
| `Azure 401` | The key and the region do not match. |
| Recording stops with no message, and the last line is not `… blocks recorded` | Node.js 24.15 has a fault that ends programs like this on Windows. Install a newer version and run the command again: it goes on from where it stopped. |
| `did not answer` | The voices on your computer are off. Start them again and leave that window open. |
| `would pass the monthly limit` | The recording would pass the monthly limit; nothing was sent. Record fewer pages, or raise the limit with `--max-chars`, knowing that the service may charge you. |
| `failed …: Google TTS 403` | Check that billing and the API are on, and that the key is restricted to the right API. |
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

To use Azure, pass `provider: azure(env.AZURE_SPEECH_KEY, 'brazilsouth')` to `makeAudio` and leave `tts-reader-voices` out: the menu of voices works only with Google.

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

The recorded text is the [listening version](../../README.md#in-the-text) of the page, produced by the player itself: no citations, page numbers, URLs or BibTeX, and tables read as sentences. Run the tests with `npm --prefix tools/recorded-audio test` and `python -m unittest discover -s tools/recorded-audio`. Any change to those rules, or to `textKey` in the player, makes the recordings of the paragraphs it touches out of date.
