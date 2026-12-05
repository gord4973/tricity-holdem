'use strict';
// Tricity Craps - casino craps rules engine (play money, all amounts in cents). Pure: no timers, no sockets.
// Spots: pass dp | po dpo (odds) | come dc (pending) | c4..c10 / co4.. (come points + odds) | d4..d10 / do4.. (don't come + lay odds)
//        field | p4 p5 p6 p8 p9 p10 (place) | h4 h6 h8 h10 (hardways) | any7 craps y2 y3 y11 y12 horn (one-roll props)
const POINTS = [4, 5, 6, 8, 9, 10];
const HARDS = [4, 6, 8, 10];
const PROPS = ['any7', 'craps', 'y2', 'y3', 'y11', 'y12', 'horn'];
const ODDS_TRUE = { 4: [2, 1], 10: [2, 1], 5: [3, 2], 9: [3, 2], 6: [6, 5], 8: [6, 5] }; // pass/come odds pay num:den
const PLACE_PAY = { 4: [9, 5], 10: [9, 5], 5: [7, 5], 9: [7, 5], 6: [7, 6], 8: [7, 6] };
const HARD_PAY = { 4: [7, 1], 10: [7, 1], 6: [9, 1], 8: [9, 1] };
const PROP_PAY = { any7: [4, 1], craps: [7, 1], y2: [30, 1], y3: [15, 1], y11: [15, 1], y12: [30, 1] };
const ODDS_MULT = { '2': () => 2, '345': p => ({ 4: 3, 10: 3, 5: 4, 9: 4, 6: 5, 8: 5 })[p], '5': () => 5, '10': () => 10 };
// house edge per bet (per bet resolved), shown when odds stats are on
const EDGE = { pass: 1.41, dp: 1.36, come: 1.41, dc: 1.36, po: 0, dpo: 0, co: 0, do: 0, field: 2.78, p6: 1.52, p8: 1.52, p5: 4.0, p9: 4.0, p4: 6.67, p10: 6.67, h6: 9.09, h8: 9.09, h4: 11.11, h10: 11.11, any7: 16.67, craps: 11.11, y2: 13.89, y12: 13.89, y3: 11.11, y11: 11.11, horn: 12.5 };
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]; // ways to roll each total out of 36
const NAMES = { 2: 'Aces', 3: 'Ace-Deuce', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Yo-Leven', 12: 'Boxcars' };
const LABEL = s => ({ pass: 'Pass Line', dp: "Don't Pass", po: 'Pass Odds', dpo: "Don't Pass Odds", come: 'Come', dc: "Don't Come", field: 'Field', any7: 'Any Seven', craps: 'Any Craps', y2: 'Aces (2)', y3: 'Ace-Deuce (3)', y11: 'Yo-Leven (11)', y12: 'Boxcars (12)', horn: 'Horn' })[s]
  || (/^p(\d+)$/.test(s) ? 'Place ' + s.slice(1) : /^h(\d+)$/.test(s) ? 'Hard ' + s.slice(1) : /^co(\d+)$/.test(s) ? 'Come ' + s.slice(2) + ' Odds' : /^c(\d+)$/.test(s) ? 'Come ' + s.slice(1) : /^do(\d+)$/.test(s) ? "Don't Come " + s.slice(2) + ' Odds' : /^d(\d+)$/.test(s) ? "Don't Come " + s.slice(1) : s);
const edgeOf = s => EDGE[s] != null ? EDGE[s] : /^co/.test(s) || /^do/.test(s) ? 0 : /^c\d/.test(s) ? 1.41 : /^d\d/.test(s) ? 1.36 : null;
const payOf = (amt, [n, d]) => Math.floor(amt * n / d);
const CHIP_VALUES = [100, 500, 2500, 10000, 50000];
const fmt = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));

class Table {
  constructor(o = {}) {
    this.players = []; this.min = o.min || 500; this.max = o.max || 100000; this.oddsMult = ODDS_MULT[o.odds] ? String(o.odds) : '345'; this.startChips = o.startChips || 100000;
    this.stage = 'lobby'; this.point = null; this.shooterIdx = -1; this.seq = 0; this.rollNo = 0; this.history = []; this.counts = Array(13).fill(0);
    this.shooterRolls = 0; this.shooterPoints = 0; this.best = { rolls: 0, name: '' }; this.log = []; this.lastRoll = null; this.shooters = 0;
  }
  addLog(m) { this.log.push(m); if (this.log.length > 60) this.log.shift(); }
  get(id) { return this.players.find(p => p.id === id); }
  addPlayer(id, name) { const p = { id, name, chips: this.startChips, bets: {}, buyins: 1, lastBets: null, won: 0, lost: 0, rolls: 0 }; this.players.push(p); return p; }
  removePlayer(id) { const i = this.players.findIndex(p => p.id === id); if (i < 0) return; const wasShooter = i === this.shooterIdx; this.players.splice(i, 1); if (i < this.shooterIdx) this.shooterIdx--; else if (wasShooter) { this.shooterIdx--; this.passDice(); } }
  shooter() { return this.players[this.shooterIdx] || null; }
  onTable(p) { return Object.values(p.bets).reduce((a, b) => a + b, 0); }
  oddsMax(point, flat, lay) { const m = ODDS_MULT[this.oddsMult](point); const max = flat * m; if (!lay) return max; const [n, d] = ODDS_TRUE[point]; return Math.floor(max * n / d); } // lay: win capped at flat*m
  // why a spot can't take a bet right now (null = ok)
  blocked(p, spot) {
    const pt = this.point, b = p.bets;
    if (spot === 'pass' || spot === 'dp') return pt ? 'Line bets go down on the come-out roll (when the puck is OFF)' : null;
    if (spot === 'po') return !pt ? 'Odds go behind the Pass Line after a point is set' : !b.pass ? 'Make a Pass Line bet first' : null;
    if (spot === 'dpo') return !pt ? "Lay odds go behind Don't Pass after a point is set" : !b.dp ? "Make a Don't Pass bet first" : null;
    if (spot === 'come' || spot === 'dc') return !pt ? 'Come bets work once a point is set (use the Pass Line on the come-out)' : null;
    let m; if ((m = /^co(\d+)$/.exec(spot))) return b['c' + m[1]] ? null : `No Come bet on the ${m[1]}`;
    if ((m = /^do(\d+)$/.exec(spot))) return b['d' + m[1]] ? null : `No Don't Come bet on the ${m[1]}`;
    if (spot === 'field' || PROPS.includes(spot)) return null;
    if ((m = /^p(\d+)$/.exec(spot)) && POINTS.includes(+m[1])) return null;
    if ((m = /^h(\d+)$/.exec(spot)) && HARDS.includes(+m[1])) return null;
    return 'Unknown bet';
  }
  spotMax(p, spot) { const m = /^(po|dpo|co|do)(\d*)$/.exec(spot); if (!m) return this.max;
    if (m[1] === 'po') return this.oddsMax(this.point, p.bets.pass || 0, false); if (m[1] === 'dpo') return this.oddsMax(this.point, p.bets.dp || 0, true);
    const n = +m[2]; return m[1] === 'co' ? this.oddsMax(n, p.bets['c' + n] || 0, false) : this.oddsMax(n, p.bets['d' + n] || 0, true); }
  spotMin(spot) { if (/^(po|dpo|co|do)/.test(spot)) return 100; if (spot === 'horn') return 400; if (PROPS.includes(spot) || /^h\d/.test(spot)) return 100; return this.min; }
  placeBet(id, spot, amt) {
    const p = this.get(id); if (!p) throw new Error('Not at the table'); if (this.stage !== 'betting') throw new Error(this.stage === 'rolling' ? 'Dice are rolling - bets are locked' : 'Betting is closed');
    amt = Math.round(+amt); if (!(amt > 0)) throw new Error('Pick a chip'); const why = this.blocked(p, spot); if (why) throw new Error(why);
    if (amt > p.chips) throw new Error('Not enough chips');
    const cur = p.bets[spot] || 0, max = this.spotMax(p, spot); if (cur + amt > max) { if (cur >= max) throw new Error(`${LABEL(spot)} is at its limit (${fmt(max)})`); amt = max - cur; }
    p.chips -= amt; p.bets[spot] = cur + amt; p.touched = true; return amt;
  }
  removable(spot) { if (spot === 'pass' || spot === 'dp') return !this.point; if (/^[cd]\d+$/.test(spot)) return false; return true; }
  removeBet(id, spot, amt) { const p = this.get(id); if (!p) throw new Error('Not at the table'); if (this.stage !== 'betting') throw new Error('Wait for the dice to stop');
    const a = p.bets[spot]; if (!a) throw new Error('No bet there'); if (!this.removable(spot)) throw new Error(`${LABEL(spot)} can't come down once a point is set`);
    amt = Math.round(+amt); if (amt > 0 && amt < a) { const left = a - amt; if (left < this.spotMin(spot) && !/^(po|dpo|co|do)/.test(spot)) amt = a; else { p.bets[spot] = left; p.chips += amt; return amt; } }
    if (spot === 'pass') this._down(p, 'po'); if (spot === 'dp') this._down(p, 'dpo'); p.chips += a; delete p.bets[spot]; return a; }
  _down(p, s) { if (p.bets[s]) { p.chips += p.bets[s]; delete p.bets[s]; } }
  clearBets(id) { const p = this.get(id); let n = 0; for (const s of Object.keys(p.bets)) if (p.bets[s] && this.removable(s)) { this.removeBet(id, s); n++; } return n; }
  rebet(id) { const p = this.get(id); if (!p.lastBets) throw new Error('No earlier bets to repeat'); let placed = 0;
    for (const [s, a] of Object.entries(p.lastBets)) { if (/^[cd]\d+$|^(co|do)\d+$/.test(s)) continue; const want = a - (p.bets[s] || 0); if (want <= 0 || this.blocked(p, s)) continue; try { placed += this.placeBet(id, s, Math.min(want, p.chips)); } catch (e) {} }
    if (!placed) throw new Error('Nothing to repeat right now'); return placed; }
  startGame() { this.stage = 'betting'; this.point = null; this.shooterIdx = -1; this.passDice(true); }
  // hand the dice to the next eligible seat (ok(p) decides who can shoot)
  passDice(first, ok = this.canShoot || (() => true)) { const n = this.players.length; this.point = this.point && !first ? this.point : null; if (!n) { this.shooterIdx = -1; return null; }
    for (let k = 1; k <= n; k++) { const i = (Math.max(-1, this.shooterIdx) + k + n) % n, p = this.players[i]; if (ok(p)) { this.shooterIdx = i; this.shooterRolls = 0; this.shooterPoints = 0; this.shooters++; this.addLog(`🎲 ${p.name} is the new shooter`); return p; } }
    this.shooterIdx = -1; return null; }
  // resolve one roll for every player; returns the roll record (also kept in this.lastRoll)
  roll(d1, d2, meta = {}) {
    if (this.stage !== 'betting' && this.stage !== 'rolling') throw new Error('Not in play');
    const t = d1 + d2, hard = d1 === d2, pt = this.point, comeOut = !pt, sh = this.shooter();
    this.rollNo++; this.seq++; this.counts[t]++; this.history.push({ d: [d1, d2], t, n: this.rollNo }); if (this.history.length > 200) this.history.shift();
    this.shooterRolls++;
    const results = {}, events = [];
    for (const p of this.players) {
      const lines = [], b = p.bets; p.lastBets = { ...b };
      const win = (s, profit, keep) => { const a = b[s]; lines.push({ s, label: LABEL(s), bet: a, net: profit, out: 'win', keep: !!keep }); p.chips += profit + (keep ? 0 : a); if (!keep) delete b[s]; p.won += profit; };
      const lose = s => { const a = b[s]; lines.push({ s, label: LABEL(s), bet: a, net: -a, out: 'lose' }); delete b[s]; p.lost += a; };
      const push = (s, keep) => { lines.push({ s, label: LABEL(s), bet: b[s], net: 0, out: 'push', keep: !!keep }); if (!keep) { p.chips += b[s]; delete b[s]; } };
      const move = (from, to) => { lines.push({ s: from, label: LABEL(from), bet: b[from], net: 0, out: 'move', to, toLabel: LABEL(to) }); b[to] = (b[to] || 0) + b[from]; delete b[from]; };
      // line
      if (b.pass) { if (comeOut) { if (t === 7 || t === 11) win('pass', b.pass, true); else if (t === 2 || t === 3 || t === 12) lose('pass'); }
        else if (t === pt) { win('pass', b.pass, true); if (b.po) win('po', payOf(b.po, ODDS_TRUE[pt])); } else if (t === 7) { lose('pass'); if (b.po) lose('po'); } }
      else if (b.po && (t === pt || t === 7)) push('po'); // orphan odds just come back
      if (b.dp) { if (comeOut) { if (t === 2 || t === 3) win('dp', b.dp, true); else if (t === 12) push('dp', true); else if (t === 7 || t === 11) lose('dp'); }
        else if (t === 7) { win('dp', b.dp, true); if (b.dpo) win('dpo', payOf(b.dpo, [ODDS_TRUE[pt][1], ODDS_TRUE[pt][0]])); } else if (t === pt) { lose('dp'); if (b.dpo) lose('dpo'); } }
      else if (b.dpo && (t === pt || t === 7)) push('dpo');
      // established come / don't come points (come odds are OFF on the come-out roll)
      for (const n of POINTS) {
        const c = 'c' + n, co = 'co' + n, d = 'd' + n, dO = 'do' + n;
        if (b[c] && t === n) { win(c, b[c]); if (b[co]) { if (comeOut) push(co); else win(co, payOf(b[co], ODDS_TRUE[n])); } }
        else if (b[c] && t === 7) { lose(c); if (b[co]) { if (comeOut) push(co); else lose(co); } }
        else if (!b[c] && b[co] && (t === n || t === 7)) push(co);
        if (b[d] && t === 7) { win(d, b[d]); if (b[dO]) win(dO, payOf(b[dO], [ODDS_TRUE[n][1], ODDS_TRUE[n][0]])); }
        else if (b[d] && t === n) { lose(d); if (b[dO]) lose(dO); }
        else if (!b[d] && b[dO] && (t === n || t === 7)) push(dO);
      }
      // pending come / don't come
      if (b.come) { if (t === 7 || t === 11) win('come', b.come); else if (t === 2 || t === 3 || t === 12) lose('come'); else move('come', 'c' + t); }
      if (b.dc) { if (t === 2 || t === 3) win('dc', b.dc); else if (t === 12) push('dc'); else if (t === 7 || t === 11) lose('dc'); else move('dc', 'd' + t); }
      // field (one roll)
      if (b.field) { if (t === 2) win('field', b.field * 2, true); else if (t === 12) win('field', b.field * 3, true); else if ([3, 4, 9, 10, 11].includes(t)) win('field', b.field, true); else lose('field'); }
      // place + hardways: OFF on the come-out roll
      if (!comeOut) { for (const n of POINTS) { const s = 'p' + n; if (!b[s]) continue; if (t === n) win(s, payOf(b[s], PLACE_PAY[n]), true); else if (t === 7) lose(s); }
        for (const n of HARDS) { const s = 'h' + n; if (!b[s]) continue; if (t === n && hard) win(s, payOf(b[s], HARD_PAY[n]), true); else if (t === n || t === 7) lose(s); } }
      // one-roll props
      for (const s of PROPS) { if (!b[s]) continue; let hit = false, pay = 0;
        if (s === 'horn') { if (t === 2 || t === 12) { hit = true; pay = Math.floor(b.horn * 27 / 4); } else if (t === 3 || t === 11) { hit = true; pay = b.horn * 3; } }
        else if (s === 'any7') { hit = t === 7; } else if (s === 'craps') { hit = t === 2 || t === 3 || t === 12; } else hit = t === +s.slice(1);
        if (hit) win(s, s === 'horn' ? pay : payOf(b[s], PROP_PAY[s]), true); else lose(s); }
      const net = lines.reduce((a, l) => a + l.net, 0); if (lines.length) results[p.id] = { net, lines }; p.touched = false;
    }
    // point / puck
    let pointAfter = pt, sevenOut = false;
    if (comeOut) { if (t === 7 || t === 11) events.push({ k: 'natural', t }); else if (t === 2 || t === 3 || t === 12) events.push({ k: 'craps', t }); else { pointAfter = t; events.push({ k: 'pointSet', t }); } }
    else if (t === pt) { pointAfter = null; this.shooterPoints++; events.push({ k: 'pointMade', t, hard }); }
    else if (t === 7) { pointAfter = null; sevenOut = true; events.push({ k: 'sevenOut', rolls: this.shooterRolls }); }
    if (hard && HARDS.includes(t)) events.push({ k: 'hard', t });
    if (t === 11) events.push({ k: 'yo' }); if (t === 12 || t === 2) events.push({ k: t === 12 ? 'boxcars' : 'aces' });
    if (!sevenOut && this.shooterRolls >= 3 && (this.shooterPoints >= 2 || this.shooterRolls % 10 === 0)) events.push({ k: 'hot', rolls: this.shooterRolls, points: this.shooterPoints });
    const rec = { seq: this.seq, n: this.rollNo, d: [d1, d2], t, hard, comeOut, pointBefore: pt, pointAfter, events, results, shooterId: sh ? sh.id : null, shooterName: sh ? sh.name : '', shooterRolls: this.shooterRolls, shooterPoints: this.shooterPoints, power: meta.power, angle: meta.angle };
    this.point = pointAfter;
    const sumWin = Object.values(results).reduce((a, r) => a + Math.max(0, r.net), 0);
    this.addLog(`🎲 ${sh ? sh.name : 'Dealer'} rolled ${d1}+${d2} = ${t}${events.some(e => e.k === 'pointSet') ? ` · point is ${t}` : events.some(e => e.k === 'pointMade') ? ' · winner!' : sevenOut ? ' · seven out' : ''}`);
    if (sevenOut) { if (this.shooterRolls > this.best.rolls) this.best = { rolls: this.shooterRolls, name: sh ? sh.name : '' }; this.passDice(); }
    rec.paid = sumWin; this.lastRoll = rec; return rec;
  }
  standings() { const list = this.players.map(p => ({ id: p.id, name: p.name, chips: p.chips + this.onTable(p), buyins: p.buyins, net: p.chips + this.onTable(p) - p.buyins * this.startChips }));
    list.sort((a, b) => b.net - a.net || b.chips - a.chips); list.forEach((r, i) => r.rank = i && list[i - 1].net === r.net ? list[i - 1].rank : i + 1); return list; }
  endGame() { for (const p of this.players) { /* bets stay counted as chips in standings */ } this.stage = 'gameover'; }
  reset() { this.stage = 'lobby'; this.point = null; this.shooterIdx = -1; this.history = []; this.counts = Array(13).fill(0); this.rollNo = 0; this.lastRoll = null; this.best = { rolls: 0, name: '' }; this.shooters = 0;
    for (const p of this.players) { p.chips = this.startChips; p.bets = {}; p.buyins = 1; p.lastBets = null; p.won = 0; p.lost = 0; } }
}
// probability helpers for the stats panel
const pointOdds = n => WAYS[n] / (WAYS[n] + 6); // chance the point (or a place number) hits before a 7
module.exports = { Table, POINTS, HARDS, PROPS, ODDS_TRUE, PLACE_PAY, HARD_PAY, PROP_PAY, ODDS_MULT, EDGE, WAYS, NAMES, LABEL, edgeOf, pointOdds, CHIP_VALUES, fmt };
