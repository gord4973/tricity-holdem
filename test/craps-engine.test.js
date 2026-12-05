'use strict';
// Craps rules + payout unit tests, plus a large simulation that checks each bet's house edge.
const test = require('node:test'), assert = require('node:assert');
const { Table, EDGE } = require('../craps/engine');
function T(o) { const t = new Table(o); t.addPlayer('a', 'A'); t.startGame(); return t; }
const net = (r, s) => r.results.a.lines.filter(l => l.s === s).reduce((x, l) => x + l.net, 0);

test('pass line: naturals, craps, point made, seven out', () => {
  let t = T(); t.placeBet('a', 'pass', 1000); let r = t.roll(5, 2); assert.equal(net(r, 'pass'), 1000); assert.equal(t.get('a').bets.pass, 1000, 'winning line bet stays up');
  r = t.roll(1, 1); assert.equal(net(r, 'pass'), -1000); assert.equal(t.get('a').bets.pass, undefined);
  t.placeBet('a', 'pass', 1000); r = t.roll(6, 5); assert.ok(r.events.some(e => e.k === 'natural'));
  r = t.roll(2, 2); assert.equal(t.point, 4); t.placeBet('a', 'po', 3000); assert.throws(() => t.placeBet('a', 'po', 100), /limit/); // 3x on the 4
  assert.throws(() => t.removeBet('a', 'pass'), /can't come down/);
  r = t.roll(3, 1); assert.equal(net(r, 'pass'), 1000); assert.equal(net(r, 'po'), 6000); assert.equal(t.point, null); assert.ok(r.events.some(e => e.k === 'pointMade'));
  t.roll(4, 4); t.placeBet('a', 'po', 5000); r = t.roll(4, 3); assert.equal(net(r, 'pass'), -1000); assert.equal(net(r, 'po'), -5000); assert.ok(r.events.some(e => e.k === 'sevenOut'));
});
test('odds pay true odds 2:1, 3:2, 6:5 with 3-4-5x max', () => {
  for (const [a, b, mult, pay] of [[2, 2, 3, 2], [3, 2, 4, 1.5], [4, 2, 5, 1.2], [5, 5, 3, 2], [6, 3, 4, 1.5], [5, 3, 5, 1.2]]) {
    const t = T(); t.placeBet('a', 'pass', 1000); t.roll(a, b); t.placeBet('a', 'po', 1000 * mult); assert.throws(() => t.placeBet('a', 'po', 100)); const r = t.roll(a, b); assert.equal(net(r, 'po'), 1000 * mult * pay); }
});
test("don't pass: bar 12, lay odds", () => {
  let t = T(); t.placeBet('a', 'dp', 1000); let r = t.roll(6, 6); assert.equal(net(r, 'dp'), 0); assert.equal(t.get('a').bets.dp, 1000);
  r = t.roll(1, 2); assert.equal(net(r, 'dp'), 1000); r = t.roll(5, 6); assert.equal(net(r, 'dp'), -1000);
  t.placeBet('a', 'dp', 1000); t.roll(2, 2); t.placeBet('a', 'dpo', 6000); assert.throws(() => t.placeBet('a', 'dpo', 100)); r = t.roll(3, 4); assert.equal(net(r, 'dp'), 1000); assert.equal(net(r, 'dpo'), 3000);
  t = T(); t.placeBet('a', 'dp', 1000); t.roll(3, 3); t.placeBet('a', 'dpo', 1200); r = t.roll(3, 4); assert.equal(net(r, 'dpo'), 1000); // lay 6 pays 5:6
  t = T(); t.placeBet('a', 'dp', 1000); t.roll(4, 5); t.placeBet('a', 'dpo', 1500); r = t.roll(5, 4); assert.equal(net(r, 'dpo'), -1500);
});
test('come / dont come travel to numbers; come odds off on come-out', () => {
  const t = T(); t.placeBet('a', 'pass', 500); assert.throws(() => t.placeBet('a', 'come', 500), /point/); t.roll(2, 3); // point 5
  t.placeBet('a', 'come', 500); t.placeBet('a', 'dc', 500); let r = t.roll(4, 4); assert.equal(t.get('a').bets.c8, 500); assert.equal(t.get('a').bets.d8, 500); assert.equal(r.results.a.lines.filter(l => l.out === 'move').length, 2);
  t.placeBet('a', 'co8', 2500); assert.throws(() => t.placeBet('a', 'co8', 100)); r = t.roll(3, 2); assert.equal(t.point, null); // point made, now come-out
  r = t.roll(5, 3); assert.equal(net(r, 'c8'), 500); assert.equal(net(r, 'co8'), 0, 'come odds off on come-out: returned'); assert.equal(net(r, 'd8'), -500);
  const u = T(); u.placeBet('a', 'pass', 500); u.roll(2, 2); u.placeBet('a', 'come', 500); r = u.roll(5, 6); assert.equal(net(r, 'come'), 500); u.placeBet('a', 'come', 500); r = u.roll(6, 6); assert.equal(net(r, 'come'), -500);
  u.placeBet('a', 'dc', 500); r = u.roll(6, 6); assert.equal(net(r, 'dc'), 0); u.placeBet('a', 'come', 500); u.roll(3, 3); u.placeBet('a', 'co6', 2500); r = u.roll(4, 3); assert.equal(net(r, 'c6'), -500); assert.equal(net(r, 'co6'), -2500);
});
test('field, place, hardways, props', () => {
  const t = T(); t.placeBet('a', 'field', 1000); let r = t.roll(1, 1); assert.equal(net(r, 'field'), 2000); r = t.roll(6, 6); assert.equal(net(r, 'field'), 3000); r = t.roll(5, 6); assert.equal(net(r, 'field'), 1000); r = t.roll(2, 3); assert.equal(net(r, 'field'), -1000);
  // point is 5 now
  t.placeBet('a', 'p6', 600); t.placeBet('a', 'p5', 500); t.placeBet('a', 'p4', 500); t.placeBet('a', 'h8', 100); t.placeBet('a', 'h4', 100);
  r = t.roll(3, 3); assert.equal(net(r, 'p6'), 700); r = t.roll(1, 3); assert.equal(net(r, 'p4'), 900); assert.equal(net(r, 'h4'), -100);
  r = t.roll(4, 4); assert.equal(net(r, 'h8'), 900); assert.equal(t.get('a').bets.h8, 100);
  r = t.roll(6, 1); assert.equal(net(r, 'p6') + net(r, 'p5') + net(r, 'p4') + net(r, 'h8'), -1700);
  const u = T(); u.placeBet('a', 'p6', 600); let r2 = u.roll(5, 2); assert.equal(u.get('a').bets.p6, 600, 'place bets are off on the come-out'); 
  u.placeBet('a', 'any7', 100); u.placeBet('a', 'y11', 100); u.placeBet('a', 'craps', 100); u.placeBet('a', 'y2', 100); u.placeBet('a', 'y12', 100); u.placeBet('a', 'y3', 100); u.placeBet('a', 'horn', 400);
  r2 = u.roll(3, 4); assert.equal(net(r2, 'any7'), 400); assert.equal(net(r2, 'horn'), -400);
  for (const b of ['y11', 'craps', 'y2', 'y12', 'y3', 'horn']) if (!u.get('a').bets[b]) u.placeBet('a', b, b === 'horn' ? 400 : 100);
  r2 = u.roll(5, 6); assert.equal(net(r2, 'y11'), 1500); assert.equal(net(r2, 'horn'), 1200);
  for (const b of ['y11', 'craps', 'y2', 'y12', 'y3', 'horn']) if (!u.get('a').bets[b]) u.placeBet('a', b, b === 'horn' ? 400 : 100);
  r2 = u.roll(6, 6); assert.equal(net(r2, 'y12'), 3000); assert.equal(net(r2, 'craps'), 700); assert.equal(net(r2, 'horn'), 2700);
  for (const b of ['y11', 'craps', 'y2', 'y12', 'y3', 'horn']) if (!u.get('a').bets[b]) u.placeBet('a', b, b === 'horn' ? 400 : 100);
  r2 = u.roll(1, 2); assert.equal(net(r2, 'y3'), 1500);
});
test('shooter passes the dice on a seven-out', () => {
  const t = new Table(); t.addPlayer('a', 'A'); t.addPlayer('b', 'B'); t.startGame(); assert.equal(t.shooter().id, 'a'); t.roll(3, 3); t.roll(5, 5); assert.equal(t.shooter().id, 'a'); t.roll(4, 3); assert.equal(t.shooter().id, 'b');
  t.canShoot = p => p.id !== 'a'; t.roll(2, 2); t.roll(4, 3); assert.equal(t.shooter().id, 'b', 'skips players who cannot shoot');
});
const N = +process.env.CRAPS_SIM_ROLLS || 300000;
test(`house edge simulation (${N} rolls) matches the published edge for every bet`, () => {
  let s = 12345; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % 6 + 1; };
  const bets = ['pass', 'dp', 'come', 'dc', 'po', 'field', 'p4', 'p5', 'p6', 'p8', 'p9', 'p10', 'h4', 'h6', 'h8', 'h10', 'any7', 'craps', 'y2', 'y3', 'y11', 'y12', 'horn'];
  const t = new Table({ max: 1e12 }); for (const b of bets) { const p = t.addPlayer(b, b); p.chips = 1e12; } t.startGame();
  const unit = 1200, acc = {}; for (const b of bets) acc[b] = { net: 0, wag: 0 };
  for (let i = 0; i < N; i++) {
    for (const b of bets) { const p = t.get(b); if (b === 'po') { if (!p.bets.pass && !t.point) t.placeBet(b, 'pass', unit); if (t.point && p.bets.pass && !p.bets.po) t.placeBet(b, 'po', unit); continue; }
      if (!p.bets[b] && !t.blocked(p, b)) t.placeBet(b, b, b === 'horn' ? unit : unit); }
    const r = t.roll(rnd(), rnd());
    for (const b of bets) { const res = r.results[b]; if (!res) continue; for (const l of res.lines) { if (l.out === 'move') continue; const key = b === 'po' ? (l.s === 'po' ? 'po' : null) : b; if (!key) continue; acc[key].net += l.net; acc[key].wag += l.bet; } }
  }
  const rows = []; for (const b of bets) { const e = -acc[b].net / acc[b].wag * 100, want = EDGE[b], tol = ['y2', 'y12', 'horn', 'y3', 'y11', 'h4', 'h10', 'h6', 'h8', 'craps', 'any7'].includes(b) ? 1.6 : 0.6; const k = Math.sqrt(1200000 / N), tl = tol * k; rows.push(`${b.padEnd(6)} sim ${e.toFixed(2).padStart(6)}%  expected ${want.toFixed(2)}%`); assert.ok(Math.abs(e - want) < tl, `${b}: simulated ${e.toFixed(2)}% vs ${want}%`); }
  console.log(rows.join('\n'));
});
