// ─── Restore persisted sidebar width ──────────────────
const _sw = localStorage.getItem('sidebarWidth');
if (_sw) {
  const maxW = window.innerWidth <= 600 ? 120 : Infinity;
  document.documentElement.style.setProperty('--sw', Math.min(parseInt(_sw), maxW) + 'px');
}

// ─── Status helper ────────────────────────────────────
function setStatus(el, cls, text) {
  if (!el) return;
  el.className = cls;
  el.textContent = text;
}

// Let the browser paint (and the Cancel button respond) between work chunks.
const nextFrame = () => new Promise(r => setTimeout(r, 0));

// Yields at most every ~30 ms of work, so long loops stay responsive without
// paying a setTimeout per item.
function makeYielder() {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 30) return false;
    await nextFrame();
    Loader.check();
    last = performance.now();
    return true;
  };
}

// ─── Commit a freshly indexed library ─────────────────
// Loading builds into new Maps and only swaps them in here, so a cancelled or
// failed load leaves whatever was open before untouched. A lazy folder scan
// keeps filling the same Maps after the swap, in the background.
function pickStartFolder(folders) {
  for (const k of folders.keys()) if (PICTURES_DIR.test(k)) return k;
  if (folders.has('pictures')) return 'pictures';   // img/ itself was picked
  return folders.keys().next().value;
}

function commitLibrary(files, folders, key, scan = null, keys = null) {
  clearBlobCache();
  SITE.hidePromo();             // the Events promo (legacy site) goes away once a game is open
  if (scan) adoptScan(scan); else dropScan();
  S.key = key || '';
  S.remoteLink = null;          // only a game link keeps one (openRemote)
  S.folderHandle = null;        // only a folder opened with a directory handle keeps one
  syncSwitch();
  S.keys = scan ? scan.keys : keys || new Map();
  S.noKey = false;
  syncKeyBtn();
  S.userNav = false;
  S.files   = files;
  S.folders = folders;
  S.folderStats = scan ? scan.stats : null;
  S.currentFolder = null;
  S.sidebarPath = null;
  S.hiddenCopies = 0;
  Dupes.reset();   // hashes belong to the old library; restarts if "Unique only" is on
  Filter.reset();  // sizes/lengths too; the filter itself stays set
  EL.grid.innerHTML = '';
  EL.folderPath.innerHTML = '';
  EL.countBadge.textContent = '';
  EL.searchBox.value = '';
  S.query = '';
  setStatus(EL.setupStatus, '', '');
  showGrid();
  // The grid is on screen (background indexing may still run): counts toward
  // the one-time rating prompt, which appears from the 2nd game on.
  if (typeof Feedback !== 'undefined') Feedback.noteOpen(files.size > 0);
}

// Header summary of the open game, left of the Assets | Events switch (like the maps · events
// count of MakerLens Events): "1,204 images · 688 audio".
function syncCount() {
  const n = S.files.size;
  EL.countBadge.textContent = n ? mediaSummary(S.files) : '';
  EL.countBadge.title = n ? `${fmtNum(n)} file${n === 1 ? '' : 's'} in this game` : '';
}

function mediaSummary(files) {
  let img = 0, aud = 0;
  for (const e of files.values()) e.isAudio ? aud++ : img++;
  const parts = [];
  if (img) parts.push(`${fmtNum(img)} image${img === 1 ? '' : 's'}`);
  if (aud) parts.push(`${fmtNum(aud)} audio`);
  return parts.join(' · ') || 'No media found';
}

// ─── MV/MZ folder loading ─────────────────────────────
async function loadMVMZFolder(allFiles, key, keys) {
  const files = new Map(), folders = new Map();
  const total = allFiles.length;
  const tick  = makeYielder();

  Loader.step('index', 'active', `0 / ${fmtNum(total)} files`);
  for (let i = 0; i < total; i++) {
    const f = allFiles[i];
    if (MEDIA_EXT.test(f.name)) {
      const rel    = f.webkitRelativePath;
      const parts  = rel.split('/');
      const folder = parts.length >= 3 ? parts.slice(1, -1).join('/') : '__root__';
      const isAudio = AUDIO_EXT.test(f.name);
      files.set(rel, { name: f.name, path: rel, isAudio, isImage: !isAudio, _file: f });
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder).push(rel);
    }
    if (await tick()) {
      Loader.progress(i + 1, total);
      Loader.detail('index', `${fmtNum(i + 1)} / ${fmtNum(total)} files`);
    }
  }
  Loader.progress(1, 1);
  Loader.step('index', 'done', mediaSummary(files));
  await nextFrame();
  Loader.check();
  // Nothing to show (data/, a non-game folder): stay on the start screen and say what to pick.
  if (!files.size) throw noMediaError(folderNameOf(allFiles));

  commitLibrary(files, folders, key, null, keys);
}

// ─── RGSSAD archive loading ───────────────────────────
const ARCHIVE_ENGINE = { rgssad: 'RPG Maker XP', rgss2a: 'RPG Maker VX', rgss3a: 'RPG Maker VX Ace' };
// Another engine's archive picked by mistake (Data.wolf, archive.rpa): named, for the message and the counter.
const archiveEngine = name => ARCHIVE_ENGINE[name.split('.').pop().toLowerCase()] || foreignEngine([name]) || 'RGSSAD archive';

// file.arrayBuffer() gives no progress, so stream the file into one buffer.
async function readFileWithProgress(file, onProgress) {
  if (typeof file.stream !== 'function') return file.arrayBuffer();
  const out    = new Uint8Array(file.size);
  const reader = file.stream().getReader();
  const tick   = makeYielder();
  let off = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, off);
      off += value.length;
      Loader.check();
      onProgress(off, file.size);
      await tick();
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw e;
  }
  return out.buffer;
}

async function loadRGSSAD(file) {
  const foreign = foreignEngine([file.name]);
  if (foreign) {
    noteEngine(foreign);
    const e = new Error(`"${file.name}" is a ${foreign} archive. MakerLens Assets opens RPG Maker archives only (.rgssad, .rgss2a, .rgss3a).`);
    e.kind = 'format';
    throw e;
  }
  Loader.step('read', 'active', `0 / ${fmtBytes(file.size)}`);
  const buf = await readFileWithProgress(file, (n, t) => {
    Loader.progress(n, t);
    Loader.detail('read', `${fmtBytes(n)} / ${fmtBytes(t)}`);
  });
  Loader.step('read', 'done', fmtBytes(file.size));

  Loader.step('table', 'active', archiveEngine(file.name));
  noteEngine(archiveEngine(file.name));
  await nextFrame();
  Loader.check();
  const parsed = parseRGSSAD(buf);
  Loader.step('table', 'done', `${fmtNum(parsed.length)} entries`);

  const files = new Map(), folders = new Map();
  const tick  = makeYielder();
  Loader.step('index', 'active', `0 / ${fmtNum(parsed.length)}`);
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (MEDIA_EXT.test(item.name)) {
      const parts   = item.name.split('/');
      const folder  = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';
      const isAudio = AUDIO_EXT.test(item.name);
      const { offset, size, fKey } = item;
      files.set(item.name, {
        name: item.name, path: item.name,
        isAudio, isImage: !isAudio,
        _getData: async () => {
          const ab = await file.slice(offset, offset + size).arrayBuffer();
          return rgssDecryptData(new Uint8Array(ab), fKey);
        },
      });
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder).push(item.name);
    }
    if (await tick()) {
      Loader.progress(i + 1, parsed.length);
      Loader.detail('index', `${fmtNum(i + 1)} / ${fmtNum(parsed.length)}`);
    }
  }
  Loader.progress(1, 1);
  Loader.step('index', 'done', mediaSummary(files));
  await nextFrame();
  Loader.check();

  commitLibrary(files, folders, '');
}

// ─── Auto-detect game folder ──────────────────────────
// RPG Maker 2000/2003: RPG_RT.ldb / RPG_RT.lmt at the game root, no encryption; images
// may be .xyz (js/xyz.js). The two editors share the format, so they are named together.
const RM2K_ENGINE = 'RPG Maker 2000/2003';
const RM2K_DB = /^RPG_RT\.(ldb|lmt)$/i;

function detectFolderEngine(files) {
  let mz = false, mv = false, rm2k = false;
  for (const f of files) {
    if (f.name === 'rmmz_core.js') mz = true;
    else if (f.name === 'rpg_core.js') mv = true;
    else if (NEW_FEATURES && RM2K_DB.test(f.name)) rm2k = true;
  }
  return rm2k ? RM2K_ENGINE : mz ? 'RPG Maker MZ' : mv ? 'RPG Maker MV' : null;
}

// 2000 or 2003 (rm2kEdition, js/xyz.js): the shallowest RPG_RT.ldb's chunk ids, and the folder names.
async function rm2kFromFiles(files) {
  const rel = f => f.webkitRelativePath || f.name;
  const ldb = files.filter(f => /^RPG_RT\.ldb$/i.test(f.name)).sort((a, b) => rel(a).split('/').length - rel(b).split('/').length)[0];
  let bytes = null;
  try { if (ldb) bytes = await ldb.arrayBuffer(); } catch {}
  return rm2kEdition(bytes, files.map(rel));
}

async function loadGameFolder(allFiles) {
  Loader.step('scan', 'done', `${fmtNum(allFiles.length)} files`);
  Loader.step('detect', 'active');
  await nextFrame();
  Loader.check();

  const rgssadFile = allFiles.find(f => /\.(rgssad|rgss2a|rgss3a)$/i.test(f.name));
  if (rgssadFile) {
    Loader.step('detect', 'done', `${archiveEngine(rgssadFile.name)} · ${rgssadFile.name}`);
    Loader.setSteps(['scan', 'detect', 'read', 'table', 'index']);
    await loadRGSSAD(rgssadFile);
    return;
  }

  // One System.json per game: a folder may hold several, each with its own key.
  const sysFiles = allFiles.filter(f => /\/data\/System\.json$/i.test(f.webkitRelativePath || ''));
  const keys = new Map();
  let system = null;   // the first System.json read: tells MV from MZ (mvmzEngine)
  for (const f of sysFiles) {
    try {
      const json = JSON.parse(await f.text());
      system = system || json;
      keys.set(f.webkitRelativePath.replace(/\/data\/System\.json$/i, ''), json.encryptionKey || '');
    } catch {}
    Loader.check();
  }
  const key = keys.size === 1 ? [...keys.values()][0] : '';
  const sysJson = sysFiles.length > 0;

  let engine = detectFolderEngine(allFiles) || (sysJson ? mvmzEngine(system, allFiles.map(f => f.name)) : null);
  if (engine === RM2K_ENGINE) engine = await rm2kFromFiles(allFiles);
  const games = [...keys.values()].filter(Boolean).length;
  Loader.step('detect', 'done',
    engine || sysJson ? `${engine || 'RPG Maker MV/MZ'} · ${games > 1 ? `${games} games, ${games} keys` : key ? 'encrypted' : 'not encrypted'}`
                      : 'Unknown layout, scanning for media');

  const names = allFiles.map(f => f.webkitRelativePath || f.name);
  noteEngine(engine || (sysJson ? 'MV/MZ' : mvmzEngine(null, names) || foreignEngine(names) || layoutEngine(names) || ''));
  await loadMVMZFolder(allFiles, key, keys);
}

// ─── Load lifecycle ───────────────────────────────────
// Wraps one open-folder/archive action: busy UI, loader overlay, cancel and
// error handling. `task` opens the loader itself once it knows the name.
// `way` is the way code of the open (OPEN.way in js/analytics.js); the loader notes the engine
// with noteEngine() as soon as it knows it. One name goes out when the open ends (trackOpen()):
// way, engine (or 'open' if it stopped before), ok / cancel / fail and the error kind.
let _loading = false, _openEngine = null;
const noteEngine = label => { _openEngine = label; };
async function runLoad(task, way) {
  if (_loading || Loader.active) return;
  _loading = true;
  _openEngine = null;
  const orig = EL.openBtn.innerHTML;
  EL.openBtn.disabled = true;
  EL.openBtn.innerHTML = '<span class="status-spinner"></span><span class="btn-label">Loading…</span>';
  try {
    await task();
    Loader.close();
    trackOpen(way, _openEngine, 'ok');
  } catch (e) {
    if (e?.name === 'AbortError') {
      Loader.close();
      trackOpen(way, _openEngine, 'cancel');
    } else {
      trackOpen(way, _openEngine, 'fail', Report.kind(e));
      const msg = e?.message || String(e);
      // The box under the error: what a bug report needs, kept on this device (js/report.js).
      if (Loader.active) Loader.fail(msg, info => Report.text({
        tool: 'MakerLens Assets', location, way, engine: _openEngine, step: info.step, name: info.name,
        error: e, message: msg, ua: navigator.userAgent
      }));
      setStatus(EL.setupStatus, 'err', `✕ ${msg}`);
    }
  } finally {
    _loading = false;
    EL.openBtn.disabled = false;
    EL.openBtn.innerHTML = orig;
  }
}

const FOLDER_STEPS  = ['scan', 'detect', 'index'];
const ARCHIVE_STEPS = ['read', 'table', 'index'];
const folderNameOf  = files => (files[0]?.webkitRelativePath || '').split('/')[0];

// Folder whose File list is already in hand (the <input webkitdirectory> path).
function openFileList(files) {
  return runLoad(async () => {
    Loader.open({ kind: 'folder', name: folderNameOf(files), steps: FOLDER_STEPS });
    await loadGameFolder(files);
  }, 'dir_pick');
}

// Folder behind a directory handle or entry (directory picker, drag & drop).
// Only the root is read before the overlay closes: detection, the key and the
// first media folder. The rest is listed and loaded in the background
// (js/scan.js), with progress in the header chip.
// `sources` is a list of {fs, root} to try in order (handle API, then entries).
const LAZY_STEPS = ['detect', 'scan', 'load'];

function openFolderLazy(name, sources, way = 'dir_pick') {
  return runLoad(async () => {
    Loader.open({ kind: 'folder', name, steps: LAZY_STEPS });
    Loader.step('detect', 'active');

    let fs = null, root = null, items = null, lastErr = null;
    for (const src of sources) {
      try {
        const r = await src.root;
        if (!r) continue;
        items = await src.fs.list(r);
        fs = src.fs; root = r;
        break;
      } catch (e) { lastErr = e; }
    }
    Loader.check();
    if (!fs) throw lastErr || new Error('Could not read this folder.');
    if (!items.length) throw new Error('This folder is empty.');

    const arch = items.find(it => !fs.isDir(it) && ARCHIVE_RE.test(fs.name(it)));
    if (arch) {
      const file = await fs.file(arch);
      Loader.step('detect', 'done', `${archiveEngine(file.name)} · ${file.name}`);
      Loader.setSteps(['detect', 'read', 'table', 'index']);
      await loadRGSSAD(file);
      // MakerLens Events reads the archive at the root of the folder too.
      if (fs === FS_HANDLE) offerSwitch(root);
      return;
    }

    const info = await detectLazy(fs, root, items);
    Loader.check();
    noteEngine(info.engine || (info.hasSystem ? mvmzEngine(info.system) || 'MV/MZ' : ''));
    const scan = new FolderScan(fs, name);
    scan.key = info.key;
    if (info.hasSystem) scan.keys.set(info.inWww ? `${name}/www` : name, info.key);
    scan.detectLabel = info.engine || info.hasSystem
      ? `${info.engine || 'RPG Maker MV/MZ'} · ${info.key ? 'encrypted' : 'not encrypted'}`
      : 'Unknown layout, scanning for media';
    Loader.owner = scan;
    scan.onChange = onScanChange;
    scan.start(items);
    renderScanLoader(scan);

    // Wait for the first folder with media (or the end of the scan).
    try {
      while (!scan.hasFolder && !scan.listed) {
        await new Promise(r => setTimeout(r, 50));
        Loader.check();
      }
    } catch (e) { scan.abort(); throw e; }
    // Not named at the root: what the scan listed so far (an inner folder, a nested game, see
    // layoutEngine; another engine's game, see foreignEngine); a nested game's data/System.json
    // already read says MV/MZ. Noted before a folder with no media fails too.
    const listed = [...scan.layout, ...scan.files.keys()];
    noteEngine(info.engine || mvmzEngine(info.system, [...scan.files.keys()]) || (info.hasSystem ? 'MV/MZ' : '')
      || foreignEngine(listed) || layoutEngine(listed) || (scan.keys.size ? 'MV/MZ' : ''));
    if (!scan.hasFolder) { scan.abort(); throw noMediaError(name); }

    commitLibrary(scan.files, scan.folders, scan.key, scan);
    // A game folder behind a handle can move to MakerLens Events without being picked again.
    // A game nested below the picked folder is offered once the scan finds its data/System.json.
    if (fs === FS_HANDLE) {
      if (eventsReads(fs, items, info) || scan.keys.size) offerSwitch(root);
      else scan.onGame = () => { if (S.files === scan.files) offerSwitch(root); };
    }
  }, way);
}

// What MakerLens Events opens from a folder (its findDataFiles): MV/MZ data/ (or www/data/),
// XP/VX/VX Ace Data/ or Game.ini, RPG Maker 2000/2003's RPG_RT files, an archive, or a game
// nested below the picked folder (Events searches down to it).
const EVENTS_DIR  = /^(data|www)$/i;
const EVENTS_FILE = /^(game\.ini|rpg_rt\.(ldb|lmt)|.+\.(rgssad|rgss2a|rgss3a))$/i;
function eventsReads(fs, items, info) {
  return info.hasSystem || !!info.engine ||
    items.some(it => (fs.isDir(it) ? EVENTS_DIR : EVENTS_FILE).test(fs.name(it)));
}

function offerSwitch(handle) {
  if (S.folderHandle === handle) return;
  S.folderHandle = handle;
  syncSwitch();
}

// Loose media files dropped without a folder (roadmap item 2). Encrypted MV/MZ
// files need the game's key: from a System.json picked with them, or typed by the
// user (openPickedFiles → askKey). Files that fail later show the usual per-file error.
function openLooseFiles(files, key = '', way = 'files_pick', system = null) {
  return runLoad(async () => {
    Loader.open({ kind: 'files', name: `${files.length} file${files.length === 1 ? '' : 's'}`, steps: ['index'] });
    Loader.step('index', 'active', `0 / ${fmtNum(files.length)}`);
    const map = new Map(), list = [];
    for (const f of files) {
      let path = f.name;
      for (let n = 2; map.has(path); n++) path = `${n}_${f.name}`;
      const isAudio = AUDIO_EXT.test(f.name);
      map.set(path, { name: f.name, path, isAudio, isImage: !isAudio, _file: f });
      list.push(path);
      Loader.check();
    }
    Loader.progress(1, 1);
    Loader.step('index', 'done', mediaSummary(map));
    noteEngine(mvmzEngine(system, list) || layoutEngine(list) || (system ? 'MV/MZ' : ''));
    commitLibrary(map, new Map([['__root__', list]]), key);
  }, way);
}

function openArchive(file, way = 'archive_pick') {
  return runLoad(async () => {
    Loader.open({ kind: 'archive', name: file.name, steps: ARCHIVE_STEPS });
    await loadRGSSAD(file);
  }, way);
}

// ─── Game link (js/remote.js) ─────────────────────────
// A game published with rpgmaker-web-toolkit, opened through the read-only link
// the game’s Share menu makes. The files are listed from the game's manifest and each one is
// fetched when first shown, like a lazy folder; nothing leaves this browser but
// the requests to the game's own site.
const REMOTE_STEPS = ['connect', 'detect', 'index'];

function openRemote(link, way = 'link_enter') {
  return runLoad(async () => {
    const api = Remote.client(link);
    Loader.open({ kind: 'remote', name: api.host, steps: REMOTE_STEPS });
    Loader.step('connect', 'active');
    await api.ping();
    Loader.check();
    Loader.step('connect', 'done', api.host);

    Loader.step('detect', 'active');
    const manifest = await api.manifest();
    Loader.check();
    let key = '', system = null;
    if (manifest.files['data/System.json'] !== undefined) {
      system = await api.json('data/System.json');
      key = system.encryptionKey || '';
      Loader.check();
    }
    const engine = manifest.engine ? `RPG Maker ${manifest.engine}` : mvmzEngine(system, Object.keys(manifest.files)) || 'RPG Maker MV/MZ';
    Loader.step('detect', 'done', `${engine} · ${key ? 'encrypted' : 'not encrypted'}`);
    noteEngine(engine);

    Loader.step('index', 'active');
    const files = new Map(), folders = new Map();
    const tick = makeYielder();
    for (const rel of Object.keys(manifest.files)) {
      const name = rel.split('/').pop();
      if (!MEDIA_EXT.test(name)) continue;
      const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '__root__';
      const isAudio = AUDIO_EXT.test(name);
      files.set(rel, { name, path: rel, isAudio, isImage: !isAudio, _resolve: () => api.file(rel) });
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder).push(rel);
      await tick();
    }
    if (!files.size) throw new Error('This game lists no images or audio.');
    Loader.progress(1, 1);
    Loader.step('index', 'done', mediaSummary(files));
    await nextFrame();
    Loader.check();
    commitLibrary(files, folders, key);
    S.remoteLink = link;
    syncSwitch();
  }, way);
}

// ─── Switch to MakerLens Events ───────────────────────
// Always in the header (not on the legacy GitHub Pages copy). A game link moves as the same link
// (kept in memory). A folder moves as its directory handle through IndexedDB (js/handoff.js): no
// new pick, and the receiving page deletes it at once. With nothing that can move (no game open,
// or one opened without a handle), the button just goes to the start page of MakerLens Events.
const EVENTS_HOME = 'https://makerlens.kokoroou.com/events/';
function switchCarries() {
  return !!(S.remoteLink || (S.folderHandle && Handoff.ready('events', location.pathname)));
}
function syncSwitch() {
  EL.switchTool.hidden = SITE.isLegacy;
  EL.switchGo.removeAttribute('aria-busy');
  const label = switchCarries() ? 'Open this game in MakerLens Events' : 'Go to MakerLens Events';
  EL.switchGo.title = label;
  EL.switchGo.setAttribute('aria-label', label);
  EL.switchGo.href = Handoff.peerURL('events', location.pathname) || EVENTS_HOME;
}

// Not counted here: MakerLens Events counts the game it opens as handoff_auto (a link carries the
// SWITCH_FLAG through sessionStorage for that, see openFromAddress()).
const SWITCH_FLAG = 'ml-switch';

// A link: with nothing that can move, or a click for a new tab, the browser just follows it.
EL.switchGo.addEventListener('click', async e => {
  if (!switchCarries() || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if (S.remoteLink) {
    const to = Remote.switchURL(S.remoteLink, 'events');
    EL.switchGo.setAttribute('aria-busy', 'true');
    try { sessionStorage.setItem(SWITCH_FLAG, '1'); } catch (_) {}
    location.href = to;
    return;
  }
  const to = EL.switchGo.href;
  EL.switchGo.setAttribute('aria-busy', 'true');
  try {
    await Handoff.send(S.folderHandle);
    location.href = to;
  } catch (e) {
    S.folderHandle = null;      // this browser cannot hand the folder over: stop offering it
    syncSwitch();
    alert('Could not hand this folder to MakerLens Events. Open it there with Select Game Folder.');
  }
});
syncSwitch();

// Arriving from MakerLens Events: its folder is waiting in the handover. If the browser still
// grants read access, open it; if it wants a click first, offer one on the start screen.
async function openHandoff() {
  const handle = await Handoff.receive();
  if (!handle || _loading || Loader.active || S.files.size) return;
  const open = () => openFolderLazy(handle.name, [{ fs: FS_HANDLE, root: handle }], 'handoff_auto');
  if (await Handoff.permission(handle, false) === 'granted') { open(); return; }
  EL.handoffName.textContent = handle.name;
  EL.handoff.hidden = false;
  EL.handoffGo.onclick = async () => {
    EL.handoffGo.disabled = true;
    const state = await Handoff.permission(handle, true);
    EL.handoffGo.disabled = false;
    if (state === 'granted') { EL.handoff.hidden = true; open(); return; }
    EL.handoffNote.textContent = 'Access was not allowed. Choose the folder with Select Game Folder instead.';
    EL.handoffNote.className = 'handoff-note err';
  };
  EL.handoffGo.focus();
}

// Link in the address (the one the game’s Share menu shows): open it and take the token
// out of the address bar and the history.
(function openFromAddress() {
  const link = Remote.fromLocation(location.hash);
  if (!link) return;
  history.replaceState(null, '', location.pathname + location.search);
  // Arriving through the other tool's switch: counted as handoff_auto, not as a link typed in.
  let fromSwitch = false;
  try { fromSwitch = sessionStorage.getItem(SWITCH_FLAG) === '1'; sessionStorage.removeItem(SWITCH_FLAG); } catch (_) {}
  openRemote(link, fromSwitch ? 'handoff_auto' : 'link_enter');
})();

// ─── Grid activation ──────────────────────────────────
function showGrid() {
  syncCount();
  renderSidebar();
  // Search is only useful once there is something to search
  document.body.classList.toggle('has-files', S.files.size > 0);
  // Phones: the sidebar is a drawer, closed until the menu button opens it.
  setSidebar(!isPhone() && localStorage.getItem('sidebarHidden') !== '1');
  EL.setup.style.display    = 'none';
  EL.toolbar.classList.add('show');
  EL.gridWrap.style.display = 'block';
  const first = pickStartFolder(S.folders);
  if (first) {
    showFolder(first);
  } else {
    EL.folderPath.innerHTML = '';
    EL.grid.innerHTML       = '';
    S.currentFolder = null;
    S.currentMedia  = [];
    if (EL.dlFolderBtn) EL.dlFolderBtn.disabled = true;
    showEmptyState('folderOpen', 'No supported media files found',
      'Make sure you selected a valid RPG Maker game folder');
  }
}

// ─── Events: Theme toggle ─────────────────────────────
// Default follows the OS (prefers-color-scheme). Clicking flips to the other
// theme; picking the one the OS already uses clears the override again, so the
// page goes back to following the system.
const _darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
const _sysTheme = () => _darkMQ.matches ? 'dark' : 'light';
const _curTheme = () => document.documentElement.dataset.theme || _sysTheme();

function _syncThemeLabel() {
  const next = _curTheme() === 'dark' ? 'light' : 'dark';
  EL.themeToggle.title = `Switch to ${next} theme`;
  EL.themeToggle.setAttribute('aria-label', `Switch to ${next} theme`);
}

EL.themeToggle.addEventListener('click', () => {
  const html = document.documentElement;
  const next = _curTheme() === 'dark' ? 'light' : 'dark';
  try {
    if (next === _sysTheme()) { delete html.dataset.theme; localStorage.removeItem('theme'); }
    else                      { html.dataset.theme = next; localStorage.setItem('theme', next); }
  } catch { html.dataset.theme = next; }
  _syncThemeLabel();
});
_darkMQ.addEventListener?.('change', _syncThemeLabel);
_syncThemeLabel();

// ─── Events: Folder picker ────────────────────────────
// Prefer the File System Access API (Chrome/Edge): its permission prompt says
// "view files", whereas <input webkitdirectory> makes Chrome ask to "upload"
// files — misleading, since nothing is ever sent. Other browsers fall back.
async function pickFolder() {
  if (_loading) return;
  if (!window.showDirectoryPicker) return EL.folderInput.click();   // its browser shows in the Browsers of dir_pick-*
  let dir;
  try {
    dir = await window.showDirectoryPicker({ id: 'game-folder', mode: 'read' });
  } catch (e) {
    if (e.name !== 'AbortError') EL.folderInput.click();
    else trackOpen('dir_pick', null, 'cancel');   // the dialog was closed
    return;
  }
  await openFolderLazy(dir.name, [{ fs: FS_HANDLE, root: dir }]);
}

EL.openBtn.addEventListener('click', pickFolder);
$('open-game-btn').addEventListener('click', pickFolder);
EL.folderInput.addEventListener('cancel', () => trackOpen('dir_pick', null, 'cancel'));
EL.folderInput.addEventListener('change', async () => {
  const files = Array.from(EL.folderInput.files);
  EL.folderInput.value = '';
  if (files.length) await openFileList(files);
});

// ─── Events: RGSSAD archive ───────────────────────────
EL.rgssadInput.addEventListener('change', async () => {
  const f = EL.rgssadInput.files[0];
  if (!f) return;
  EL.rgssadInput.value = '';
  await openArchive(f);
});

// ─── Events: View another way ─────────────────────────
// The dialog itself lives in js/preboot.js (it works before this file has run); the three
// ways end here: archive, single files (below) and a game link (Preboot.attach at the end).

const isEncrypted = name => ENC_IMAGE_EXT.test(name) || ENC_AUDIO_EXT.test(name);

// Picked or dropped files (no folder). A System.json among them gives the key;
// encrypted files without one ask the user for it.
async function openPickedFiles(picked, way = 'files_pick') {
  if (!picked.length) return;
  const media = picked.filter(f => MEDIA_EXT.test(f.name));
  if (!media.length) {
    setStatus(EL.setupStatus, 'err', '✕ None of these files is an image or audio file the viewer knows (.png_, .ogg_, .rpgmvp, .png, .ogg…).');
    return;
  }
  const sys = picked.find(f => /^System\.json$/i.test(f.name));
  let key = '', system = null;   // System.json picked with the files: the key, and MV or MZ (mvmzEngine)
  if (sys) { try { system = JSON.parse(await sys.text()); key = parseKeyInput(system.encryptionKey) || ''; } catch {} }
  const enc = media.find(f => isEncrypted(f.name));
  if (enc && !key) {
    askKey(k => keyError(enc, k), k => openLooseFiles(media, k, way, system));
    return;
  }
  await openLooseFiles(media, key, way, system);
}

// ─── Key from the user ────────────────────────────────
// MV/MZ files are decrypted only with the game's own key: its data/System.json, or
// the key the user types here (the panel of the View another way dialog). MakerLens
// never computes a key from the files (LEGAL.md). The key stays in memory only.
const KEY_UI = {
  dlg: $('alt-dialog'), panel: $('alt-key-panel'), input: $('alt-key-input'),
  error: $('alt-key-error'), open: $('alt-key-open'), cancel: $('alt-key-cancel'),
};
let _askKey = null;   // { check: key → Promise<error text | ''>, done: key → void }

function askKey(check, done) {
  _askKey = { check, done };
  $('alt-menu').hidden = true;
  $('alt-link-panel').hidden = true;
  $('alt-title').textContent = 'Enter the game\'s key';
  KEY_UI.panel.hidden = false;
  KEY_UI.error.textContent = '';
  KEY_UI.input.value = '';
  if (!KEY_UI.dlg.open) KEY_UI.dlg.showModal();
  KEY_UI.input.focus();
}

// '' when `key` opens this encrypted file (its head decrypts to an image or audio
// signature), else the reason. Only checks the key it is given.
async function keyError(file, key) {
  try {
    const ok = keyOpens(await file.slice(0, 32).arrayBuffer(), key, AUDIO_EXT.test(file.name));
    return ok === false ? 'This key does not open these files. Check that it comes from the same game.' : '';
  } catch { return ''; }
}

async function submitKey() {
  if (!_askKey) return;
  const key = parseKeyInput(KEY_UI.input.value);
  if (!key) { KEY_UI.error.textContent = 'A key has 32 letters and digits (0–9 and a–f).'; return; }
  const ask = _askKey;
  KEY_UI.open.disabled = true;
  const err = await ask.check(key);
  KEY_UI.open.disabled = false;
  if (_askKey !== ask) return;   // closed meanwhile
  if (err) { KEY_UI.error.textContent = err; return; }
  _askKey = null;
  KEY_UI.dlg.close();
  ask.done(key);
}

KEY_UI.open.addEventListener('click', submitKey);
KEY_UI.input.addEventListener('keydown', e => { if (e.key === 'Enter') submitKey(); });
KEY_UI.cancel.addEventListener('click', () => KEY_UI.dlg.close());
KEY_UI.dlg.addEventListener('close', () => { _askKey = null; KEY_UI.panel.hidden = true; KEY_UI.input.value = ''; });   // the key lives in S only

// The open folder has encrypted files but no key for them (no data/System.json).
EL.keyBtn.addEventListener('click', () => {
  const entry = [...S.files.values()].find(e => isEncrypted(e.name) && !keyFor(e.path) && (e._file || e._resolve));
  askKey(async k => entry ? keyError(await entryFile(entry), k) : '', k => applyKey(k));
});
EL.filesInput.addEventListener('change', () => {
  const picked = Array.from(EL.filesInput.files);
  EL.filesInput.value = '';
  openPickedFiles(picked);
});

// ─── Events: Lightbox ─────────────────────────────────
EL.lbClose.addEventListener('click', closeLightbox);
EL.lbPrev.addEventListener('click', () => lbMove(-1));
EL.lbNext.addEventListener('click', () => lbMove(+1));
EL.lightbox.addEventListener('click', e => { if (e.target === EL.lightbox && _lbZ <= 1) closeLightbox(); });
EL.lbDownload.addEventListener('click', () => downloadEntry(EL.lbDownload.dataset.path));

// ─── Events: Search & size slider ─────────────────────
let searchTimer, searchCountTimer, searchCounted = '';
// A search is counted once typing stops on a new query (compared here only, never sent).
function countSearch() {
  clearTimeout(searchCountTimer);
  if (!S.query) { searchCounted = ''; return; }
  searchCountTimer = setTimeout(() => {
    if (S.query && S.query !== searchCounted) { searchCounted = S.query; trackUse('search_run'); }
  }, 1500);
}
EL.searchBox.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    S.query = EL.searchBox.value.trim();
    countSearch();
    if (S.currentFolder) showFolder(S.currentFolder);
  }, 240);
});

EL.sizeSlider.addEventListener('input', () =>
  EL.grid.style.setProperty('--ts', EL.sizeSlider.value + 'px'));

// ─── Events: Mobile search overlay ────────────────────
const _searchOverlay = $('search-overlay');
const _overlayInput  = $('overlay-search-input');

$('mobile-search-btn').addEventListener('click', () => {
  _overlayInput.value = EL.searchBox.value;
  _searchOverlay.classList.add('open');
  setTimeout(() => _overlayInput.focus(), 50);
});

function closeMobileSearch() { _searchOverlay.classList.remove('open'); }

$('search-overlay-close').addEventListener('click', closeMobileSearch);
_searchOverlay.addEventListener('click', e => { if (e.target === _searchOverlay) closeMobileSearch(); });
_overlayInput.addEventListener('input', () => {
  EL.searchBox.value = _overlayInput.value;
  EL.searchBox.dispatchEvent(new Event('input'));
});

// ─── Events: Keyboard ─────────────────────────────────
// "/" goes to the search box (the overlay on phones), as in MakerLens Events: not while typing
// somewhere, and not over the viewer or a dialog.
const isTypingTarget = t => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
function openSearch() {
  if (isPhone()) { $('mobile-search-btn').click(); return; }
  EL.searchBox.focus();
  EL.searchBox.select();
}
EL.searchBox.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  if (EL.searchBox.value) { EL.searchBox.value = ''; EL.searchBox.dispatchEvent(new Event('input')); }
  else EL.searchBox.blur();
});
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)
      && document.body.classList.contains('has-files') && !EL.lightbox.classList.contains('open')
      && !Loader.active && !document.querySelector('#about-modal.open, #search-overlay.open, #alt-dialog[open], #filter-panel:not([hidden])')) {
    e.preventDefault();
    openSearch();
    return;
  }
  if (e.key === 'Escape') {
    if (_searchOverlay.classList.contains('open'))   { closeMobileSearch(); return; }
    if ($('about-modal').classList.contains('open')) { $('about-modal').classList.remove('open'); return; }
    if (EL.lightbox.classList.contains('open'))      closeLightbox();
  }
  if (EL.lightbox.classList.contains('open')) {
    if (e.key === 'ArrowLeft'  || e.key === 'a') lbMove(-1);
    if (e.key === 'ArrowRight' || e.key === 'd') lbMove(+1);
  }
});

// ─── Events: About modal ───────────────────────────────
$('about-btn').addEventListener('click',   () => $('about-modal').classList.add('open'));
$('about-close').addEventListener('click', () => $('about-modal').classList.remove('open'));
$('about-modal').addEventListener('click', e => { if (e.target === $('about-modal')) $('about-modal').classList.remove('open'); });

// ─── Events: Download folder ──────────────────────────
$('dl-folder-btn').addEventListener('click', downloadFolder);

// ─── Events: Unique only (js/dupes.js) ────────────────
// The toolbar button (legacy copy) and the switch in the sidebar's Duplicates row (ui.js).
function toggleUnique() { if (!Dupes.on) trackUse('dupes_on'); Dupes.setOn(!Dupes.on); }
EL.dupeBtn.addEventListener('click', toggleUnique);

// ─── Events: Sidebar toggle ───────────────────────────
const PHONE = matchMedia('(max-width: 600px)');
const isPhone = () => PHONE.matches;
function setSidebar(open) {
  EL.sidebar.classList.toggle('hidden', !open);
  $('sidebar-resizer').classList.toggle('hidden', !open);
  $('sidebar-scrim').hidden = !(open && isPhone());
  $('sidebar-toggle').setAttribute('aria-pressed', open ? 'true' : 'false');
}
$('sidebar-toggle').addEventListener('click', () => {
  const open = EL.sidebar.classList.contains('hidden');
  setSidebar(open);
  if (!isPhone()) localStorage.setItem('sidebarHidden', open ? '0' : '1');   // the drawer is not remembered
});
// Phones: tapping outside the drawer, or a folder without subfolders, closes it.
$('sidebar-scrim').addEventListener('click', () => setSidebar(false));
PHONE.addEventListener('change', () => { $('sidebar-scrim').hidden = true; });

// ─── Events: Sidebar resize ───────────────────────────
let _resizing = false;
$('sidebar-resizer').addEventListener('mousedown', () => {
  _resizing = true;
  $('sidebar-resizer').classList.add('dragging');
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
});
document.addEventListener('mousemove', e => {
  if (!_resizing) return;
  const w = Math.max(120, Math.min(400, e.clientX - $('layout').getBoundingClientRect().left));
  document.documentElement.style.setProperty('--sw', w + 'px');
  localStorage.setItem('sidebarWidth', w);
});
document.addEventListener('mouseup', () => {
  if (!_resizing) return;
  _resizing = false;
  $('sidebar-resizer').classList.remove('dragging');
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

// ─── Drag & drop ──────────────────────────────────────

// Directory walking and lazy loading live in js/scan.js.

async function handleDrop(dataTransfer) {
  // Collect entries synchronously before any await
  const pairs = [];
  for (const item of dataTransfer.items) {
    if (item.kind !== 'file') continue;
    pairs.push({ item, entry: item.webkitGetAsEntry?.(), file: item.getAsFile?.() });
  }
  await handleDropPairs(pairs);
}

// Also used for a drop made before this script was ready (js/preboot.js collected the pairs).
async function handleDropPairs(pairs) {
  if (_loading) return;

  // Archive drop
  const arch = pairs.find(p => p.entry?.isFile !== false && /\.(rgssad|rgss2a|rgss3a)$/i.test(p.entry?.name || p.file?.name || ''));
  if (arch) {
    const file = arch.file || await new Promise((res, rej) => arch.entry.file(res, rej));
    await openArchive(file, 'archive_drop');
    return;
  }

  // Loose media files (no folder)
  if (!pairs.some(p => p.entry?.isDirectory)) {
    const loose = pairs.map(p => p.file).filter(Boolean);   // media, and maybe the game's System.json
    if (loose.some(f => MEDIA_EXT.test(f.name))) await openPickedFiles(loose, 'files_drop');
    return;
  }

  // Folder drop
  const dirPair = pairs.find(p => p.entry?.isDirectory);
  if (!dirPair) return;

  // Ask for the handle now: the DataTransfer is only valid during the drop event.
  const handlePromise = typeof dirPair.item.getAsFileSystemHandle === 'function'
    ? dirPair.item.getAsFileSystemHandle().catch(() => null)
    : Promise.resolve(null);

  // Modern File System Access API first, legacy FileSystem Entry API fallback.
  await openFolderLazy(dirPair.entry.name, [
    { fs: FS_HANDLE, root: handlePromise.then(h => h?.kind === 'directory' ? h : null) },
    { fs: FS_ENTRY,  root: dirPair.entry },
  ], 'dir_drop');
}

let _dragDepth = 0;
document.addEventListener('dragenter', e => {
  if (!e.dataTransfer.types.includes('Files') || _loading) return;
  if (++_dragDepth === 1) $('drag-overlay').classList.add('active');
});
document.addEventListener('dragleave', () => {
  if (--_dragDepth <= 0) { _dragDepth = 0; $('drag-overlay').classList.remove('active'); }
});
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => {
  e.preventDefault();
  _dragDepth = 0;
  $('drag-overlay').classList.remove('active');
  if (e.dataTransfer.types.includes('Files')) await handleDrop(e.dataTransfer);
});

// ─── ZIP writer ────────────────────────────────────────
const _CRC32 = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = _CRC32[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildZip(items) {
  const enc = new TextEncoder();
  const localChunks = [], cdChunks = [], metas = [];
  let offset = 0;

  for (const { name, data } of items) {
    const nb  = enc.encode(name);
    const crc = crc32(data);
    const lh  = new ArrayBuffer(30 + nb.length);
    const lv  = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nb.length, true);
    new Uint8Array(lh, 30).set(nb);
    metas.push({ nb, crc, size: data.length, offset });
    localChunks.push(lh, data);
    offset += 30 + nb.length + data.length;
  }

  const cdStart = offset;
  for (const m of metas) {
    const cd = new ArrayBuffer(46 + m.nb.length);
    const cv = new DataView(cd);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, m.crc, true);
    cv.setUint32(20, m.size, true);
    cv.setUint32(24, m.size, true);
    cv.setUint16(28, m.nb.length, true);
    cv.setUint32(42, m.offset, true);
    new Uint8Array(cd, 46).set(m.nb);
    cdChunks.push(cd);
    offset += 46 + m.nb.length;
  }

  const eocd = new ArrayBuffer(22);
  const ev   = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8,  metas.length, true);
  ev.setUint16(10, metas.length, true);
  ev.setUint32(12, offset - cdStart, true);
  ev.setUint32(16, cdStart, true);

  return new Blob([...localChunks, ...cdChunks, eocd], { type: 'application/zip' });
}

// ─── Download folder as ZIP ───────────────────────────
// Short, readable list of files that could not be read (first 10 plus a count).
function failureReport(failed) {
  const lines = failed.slice(0, 10).map(f => `• ${f.name}: ${f.reason}`);
  if (failed.length > 10) lines.push(`… and ${fmtNum(failed.length - 10)} more`);
  return lines.join('\n');
}

async function downloadFolder() {
  const key = S.currentFolder;
  if (!key) return;
  // With "Unique only" on, the ZIP gets one file per content, like the grid;
  // with a filter set, only the files that passed it (name search is not applied).
  const all   = folderPaths(key);
  const paths = Filter.apply(Dupes.on ? uniquePaths(all, Dupes.hashes) : all).paths;
  if (!paths.length) return;

  const btn = $('dl-folder-btn');
  btn.disabled = true;

  try {
    const items = [];
    const rawNames = [];
    const failed = [];   // {name, reason}: unreadable entries are listed, not silently dropped
    for (const path of paths) {
      const entry = S.files.get(path);
      if (!entry) continue;
      try {
        const data = await entryBytes(entry);
        items.push({ name: '', data });
        rawNames.push(savedName(entry.name, sniffMime(data)));
      } catch (e) {
        failed.push({ name: entry.name, reason: e?.message || String(e) });
      }
    }
    if (!items.length) {
      alert(`Nothing could be downloaded.\n\n${failureReport(failed)}`);
      return;
    }
    // Entry names are untrusted: sanitize and de-duplicate before they go into the ZIP.
    const zipNames = uniqueZipNames(rawNames);
    items.forEach((it, i) => { it.name = zipNames[i]; });

    const zip = buildZip(items);
    const folderName = key === '__root__' ? 'assets' : key === DUPES_KEY ? 'duplicates' : key.split('/').pop();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip);
    a.download = `${folderName}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    if (failed.length)
      alert(`${fmtNum(items.length)} file(s) saved, ${fmtNum(failed.length)} skipped:\n\n${failureReport(failed)}`);
    if (typeof Feedback !== 'undefined') Feedback.noteUse();   // a main feature used (js/feedback.js)
  } catch (e) {
    alert(`Download failed: ${e.message}`);
  } finally {
    btn.disabled = false;
  }
}

// Engines the legacy copy does not read (NEW_FEATURES) leave the start screen and About.
if (!NEW_FEATURES) document.querySelectorAll('[data-new]').forEach(n => n.remove());

// Take over what the user picked or dropped while the scripts were loading (js/preboot.js).
Preboot.attach({
  dir:   dir => openFolderLazy(dir.name, [{ fs: FS_HANDLE, root: dir }]),
  files: files => openFileList(files),
  drop:  pairs => handleDropPairs(pairs),
  loose: files => openPickedFiles(files),
  archive: file => openArchive(file),
  busy: () => _loading || Loader.active,
  link: text => {
    let link;
    try { link = Remote.parseLink(text); } catch (e) { return e.message; }
    openRemote(link);
    return null;
  },
});
openHandoff();
