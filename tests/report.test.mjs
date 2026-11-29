// js/report.js: the bug-report box of a failed open. Same test in MakerLens Assets and Events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL('../js/report.js', import.meta.url), 'utf8') + '\nthis.Report = Report;', ctx, { filename: 'report.js' });
const { Report } = ctx;
const err = (name, message, extra = {}) => Object.assign(new Error(message), { name }, extra);

test('kind() gives one of the fixed kinds, never anything from the message', () => {
  const cases = [
    [err('Error', 'x', { noMedia: true }), 'nomedia'],
    [err('NotAllowedError', 'denied'), 'permission'],
    [err('SecurityError', 'nope'), 'permission'],
    [err('NotReadableError', 'cannot read My Secret Game/img'), 'read'],
    [err('NotFoundError', 'gone'), 'read'],
    [err('RangeError', 'Array buffer allocation failed'), 'memory'],
    [err('Error', 'Out of memory'), 'memory'],
    [err('TypeError', 'Failed to fetch'), 'network'],
    [err('RemoteError', 'x', { code: 'network' }), 'network'],
    [err('RemoteError', 'x', { code: 'access' }), 'permission'],
    [err('RemoteError', 'x', { code: 'link' }), 'format'],
    [err('SyntaxError', 'Unexpected token'), 'format'],
    [err('Error', 'x', { kind: 'read' }), 'read'],
    [err('Error', 'x', { kind: 'Map001' }), 'other'],
    [err('Error', 'anything else'), 'other'],
    [vm.runInContext(readFileSync(new URL('../js/decrypt-rgssad.js', import.meta.url), 'utf8') + "\n;(() => { try { parseRGSSAD(new ArrayBuffer(4)); } catch (e) { return e; } })()", vm.createContext({ TextDecoder, DataView, Uint8Array, ArrayBuffer })), 'format'],
    [null, 'other'],
  ];
  for (const [e, want] of cases) {
    const k = Report.kind(e);
    assert.equal(k, want, String(e && e.message));
    assert.ok(Report.KINDS.includes(k));
  }
});

test('browser() names the browser and system in words', () => {
  assert.equal(Report.browser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'Chrome 131 on Windows');
  assert.equal(Report.browser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), 'Edge 131 on Windows');
  assert.equal(Report.browser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'), 'Chrome 130 on Android');
  assert.equal(Report.browser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari 18 on iOS');
  assert.equal(Report.browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0'), 'Firefox 132 on macOS');
  assert.equal(Report.browser(''), 'Unknown browser on an unknown system');
});

test('the picked name (folder, archive, link host) is replaced by [folder] in the message', () => {
  const t = Report.text({ name: 'My Game', message: '"My Game" is a folder inside the game. Select the folder above My Game.' });
  assert.match(t, /Message: "\[folder\]" is a folder inside the game\. Select the folder above \[folder\]\.$/);
  assert.doesNotMatch(t, /My Game/);
  assert.match(Report.text({ name: 'Game.rgss3a', error: new Error('Could not read Game.rgss3a') }), /Message: Could not read \[folder\]$/);
  assert.equal(Report.redact('Read 3 files of 3 files', '3 files'), 'Read 3 files of 3 files');   // a count, not a name
  assert.equal(Report.redact('a b', 'a'), 'a b');   // one letter: too short to be a name
});

test('text() lists what a bug report needs, in a fixed order', () => {
  const t = Report.text({
    tool: 'MakerLens Assets', location: { protocol: 'https:', host: 'makerlens.kokoroou.com', pathname: '/assets/' }, way: 'open-picker', engine: 'RPG Maker MZ', step: 'Reading files',
    error: err('NotReadableError', 'The file could not be read'), ua: 'Chrome/131.0 (Windows NT 10.0)', date: new Date('2026-11-29T10:00:00Z'),
  });
  assert.equal(t, [
    'MakerLens Assets (makerlens.kokoroou.com/assets/)', 'Date: 2026-11-29', 'Browser: Chrome 131 on Windows',
    'Opened with: Select Game Folder (folder picker)', 'Engine: RPG Maker MZ', 'Step: Reading files',
    'Error kind: read (NotReadableError)', 'Message: The file could not be read',
  ].join('\n'));
  const empty = Report.text({ location: { protocol: 'file:', pathname: '/C:/Users/someone/makerlens/index.html' }, date: new Date('2026-11-29T00:00:00Z') });
  assert.match(empty, /^MakerLens \(local copy\)\n/);
  assert.doesNotMatch(empty, /someone/);
  assert.match(empty, /Opened with: not recorded\nEngine: not detected\nStep: not recorded\nError kind: other\nMessage: $/);
});
