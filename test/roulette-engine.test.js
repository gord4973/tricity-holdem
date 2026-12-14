// Tricity Roulette: rules engine payouts, bet coverage, bots, call bets, and the phone layout's tap-to-bet geometry.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const E = require('../roulette/engine'), Bots = require('../roulette/bots');

test('wheels: 37 / 38 distinct pockets, colours', () => {
  assert.equal(E.WHEEL_EU.length, 37); assert.equal(new Set(E.WHEEL_EU).size, 37); assert.equal(E.WHEEL_US.length, 38); assert.equal(new Set(E.WHEEL_US).size, 38);
  assert.equal(E.colorOf(0), 'green'); assert.equal(E.colorOf(37), 'green'); assert.equal(E.colorOf(32), 'red'); assert.equal(E.colorOf(17), 'black'); assert.equal(E.RED.size, 18);
});
test('payouts: 35, 17, 11, 8, 6 (top line), 5, 2, 1 to 1', () => {
  for (const [k, p] of [['n:17', 35], ['sp:16-17', 17], ['sp:14-17', 17], ['st:4', 11], ['tr:0-1-2', 11], ['co:1', 8], ['ff', 8], ['tl', 6], ['sl:1', 5], ['dz:1', 2], ['cl:3', 2], ['red', 1], ['odd', 1], ['high', 1]]) assert.equal(E.payFor(k), p, k);
});
test('only real bets are accepted, per wheel type', () => {
  for (const k of ['n:37', 'sp:0-37', 'sp:2-37', 'sp:3-37', 'tr:37-2-3', 'tl']) { assert.ok(E.cover(k, 'us'), k + ' us'); assert.equal(E.cover(k, 'eu'), null, k + ' not eu'); }
  for (const k of ['ff', 'tr:0-2-3', 'sp:0-3']) assert.ok(E.cover(k, 'eu'), k);
  for (const k of ['sp:3-4', 'sp:1-3', 'co:3', 'co:33', 'st:2', 'sl:34', 'n:38', 'dz:4', 'x', 'n:1.5', 'sp:17-16']) assert.equal(E.cover(k, 'eu'), null, k);
  let n = 0; for (let a = 1; a <= 36; a++) for (let b = a + 1; b <= 36; b++) if (E.cover('sp:' + a + '-' + b)) n++; assert.equal(n, 57, '57 splits on the number grid');
  let c = 0; for (let a = 1; a <= 36; a++) if (E.cover('co:' + a)) c++; assert.equal(c, 22, '22 corners');
});
test('every pocket pays exactly what the rules say (single zero, random bets)', () => {
  const keys = ['n:0', 'n:5', 'sp:0-1', 'sp:5-8', 'st:31', 'tr:0-2-3', 'co:25', 'ff', 'sl:13', 'dz:2', 'cl:1', 'red', 'black', 'odd', 'even', 'low', 'high'];
  for (let n = 0; n <= 36; n++) { const t = new E.Table({ min: 500, max: 100000, startChips: 1000000 }), p = t.addPlayer('a', 'A');
    for (const k of keys) assert.ok(t.place(p, k, 500).ok, k);
    const res = t.resolve(n)[p.id]; let want = 0; for (const k of keys) { const c = E.cover(k); want += c.includes(n) ? 500 * E.payFor(k) : -500; }
    assert.equal(res.net, want, 'pocket ' + n); assert.equal(p.chips, 1000000 + want); assert.deepEqual(p.bets, {}); assert.equal(Object.keys(p.lastBets).length, keys.length); }
});
test('La Partage returns half of even-money bets on zero', () => {
  const t = new E.Table({ min: 500, startChips: 10000, partage: true }), p = t.addPlayer('a', 'A'); t.place(p, 'red', 1000); t.place(p, 'odd', 1000); t.place(p, 'n:7', 500);
  const r = t.resolve(0)[p.id]; assert.equal(r.net, -500 - 500 - 500); assert.equal(p.chips, 10000 - 1500);
});
test('limits: outside minimum, inside-total minimum, table max, chips', () => {
  const t = new E.Table({ min: 500, max: 100000, startChips: 100000 }), p = t.addPlayer('a', 'A');
  assert.match(t.place(p, 'red', 100).error, /minimum/); assert.ok(t.place(p, 'n:7', 100).ok); assert.equal(t.shortInside(p), 400);
  assert.match(t.place(p, 'n:8', t.maxFor('n:8') + 100).error, /max/); assert.equal(t.maxFor('n:8'), 10000); assert.equal(t.maxFor('red'), 100000);
  assert.match(t.place(p, 'dz:1', 200000).error, /max|chips/);
  const q = t.addPlayer('b', 'B'); q.chips = 300; assert.match(t.place(q, 'n:1', 500).error, /chips/);
});
test('undo, clear, repeat and double', () => {
  const t = new E.Table({ min: 500, startChips: 100000 }), p = t.addPlayer('a', 'A'); t.place(p, 'n:7', 500); t.place(p, 'red', 1000);
  assert.equal(t.remove(p, 'n:7', 200).removed, 200); assert.equal(p.bets['n:7'], 300); assert.equal(t.clear(p), 1300); assert.equal(p.chips, 100000);
  assert.match(t.rebet(p).error, /No last bet/); t.place(p, 'n:7', 500); t.place(p, 'red', 1000); t.resolve(20);
  assert.ok(t.rebet(p).ok); assert.deepEqual(p.bets, { 'n:7': 500, red: 1000 }); assert.ok(t.rebet(p, true).ok); assert.deepEqual(p.bets, { 'n:7': 1000, red: 2000 });
});
test('call bets: voisins 9 chips / tiers 6 / orphelins 5 / jeu zero 4 / neighbours', () => {
  const units = c => E.expandCall(c, 100, 'eu').reduce((a, [, v]) => a + v, 0) / 100;
  assert.equal(units('voisins'), 9); assert.equal(units('tiers'), 6); assert.equal(units('orphelins'), 5); assert.equal(units('zero'), 4);
  const cov = c => new Set(E.expandCall(c, 100, 'eu').flatMap(([k]) => E.cover(k, 'eu')));
  assert.equal(cov('voisins').size, 17); assert.equal(cov('tiers').size, 12); assert.equal(cov('orphelins').size, 8); assert.equal(cov('zero').size, 7);
  assert.deepEqual(E.neighbours(0, 2), [3, 26, 0, 32, 15]); assert.deepEqual(E.expandCall('nb', 100, 'us', 37, 1).map(x => x[0]), ['n:1', 'n:37', 'n:27']);
  assert.equal(E.expandCall('voisins', 100, 'us'), null);
});
test('stats: history, hot, cold, percentages', () => {
  const t = new E.Table({}); for (const n of [7, 7, 7, 0, 32, 17]) t.resolve(n); const s = t.stats();
  assert.deepEqual(s.recent.slice(0, 3), [17, 32, 0]); assert.deepEqual(s.hot[0], [7, 3]); assert.equal(s.spins, 6); assert.ok(Math.abs(s.red + s.black + s.green - 100) <= 1);
});
test('bots only make legal bets within their bankroll', () => {
  for (const wheel of ['eu', 'us']) for (const lv of Bots.LEVELS) { const t = new E.Table({ min: 500, max: 100000, startChips: 100000, wheel }), p = t.addPlayer('b', 'B');
    for (let i = 0; i < 200; i++) { const d = Bots.decide(lv, t, p); assert.ok(d.length > 0, lv + ' bets'); for (const [k, a] of d) { const r = t.place(p, k, a); assert.ok(r.ok, lv + ' ' + k + ' ' + a + ' ' + r.error); } assert.ok(!t.shortInside(p), lv + ' inside minimum'); t.resolve(Math.floor(Math.random() * 37)); if (p.chips < 20000) p.chips = 100000; } }
});
// ---- phone layout geometry (public/roulette/common.js, run without a browser)
function loadClient() {
  const doc = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, readyState: 'complete', addEventListener() {} };
  const ctx = { window: {}, document: doc, navigator: { userAgent: 'node', platform: 'node', maxTouchPoints: 0 }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/roulette', origin: 'http://x' }, matchMedia: () => ({ matches: false }), addEventListener() {}, setTimeout, clearTimeout, console };
  vm.createContext(ctx); return vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/roulette/common.js'), 'utf8') + ';({ RLayout, rCover, rPays })', ctx);
}
test('tapping where a bet\'s chips sit selects that bet (both layouts, both wheels)', () => {
  const C = loadClient();
  for (const wheel of ['eu', 'us']) { const keys = [];
    for (let n = 0; n <= (wheel === 'us' ? 37 : 36); n++) keys.push('n:' + n);
    for (let a = 1; a <= 36; a++) for (let b = a + 1; b <= 36; b++) if (E.cover('sp:' + a + '-' + b)) keys.push('sp:' + a + '-' + b);
    for (let a = 1; a <= 34; a += 3) keys.push('st:' + a); for (let a = 1; a <= 31; a += 3) keys.push('sl:' + a); for (let a = 1; a <= 32; a++) if (a % 3) keys.push('co:' + a);
    keys.push(...(wheel === 'us' ? ['sp:0-1', 'sp:0-2', 'sp:2-37', 'sp:3-37', 'sp:0-37', 'tr:0-1-2', 'tr:37-2-3', 'tl'] : ['sp:0-1', 'sp:0-2', 'sp:0-3', 'tr:0-1-2', 'tr:0-2-3', 'ff']), 'dz:1', 'dz:2', 'dz:3', 'cl:1', 'cl:2', 'cl:3', 'red', 'black', 'odd', 'even', 'low', 'high');
    for (const vert of [false, true]) for (const k of keys) { assert.ok(E.cover(k, wheel), k); const a = C.RLayout.anchor(vert, k, wheel); assert.ok(a, 'anchor ' + k); assert.equal(C.RLayout.hit(vert, a.x, a.y, wheel), k, (vert ? 'vertical ' : 'horizontal ') + wheel + ' ' + k);
      assert.deepEqual([...C.rCover(k)].sort((x, y) => x - y), [...E.cover(k, wheel)].sort((x, y) => x - y), 'client cover ' + k); assert.equal(C.rPays(k), E.payFor(k), 'client pays ' + k); } }
});
test('every tap on the layout means a legal bet', () => {
  const C = loadClient();
  for (const wheel of ['eu', 'us']) for (const vert of [false, true]) { const D = C.RLayout.dims(vert); for (let x = .02; x < D.W; x += .07) for (let y = .02; y < D.H; y += .07) { const k = C.RLayout.hit(vert, x, y, wheel); if (k) assert.ok(E.cover(k, wheel), wheel + ' ' + vert + ' ' + x.toFixed(2) + ',' + y.toFixed(2) + ' -> ' + k); } }
});
