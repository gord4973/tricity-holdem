'use strict';
// Tricity Roulette - rules engine (play money, all amounts in cents). Pure: no timers, no sockets.
// Pockets 0..36, plus 37 = "00" on the American wheel. Every bet is a key that maps to the set of numbers it covers.
//  n:17 straight | sp:a-b split | st:a street (a,a+1,a+2) | tr:0-1-2 / tr:0-2-3 / tr:37-2-3 trio | co:a corner (a,a+1,a+3,a+4)
//  ff first four (0,1,2,3, single-zero) | tl top line (0,00,1,2,3, double-zero) | sl:a six line (a..a+5)
//  dz:1..3 dozens | cl:1..3 columns | red black odd even low high
const WHEEL_EU = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const WHEEL_US = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const colorOf = n => n === 0 || n === 37 ? 'green' : RED.has(n) ? 'red' : 'black';
const label = n => n === 37 ? '00' : String(n);
const OUTSIDE = new Set(['red', 'black', 'odd', 'even', 'low', 'high', 'dz:1', 'dz:2', 'dz:3', 'cl:1', 'cl:2', 'cl:3']);
const EVEN_MONEY = new Set(['red', 'black', 'odd', 'even', 'low', 'high']);
const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };

// numbers covered by a bet key on this wheel type, or null if the key is not a legal bet
function cover(key, wheel = 'eu') {
  const us = wheel === 'us', m = /^(n|sp|st|tr|co|sl|dz|cl):([\d-]+)$/.exec(key);
  if (!m) {
    switch (key) {
      case 'red': return range(1, 36).filter(n => RED.has(n));
      case 'black': return range(1, 36).filter(n => !RED.has(n));
      case 'odd': return range(1, 36).filter(n => n % 2);
      case 'even': return range(1, 36).filter(n => !(n % 2));
      case 'low': return range(1, 18);
      case 'high': return range(19, 36);
      case 'ff': return us ? null : [0, 1, 2, 3];
      case 'tl': return us ? [0, 37, 1, 2, 3] : null;
    }
    return null;
  }
  const t = m[1], parts = m[2].split('-').map(Number);
  if (parts.some(x => !Number.isInteger(x))) return null;
  const a = parts[0];
  switch (t) {
    case 'n': return parts.length === 1 && (a >= 0 && a <= 36 || (us && a === 37)) ? [a] : null;
    case 'sp': { if (parts.length !== 2) return null; const [x, y] = parts; if (x >= y) return null;
      if (x >= 1 && y <= 36 && (y === x + 3 || (y === x + 1 && x % 3 !== 0))) return [x, y];
      if (!us && x === 0 && y >= 1 && y <= 3) return [x, y];
      if (us && ((x === 0 && (y === 1 || y === 2 || y === 37)) || (x === 2 && y === 37) || (x === 3 && y === 37))) return [x, y];
      return null; }
    case 'st': return parts.length === 1 && a >= 1 && a <= 34 && a % 3 === 1 ? [a, a + 1, a + 2] : null;
    case 'tr': { const k = parts.join('-'); if (k === '0-1-2' || (!us && k === '0-2-3') || (us && k === '37-2-3')) return parts; return null; }
    case 'co': return parts.length === 1 && a >= 1 && a <= 32 && a % 3 !== 0 ? [a, a + 1, a + 3, a + 4] : null;
    case 'sl': return parts.length === 1 && a >= 1 && a <= 31 && a % 3 === 1 ? range(a, a + 5) : null;
    case 'dz': return parts.length === 1 && a >= 1 && a <= 3 ? range(a * 12 - 11, a * 12) : null;
    case 'cl': return parts.length === 1 && a >= 1 && a <= 3 ? range(1, 36).filter(n => (n - 1) % 3 === a - 1) : null;
  }
  return null;
}
// payout to 1 for a bet covering k numbers (the five-number top line pays 6:1)
const payFor = key => { const c = cover(key, key === 'tl' || /37/.test(key) ? 'us' : 'eu'); if (!c) return 0; return c.length === 5 ? 6 : 36 / c.length - 1; };
const KIND = key => key === 'ff' ? 'First Four' : key === 'tl' ? 'Top Line' : ({ n: 'Straight', sp: 'Split', st: 'Street', tr: 'Trio', co: 'Corner', sl: 'Six Line', dz: 'Dozen', cl: 'Column' })[key.split(':')[0]] || ({ red: 'Red', black: 'Black', odd: 'Odd', even: 'Even', low: 'Low 1-18', high: 'High 19-36' })[key] || key;
function betName(key) {
  const c = cover(key, /37|tl/.test(key) ? 'us' : 'eu') || [], L = c.map(label);
  if (/^n:/.test(key)) return 'Straight ' + L[0];
  if (/^dz:/.test(key)) return ['1st', '2nd', '3rd'][+key.slice(3) - 1] + ' Dozen (' + c[0] + '-' + c[11] + ')';
  if (/^cl:/.test(key)) return ['1st', '2nd', '3rd'][+key.slice(3) - 1] + ' Column';
  if (/^(st|sl)/.test(key)) return KIND(key) + ' ' + c[0] + '-' + c[c.length - 1];
  if (/^(sp|tr|co)/.test(key) || key === 'ff' || key === 'tl') return KIND(key) + ' ' + L.join('/');
  return KIND(key);
}
// house edge in % for a wheel type (every bet is the same except the five-number line)
const edgeOf = (key, wheel) => wheel === 'us' ? (key === 'tl' ? 7.89 : 5.26) : 2.7;

// Racetrack "call bets" (single-zero layout): expand to regular bets in chip units
const CALL = {
  voisins: { name: 'Voisins du Zéro', units: [['tr:0-2-3', 2], ['sp:4-7', 1], ['sp:12-15', 1], ['sp:18-21', 1], ['sp:19-22', 1], ['sp:32-35', 1], ['co:25', 2]] },
  tiers: { name: 'Tiers du Cylindre', units: [['sp:5-8', 1], ['sp:10-11', 1], ['sp:13-16', 1], ['sp:23-24', 1], ['sp:27-30', 1], ['sp:33-36', 1]] },
  orphelins: { name: 'Orphelins', units: [['n:1', 1], ['sp:6-9', 1], ['sp:14-17', 1], ['sp:17-20', 1], ['sp:31-34', 1]] },
  zero: { name: 'Jeu Zéro', units: [['sp:0-3', 1], ['sp:12-15', 1], ['n:26', 1], ['sp:32-35', 1]] },
};
// n plus k neighbours on either side on the wheel, as straight-up bets
function neighbours(n, k, wheel = 'eu') { const W = wheel === 'us' ? WHEEL_US : WHEEL_EU, i = W.indexOf(n); if (i < 0) return null; const o = []; for (let d = -k; d <= k; d++) o.push(W[(i + d + W.length * 2) % W.length]); return o; }
function expandCall(call, chip, wheel = 'eu', n, k = 2) {
  if (call === 'nb') { const ns = neighbours(n, Math.max(1, Math.min(4, k | 0)), wheel); return ns ? ns.map(x => ['n:' + x, chip]) : null; }
  const c = CALL[call]; if (!c || wheel === 'us') return null; return c.units.map(([key, u]) => [key, chip * u]);
}

class Table {
  constructor(o = {}) {
    this.players = []; this.wheel = o.wheel === 'us' ? 'us' : 'eu'; this.min = o.min || 500; this.max = o.max || 100000; this.startChips = o.startChips || 100000; this.partage = !!o.partage;
    this.stage = 'lobby'; this.spinNo = 0; this.history = []; this.counts = Array(38).fill(0); this.log = []; this.last = null; this.biggest = { amt: 0, name: '', n: null };
  }
  setWheel(w) { this.wheel = w === 'us' ? 'us' : 'eu'; }
  addLog(m) { this.log.push(m); if (this.log.length > 60) this.log.shift(); }
  get(id) { return this.players.find(p => p.id === id); }
  addPlayer(id, name) { const p = { id, name, chips: this.startChips, bets: {}, buyins: 1, lastBets: null, won: 0, lost: 0, spins: 0, hits: 0, best: 0, lastNet: 0 }; this.players.push(p); return p; }
  removePlayer(id) { const i = this.players.findIndex(p => p.id === id); if (i >= 0) this.players.splice(i, 1); }
  onTable(p) { return Object.values(p.bets).reduce((a, b) => a + b, 0); }
  net(p) { return p.chips + this.onTable(p) - p.buyins * this.startChips; }
  // why this bet can't go down (null = ok)
  check(p, key, amt) {
    if (!cover(key, this.wheel)) return 'That bet is not on this layout';
    if (!Number.isInteger(amt) || amt <= 0) return 'Bad amount';
    const cur = p.bets[key] || 0, outside = OUTSIDE.has(key);
    if (outside && cur + amt < this.min) return 'Outside bets are ' + fmt(this.min) + ' minimum';
    if (cur + amt > this.maxFor(key)) return 'Table max on that bet is ' + fmt(this.maxFor(key));
    if (amt > p.chips) return 'Not enough chips';
    return null;
  }
  maxFor(key) { if (OUTSIDE.has(key)) return this.max; const c = cover(key, this.wheel) || [1]; return Math.max(this.min, Math.floor(this.max * c.length / 10 / 100) * 100); }
  // inside bets: the table minimum applies to the total of your inside bets
  insideTotal(p) { let t = 0; for (const [k, v] of Object.entries(p.bets)) if (!OUTSIDE.has(k)) t += v; return t; }
  shortInside(p) { const t = this.insideTotal(p); return t > 0 && t < this.min ? this.min - t : 0; }
  place(p, key, amt) { const why = this.check(p, key, amt); if (why) return { error: why }; p.bets[key] = (p.bets[key] || 0) + amt; p.chips -= amt; return { ok: true, placed: amt }; }
  remove(p, key, amt) { const cur = p.bets[key]; if (!cur) return { error: 'No bet there' }; const a = amt && amt < cur ? amt : cur; p.bets[key] = cur - a; if (!p.bets[key]) delete p.bets[key]; p.chips += a; return { ok: true, removed: a }; }
  clear(p) { const t = this.onTable(p); p.chips += t; p.bets = {}; return t; }
  rebet(p, double) { const src = double ? (Object.keys(p.bets).length ? p.bets : p.lastBets) : p.lastBets; if (!src || !Object.keys(src).length) return { error: double ? 'Nothing to double' : 'No last bet to repeat' };
    const want = Object.entries(src).map(([k, v]) => [k, v * (double && src === p.bets ? 1 : double ? 2 : 1)]); const need = want.reduce((a, [, v]) => a + v, 0);
    if (need > p.chips) return { error: 'Not enough chips for that (' + fmt(need) + ')' };
    for (const [k, v] of want) { const why = this.check(p, k, v); if (why) return { error: betName(k) + ': ' + why }; }
    for (const [k, v] of want) { p.bets[k] = (p.bets[k] || 0) + v; p.chips -= v; } return { ok: true, placed: need }; }
  // settle every bet for a winning pocket n. Returns per-player results.
  resolve(n) {
    this.spinNo++; this.counts[n]++; this.history.unshift(n); if (this.history.length > 200) this.history.pop();
    const res = {};
    for (const p of this.players) {
      const keys = Object.keys(p.bets); if (!keys.length) continue;
      let back = 0, staked = 0; const lines = [];
      for (const k of keys) { const amt = p.bets[k]; staked += amt; const c = cover(k, this.wheel);
        if (c && c.includes(n)) { const pay = amt * payFor(k); back += amt + pay; lines.push({ k, amt, win: pay, out: 'win' }); }
        else if (this.partage && this.wheel === 'eu' && n === 0 && EVEN_MONEY.has(k)) { const h = Math.floor(amt / 2 / 100) * 100 || Math.floor(amt / 2); back += h; lines.push({ k, amt, win: h - amt, out: 'half' }); }
        else lines.push({ k, amt, win: -amt, out: 'lose' }); }
      const net = back - staked; p.chips += back; p.lastBets = { ...p.bets }; p.bets = {}; p.spins++; p.lastNet = net;
      if (net > 0) { p.won += net; p.hits++; if (net > p.best) p.best = net; } else p.lost -= net;
      if (net > this.biggest.amt) this.biggest = { amt: net, name: p.name, n };
      res[p.id] = { net, back, staked, lines: lines.sort((a, b) => b.win - a.win), straight: lines.some(l => l.out === 'win' && /^n:/.test(l.k)) };
    }
    this.last = { n, spin: this.spinNo, res };
    return res;
  }
  stats() {
    const h = this.history, N = h.length, last = h.slice(0, 100), cnt = {}; for (const x of last) cnt[x] = (cnt[x] || 0) + 1;
    const pockets = this.wheel === 'us' ? [...range(0, 36), 37] : range(0, 36);
    const byHot = pockets.map(x => [x, cnt[x] || 0]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const lastSeen = x => { const i = h.indexOf(x); return i < 0 ? N : i; };
    const cold = pockets.map(x => [x, lastSeen(x)]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const pct = f => last.length ? Math.round(100 * last.filter(f).length / last.length) : 0;
    return { spins: this.spinNo, recent: h.slice(0, 24), hot: byHot.filter(x => x[1] > 0).slice(0, 5), cold: cold.slice(0, 5), sample: last.length,
      red: pct(x => colorOf(x) === 'red'), black: pct(x => colorOf(x) === 'black'), green: pct(x => colorOf(x) === 'green'),
      odd: pct(x => x >= 1 && x <= 36 && x % 2 === 1), even: pct(x => x >= 1 && x <= 36 && x % 2 === 0), low: pct(x => x >= 1 && x <= 18), high: pct(x => x >= 19 && x <= 36),
      dz: [1, 2, 3].map(d => pct(x => x >= d * 12 - 11 && x <= d * 12 && x <= 36)), biggest: this.biggest };
  }
}
const fmt = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
module.exports = { Table, cover, payFor, betName, KIND, edgeOf, colorOf, label, neighbours, expandCall, CALL, WHEEL_EU, WHEEL_US, RED, OUTSIDE, EVEN_MONEY, fmt };
