/* Early folder picking. This is the first app script, tiny on purpose: the Select Game
   Folder button works as soon as it is on screen, while the other scripts are still
   downloading and running. What the user picks or drops is kept here, and app.js takes it
   over with Preboot.attach() once it is ready. */
var Preboot = (function () {
  'use strict';
  var P = { ready: false, handlers: null, pending: [] };

  // The tool's name in the header goes to this page's start screen (no hash: a game link's
  // token never comes back; "./" would list the folder of a local copy opened from disk).
  var home = document.getElementById('logo-tool');
  if (home) home.href = location.pathname;
  var slice = Array.prototype.slice;

  function deliver(kind, value) {
    if (P.ready) P.handlers[kind](value);
    else P.pending.push({ kind: kind, value: value });
  }

  function pick() {
    if (P.ready) return;                    // the app's own handler does it from now on
    var input = document.getElementById('folder-input');
    if (!window.showDirectoryPicker) { input.click(); return; }
    window.showDirectoryPicker({ id: 'game-folder', mode: 'read' }).then(
      function (dir) { deliver('dir', dir); },
      function (e) { if (e && e.name !== 'AbortError') input.click(); }
    );
  }

  ['open-btn', 'open-game-btn'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', pick);
  });

  var input = document.getElementById('folder-input');
  if (input) input.addEventListener('change', function () {
    if (P.ready) return;
    var files = slice.call(input.files);
    input.value = '';
    if (files.length) deliver('files', files);
  });

  // Drops before the app is ready: the entries must be read inside the event itself.
  var overlay = document.getElementById('drag-overlay'), depth = 0;
  document.addEventListener('dragenter', function (e) {
    if (P.ready || !e.dataTransfer.types || slice.call(e.dataTransfer.types).indexOf('Files') < 0) return;
    if (++depth === 1 && overlay) overlay.classList.add('active');
  });
  document.addEventListener('dragleave', function () {
    if (P.ready) return;
    if (--depth <= 0) { depth = 0; if (overlay) overlay.classList.remove('active'); }
  });
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    if (P.ready) return;
    depth = 0;
    if (overlay) overlay.classList.remove('active');
    var pairs = [];
    slice.call(e.dataTransfer.items || []).forEach(function (item) {
      if (item.kind !== 'file') return;
      pairs.push({ item: item, entry: item.webkitGetAsEntry && item.webkitGetAsEntry(), file: item.getAsFile && item.getAsFile() });
    });
    if (pairs.length) deliver('drop', pairs);
  });


  // ── "View another way" dialog: opens at once; the work waits for the app if needed ──
  var alt = document.getElementById('alt-dialog');
  if (alt) {
    var byId = function (id) { return document.getElementById(id); };
    var linkInput = byId('alt-link-input'), linkError = byId('alt-link-error'), openBtn = byId('alt-open');
    var openLabel = openBtn.textContent, waiting = false;
    var show = function (panel) {
      byId('alt-menu').hidden = panel !== 'menu';
      byId('alt-link-panel').hidden = panel !== 'link';
      byId('alt-key-panel').hidden = true;   // app.js askKey() shows it
      byId('alt-title').textContent = panel === 'link' ? 'Open a game link' : 'View another way';
      linkError.textContent = '';
      if (panel === 'link') linkInput.focus();
    };
    var runLink = function () {                 // the app is ready: it parses, we show its error
      waiting = false; openBtn.disabled = false; openBtn.textContent = openLabel;
      var err = P.handlers.link(linkInput.value);
      if (err) { linkError.textContent = err; return; }
      alt.close(); linkInput.value = '';
    };
    var submit = function () {
      if (P.ready) { runLink(); return; }
      waiting = true; openBtn.disabled = true; openBtn.textContent = 'Opening…';
      linkError.textContent = '';
    };
    byId('alt-btn').addEventListener('click', function () {
      if (P.ready && P.handlers.busy()) return;
      show('menu');
      if (!alt.open) alt.showModal();
    });
    byId('alt-close').addEventListener('click', function () { alt.close(); });
    alt.addEventListener('click', function (e) { if (e.target === alt) alt.close(); });   // the backdrop
    byId('alt-link').addEventListener('click', function () { show('link'); });
    byId('alt-back').addEventListener('click', function () { show('menu'); });
    openBtn.addEventListener('click', submit);
    linkInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    byId('alt-archive').addEventListener('click', function () { alt.close(); byId('rgssad-input').click(); });
    byId('alt-files').addEventListener('click', function () { alt.close(); byId('files-input').click(); });
    var fin = byId('files-input');
    fin.addEventListener('change', function () {
      if (P.ready) return;
      var files = slice.call(fin.files); fin.value = '';
      if (files.length) deliver('loose', files);
    });
    var rin = byId('rgssad-input');
    rin.addEventListener('change', function () {
      if (P.ready) return;
      var f = rin.files[0]; rin.value = '';
      if (f) deliver('archive', f);
    });
    P.flushLink = function () { if (waiting) runLink(); };
  }

  // app.js: from now on its own handlers run; hand over anything picked meanwhile.
  P.attach = function (handlers) {
    P.handlers = handlers;
    P.ready = true;
    var q = P.pending; P.pending = [];
    q.forEach(function (p) { handlers[p.kind](p.value); });
    if (P.flushLink) P.flushLink();
  };
  return P;
}());
