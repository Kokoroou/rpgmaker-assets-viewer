const RPG_HEADER = [0x52, 0x50, 0x47, 0x4d, 0x56, 0, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0];

// Features that run only on the MakerLens home, never on the legacy GitHub Pages copy
// (CLAUDE.md, "Which site to build for"): mp3/wav/mid listing, typing by bytes and
// RPG Maker 2000/2003 (.xyz images, js/xyz.js). js/site.js loads first; without it
// (tests, local copies) they are on.
const NEW_FEATURES = !(typeof SITE !== 'undefined' && SITE.isLegacy);

const IMAGE_EXT = NEW_FEATURES ? /\.(png_|rpgmvp|png|jpe?g|gif|webp|bmp|xyz)$/i
  : /\.(png_|rpgmvp|png|jpe?g|gif|webp|bmp)$/i;

// mp3 / wav / mid: XP, VX and VX Ace games (RGSS) ship them next to ogg, as plain
// files or inside the archive (see mkxp's audio loaders, references/RPGMakerDecrypter).
const AUDIO_EXT = NEW_FEATURES ? /\.(ogg_|m4a_|rpgmvo|rpgmvm|ogg|m4a|mp3|wav|midi?)$/i
  : /\.(ogg_|m4a_|rpgmvo|rpgmvm|ogg|m4a)$/i;
const MEDIA_EXT = NEW_FEATURES ? /\.(png_|rpgmvp|png|jpe?g|gif|webp|bmp|xyz|ogg_|m4a_|rpgmvo|rpgmvm|ogg|m4a|mp3|wav|midi?)$/i
  : /\.(png_|rpgmvp|png|jpe?g|gif|webp|bmp|ogg_|m4a_|rpgmvo|rpgmvm|ogg|m4a)$/i;
// Browsers have no MIDI synthesizer: such files are listed and downloaded, not played.
const MIDI_EXT = /\.midi?$/i;

const ENC_IMAGE_EXT = /\.(png_|rpgmvp)$/i;
const ENC_AUDIO_EXT = /\.(ogg_|rpgmvo|m4a_|rpgmvm)$/i;

const EXT_REMAP = {
  'png_': 'png', rpgmvp: 'png',
  'ogg_': 'ogg', rpgmvo: 'ogg',
  'm4a_': 'm4a', rpgmvm: 'm4a',
};
if (NEW_FEATURES) EXT_REMAP.xyz = 'png';   // RPG Maker 2000/2003 images are shown and saved as PNG (js/xyz.js)

function canonicalExt(filename) {
  return filename.replace(/\.([^.]+)$/, (_, e) => '.' + (EXT_REMAP[e.toLowerCase()] || e));
}

function getMimeType(filename) {
  const ext  = (filename.split('.').pop() || '').toLowerCase();
  const real = EXT_REMAP[ext] || ext;
  const MAP  = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav',
    mid: 'audio/midi', midi: 'audio/midi',
  };
  return MAP[real] || 'application/octet-stream';
}

// Type of decrypted bytes from their signature ('' when unknown). Some games ship
// WebP or JPEG under .png_ / .rpgmvp, so the name alone is not enough. Same checks
// as sniffMime() in MakerLens Events (js/media.js).
const SNIFF_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
  'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/midi': 'mid',
};
function sniffMime(data) {
  const b = data instanceof Uint8Array ? data.subarray(0, 12) : new Uint8Array(data, 0, Math.min(12, data.byteLength));
  const at = (o, s) => b.length >= o + s.length && [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, 'GIF8')) return 'image/gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'BM')) return 'image/bmp';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(4, 'ftyp')) return 'audio/mp4';
  if (at(0, 'MThd')) return 'audio/midi';
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return '';
}

// Blob type for an entry's bytes: the signature wins over the name.
function mimeFor(name, data) {
  return (NEW_FEATURES && sniffMime(data)) || getMimeType(name);
}

// Name to save decrypted bytes under: the real extension (canonicalExt), or the one
// their type (sniffMime) shows when they disagree (a WebP shipped as .png_ → .webp).
function savedName(name, mime) {
  const out = canonicalExt(name);
  const ext = NEW_FEATURES && SNIFF_EXT[mime];
  if (!ext) return out;
  const cur = (out.match(/\.([^./]+)$/) || [])[1]?.toLowerCase();
  const same = cur === ext || (ext === 'jpg' && cur === 'jpeg') || (ext === 'mid' && cur === 'midi');
  return same ? out : out.replace(/(\.[^./]+)?$/, '.' + ext);
}

// File and folder names come from the opened game, so they are untrusted: escape them
// before putting them into innerHTML (text or a quoted attribute).
const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => HTML_ESC[c]);
}

// ZIP entry names come from the opened game/archive, so they are untrusted. Keep only the
// last path segment (no "..", no absolute or drive paths), drop characters Windows forbids,
// control characters and trailing dots/spaces, and avoid reserved device names.
const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
function sanitizeFileName(name) {
  let n = String(name ?? '').split(/[\\/]/).pop();
  n = n.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').replace(/[. ]+$/, '').replace(/^ +/, '');
  if (!n || /^\.+$/.test(n)) n = 'file';
  const dot = n.lastIndexOf('.');
  const stem = dot > 0 ? n.slice(0, dot) : n;
  if (WIN_RESERVED.test(stem)) n = '_' + n;
  return n.length > 200 ? n.slice(0, 200) : n;
}

// Sanitize every name and make them unique (case-insensitively, as Windows/macOS
// extract) by adding " (2)", " (3)"... before the extension.
function uniqueZipNames(names) {
  const seen = new Set();
  return names.map(raw => {
    const base = sanitizeFileName(raw);
    let name = base, i = 2;
    while (seen.has(name.toLowerCase())) {
      const dot = base.lastIndexOf('.');
      name = dot > 0 ? `${base.slice(0, dot)} (${i})${base.slice(dot)}` : `${base} (${i})`;
      i++;
    }
    seen.add(name.toLowerCase());
    return name;
  });
}

// Files directly in the picked folder (folder key '__root__'): named for people, not "root".
const ROOT_LABEL = 'Top folder';

// Anonymous usage count by fixed name (js/analytics.js; no-op until it has loaded, off the
// public site and with Do Not Track / GPC). Never pass anything built from a file or game.
const track = name => (name && typeof countEvent === 'function' ? countEvent(name) : Promise.resolve());
// Engine label ('RPG Maker VX Ace', 'RPG Maker 2000/2003'…) → its step code in an open name (OPEN.step, js/analytics.js).
function engineCode(label) {
  const l = label || '';
  const other = /Unite\b/.test(l) ? 'unite' : /\bUnity\b/.test(l) ? 'unity' : /\bWOLF\b/i.test(l) ? 'wolf' : /Ren'?Py/i.test(l) ? 'renpy' : '';
  if (other) return other;
  return /XP\/VX/.test(l) ? 'rgss' : /MV\/MZ/.test(l) ? 'mvmz' : /2000\/2003/.test(l) ? '2k' : /\b2003\b/.test(l) ? '2003' : /\b2000\b/.test(l) ? '2000' : /VX Ace/i.test(l) ? 'vxace' : /\bVX\b/.test(l) ? 'vx'
       : /\bXP\b/.test(l) ? 'xp' : /\bMZ\b/.test(l) ? 'mz' : /\bMV\b/.test(l) ? 'mv' : 'other';
}
// Counted names are built from the code table of js/analytics.js (eventName()), never by hand.
// gameEngine: the label of the game on screen (set when an open ends with ok), for trackUse().
let gameEngine = '';
// The one name an open sends at its end: the way, the engine known so far (none yet: 'open'; an
// open that worked with no label: 'other'), the status, the error kind.
function trackOpen(way, engine, status, error) {
  const step = engine ? engineCode(engine) : status === 'ok' ? 'other' : 'open';
  if (status === 'ok') gameEngine = engine || 'other';
  return typeof eventName === 'function' ? track(eventName(way, step, status, error)) : Promise.resolve();
}
// A feature used, a feedback card event or a page error. A feature and a page error carry the
// engine of the game on screen ('open' = no game yet); the feedback card has no engine. Each time
// it happens.
function trackUse(use, status, error) {
  const step = typeof USES !== 'undefined' && USES[use] && USES[use].step ? (gameEngine ? engineCode(gameEngine) : 'open') : '';
  return typeof eventName === 'function' ? track(eventName(use, step, status, error)) : Promise.resolve();
}

// MV or MZ, told apart from what the loader already reads (never the files' content): MZ's
// data/System.json has "advanced", MV's has not (MakerLens Events uses the same rule); without
// it, the encrypted extensions (MZ: .png_ .ogg_ .m4a_, MV: .rpgmvp .rpgmvo .rpgmvm). null: unknown.
function mvmzEngine(system, names) {
  if (system && typeof system === 'object') return 'advanced' in system ? 'RPG Maker MZ' : 'RPG Maker MV';
  for (const n of names || []) {
    if (/\.(png|ogg|m4a)_$/i.test(n)) return 'RPG Maker MZ';
    if (/\.rpgmv[pom]$/i.test(n)) return 'RPG Maker MV';
  }
  return null;
}

// The engine from the names the loader has already listed (paths of files and folders, never a
// file's content), when no System.json, RPG_RT file, core script or archive named it: an unpacked
// XP / VX / VX Ace game or project (Data/*.rxdata|rvdata|rvdata2, Game.rxproj…, RGSS1/RGSS2 dll),
// an inner folder of a game picked on its own (img/pictures, Graphics/Pictures, CharSet…), a game
// nested below the picked folder, RPG Maker 2000/2003's .xyz / .lmu files. Folder names are
// matched with their case: MV/MZ write img/ and audio/se, XP/VX/VX Ace Graphics/ and Audio/SE.
// null: nothing tells (plain .png/.ogg in folders of their own names): really unknown.
const RGSS_DATA   = { rxdata: 'RPG Maker XP', rxproj: 'RPG Maker XP', rvdata: 'RPG Maker VX', rvproj: 'RPG Maker VX', rvdata2: 'RPG Maker VX Ace', rvproj2: 'RPG Maker VX Ace' };
const MVMZ_IMG    = /^(animations|battlebacks1|battlebacks2|characters|enemies|faces|parallaxes|pictures|sv_actors|sv_enemies|system|tilesets|titles1|titles2)$/;
const MVMZ_AUDIO  = /^(bgm|bgs|me|se)$/;
const RGSS_AUDIO  = /^(BGM|BGS|ME|SE)$/;
const XP_GRAPHICS = /^(autotiles|fogs|gameovers|icons|panoramas|transitions|windowskins)$/i;
const VXA_GRAPHICS = /^(battlebacks1|battlebacks2|titles1|titles2)$/i;
const RGSS_GRAPHICS = /^(animations|battlers|characters|faces|parallaxes|pictures|system|tilesets|titles)$/i;
const RM2K_DIR    = /^(charset|chipset|faceset|battlecharset|battleweapon|battle2|system2|backdrop)$/i;
function layoutEngine(paths) {
  let mvmz = false, rgss = '', rgssAny = false, rm2k = false;
  for (const p of paths || []) {
    const parts = String(p).split('/');
    const name = parts[parts.length - 1];
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
    if (ext && RGSS_DATA[ext]) return RGSS_DATA[ext];   // the editor's own data: exact
    if (/^RGSS1\w*\.dll$/i.test(name)) return 'RPG Maker XP';
    if (/^RGSS2\w*\.dll$/i.test(name)) return 'RPG Maker VX';
    if (/^RGSS3\w*\.dll$/i.test(name)) return 'RPG Maker VX Ace';
    if (/^(rmmz_core\.js|.+\.rmmzsave)$/.test(name)) return 'RPG Maker MZ';
    if (/^(rpg_core\.js|.+\.rpgsave)$/.test(name)) return 'RPG Maker MV';
    if (ext === 'xyz' || ext === 'lmu' || /^RPG_RT\.(ldb|lmt)$/i.test(name)) rm2k = true;
    const mv = mvmzEngine(null, [name]);
    if (mv) return mv;
    for (let i = 0; i < parts.length - 1; i++) {
      const dir = parts[i], sub = parts[i + 1];
      if (RM2K_DIR.test(dir)) rm2k = true;
      if ((dir === 'img' && MVMZ_IMG.test(sub)) || (dir === 'audio' && MVMZ_AUDIO.test(sub))) mvmz = true;
      if (/^graphics$/i.test(dir)) {
        if (XP_GRAPHICS.test(sub)) rgss = rgss && rgss !== 'RPG Maker XP' ? 'mixed' : 'RPG Maker XP';
        else if (VXA_GRAPHICS.test(sub)) rgss = rgss && rgss !== 'RPG Maker VX Ace' ? 'mixed' : 'RPG Maker VX Ace';
        else if (RGSS_GRAPHICS.test(sub)) rgssAny = true;
      }
      if (dir === 'Audio' && RGSS_AUDIO.test(sub)) rgssAny = true;
    }
  }
  // Games of more than one family side by side (a folder of games): no one engine.
  if (rm2k + mvmz + !!(rgss || rgssAny) > 1) return null;
  if (rm2k) return 'RPG Maker 2000/2003';
  if (rgss && rgss !== 'mixed') return rgss;
  if (rgss || rgssAny) return 'RPG Maker XP/VX/VX Ace';
  return mvmz ? 'RPG Maker MV/MZ' : null;
}

// ─── Engines other than RPG Maker (same block in MakerLens Assets and Events: copy it over) ───
// foreignEngine(paths): a game of another engine, told from listed names only (never a file's
// content), for the counter (engineCode) and the messages. Paths of files and folders, '/' or
// '\\', a folder with or without its trailing '/'. '' when nothing tells, or when two of these
// families sit side by side (a folder of games). RPG Maker Unite is a Unity game: its project
// keeps its data in Assets/RPGMaker/, a build names its RPGMaker files inside <Game>_Data/.
const FOREIGN_ENGINES = [
  ['WOLF RPG Editor', /(\.wolf|\.mps|(^|\/)gurugurusmf4\.dll)$|(^|\/)data\/basicdata(\/|$)/],
  ['RPG Maker Unite', /(^|\/)assets\/rpgmaker(\/|$)|(^|\/)[^/]+_data\/(.+\/)?[^/]*rpgmaker[^/]*\/?$/],
  ['Unity', /(^|\/)(unityplayer\.(dll|so)|gameassembly\.(dll|so)|unitycrashhandler(32|64)\.exe)$|(^|\/)[^/]+_data\/(globalgamemanagers|data\.unity3d|resources\.assets|level\d+|sharedassets\d+\.assets|managed|il2cpp_data|streamingassets)(\/|$)/],
  ["Ren'Py", /(\.rpa|\.rpyc?|\.rpymc)$|(^|\/)renpy(\/|$)/]
];
function foreignEngine(paths) {
  const found = new Set();
  for (const raw of paths || []) {
    const p = String(raw).replace(/\\/g, '/').toLowerCase();
    for (const [label, re] of FOREIGN_ENGINES) if (re.test(p)) { found.add(label); break; }
  }
  if (found.has('RPG Maker Unite')) found.delete('Unity');   // Unite is built on Unity
  return found.size === 1 ? [...found][0] : '';
}
// ─── end of the block ───

// What to say when a picked folder holds no image or audio: name it and say which folder to
// pick. A folder inside the game (data/, js/, img/pictures…) gets "the folder above it".
const INNER_DIRS = /^(data|js|fonts|save|movies|effects|icon|css|locales?)$/i;
// The error a loader throws for it: runLoad counts it apart from other failures.
function noMediaError(name) { const e = new Error(noMediaMessage(name)); e.noMedia = true; return e; }
function noMediaMessage(name) {
  const where = "the game's main folder: the one that holds img/ and audio/ (or Graphics/ and Audio/, or an .rgss archive), usually next to Game.exe";
  if (name && INNER_DIRS.test(name)) return `"${name}" is a folder inside the game and holds no images or audio. Select the folder above it instead, ${where}.`;
  return `No images or audio found${name ? ` in "${name}"` : ''}. Select ${where}.`;
}

// File order in the grid: by name, numbers by value (Actor2 before Actor10), case ignored.
const NAME_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byName = paths => paths.slice().sort(NAME_ORDER.compare);
