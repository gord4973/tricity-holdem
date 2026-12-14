'use strict';
// Computer players for Tricity Roulette. decide() returns the bets a bot wants this spin: [[key, cents], ...]
const { expandCall, OUTSIDE } = require('./engine');
const C = require('../craps/bots');
const LEVELS = C.LEVELS, LABELS = C.LABELS, pickName = C.pickName;
const r = () => Math.random(), pickOne = a => a[Math.floor(r() * a.length)];
const delayMs = () => 1200 + Math.floor(r() * 5200);
function decide(level, t, p) {
  const out = [], min = t.min, bank = p.chips, us = t.wheel === 'us';
  if (bank < min) return out;
  let spent = 0; const add = (k, a) => { a = Math.max(100, Math.floor(a / 100) * 100); if (spent + a > bank) return false; if (t.check({ ...p, chips: bank - spent, bets: Object.fromEntries(out.filter(x => x[0] === k)) }, k, a)) return false; out.push([k, a]); spent += a; return true; };
  const unit = Math.max(100, Math.floor(min / 5 / 100) * 100); // inside chip so five chips cover the table minimum
  const num = () => us && r() < .04 ? 37 : Math.floor(r() * 37);
  const hot = t.history.length ? t.history[Math.floor(r() * Math.min(8, t.history.length))] : num();
  if (level === 'beginner') {
    add(pickOne(['red', 'black', 'odd', 'even', 'low', 'high']), min);
    if (r() < .3) add('dz:' + (1 + Math.floor(r() * 3)), min);
    if (r() < .25) for (let i = 0; i < 5; i++) add('n:' + num(), unit);
  } else if (level === 'regular') {
    const d = 1 + Math.floor(r() * 3); add('dz:' + d, min); if (r() < .5) add('cl:' + (1 + Math.floor(r() * 3)), min);
    const picks = new Set(); while (picks.size < 5) picks.add(num()); for (const n of picks) add('n:' + n, unit);
    if (r() < .4) add(pickOne(['red', 'black']), min);
  } else if (level === 'pro') {
    if (!us && r() < .45) { const c = pickOne(['voisins', 'tiers', 'orphelins', 'zero']), u = { voisins: 9, tiers: 6, orphelins: 5, zero: 4 }[c], chip = Math.max(unit, Math.ceil(min / u / 100) * 100); for (const [k, a] of expandCall(c, chip, 'eu')) add(k, a); }
    else { const a = 1 + 3 * Math.floor(r() * 10); add('co:' + (a + (r() < .5 ? 0 : 1)), unit * 2); add('sl:' + (1 + 3 * Math.floor(r() * 11)), unit * 2); add('sp:' + [a + 1, a + 4].join('-'), unit); add('n:' + hot, unit); }
    if (r() < .5) add(pickOne(['red', 'black', 'odd', 'even']), min * 2);
  } else { // high roller: neighbours of a hot number, straights at size, a big even-money bet
    const u = Math.max(unit * 5, Math.min(5000, Math.floor(bank / 60 / 100) * 100));
    for (const [k, a] of expandCall('nb', u, t.wheel, hot, 2) || []) add(k, a);
    add(pickOne(['red', 'black', 'high', 'low']), Math.max(min * 4, Math.min(t.max, Math.floor(bank / 12 / 500) * 500)));
    if (r() < .5) add('dz:' + (1 + Math.floor(r() * 3)), min * 3);
  }
  // inside total must reach the table minimum
  const inside = out.filter(([k]) => !OUTSIDE.has(k)).reduce((a, [, v]) => a + v, 0);
  if (inside > 0 && inside < min) return out.filter(([k]) => OUTSIDE.has(k));
  return out;
}
module.exports = { LEVELS, LABELS, pickName, decide, delayMs };
