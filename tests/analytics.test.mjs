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
  const done = countEvent('switch-to-events');
  assert.equal(sent.length, 1);
  assert.deepEqual([...sent[0].searchParams.keys()].sort(), ['e', 'p', 'rnd', 't']);
  assert.equal(sent[0].searchParams.get('p'), 'as-switch-to-events');   // page code first
  assert.equal(sent[0].searchParams.get('t'), 'as-switch-to-events');
  images[0].onerror();                          // answered or failed: either way the page may go on
  await done;
  await countEvent('feedback-sent');
  assert.equal(sent.length, 2);
  await countEvent('anything-else');            // not in the list: nothing is sent
  assert.equal(sent.length, 2);
});

test('countEvent resolves after a short wait without an answer, and is a no-op off the public site', async () => {
  const a = setup(); a.sent.length = 0;
  await a.countEvent('switch-to-events');
  assert.equal(a.sent.length, 1);
  const b = setup({ host: 'localhost' });
  await b.countEvent('switch-to-events');
  assert.equal(b.sent.length, 0);
  const c = setup({ gpc: true });
  await c.countEvent('switch-to-events');
  assert.equal(c.sent.length, 0);
});

test('countEvent sends a feature name at most once per page load, and each open name up to 30 times', async () => {
  const { sent, countEvent } = setup();
  sent.length = 0;
  await countEvent('lightbox-image');
  await countEvent('lightbox-image');
  await countEvent('dir_pick-mz-ok');
  await countEvent('dir_pick-mz-ok');
  await countEvent('dir_drop-open-fail-nomedia');
  assert.deepEqual(sent.map(u => u.searchParams.get('p')), ['as-lightbox-image', 'as-dir_pick-mz-ok', 'as-dir_pick-mz-ok', 'as-dir_drop-open-fail-nomedia']);
  for (const u of sent) assert.deepEqual([...u.searchParams.keys()].sort(), ['e', 'p', 'rnd', 't']);
  sent.length = 0;
  for (let i = 0; i < 40; i++) await countEvent('archive_pick-vxace-ok');
  assert.equal(sent.length, 30);   // a cap, so a loop can never flood the counter
  sent.length = 0;
  for (const old of ['open-ok', 'open-picker', 'engine-mz', 'open-fail-other']) await countEvent(old);
  assert.equal(sent.length, 0);    // the old names are gone
});

// The code table of analytics.js (OPEN, openEvent, OPEN_EVENTS), without a browser.
function table() {
  const ctx = vm.createContext({ location: { hostname: 'localhost' }, navigator: {}, URLSearchParams });
  for (const f of ['site.js', 'analytics.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
  return vm.runInContext('({ OPEN, openEvent, OPEN_EVENTS })', ctx);
}

test('open names: <way>-<step>-<status>[-<error>], only from the code table', () => {
  const { OPEN, openEvent, OPEN_EVENTS } = table();
  assert.equal(openEvent('dir_pick', 'mz', 'ok'), 'dir_pick-mz-ok');
  assert.equal(openEvent('dir_drop', 'open', 'fail', 'nomedia'), 'dir_drop-open-fail-nomedia');
  assert.equal(openEvent('link_enter', 'mv', 'fail', 'memory'), 'link_enter-mv-fail-memory');
  assert.equal(openEvent('dir_pick', 'open', 'cancel'), 'dir_pick-open-cancel');
  for (const bad of [['dir', 'mz', 'ok'], ['dir_pick', 'mvz', 'ok'], ['dir_pick', 'mz', 'done'], ['dir_pick', 'mz', 'fail'],
    ['dir_pick', 'mz', 'fail', 'other'], ['dir_pick', 'mz', 'ok', 'read'], ['dir_pick', 'My Game', 'ok']]) assert.equal(openEvent(...bad), '', bad.join());
  const all = Object.values(OPEN).flat();
  for (const c of all) {
    assert.match(c, /^[a-z0-9_]+$/, c);                         // no dash inside a code
    assert.ok(!/ok|fail|cancel/.test(c) || OPEN.status.includes(c), c);
  }
  assert.equal(new Set(all).size, all.length);                   // no code at two positions
  assert.equal(new Set(OPEN_EVENTS).size, OPEN_EVENTS.length);
  assert.equal(OPEN_EVENTS.length, OPEN.way.length * OPEN.step.length * (2 + OPEN.error.length));
});

test('every failure kind of js/report.js is an error code, and js-error is listed', () => {
  const { OPEN } = table();
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/report.js', import.meta.url), 'utf8') + '\nthis.Report = Report;', ctx);
  assert.deepEqual([...ctx.Report.KINDS], [...OPEN.error]);
  assert.ok(readFileSync(new URL('../js/analytics.js', import.meta.url), 'utf8').includes(`'js-error'`));
});

test('every name the app counts is in the list analytics.js sends', () => {
  const { OPEN } = table();
  const src = ['app.js', 'ui.js', 'filters.js', 'feedback.js']
    .map(f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8')).join('\n');
  const list = readFileSync(new URL('../js/analytics.js', import.meta.url), 'utf8');
  const used = new Set([...src.matchAll(/\b(?:track|event)\(\s*'([a-z0-9-]+)'/g)].map(m => m[1]));
  assert.ok(used.size > 8);
  for (const name of used) assert.ok(list.includes(`'${name}'`), `${name} is not in EVENTS`);
  // Ways passed to runLoad / openFolderLazy / openArchive / openLooseFiles / openPickedFiles.
  const ways = new Set([...src.matchAll(/'([a-z]+_[a-z]+)'/g)].map(m => m[1]).filter(w => /_(pick|drop|enter|auto)$/.test(w)));
  assert.ok(ways.size >= 7);
  for (const w of ways) assert.ok(OPEN.way.includes(w), w);
  assert.ok(!/track\('(open|engine)-/.test(src), 'an old open-*/engine-* name is still sent');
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
  const { OPEN } = table();
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.engineCode = engineCode;', ctx);
  const cases = {
    'RPG Maker MZ': 'mz', 'RPG Maker MV': 'mv', 'MV/MZ': 'mvmz', 'RPG Maker MV/MZ': 'mvmz',
    'RPG Maker XP': 'xp', 'RPG Maker VX': 'vx', 'RPG Maker VX Ace': 'vxace',
    'RPG Maker 2000/2003': '2k', 'RPG Maker 2000': '2000', 'RPG Maker 2003': '2003', 'RGSSAD archive': 'other', '': 'other', null: 'other',
  };
  for (const [label, want] of Object.entries(cases)) {
    assert.equal(ctx.engineCode(label === 'null' ? null : label), want, label);
    assert.ok(OPEN.step.includes(want), want);
  }
});

test('trackOpen sends one name: the engine known so far, else open (ok with no label: other)', () => {
  const got = [];
  const ctx = vm.createContext({ location: { hostname: 'localhost' }, navigator: {}, URLSearchParams });
  for (const f of ['site.js', 'analytics.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
  vm.runInContext(readFileSync(new URL('../js/constants.js', import.meta.url), 'utf8') + '\nthis.trackOpen = trackOpen;', ctx);
  ctx.got = got;
  vm.runInContext('countEvent = n => { got.push(n); return Promise.resolve(); }', ctx);   // after analytics.js set its own
  ctx.trackOpen('dir_pick', 'RPG Maker MZ', 'ok');
  ctx.trackOpen('dir_drop', null, 'fail', 'nomedia');
  ctx.trackOpen('files_pick', '', 'ok');
  ctx.trackOpen('archive_pick', 'RPG Maker VX Ace', 'fail', 'format');
  ctx.trackOpen('dir_pick', null, 'cancel');
  assert.deepEqual(got, ['dir_pick-mz-ok', 'dir_drop-open-fail-nomedia', 'files_pick-other-ok', 'archive_pick-vxace-fail-format', 'dir_pick-open-cancel']);
});
