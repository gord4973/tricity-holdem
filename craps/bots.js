'use strict';
// Computer players for Tricity Craps. Each level returns the bets it wants this roll: [[spot, cents], ...]
const LEVELS = ['beginner', 'regular', 'pro', 'highroller'];
const LABELS = { beginner: 'Beginner', regular: 'Regular', pro: 'Pro', highroller: 'High Roller' };
const NAMES = {
  beginner: ['Bella', 'Benny', 'Bea', 'Bruno', 'Bonnie', 'Bobby', 'Brook', 'Billie'],
  regular: ['Rita', 'Ray', 'Rosa', 'Rocco', 'Ruby', 'Rex', 'Remy', 'Rhea'],
  pro: ['Paulie', 'Penny', 'Pierce', 'Pia', 'Preston', 'Pearl', 'Percy', 'Paige'],
  highroller: ['Hugo', 'Harlow', 'Hank', 'Hazel', 'Hollis', 'Hattie', 'Huxley', 'Honey'],
};
function pickName(lv, taken) { const t = new Set(taken.map(n => n.toLowerCase())); const pool = NAMES[lv].filter(n => !t.has(n.toLowerCase()));
  if (pool.length) return pool[Math.floor(Math.random() * pool.length)]; let i = 2; while (t.has((NAMES[lv][0] + ' ' + i).toLowerCase())) i++; return NAMES[lv][0] + ' ' + i; }
const r = () => Math.random();
const unitFor = (n, u) => (n === 6 || n === 8) ? Math.ceil(u / 600) * 600 : Math.ceil(u / 500) * 500; // place bets in clean units ($6 on 6/8)
// t = engine Table, p = player. isShooter: the shooter must have a line bet on the come-out
function decide(level, t, p, isShooter) {
  const out = [], b = p.bets, pt = t.point, min = t.min, bank = p.chips;
  const add = (s, a) => { a = Math.floor(a / 100) * 100; if (a > 0 && !t.blocked(p, s)) out.push([s, a]); };
  const odds = (flatSpot, oddsSpot, n, frac) => { if (!b[flatSpot] || b[oddsSpot]) return; const m = t.oddsMax(n, b[flatSpot], oddsSpot === 'dpo' || /^do/.test(oddsSpot)); let a = Math.floor(m * frac / 100) * 100; if (n === 6 || n === 8) a = Math.floor(a / 500) * 500 || a; else if (n === 5 || n === 9) a = Math.floor(a / 200) * 200 || a; add(oddsSpot, a); };
  if (bank < min) return out;
  if (level === 'beginner') {
    if (!pt) { if (!b.pass && (isShooter || r() < .8)) add('pass', min); if (!b.field && r() < .25) add('field', min); if (r() < .12) add(['y11', 'any7', 'craps'][Math.floor(r() * 3)], 100); }
    else { if (!b.field && r() < .35) add('field', min); if (r() < .15) add('h' + [4, 6, 8, 10][Math.floor(r() * 4)], 100); if (!b.p6 && r() < .2) add('p6', 600); if (b.pass && !b.po && r() < .3) odds('pass', 'po', pt, .34); }
  } else if (level === 'regular') {
    if (!pt) { if (!b.pass) add('pass', min); }
    else { odds('pass', 'po', pt, .4); for (const n of [6, 8]) if (n !== pt && !b['p' + n] && !b['c' + n]) add('p' + n, unitFor(n, min)); }
  } else if (level === 'pro') {
    if (!pt) { if (!b.pass && !b.dp) add(r() < .15 && !isShooter ? 'dp' : 'pass', min); }
    else { odds('pass', 'po', pt, 1); if (b.dp) odds('dp', 'dpo', pt, 1);
      const comes = Object.keys(b).filter(k => /^c\d+$/.test(k)).length; if (comes < 2 && !b.come && bank > min * 12) add('come', min);
      for (const k of Object.keys(b)) { const m = /^c(\d+)$/.exec(k); if (m) odds(k, 'co' + m[1], +m[1], 1); } }
  } else { // high roller: big line + max odds, all inside numbers, hardways, horn hedge, presses after wins
    const u = Math.max(min * 5, Math.min(10000, Math.floor(bank / 20 / 500) * 500));
    if (!pt) { if (!b.pass) add('pass', u); if (r() < .35) add('horn', 400 * Math.max(1, Math.round(u / 2500))); if (r() < .25) add('y11', 500); }
    else { odds('pass', 'po', pt, 1);
      for (const n of [5, 6, 8, 9]) if (n !== pt && !b['p' + n]) add('p' + n, unitFor(n, u));
      for (const n of [6, 8]) if (b['p' + n] && p.lastWin && p.lastWin['p' + n] && r() < .5) add('p' + n, unitFor(n, Math.min(b['p' + n], 6000))); // press
      if (r() < .4) for (const n of [6, 8]) if (!b['h' + n]) add('h' + n, 500); if (r() < .15) add('any7', 500); }
  }
  // never spend more than the bankroll
  let left = bank; return out.filter(([, a]) => (left -= a) >= 0);
}
const delayMs = () => 500 + Math.floor(Math.random() * 1800);
module.exports = { LEVELS, LABELS, pickName, decide, delayMs };
