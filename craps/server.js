'use strict';
// Tricity Craps table: socket.io namespace /craps, same host PIN as Hold'em. Up to 20 seats (humans + computer players).
// Server-authoritative: the server rolls the dice (crypto), clients only animate the throw it decided.
const crypto = require('crypto');
const { Table, POINTS, HARDS, PROPS, WAYS, EDGE, pointOdds, LABEL } = require('./engine');
const Bots = require('./bots');
const MAX_SEATS = 20;
const ALL_SPOTS = ['pass', 'dp', 'po', 'dpo', 'come', 'dc', 'field', ...POINTS.map(n => 'p' + n), ...HARDS.map(n => 'h' + n), ...PROPS, ...POINTS.map(n => 'co' + n), ...POINTS.map(n => 'do' + n)];

module.exports = function attach({ io, pwOk }) {
  const nsp = io.of('/craps'), rooms = {}, E = process.env;
  const ROLL_MS = +E.CRAPS_ROLL_MS || 5600, REVEAL_MS = E.CRAPS_REVEAL_MS != null ? +E.CRAPS_REVEAL_MS : 7600, REVEAL_WIN_MS = E.CRAPS_REVEAL_MS != null ? +E.CRAPS_REVEAL_MS : 11500, BOT_MS = E.CRAPS_BOT_MS != null ? +E.CRAPS_BOT_MS : null, AWAY_MS = +E.CRAPS_AWAY_MS || 4000;
  const tok = () => crypto.randomBytes(16).toString('hex');
  function newPin() { let p; do p = String(crypto.randomInt(1000, 9999)); while (rooms[p]); return p; }
  const sockAlive = sid => { const k = sid && nsp.sockets.get(sid); return !!(k && k.connected); };
  const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i;
  const pick = (v, list, d) => list.includes(+v) ? +v : d;
  const VOICES = ['off', 'f1', 'f2', 'f3', 'f4', 'm1', 'm2', 'm3', 'm4'];
  function clampSettings(o) {
    const b = o.buyIn || {}, on = !!b.on, cents = Math.round(Number(String(b.amount ?? 5).replace(/[$,\s]/g, '')) * 100), email = String(b.email || '').trim().slice(0, 254);
    if (on && !(cents >= 100 && cents <= 100000)) throw new Error('Buy-in amount must be between $1 and $1,000');
    if (on && !EMAIL.test(email)) throw new Error('Enter a valid e-Transfer email for the buy-in');
    const min = pick(o.min, [5, 10, 25], 5) * 100, odds = ['2', '345', '5', '10'].includes(String(o.odds)) ? String(o.odds) : '345';
    return { min, max: min * 200, odds, startChips: pick(o.startChips, [500, 1000, 2000, 5000], 1000) * 100, betSec: pick(o.betSec, [0, 20, 25, 35, 50, 65], 25), winSec: pick(o.winSec, [5, 7, 10, 12, 15, 20], 7), stats: !!o.stats, tips: o.tips !== false && o.tips !== 'false', voice: VOICES.includes(String(o.voice)) ? String(o.voice) : 'm1',
      buyIn: on ? { on: true, cents, email } : { on: false, cents: Number.isFinite(cents) && cents >= 100 ? cents : 500, email: EMAIL.test(email) ? email : '' } };
  }
  function applySettings(R) { const t = R.table, S = R.settings; t.min = S.min; t.max = S.max; t.oddsMult = S.odds; if (t.stage === 'lobby') { t.startChips = S.startChips; for (const p of t.players) p.chips = S.startChips; } }
  function createRoom(settings) { const pin = newPin(); const R = { pin, hostSid: null, settings, seats: {}, paused: false, created: Date.now(), lastActive: Date.now() };
    R.table = new Table({ min: settings.min, max: settings.max, odds: settings.odds, startChips: settings.startChips });
    R.table.canShoot = p => { const s = R.seats[p.id]; return !!s && (!!s.bot || (!!s.sid && !s.sittingOut)) && p.chips + R.table.onTable(p) >= R.table.min; };
    rooms[pin] = R; return R; }
  const isBot = (R, id) => !!(R.seats[id] || {}).bot;
  const humans = R => R.table.players.filter(p => !isBot(R, p.id));
  const owed = (R, p) => Math.max(0, p.buyins - ((R.seats[p.id] || {}).paid || 0));
  function buyInInfo(R) {
    const b = R.settings.buyIn || { on: false }; if (!b.on) return { on: false };
    const hs = humans(R), paidN = hs.reduce((a, p) => a + Math.min(p.buyins, (R.seats[p.id] || {}).paid || 0), 0), unpaid = hs.filter(p => owed(R, p) > 0).length;
    const out = { on: true, cents: b.cents, email: b.email, confirmed: paidN, buyins: hs.reduce((a, p) => a + p.buyins, 0), humans: hs.length, pot: b.cents * paidN, unpaid };
    if (R.table.stage === 'gameover') { const st = R.table.standings().filter(r => !isBot(R, r.id)); if (st.length) out.payTo = st.filter(r => r.rank === 1).map(r => r.name).join(' & '); const all = R.table.standings(); if (all.length && isBot(R, all[0].id)) out.botWinner = all[0].name; }
    return out;
  }
  function statsView(R) {
    const t = R.table, n = t.rollNo, exp = WAYS.map(w => n * w / 36), hot = [], cold = [];
    if (n >= 12) for (let k = 2; k <= 12; k++) { if (k === 7) continue; const d = t.counts[k] - exp[k]; if (d >= Math.max(2, exp[k] * .35)) hot.push(k); else if (-d >= Math.max(2, exp[k] * .35)) cold.push(k); }
    return { rolls: n, counts: t.counts.slice(), expected: exp.map(x => Math.round(x * 10) / 10), history: t.history.slice(-40).map(h => [h.d[0], h.d[1]]), hot, cold, sevens: t.counts[7],
      pointChance: t.point ? Math.round(pointOdds(t.point) * 1000) / 10 : null, edge: EDGE, shooterRolls: t.shooterRolls, shooterPoints: t.shooterPoints, best: t.best, shooters: t.shooters };
  }
  function publicView(R) {
    const t = R.table, S = R.settings, sh = t.shooter(), lr = t.lastRoll;
    return {
      game: 'craps', pin: R.pin, stage: t.stage, paused: R.paused, serverNow: Date.now(), maxSeats: MAX_SEATS,
      settings: { min: S.min, max: S.max, odds: S.odds, startChips: S.startChips, betSec: S.betSec, stats: !!S.stats, tips: !!S.tips, voice: S.voice || 'off', winSec: S.winSec || 7 }, buyIn: buyInInfo(R),
      point: t.point, shooterId: sh ? sh.id : null, seq: t.seq, rollNo: t.rollNo, throwReadyAt: R.throwReadyAt || 0, throwDeadline: R.throwDeadline || null, shooterRolls: t.shooterRolls, shooterPoints: t.shooterPoints,
      rolling: t.stage === 'rolling' && R.rolling ? { ...R.rolling, ms: ROLL_MS } : null,
      lastRoll: lr ? { seq: lr.seq, n: lr.n, d: lr.d, t: lr.t, hard: lr.hard, comeOut: lr.comeOut, pointBefore: lr.pointBefore, pointAfter: lr.pointAfter, events: lr.events, results: lr.results, shooterName: lr.shooterName, shooterId: lr.shooterId, shooterRolls: lr.shooterRolls, paid: lr.paid } : null,
      players: t.players.map((p, i) => { const s = R.seats[p.id] || {}, on = t.onTable(p);
        return { id: p.id, name: p.name, seat: i, chips: p.chips, onTable: on, bets: p.bets, bot: s.bot || null, connected: !!(s.sid || s.bot), sittingOut: !!s.sittingOut, ready: !!s.ready, buyins: p.buyins, paid: s.bot ? p.buyins : (s.paid || 0), sent: !!s.sent, net: p.chips + on - p.buyins * t.startChips, broke: p.chips + on < t.min }; }),
      log: t.log.slice(-10), stats: S.stats ? statsView(R) : null, standings: t.stage === 'gameover' ? t.standings() : null, endedAt: R.endedAt || null,
    };
  }
  function meView(R, id) { const t = R.table, p = t.get(id); if (!p) return null; const can = {}, room = {};
    for (const s of ALL_SPOTS) { can[s] = t.blocked(p, s); if (!can[s]) room[s] = Math.max(0, t.spotMax(p, s) - (p.bets[s] || 0)); }
    const rem = {}; for (const s in p.bets) rem[s] = t.removable(s);
    return { id, can, room, removable: rem, sittingOut: !!(R.seats[id] || {}).sittingOut, lastBets: p.lastBets, shooter: t.shooter() === p };
  }
  function broadcast(R) { const pub = publicView(R); if (R.hostSid) nsp.to(R.hostSid).emit('state', pub);
    for (const id in R.seats) { const s = R.seats[id]; if (s.sid && R.table.get(id)) nsp.to(s.sid).emit('state', { ...pub, me: meView(R, id) }); } }
  function after(R) { R.lastActive = Date.now(); broadcast(R); }

  // ---- table flow ----
  function openBetting(R, revealMs) { const t = R.table, now = Date.now(); t.stage = 'betting'; R.throwReadyAt = now + revealMs; R.throwDeadline = R.settings.betSec ? R.throwReadyAt + R.settings.betSec * 1000 : null; R.awaySince = 0;
    for (const id in R.seats) { const s = R.seats[id]; s.ready = false; if (s.bot) s.betAt = R.throwReadyAt + (BOT_MS != null ? BOT_MS : 300 + Bots.delayMs()); } }
  function botRebuy(R) { const t = R.table; for (const p of t.players) if (isBot(R, p.id) && p.chips + t.onTable(p) < t.min * 2) { p.chips += t.startChips; p.buyins++; t.addLog(`🤖 ${p.name} bought back in`); } }
  function throwDice(R, meta = {}, why) {
    const t = R.table, now = Date.now(); if (t.stage !== 'betting') throw new Error('Not time to throw'); if (R.paused) throw new Error('Paused by the host');
    if (now < (R.throwReadyAt || 0) - 150) throw new Error('Hold on - the dealer is still paying');
    let sh = t.shooter(); if (!sh) { sh = t.passDice(); if (!sh) throw new Error('No shooter at the table'); }
    if (!t.point && !sh.bets.pass && !sh.bets.dp) { try { t.placeBet(sh.id, 'pass', t.min); t.addLog(`${sh.name}: shooter's ${'$' + t.min / 100} Pass Line bet placed`); } catch (e) { t.addLog(`${sh.name} can't cover a line bet - the dice move on`); t.passDice(); openBetting(R, 800); return; } }
    const rig = R.rig && R.rig.length ? R.rig.shift() : null, d = rig || [crypto.randomInt(1, 7), crypto.randomInt(1, 7)];
    t.stage = 'rolling'; R.rolling = { seq: t.seq + 1, d, power: Math.max(0, Math.min(1, +meta.power || .6 + Math.random() * .3)), angle: Math.max(-1, Math.min(1, +meta.angle || (Math.random() - .5) * .6)), at: now, endAt: now + ROLL_MS, shooterId: sh.id, shooterName: sh.name, auto: why || null, seed: crypto.randomInt(1, 2 ** 31) };
    for (const id in R.seats) R.seats[id].ready = false;
    if (why) t.addLog(`🎲 Dealer threw for ${sh.name} (${why})`);
  }
  function resolve(R) { const t = R.table, ro = R.rolling; R.rolling = null; if (!ro) { openBetting(R, 500); return; }
    const rec = t.roll(ro.d[0], ro.d[1], { power: ro.power, angle: ro.angle });
    for (const p of t.players) { const res = rec.results[p.id]; p.lastWin = {}; if (res) for (const l of res.lines) if (l.out === 'win') p.lastWin[l.s] = 1; }
    const anyWin = Object.values(rec.results).some(r => r.lines.some(l => l.out === 'win')); botRebuy(R); openBetting(R, anyWin ? (E.CRAPS_REVEAL_MS != null ? REVEAL_WIN_MS : (R.settings.winSec || 7) * 1000) : REVEAL_MS); }
  // the shooter (or host) can cut the celebration short
  function skipReveal(R) { const t = R.table, now = Date.now(); if (t.stage !== 'betting' || !R.throwReadyAt || now >= R.throwReadyAt) return; const d = R.throwReadyAt - now; R.throwReadyAt = now; if (R.throwDeadline) R.throwDeadline -= d; for (const id in R.seats) { const s = R.seats[id]; if (s.bot && s.betAt) s.betAt = now + 300 + Bots.delayMs() * .5; } }
  const paying = R => R.table.stage === 'betting' && Date.now() < (R.throwReadyAt || 0) - 150;
  const notPaying = R => { if (paying(R)) throw new Error('Paying the winners - betting opens in a moment'); };
  function tick(R) {
    const t = R.table, now = Date.now(); if (R.paused || t.stage === 'lobby' || t.stage === 'gameover') return false;
    if (t.stage === 'rolling') { if (now >= R.rolling.endAt) { resolve(R); return true; } return false; }
    let changed = false, sh = t.shooter();
    if (!sh || !t.canShoot(sh) && isBot(R, sh.id)) { const n = t.passDice(); if (n) { changed = true; sh = n; } }
    for (const p of t.players) { const s = R.seats[p.id]; if (!s || !s.bot || s.ready || !s.betAt || now < s.betAt) continue;
      for (const [sp, a] of Bots.decide(s.bot, t, p, sh === p)) { try { t.placeBet(p.id, sp, a); } catch (e) { R.botErrors = (R.botErrors || 0) + 1; } }
      s.ready = true; changed = true; }
    if (!sh) return changed;
    const ss = R.seats[sh.id] || {};
    if (ss.bot) { const botsDone = t.players.every(p => !isBot(R, p.id) || R.seats[p.id].ready), hs = humans(R).filter(p => { const s = R.seats[p.id]; return s.sid && !s.sittingOut; }), allReady = hs.every(p => R.seats[p.id].ready);
      const autoAt = R.throwDeadline || R.throwReadyAt + 25000;
      if (botsDone && now >= R.throwReadyAt + 1200 && (allReady || now >= autoAt)) { throwDice(R, {}); return true; } }
    else if (!ss.sid || ss.sittingOut || !t.canShoot(sh)) { if (!R.awaySince) R.awaySince = now; if (now - R.awaySince >= (t.canShoot(sh) && !ss.sittingOut ? AWAY_MS : 300)) { t.addLog(`${sh.name} ${!t.canShoot(sh) ? 'is out of chips' : ss.sittingOut ? 'is sitting out' : 'is away'} - the dice move on`); R.awaySince = 0; t.passDice(); R.throwReadyAt = Math.max(R.throwReadyAt, now + 800); if (R.settings.betSec) R.throwDeadline = R.throwReadyAt + R.settings.betSec * 1000; return true; } }
    else { R.awaySince = 0; if (R.throwDeadline && now >= R.throwDeadline) { throwDice(R, {}, 'time'); return true; } }
    return changed;
  }
  setInterval(() => { for (const pin in rooms) { const R = rooms[pin]; try { if (Date.now() - R.lastActive > 6 * 3600e3 && !R.hostSid) { delete rooms[pin]; continue; } if (tick(R)) after(R); } catch (e) { R.errors = (R.errors || 0) + 1; console.error(`[craps ${pin}] tick failed:`, e && e.stack || e); } } }, 150);

  nsp.on('connection', s => {
    const hostRoom = () => { const R = rooms[s.data.hostPin]; return R && R.hostSid === s.id ? R : null; };
    const ok = (cb, x = {}) => typeof cb === 'function' && cb({ ok: 1, ...x }), err = (cb, e, code) => typeof cb === 'function' && cb(code ? { error: e, code } : { error: e });
    s.on('host:create', (o = {}, cb) => { if (!pwOk(o.pw)) return err(cb, 'Wrong host PIN'); let cs; try { cs = clampSettings(o); } catch (e) { return err(cb, e.message); } const R = createRoom(cs); R.hostSid = s.id; s.data.hostPin = R.pin; ok(cb, { pin: R.pin }); broadcast(R); });
    s.on('host:resume', (o = {}, cb) => { const R = rooms[o.pin]; if (!pwOk(o.pw) || !R) return err(cb, 'Game not found'); R.hostSid = s.id; s.data.hostPin = R.pin; ok(cb, { pin: R.pin }); broadcast(R); });
    const H = (ev, fn) => s.on(ev, (o = {}, cb) => { const R = hostRoom(); if (!R) return err(cb, 'Not host'); try { const x = fn(R, o || {}); ok(cb, x || {}); } catch (e) { err(cb, e.message); } after(R); });
    H('host:settings', (R, o) => { const keep = { stats: R.settings.stats, tips: R.settings.tips, voice: R.settings.voice, winSec: R.settings.winSec }; const n = clampSettings({ ...o, stats: o.stats ?? keep.stats, tips: o.tips ?? keep.tips, voice: o.voice ?? keep.voice, winSec: o.winSec ?? keep.winSec });
      if (R.table.stage !== 'lobby') { n.min = R.settings.min; n.max = R.settings.max; n.startChips = R.settings.startChips; } R.settings = n; applySettings(R); });
    H('host:stats', (R, o) => { R.settings.stats = o.on != null ? !!o.on : !R.settings.stats; });
    H('host:voice', (R, o) => { if (VOICES.includes(String(o.voice))) R.settings.voice = String(o.voice); });
    H('host:tips', (R, o) => { R.settings.tips = o.on != null ? !!o.on : !R.settings.tips; });
    H('host:start', R => { const t = R.table; if (t.stage !== 'lobby') throw new Error('Already started'); if (!t.players.length) throw new Error('Add a player or a computer player first');
      const bi = buyInInfo(R); if (bi.on && bi.unpaid > 0) throw new Error(`${bi.unpaid} player${bi.unpaid > 1 ? 's have' : ' has'} not been confirmed for the buy-in - confirm or remove them first`);
      applySettings(R); t.startGame(); R.paused = false; openBetting(R, 1500); t.addLog('🎲 Table is open - place your bets!'); });
    H('host:pause', (R, o) => { const want = o.paused != null ? !!o.paused : !R.paused; if (want === R.paused) return; R.paused = want; const now = Date.now();
      if (want) { R.pausedAt = now; R.table.addLog('⏸ Game paused by host'); } else { const d = now - (R.pausedAt || now); if (R.rolling) R.rolling.endAt += d; R.throwReadyAt += d; if (R.throwDeadline) R.throwDeadline += d; for (const k in R.seats) if (R.seats[k].betAt) R.seats[k].betAt += d; R.table.addLog('▶ Game resumed'); } });
    H('host:throw', R => { throwDice(R, {}, 'host'); });
    H('host:passDice', R => { const t = R.table; if (t.stage !== 'betting') throw new Error('Wait for the dice to stop'); const old = t.shooter(); const n = t.passDice(); if (!n) throw new Error('Nobody can shoot'); if (old && n !== old) t.addLog(`Host passed the dice to ${n.name}`); });
    H('host:kick', (R, o) => { const t = R.table, p = t.get(o.id); if (!p) throw new Error('No such player'); if (t.stage === 'rolling') throw new Error('Wait for the dice to stop'); const st = R.seats[o.id]; if (st && st.sid) nsp.to(st.sid).emit('kicked'); delete R.seats[o.id]; t.removePlayer(o.id); t.addLog(`${p.name} left the table`); });
    H('host:end', R => { const t = R.table; if (t.stage === 'lobby') throw new Error('Game not started'); if (t.stage === 'rolling' && R.rolling) resolve(R); t.endGame(); R.paused = false; R.endedAt = Date.now(); });
    H('host:skip', R => skipReveal(R));
    H('host:addBot', (R, o) => { const t = R.table, lv = String(o.level || '').toLowerCase(); if (!Bots.LEVELS.includes(lv)) throw new Error('Pick a level'); if (t.players.length >= MAX_SEATS) throw new Error(`Table is full (${MAX_SEATS} seats)`); if (t.stage === 'gameover') throw new Error('Game over');
      const name = Bots.pickName(lv, t.players.map(p => p.name)), id = 'b' + crypto.randomBytes(4).toString('hex'); t.addPlayer(id, name); R.seats[id] = { token: tok(), sid: null, bot: lv, paid: 1, betAt: Date.now() + 800 }; t.addLog(`🤖 ${name} (${Bots.LABELS[lv]}) joined the table`); });
    H('host:confirm', (R, o) => { const st = R.seats[o.id], p = R.table.get(o.id); if (!st || !p) throw new Error('No such player'); if (st.bot) throw new Error("Computer players don't pay a buy-in"); if (o.on) { st.paid = p.buyins; st.sent = false; } else st.paid = Math.max(0, (st.paid || 0) - 1); });
    H('host:playAgain', R => { if (R.table.stage !== 'gameover') throw new Error('Game not over'); applySettings(R); R.table.reset(); for (const k in R.seats) { const st = R.seats[k]; st.paid = st.bot ? 1 : 0; st.sent = false; st.ready = false; } R.paused = false; R.endedAt = null; });
    if (E.TEST_HOOKS === '1') s.on('test:rig', (o = {}, cb) => { const R = hostRoom(); if (R && Array.isArray(o.rolls)) R.rig = o.rolls.map(r => [+r[0], +r[1]]); cb && cb({ ok: 1 }); });
    // ---- players ----
    function bindSeat(R, id, cb, how) { const st = R.seats[id], p = R.table.get(id); if (!st || !p) return err(cb, 'No such seat');
      if (st.sid && st.sid !== s.id) nsp.to(st.sid).emit('kicked', { soft: true, msg: 'Your seat was opened on another screen.' });
      const was = st.sid; st.sid = s.id; st.sittingOut = false; s.data.pin = R.pin; s.data.pid = id; if (was !== s.id && how) R.table.addLog(`${p.name} ${how}`); ok(cb, { token: st.token, id, name: p.name, pin: R.pin }); after(R); }
    s.on('join', (o = {}, cb) => {
      const R = rooms[String(o.pin || '').trim()]; if (!R) return err(cb, 'Game not found - check the PIN', 'noGame'); const t = R.table;
      if (o.token) { const id = Object.keys(R.seats).find(k => R.seats[k].token === o.token); if (id) return bindSeat(R, id, cb, 'reconnected'); if (!o.name) return err(cb, 'Session expired - please join again', 'expired'); }
      const name = String(o.name || '').replace(/\s+/g, ' ').trim().slice(0, 16); if (!name) return err(cb, 'Enter a nickname');
      if (t.stage === 'gameover') return err(cb, 'This game is over - wait for the host to start the next one');
      const same = t.players.find(q => q.name.toLowerCase() === name.toLowerCase());
      if (same) { if (isBot(R, same.id)) return err(cb, 'Nickname taken'); const st = R.seats[same.id]; if (sockAlive(st.sid)) return err(cb, `${same.name} is already at the table on another phone`, 'taken'); st.token = tok(); return bindSeat(R, same.id, cb, 'rejoined their seat'); }
      if (t.players.length >= MAX_SEATS) return err(cb, `Table is full (${MAX_SEATS} seats)`);
      const id = 'p' + crypto.randomBytes(4).toString('hex'), token = tok(); t.addPlayer(id, name); R.seats[id] = { token, sid: s.id, paid: 0, sent: false };
      t.addLog(`${name} joined the table`); s.data.pin = R.pin; s.data.pid = id; ok(cb, { token, id, name, pin: R.pin }); after(R);
    });
    s.on('seat:check', (o = {}, cb) => { const R = rooms[s.data.pin], id = s.data.pid, st = R && R.seats[id], bound = !!(st && st.sid === s.id); ok(cb, { bound, game: !!R }); if (bound && R.table.get(id)) s.emit('state', { ...publicView(R), me: meView(R, id) }); });
    const P = (ev, fn) => s.on(ev, (o = {}, cb) => { const R = rooms[s.data.pin], id = s.data.pid; if (!R || !R.seats[id] || R.seats[id].sid !== s.id) return err(cb, 'Not in a game', 'rebind'); if (R.paused && ev !== 'sitout' && ev !== 'buyin:sent' && ev !== 'leave') return err(cb, 'Paused by the host');
      try { const x = fn(R, id, o || {}); ok(cb, x || {}); } catch (e) { err(cb, e.message); } after(R); });
    P('bet', (R, id, o) => { notPaying(R); return { placed: R.table.placeBet(id, String(o.spot), +o.amount) }; });
    P('skip', (R, id) => { const sh = R.table.shooter(); if (!sh || sh.id !== id) throw new Error('Only the shooter can skip'); skipReveal(R); });
    P('bet:remove', (R, id, o) => (notPaying(R), { back: R.table.removeBet(id, String(o.spot), o.amount) }));
    P('bet:clear', (R, id) => (notPaying(R), { n: R.table.clearBets(id) }));
    P('bet:rebet', (R, id) => (notPaying(R), { placed: R.table.rebet(id) }));
    P('ready', (R, id, o) => { R.seats[id].ready = o.on !== false; });
    P('throw', (R, id, o) => { const t = R.table; if (!t.shooter() || t.shooter().id !== id) throw new Error("You're not the shooter"); throwDice(R, { power: o.power, angle: o.angle }); });
    P('rebuy', (R, id) => { const t = R.table, p = t.get(id); if (t.stage === 'lobby' || t.stage === 'gameover') throw new Error('Only during a game'); if (p.chips >= t.min) throw new Error('You still have chips to bet'); p.chips += t.startChips; p.buyins++; R.seats[id].sent = false; t.addLog(`💵 ${p.name} bought back in (buy-in #${p.buyins})`); });
    P('buyin:sent', (R, id, o) => { const st = R.seats[id], p = R.table.get(id); if (!(R.settings.buyIn || {}).on) throw new Error('No buy-in for this game'); if (owed(R, p) <= 0) throw new Error('Already confirmed by the host'); st.sent = !!o.on; });
    P('sitout', (R, id, o) => { R.seats[id].sittingOut = !!o.on; R.table.addLog(`${R.table.get(id).name} ${o.on ? 'is sitting out' : 'is back'}`); });
    P('leave', (R, id) => { const t = R.table, p = t.get(id); if (t.stage === 'rolling') throw new Error('Wait for the dice to stop'); delete R.seats[id]; t.removePlayer(id); t.addLog(`${p.name} left the table`); s.data.pin = null; });
    s.on('disconnect', () => { const R = rooms[s.data.pin]; if (R) { const st = R.seats[s.data.pid]; if (st && st.sid === s.id) { st.sid = null; after(R); } } const H2 = rooms[s.data.hostPin]; if (H2 && H2.hostSid === s.id) H2.hostSid = null; });
  });
  return { has: pin => Object.prototype.hasOwnProperty.call(rooms, String(pin)), health: () => ({ rooms: Object.keys(rooms).length, errors: Object.values(rooms).reduce((a, R) => a + (R.errors || 0), 0), botErrors: Object.values(rooms).reduce((a, R) => a + (R.botErrors || 0), 0) }) };
};
