(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var all = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  // The headline plays itself once; the first click or key ends it, so that it is never taken for the real highlight.
  var title = $('h1');
  all('h1 > span').forEach(function (word, i) { word.style.setProperty('--i', i); });
  title.classList.add('preview');
  ['pointerdown', 'keydown'].forEach(function (type) {
    addEventListener(type, function () { title.classList.remove('preview'); }, { once: true });
  });

  // The player starts on DOMContentLoaded; this runs after it.
  addEventListener('load', function () {
    if (!$('#tts-reader-bar')) { $('#read').hidden = true; $('#mute').hidden = false; return; }
    $('#read').addEventListener('click', function () {
      if (document.body.classList.contains('tts-dismissed')) $('#tts-reopen').click();
      $('#tts-play').click();
    });
  });

  if (navigator.clipboard) all('pre').forEach(function (pre) {
    var b = document.createElement('button'), text = pre.textContent;
    b.type = 'button'; b.className = 'copy'; b.textContent = 'Copy';
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Failed'; });
      setTimeout(function () { b.textContent = 'Copy'; }, 1600);
    });
    pre.classList.add('copyable');
    pre.appendChild(b);
  });

  var audio = new Audio(), playing = null;
  function silence() {
    audio.pause();
    if (playing) playing.setAttribute('aria-pressed', 'false');
    playing = null;
  }
  audio.onended = silence;
  all('[data-voice]').forEach(function (b) {
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () {
      var again = playing === b;
      silence();
      if (again) return;
      if ($('.tts-bar-playing')) $('#tts-play').click();   // pause the page: one voice at a time
      playing = b;
      b.setAttribute('aria-pressed', 'true');
      audio.src = 'voices/' + b.dataset.voice + '.mp3';
      audio.play().catch(function () { if (playing === b) silence(); });
    });
  });
  document.addEventListener('click', function (e) { if (e.target.closest('#tts-play, #read')) silence(); });

  var tabs = all('[role="tab"]');
  function show(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab, panel = document.getElementById(t.getAttribute('aria-controls'));
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', t.id);
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); });
    t.addEventListener('keydown', function (e) {
      var step = e.altKey ? 0 : { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); show(tabs[(i + step + tabs.length) % tabs.length], true); }
    });
  });
  $('.tabs').hidden = false;
  show(tabs[0]);
})();
