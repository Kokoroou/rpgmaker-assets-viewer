import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Runs js/site.js + js/analytics.js with a fake browser; returns the requests and countEvent.
function setup({ host = 'makerlens.kokoroou.com', dnt, gpc } = {}) {
  const sent = [], images = [];
  class Image { set src(u) { sent.push(new URL(u)); images.push(this); } }
  const ctx = vm.createContext({
    location: { hostname: host, pathname: '/assets/', search: '' },
    navigator: { doNotTrack: dnt, globalPrivacyControl: gpc },
    document: { referrer: '' },
    Image, URLSearchParams, Math, setTimeout, Promise,
  });
  for (const f of ['site.js', 'analytics.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
  return { sent, images, countEvent: vm.runInContext('countEvent', ctx) };
}

test('countEvent: the fixed names are sent as events with no other data', async () => {
  const { sent, images, countEvent } = setup();
  sent.length = 0; images.length = 0;
  const done = countEvent('image_view-mz');
  assert.equal(sent.length, 1);
  assert.deepEqual([...sent[0].searchParams.keys()].sort(), ['e', 'p', 'rnd', 't']);
  assert.equal(sent[0].searchParams.get('p'), 'as-image_view-mz');   // page code first
  assert.equal(sent[0].searchParams.get('t'), 'as-image_view-mz');
  images[0].onerror();                          // answered or failed: either way the page may go on
  await done;
  await countEvent('feedback_send');
  assert.equal(sent.length, 2);
  await countEvent('anything-else');            // not in the list: nothing is sent
  assert.equal(sent.length, 2);
});

test('countEvent resolves after a short wait without an answer, and is a no-op off the public site', async () => {
  const a = setup(); a.sent.length = 0;
  await a.countEvent('dupes_on-mz');
  assert.equal(a.sent.length, 1);
  const b = setup({ host: 'localhost' });
  await b.countEvent('dupes_on-mz');
  assert.equal(b.sent.length, 0);
  const c = setup({ gpc: true });
  await c.countEvent('dupes_on-mz');
  assert.equal(c.sent.length, 0);
});

test('countEvent counts every name each time, up to 30 per name and page load; old names are gone', async () => {
  const { sent, countEvent } = setup();
  sent.length = 0;
  await countEvent('image_view-mz');
  await countEvent('image_view-mz');
  await countEvent('dir_pick-mz-ok');
  await countEvent('dir_drop-open-fail-nomedia');
  assert.deepEqual(sent.map(u => u.searchParams.get('p')), ['as-image_view-mz', 'as-image_view-mz', 'as-dir_pick-mz-ok', 'as-dir_drop-open-fail-nomedia']);
  for (const u of sent) assert.deepEqual([...u.searchParams.keys()].sort(), ['e', 'p', 'rnd', 't']);
  sent.length = 0;
  for (let i = 0; i < 40; i++) await countEvent('search_run-vxace');
  assert.equal(sent.length, 30);   // a cap, so a loop can never flood the counter
  sent.length = 0;
  for (const old of ['open-ok', 'open-picker', 'engine-mz', 'open-fail-other', 'lightbox-image', 'sprite-anim', 'filter-used',
    'dupes-on', 'search-used', 'feedback-shown', 'feedback-sent', 'feedback_card-mv-sent', 'image_view-mz-use', 'switch-to-events', 'picker-unsupported', 'js-error']) await countEvent(old);
  assert.equal(sent.length, 0);
});

// The code table of analytics.js, without a browser.
function table() {
  const ctx = vm.createContext({ location: { hostname: 'localhost' }, navigator: {}, URLSearchParams });
  for (const f of ['site.js', 'analytics.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
  return vm.runInContext('({ CODES, USES, FEATURES, eventName, EVENTS })', ctx);
}

test('names: <use>-<step>-<status>[-<error>], only from the code table', () => {
  const { CODES, USES, FEATURES, eventName, EVENTS } = table();
  assert.equal(eventName('dir_pick', 'mz', 'ok'), 'dir_pick-mz-ok');
  assert.equal(eventName('dir_drop', 'open', 'fail', 'nomedia'), 'dir_drop-open-fail-nomedia');
  assert.equal(eventName('link_enter', 'mv', 'fail', 'memory'), 'link_enter-mv-fail-memory');
  assert.equal(eventName('dir_pick', 'open', 'cancel'), 'dir_pick-open-cancel');
  assert.equal(eventName('image_view', 'mz'), 'image_view-mz');
  assert.equal(eventName('feedback_show'), 'feedback_show');
  assert.equal(eventName('feedback_skip'), 'feedback_skip');
  assert.equal(eventName('feedback_send'), 'feedback_send');
  assert.equal(eventName('page', 'open', 'fail', 'script'), 'page-open-fail-script');
  for (const bad of [['dir', 'mz', 'ok'], ['dir_pick', 'mvz', 'ok'], ['dir_pick', 'mz'], ['dir_pick', 'mz', 'use'], ['dir_pick', 'mz', 'fail'],
    ['dir_pick', 'mz', 'fail', 'other'], ['dir_pick', 'mz', 'fail', 'script'], ['dir_pick', 'mz', 'ok', 'read'], ['image_view', 'mz', 'ok'],
    ['page', 'mz', 'fail', 'read'], ['graph_view', 'mv', 'use'], ['image_view', 'mz', 'ok'], ['image_view', '', ''], ['feedback_show', 'mz'], ['feedback_show', '', 'ok'], ['feedback_card', 'mz', 'shown'], ['toString', 'mz'], ['dir_pick', 'My Game', 'ok']]) assert.equal(eventName(...bad), '', bad.join());
  const statuses = [...new Set(Object.values(USES).flatMap(u => u.status))];
  const errors = [...new Set(Object.values(USES).flatMap(u => u.error || []))];
  const positions = [Object.keys(USES), [...CODES.step], statuses, errors];
  for (const c of positions.flat()) {
    assert.match(c, /^[a-z0-9_]+$/, c);                         // no dash inside a code
    assert.ok(!/ok|fail|cancel/.test(c) || ['ok', 'fail', 'cancel'].includes(c), c);
  }
  const all = positions.flat();
  assert.equal(new Set(all).size, all.length, 'a code is used at two positions');
  assert.equal(new Set(EVENTS).size, EVENTS.length);
  assert.ok(EVENTS.every(n => n && eventName(...n.split('-')) === n));
  assert.deepEqual([...FEATURES], ['image_view', 'audio_play', 'sprite_play', 'filter_set', 'dupes_on', 'search_run']);
});

test('every failure kind of js/report.js is an error code of an open', () => {
  const { CODES } = table();
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/report.js', import.meta.url), 'utf8') + '\nthis.Report = Report;', ctx);
  assert.deepEqual([...ctx.Report.KINDS], [...CODES.error]);
});

test('the app counts only through trackOpen/trackUse with codes from the table', () => {
  const { USES, CODES } = table();
  const src = ['app.js', 'ui.js', 'filters.js', 'feedback.js']
    .map(f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8')).join('\n');
  assert.ok(!/\btrack\(\s*'/.test(src), 'a name is sent by hand');
  assert.ok(!/countEvent\(\s*'/.test(src), 'a name is sent by hand');
  const uses = new Set([...src.matchAll(/trackUse\(\s*'([a-z0-9_]+)'/g)].map(m => m[1]));
  for (const m of src.matchAll(/trackUse\(\s*[^'()]*\? '([a-z_]+)' : '([a-z_]+)'/g)) { uses.add(m[1]); uses.add(m[2]); }
  assert.ok(uses.size >= 5, [...uses].join(' '));
  for (const u of uses) assert.ok(USES[u], u);
  for (const u of ['feedback_show', 'feedback_skip', 'feedback_send']) assert.ok(src.includes(`event('${u}')`) && USES[u], u);
  const ways = new Set([...src.matchAll(/'([a-z]+_[a-z]+)'/g)].map(m => m[1]).filter(w => /_(pick|drop|enter|auto)$/.test(w)));
  assert.ok(ways.size >= 8, [...ways].join(' '));
  for (const w of ways) assert.ok(CODES.way.includes(w), w);
});

test('mvmzEngine tells MV from MZ by System.json, else by the encrypted extensions', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.mvmzEngine = mvmzEngine;', ctx);
  const f = ctx.mvmzEngine;
  assert.equal(f({ advanced: { screenWidth: 816 }, encryptionKey: 'ab' }), 'RPG Maker MZ');
  assert.equal(f({ encryptionKey: 'ab', gameTitle: 'x' }), 'RPG Maker MV');
  assert.equal(f(null, ['img/pictures/a.png_', 'audio/se/b.ogg_']), 'RPG Maker MZ');
  assert.equal(f(null, ['www/img/a.rpgmvp']), 'RPG Maker MV');
  assert.equal(f(null, ['a.png', 'b.ogg']), null);
  assert.equal(f(null, null), null);
});

test('engineCode maps engine labels to the step codes of the table', () => {
  const { CODES } = table();
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.engineCode = engineCode;', ctx);
  const cases = {
    'RPG Maker MZ': 'mz', 'RPG Maker MV': 'mv', 'MV/MZ': 'mvmz', 'RPG Maker MV/MZ': 'mvmz',
    'RPG Maker XP': 'xp', 'RPG Maker VX': 'vx', 'RPG Maker VX Ace': 'vxace', 'RPG Maker XP/VX/VX Ace': 'rgss',
    'RPG Maker 2000/2003': '2k', 'RPG Maker 2000': '2000', 'RPG Maker 2003': '2003', 'RGSSAD archive': 'other', '': 'other', null: 'other',
    'WOLF RPG Editor': 'wolf', 'RPG Maker Unite': 'unite', 'Unity': 'unity', "Ren'Py": 'renpy',
  };
  for (const [label, want] of Object.entries(cases)) {
    assert.equal(ctx.engineCode(label === 'null' ? null : label), want, label);
    assert.ok(CODES.step.includes(want), want);
  }
});

test('trackOpen and trackUse: one name each, with the engine known so far or of the game on screen', () => {
  const got = [];
  const ctx = vm.createContext({ location: { hostname: 'localhost' }, navigator: {}, URLSearchParams, got });
  for (const f of ['site.js', 'analytics.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.trackOpen = trackOpen; this.trackUse = trackUse;', ctx);
  vm.runInContext('countEvent = n => { got.push(n); return Promise.resolve(); }', ctx);   // after analytics.js set its own
  ctx.trackUse('page', 'fail', 'script');                  // before any game
  ctx.trackOpen('dir_drop', null, 'fail', 'nomedia');
  ctx.trackOpen('dir_pick', 'RPG Maker MZ', 'ok');
  ctx.trackUse('image_view');
  ctx.trackUse('feedback_show');
  ctx.trackOpen('archive_pick', 'RPG Maker VX Ace', 'fail', 'format');   // the MZ game stays on screen
  ctx.trackUse('search_run');
  ctx.trackOpen('files_pick', '', 'ok');
  ctx.trackUse('audio_play');
  ctx.trackOpen('dir_pick', null, 'cancel');
  ctx.trackUse('nothing_like_this');
  assert.deepEqual(got, ['page-open-fail-script', 'dir_drop-open-fail-nomedia', 'dir_pick-mz-ok', 'image_view-mz', 'feedback_show',
    'archive_pick-vxace-fail-format', 'search_run-mz', 'files_pick-other-ok', 'audio_play-other', 'dir_pick-open-cancel']);
});

test('layoutEngine names the engine from listed names only, and leaves plain media unknown', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.layoutEngine = layoutEngine; this.engineCode = engineCode;', ctx);
  const code = paths => ctx.engineCode(ctx.layoutEngine(paths));
  // Unpacked XP / VX / VX Ace games and projects: their Data/ files, project file or RGSS dll.
  assert.equal(code(['Game/Data/Map001.rvdata2', 'Game/Graphics/Pictures/a.png']), 'vxace');
  assert.equal(code(['Game/Data/Map001.rvdata']), 'vx');
  assert.equal(code(['Game/Data/Scripts.rxdata']), 'xp');
  assert.equal(code(['Project/Game.rvproj2']), 'vxace');
  assert.equal(code(['Game/RGSS102E.dll']), 'xp');
  assert.equal(code(['Game/System/RGSS301.dll']), 'vxace');
  // Graphics/ picked or kept without Data/: its folders, else XP, VX or VX Ace together.
  assert.equal(code(['Graphics/Windowskins/w.png', 'Graphics/Pictures/a.png']), 'xp');
  assert.equal(code(['Graphics/Battlebacks1/b.png']), 'vxace');
  assert.equal(code(['Graphics/Pictures/a.png']), 'rgss');
  assert.equal(code(['Game/Audio/BGM/x.ogg']), 'rgss');
  // MV/MZ inner folders, nested games, saves and core scripts.
  assert.equal(code(['img/pictures/a.png']), 'mvmz');
  assert.equal(code(['Games/My Game/www/img/characters/a.png']), 'mvmz');
  assert.equal(code(['Game/audio/se/a.ogg']), 'mvmz');
  assert.equal(code(['Game/img/pictures/a.png_']), 'mz');
  assert.equal(code(['www/img/pictures/a.rpgmvp']), 'mv');
  assert.equal(code(['Game/js/rmmz_core.js']), 'mz');
  assert.equal(code(['save/file1.rpgsave']), 'mv');
  // RPG Maker 2000/2003: .xyz images, map units, its own folder names.
  assert.equal(code(['Picture/a.xyz']), '2k');
  assert.equal(code(['Game/CharSet/hero.png']), '2k');
  assert.equal(code(['Game/Map0001.lmu']), '2k');
  // Nothing tells: plain media in folders of their own names, or games of two families side by side.
  assert.equal(ctx.layoutEngine(['shots/a.png', 'b.ogg']), null);
  assert.equal(ctx.layoutEngine(['pictures/a.png']), null);
  assert.equal(ctx.layoutEngine(['a.png', 'Images/System/b.png', 'Music/bgm/c.ogg']), null);
  assert.equal(ctx.layoutEngine(['All/A/img/pictures/a.png', 'All/B/Graphics/Pictures/b.png']), null);
  assert.equal(ctx.layoutEngine([]), null);
  assert.equal(ctx.layoutEngine(null), null);
});

test('foreignEngine names WOLF RPG Editor, RPG Maker Unite, Unity and Ren\'Py from listed names only', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.foreignEngine = foreignEngine; this.engineCode = engineCode;', ctx);
  const code = paths => ctx.engineCode(ctx.foreignEngine(paths));
  // WOLF RPG Editor: its archives (Data.wolf), map files, BasicData/ or its MIDI dll.
  assert.equal(code(['Game/Data.wolf', 'Game/Game.exe']), 'wolf');
  assert.equal(code(['Game/Data/BasicData', 'Game/Data/Picture/a.png']), 'wolf');
  assert.equal(code(['Game/Data/MapData/Map000.mps']), 'wolf');
  assert.equal(code(['Game\\GuruguruSMF4.dll']), 'wolf');
  // Unity: its player and its <Game>_Data files.
  assert.equal(code(['Game/UnityPlayer.dll', 'Game/Game.exe']), 'unity');
  assert.equal(code(['Game/Game_Data/StreamingAssets/', 'Game/Game_Data/sharedassets0.assets']), 'unity');
  assert.equal(code(['Game/Game_Data/il2cpp_data']), 'unity');
  // RPG Maker Unite: a Unity game whose project or build names its RPGMaker files.
  assert.equal(code(['Project/Assets/RPGMaker/Storage/Map', 'Project/Assets/Scenes']), 'unite');
  assert.equal(code(['Game/UnityPlayer.dll', 'Game/Game_Data/StreamingAssets/aa/rpgmaker_storage.bundle']), 'unite');
  // Ren'Py: its engine folder or archives and scripts.
  assert.equal(code(['Game/renpy', 'Game/game/images/a.png']), 'renpy');
  assert.equal(code(['Game/game/archive.rpa']), 'renpy');
  assert.equal(code(['Game/game/script.rpyc']), 'renpy');
  // Nothing tells, or two families side by side (a folder of games): no one engine.
  assert.equal(ctx.foreignEngine(['img/pictures/a.png', 'audio/se/b.ogg']), '');
  assert.equal(ctx.foreignEngine(['Assets/rpgmaker.png']), '');
  assert.equal(ctx.foreignEngine(['A/Data.wolf', 'B/UnityPlayer.dll']), '');
  assert.equal(ctx.foreignEngine([]), '');
  assert.equal(ctx.foreignEngine(null), '');
});

test('the foreignEngine block is the same as MakerLens Events\'', () => {
  const block = f => { const t = readFileSync(f, 'utf8'); return t.slice(t.indexOf('// ─── Engines other than RPG Maker'), t.indexOf('// ─── end of the block ───')); };
  const own = block(new URL('../js/constants.js', import.meta.url));
  assert.ok(own.includes('function foreignEngine'));
  let other = null; try { other = block(new URL('../../rpgmaker-events-viewer/js/constants.js', import.meta.url)); } catch {}
  if (other) assert.equal(own, other, 'the foreignEngine block differs from MakerLens Events');
});
