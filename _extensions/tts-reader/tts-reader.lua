--[[
  tts-reader — read-aloud player for Quarto HTML documents
  MIT License. https://github.com/mancano-tales/quarto-tts-reader

  Loads the player's JS/CSS into HTML output, unless explicitly switched off.

  Two guards and one switch, all deliberate:

    1. `is_format("html:js")` — the `:js` suffix restricts this to HTML formats
       that actually support JavaScript, so nothing reaches PDF, DOCX, or the
       plain-HTML targets where the player could not run anyway. This one is a
       guard and must never be relaxed to plain `html`. Slides pass it, so they are
       refused by name: the player knows nothing of slides, would read the hidden
       ones and would cover the controls.

    2. `tts-reader-enabled`, defaulting to TRUE since v2.0.0 — the opt-in is
       registering the filter at all, so listing it in `filters:` is taken as
       meaning it. The flag is the kill switch: `tts-reader-enabled: false` in
       the document, or `-M tts-reader-enabled=false` on the publish command.
       It is the ONLY way to opt out of a registered filter, so it must keep
       working; never remove it, and keep it failing OPEN (anything that is not
       false/no/0 enables) so a typo cannot silently kill the player.

  And one address, optional: `tts-reader-audio`, where the recordings made by
  tools/recorded-audio live. Only the address is written to the page; without it
  the player is exactly the browser-voice one. `tts-reader-live` adds the address
  of a server on the SAME site that makes missing recordings on demand; it is for
  pages behind a login, since every block played is text sent and quota spent.

  `tts-reader-skip`, also optional: a CSS selector of what is not heard on these
  pages. The listening rules themselves live in tts-reader.js.

  Every option has two spellings: `tts-reader-audio: audio/` and, since v2.7.0,
  `audio: audio/` under `extensions: tts-reader:`, the only place where editors
  with Quarto Wizard look (see _schema.yml). The first one wins, because it is the
  one that `-M` on the command line can write: the switch must obey it. The second
  is for single pages: Quarto does not merge `extensions:`, so a page that has the
  key, for any extension, loses the whole group of _quarto.yml.
]]

local function option(meta, name)
  local value = meta['tts-reader-' .. name]
  if value ~= nil then return value end
  local group = type(meta.extensions) == 'table' and meta.extensions['tts-reader']
  if type(group) == 'table' then return group[name] end
end

-- The option as text; '' when it is not there or is `false`, which turns it off.
local function text(meta, name)
  local value = option(meta, name)
  return value and pandoc.utils.stringify(value) or ''
end

local function is_enabled(meta)
  local flag = option(meta, 'enabled')
  if flag == nil then return true end
  -- Booleans arrive as pandoc.Bool; -M on the command line arrives as a string.
  -- stringify handles both, so we do not have to care which one this is.
  local value = pandoc.utils.stringify(flag):lower()
  return value ~= 'false' and value ~= 'no' and value ~= '0'
end

local function attribute(value)
  return (value:gsub('&', '&amp;'):gsub('"', '&quot;'):gsub('<', '&lt;'):gsub('>', '&gt;'))
end

-- Announce the recordings: the base address, plus this page's path inside the
-- project without extension ("posts/Arretche2002"), which names its manifest.
local function announce_audio(meta)
  local base = text(meta, 'audio')
  if base == '' then return end

  local input = quarto.doc.input_file
  local root = quarto.project and quarto.project.directory
  local page = root and pandoc.path.make_relative(input, root) or pandoc.path.filename(input)
  page = pandoc.path.split_extension(page):gsub('\\', '/')

  -- A relative address counts from the site root, not from the page. Once the
  -- folder exists, Quarto itself rewrites the "audio/" of _quarto.yml relative to
  -- the page ("../audio/"): adding the offset again would point outside the site.
  local offset = (quarto.project and quarto.project.offset) or '.'
  local resolved = offset ~= '.' and base:sub(1, #offset + 1) == offset .. '/'
  if not base:match('^%a[%w+.-]*:') and base:sub(1, 1) ~= '/' and not resolved then
    base = offset .. '/' .. base
  end

  local live = text(meta, 'live')
  if live ~= '' then live = string.format(' data-live="%s"', attribute(live)) end
  -- "Kore (feminina), Charon (masculina)": the voices that server offers in the menu.
  local voices = text(meta, 'voices')
  if live ~= '' and voices ~= '' then live = live .. string.format(' data-voices="%s"', attribute(voices)) end

  quarto.doc.include_text('in-header', string.format(
    '<meta name="tts-reader-audio" content="%s" data-page="%s"%s>', attribute(base), attribute(page), live))
end

function Pandoc(doc)
  if not quarto.doc.is_format('html:js') or quarto.doc.is_format('revealjs') then return doc end
  if not is_enabled(doc.meta) then return doc end

  quarto.doc.add_html_dependency({
    name = 'tts-reader',
    version = '2.7.0',
    scripts = { { path = 'tts-reader.js', attribs = { defer = 'true' } } },
    stylesheets = { 'tts-reader.css' }
  })

  announce_audio(doc.meta)

  local skip = text(doc.meta, 'skip')
  if skip ~= '' then
    quarto.doc.include_text('in-header', string.format('<meta name="tts-reader-skip" content="%s">', attribute(skip)))
  end

  return doc
end
