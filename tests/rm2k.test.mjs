// rm2kEdition (js/xyz.js): RPG Maker 2000 or 2003. Same test in MakerLens Assets and Events.
// Synthetic databases only: a header and empty top-level chunks, no game data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ Uint8Array, ArrayBuffer, String });
vm.runInContext(readFileSync(new URL('../js/xyz.js', import.meta.url), 'utf8') + '\nthis.rm2kEdition = rm2kEdition;', ctx, { filename: 'xyz.js' });
const { rm2kEdition } = ctx;

const ber = n => { const out = [n & 0x7f]; while ((n = Math.floor(n / 128))) out.unshift((n & 0x7f) | 0x80); return out; };
// A database with the given top-level chunk ids, each holding `size` zero bytes.
const ldb = (ids, size = 3) => new Uint8Array([
  ...ber(11), ...[...'LcfDataBase'].map(c => c.charCodeAt(0)),
  ...ids.flatMap(id => [...ber(id), ...ber(size), ...new Array(size).fill(0)]), 0,
]);
const RM2000 = [0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19];

test('a database with 2003-only chunks is 2003, one without them is 2000', () => {
  assert.equal(rm2kEdition(ldb(RM2000)), 'RPG Maker 2000');
  assert.equal(rm2kEdition(ldb([...RM2000, 0x1d, 0x1e, 0x20])), 'RPG Maker 2003');
  assert.equal(rm2kEdition(ldb([...RM2000, 0x1e])), 'RPG Maker 2003');
  assert.equal(rm2kEdition(ldb(RM2000, 200).buffer), 'RPG Maker 2000');   // ArrayBuffer, 2-byte sizes
});

test('2003-only RTP folders say 2003 even without the database', () => {
  assert.equal(rm2kEdition(null, ['Game/BattleCharSet/a.png']), 'RPG Maker 2003');
  assert.equal(rm2kEdition(null, ['Battle2']), 'RPG Maker 2003');
  assert.equal(rm2kEdition(ldb(RM2000), ['Game/CharSet/a.png', 'Game/Battle/b.png']), 'RPG Maker 2000');
});

test('no database, another file or a damaged one: not told apart', () => {
  assert.equal(rm2kEdition(null, []), 'RPG Maker 2000/2003');
  assert.equal(rm2kEdition(new Uint8Array([10, ...[...'LcfMapTree'].map(c => c.charCodeAt(0)), 0])), 'RPG Maker 2000/2003');
  assert.equal(rm2kEdition(ldb(RM2000).subarray(0, 20)), 'RPG Maker 2000/2003');   // cut short
});
