'use strict';
// Tricity Roulette table: socket.io namespace /roulette, same host PIN as the other games. Up to 20 seats (humans + computer players).
// Server-authoritative: the server picks the pocket (crypto) when the ball is launched; clients only animate the spin it decided.
const crypto = require('crypto');
const { Table, cover, betName, fmt, colorOf, label, expandCall, OUTSIDE } = require('./engine');
const Bots = require('./bots');
const MAX_SEATS = 20;

module.exports = function attach({ io, pwOk, pinTaken }) {
  const nsp = io.of('/roulette'), rooms = {}, E = process.env;
  const SPIN_MS = +E.ROULETTE_SPIN_MS || 9500, REVEAL_MS = E.ROULETTE_REVEAL_MS != null ? +E.ROULETTE_REVEAL_MS : 6000, BOT_MS = E.ROULETTE_BOT_MS != null ? +E.ROULETTE_BOT_MS : null;
  const tok = () => crypto.randomBytes(16).toString('hex');
  function newPin() { let p; do p = String(crypto.randomInt(1000, 9999)); while (rooms[p] || (pinTaken && pinTaken(p))); return p; }
  const sockAlive = sid => { const k = sid && nsp.sockets.get(sid); return !!(k && k.connected); };
  const pick = (v, list, d) => list.includes(+v) ? +v : d;
  const VOICES = ['off', 'f1', 'f2', 'f3', 'f4', 'm1', 'm2', 'm3', 'm4'];
  const bool = (v, d) => v == null ? d : !(v === false || v === 'false' || v === 0 || v === '0');
  function clampSettings(o) {
    const min = pick(o.min, [1, 5, 10, 25], 5) * 100;
    return { min, max: min * 200, startChips: pick(o.startChips, [500, 1000, 2000, 5000], 1000) * 100, betSec: pick(o.betSec, [0, 15, 20, 25, 35, 50], 25), winSec: pick(o.winSec, [5, 7, 10, 12, 15, 20], 7),
      wheel: o.wheel === 'us' ? 'us' : 'eu', partage: bool(o.partage, false), stats: bool(o.stats, true), tips: bool(o.tips, true), voice: VOICES.includes(String(o.voice)) ? String(o.voice) : 'm1' };
  }
  function applySettings(R) { const t = R.table, S = R.settings; t.min = S.min; t.max = S.max; t.partage = S.partage; if (t.stage === 'lobby') { t.setWheel(S.wheel); t.startChips = S.startChips; for (const p of t.players) p.chips = S.startChips; } }
  function createRoom(settings) { const pin = newPin(); const R = { pin, hostSid: null, settings, seats: {}, paused: false, created: Date.now(), lastActive: Date.now() };
    R.table = new Table({ min: settings.min, max: settings.max, startChips: settings.startChips, wheel: settings.wheel, partage: settings.partage }); rooms[pin] = R; return R; }
  const isBot = (R, id) => !!(R.seats[id] || {}).bot;
  const humans = R => R.table.players.filter(p => !isBot(R, p.id));
  function standings(R) { const t = R.table; const rows = t.players.map(p => ({ id: p.id, name: p.name, chips: p.chips + t.onTable(p), net: t.net(p), buyins: p.buyins, bot: (R.seats[p.id] || {}).bot || null, best: p.best, hits: p.hits, spins: p.spins })).sort((a, b) => b.net - a.net);
    let rank = 0, prev = null; rows.forEach((x, i) => { if (x.net !== prev) { rank = i + 1; prev = x.net; } x.rank = rank; }); return rows; }
  function publicView(R) {
    const t = R.table, S = R.settings, sp = R.spin, L = t.last;
    return {
      game: 'roulette', pin: R.pin, stage: t.stage, paused: R.paused, serverNow: Date.now(), maxSeats: MAX_SEATS,
      settings: { min: S.min, max: S.max, startChips: S.startChips, betSec: S.betSec, winSec: S.winSec, wheel: t.stage === 'lobby' ? S.wheel : t.wheel, partage: S.partage, stats: S.stats, tips: S.tips, voice: S.voice },
      spinNo: t.spinNo, betReadyAt: R.betReadyAt || 0, betDeadline: R.betDeadline || null,
      spin: t.stage === 'spinning' && sp ? { seq: sp.seq, n: sp.n, at: sp.at, endAt: sp.endAt, seed: sp.seed, by: sp.by } : null,
      last: L ? { n: L.n, spin: L.spin, at: L.at, color: colorOf(L.n), res: L.res, paid: L.paid } : null,
      players: t.players.map((p, i) => { const s = R.seats[p.id] || {}, on = t.onTable(p);
        return { id: p.id, name: p.name, seat: i, chips: p.chips, onTable: on, bets: p.bets, bot: s.bot || null, connected: !!(s.sid || s.bot), sittingOut: !!s.sittingOut, ready: !!s.ready, buyins: p.buyins, net: t.net(p), broke: p.chips + on < t.min, lastNet: p.lastNet }; }),
      log: t.log.slice(-10), stats: t.stats(), standings: t.stage === 'gameover' ? standings(R) : null, endedAt: R.endedAt || null,
    };
  }
  function meView(R, id) { const t = R.table, p = t.get(id); if (!p) return null; return { id, lastBets: p.lastBets, sittingOut: !!(R.seats[id] || {}).sittingOut, short: t.shortInside(p), best: p.best, hits: p.hits, spins: p.spins }; }
  function broadcast(R) { const pub = publicView(R); if (R.hostSid) nsp.to(R.hostSid).emit('state', pub);
    for (const id in R.seats) { const s = R.seats[id]; if (s.sid && R.table.get(id)) nsp.to(s.sid).emit('state', { ...pub, me: meView(R, id) }); } }
  function after(R) { R.lastActive = Date.now(); broadcast(R); }

  // ---- table flow: betting -> spinning (no more bets) -> payouts shown for winSec -> betting ----
  function openBetting(R, revealMs) { const t = R.table, now = Date.now(); t.stage = 'betting'; R.betReadyAt = now + revealMs; R.betDeadline = R.settings.betSec ? R.betReadyAt + R.settings.betSec * 1000 : null;
    for (const id in R.seats) { const s = R.seats[id]; s.ready = false; if (s.bot) s.betAt = R.betReadyAt + (BOT_MS != null ? BOT_MS : 300 + Bots.delayMs()); } }
  function botRebuy(R) { const t = R.table; for (const p of t.players) if (isBot(R, p.id) && p.chips + t.onTable(p) < t.min * 2) { p.chips += t.startChips; p.buyins++; t.addLog('🤖 ' + p.name + ' bought more chips'); } }
  // a player still short on the inside minimum gets those inside chips back before the spin
  function enforceInsideMin(R) { const t = R.table; for (const p of t.players) { if (!t.shortInside(p)) continue; for (const k of Object.keys(p.bets)) if (!OUTSIDE.has(k)) t.remove(p, k); const s = R.seats[p.id]; if (s && s.sid) nsp.to(s.sid).emit('note', { msg: 'Inside bets need ' + fmt(t.min) + ' in total - your inside chips came back' }); } }
  function spin(R, by) {
    const t = R.table, now = Date.now(); if (t.stage !== 'betting') throw new Error('The ball is already spinning'); if (R.paused) throw new Error('Paused by the host');
    if (now < (R.betReadyAt || 0) - 150) throw new Error('Hold on - the dealer is still paying');
    enforceInsideMin(R);
    const pockets = t.wheel === 'us' ? 38 : 37, rig = R.rig && R.rig.length ? R.rig.shift() : null;
    const n = rig != null && cover('n:' + rig, t.wheel) ? rig : crypto.randomInt(0, pockets); // 37 = 00 on the American wheel
    t.stage = 'spinning'; R.spin = { seq: t.spinNo + 1, n, at: now, endAt: now + SPIN_MS, seed: crypto.randomInt(1, 2 ** 31), by: by || null };
    for (const id in R.seats) R.seats[id].ready = false;
  }
  function resolve(R) { const t = R.table, sp = R.spin; R.spin = null; if (!sp) { openBetting(R, 500); return; }
    const res = t.resolve(sp.n); t.last.at = Date.now(); t.last.paid = Object.values(res).reduce((a, x) => a + Math.max(0, x.back), 0);
    const winners = t.players.filter(p => res[p.id] && res[p.id].net > 0);
    t.addLog('🎯 ' + label(sp.n) + ' ' + colorOf(sp.n).toUpperCase() + (winners.length ? ' - ' + winners.map(p => p.name + ' +' + fmt(res[p.id].net)).slice(0, 4).join(', ') : ''));
    const anyWin = Object.values(res).some(x => x.back > 0); botRebuy(R);
    openBetting(R, E.ROULETTE_REVEAL_MS != null ? REVEAL_MS : anyWin ? (R.settings.winSec || 7) * 1000 : REVEAL_MS); }
  function skipReveal(R) { const t = R.table, now = Date.now(); if (t.stage !== 'betting' || !R.betReadyAt || now >= R.betReadyAt) return; const d = R.betReadyAt - now; R.betReadyAt = now; if (R.betDeadline) R.betDeadline -= d; for (const id in R.seats) { const s = R.seats[id]; if (s.bot && s.betAt) s.betAt = now + 300 + Bots.delayMs() * .5; } }
  const paying = R => R.table.stage === 'betting' && Date.now() < (R.betReadyAt || 0) - 150;
  const open = R => { const st = R.table.stage; if (st === 'spinning') throw new Error('No more bets - the ball is spinning'); if (st !== 'betting') throw new Error('Betting is closed'); if (paying(R)) throw new Error('Paying the winners - betting opens in a moment'); };
  function tick(R) {
    const t = R.table, now = Date.now(); if (R.paused || t.stage === 'lobby' || t.stage === 'gameover') return false;
    if (t.stage === 'spinning') { if (now >= R.spin.endAt) { resolve(R); return true; } return false; }
    let changed = false;
    for (const p of t.players) { const s = R.seats[p.id]; if (!s || !s.bot || s.ready || !s.betAt || now < s.betAt) continue;
      for (const [k, a] of Bots.decide(s.bot, t, p)) { const x = t.place(p, k, a); if (x.error) R.botErrors = (R.botErrors || 0) + 1; }
      s.ready = true; changed = true; }
    if (now < R.betReadyAt + 1200) return changed;
    const botsDone = t.players.every(p => !isBot(R, p.id) || R.seats[p.id].ready);
    const active = humans(R).filter(p => { const s = R.seats[p.id]; return s.sid && !s.sittingOut; });
    const anyBets = t.players.some(p => Object.keys(p.bets).length);
    const allReady = active.length > 0 && active.every(p => R.seats[p.id].ready) && anyBets;
    if (botsDone && allReady) { spin(R); return true; }
    if (R.betDeadline && now >= R.betDeadline) {
      if (!anyBets && !active.length && !t.players.some(p => isBot(R, p.id))) { R.betDeadline = now + R.settings.betSec * 1000; return true; } // nobody here: hold the ball
      if (!botsDone) return changed; spin(R, 'time'); return true; }
    return changed;
  }
  setInterval(() => { for (const pin in rooms) { const R = rooms[pin]; try { if (Date.now() - R.lastActive > 6 * 3600e3 && !R.hostSid) { delete rooms[pin]; continue; } if (tick(R)) after(R); } catch (e) { R.errors = (R.errors || 0) + 1; console.error('[roulette ' + pin + '] tick failed:', e && e.stack || e); } } }, 150);

  nsp.on('connection', s => {
    const hostRoom = () => { const R = rooms[s.data.hostPin]; return R && R.hostSid === s.id ? R : null; };
    const ok = (cb, x = {}) => typeof cb === 'function' && cb({ ok: 1, ...x }), err = (cb, e, code) => typeof cb === 'function' && cb(code ? { error: e, code } : { error: e });
    s.on('host:create', (o = {}, cb) => { if (!pwOk(o.pw)) return err(cb, 'Wrong host PIN'); const R = createRoom(clampSettings(o)); R.hostSid = s.id; s.data.hostPin = R.pin; ok(cb, { pin: R.pin }); broadcast(R); });
    s.on('host:resume', (o = {}, cb) => { const R = rooms[o.pin]; if (!pwOk(o.pw) || !R) return err(cb, 'Game not found'); R.hostSid = s.id; s.data.hostPin = R.pin; ok(cb, { pin: R.pin }); broadcast(R); });
    const H = (ev, fn) => s.on(ev, (o = {}, cb) => { const R = hostRoom(); if (!R) return err(cb, 'Not host'); try { const x = fn(R, o || {}); ok(cb, x || {}); } catch (e) { err(cb, e.message); } after(R); });
    H('host:settings', (R, o) => { const S = R.settings; const n = clampSettings({ ...S, min: S.min / 100, startChips: S.startChips / 100, ...o });
      if (R.table.stage !== 'lobby') { n.min = S.min; n.max = S.max; n.startChips = S.startChips; n.wheel = S.wheel; } R.settings = n; applySettings(R); });
    H('host:stats', (R, o) => { R.settings.stats = o.on != null ? !!o.on : !R.settings.stats; });
    H('host:voice', (R, o) => { if (VOICES.includes(String(o.voice))) R.settings.voice = String(o.voice); });
    H('host:tips', (R, o) => { R.settings.tips = o.on != null ? !!o.on : !R.settings.tips; });
    H('host:start', R => { const t = R.table; if (t.stage !== 'lobby') throw new Error('Already started'); if (!t.players.length) throw new Error('Add a player or a computer player first');
      applySettings(R); R.paused = false; openBetting(R, 1200); t.addLog('🎯 Table is open - place your bets!'); });
    H('host:pause', (R, o) => { const want = o.paused != null ? !!o.paused : !R.paused; if (want === R.paused) return; R.paused = want; const now = Date.now();
      if (want) { R.pausedAt = now; R.table.addLog('⏸ Game paused by host'); } else { const d = now - (R.pausedAt || now); if (R.spin) { R.spin.endAt += d; R.spin.at += d; } R.betReadyAt += d; if (R.betDeadline) R.betDeadline += d; for (const k in R.seats) if (R.seats[k].betAt) R.seats[k].betAt += d; R.table.addLog('▶ Game resumed'); } });
    H('host:spin', R => { spin(R, 'host'); });
    H('host:kick', (R, o) => { const t = R.table, p = t.get(o.id); if (!p) throw new Error('No such player'); if (t.stage === 'spinning') throw new Error('Wait for the ball to drop'); const st = R.seats[o.id]; if (st && st.sid) nsp.to(st.sid).emit('kicked'); delete R.seats[o.id]; t.removePlayer(o.id); t.addLog(p.name + ' left the table'); });
    H('host:end', R => { const t = R.table; if (t.stage === 'lobby') throw new Error('Game not started'); if (t.stage === 'spinning' && R.spin) resolve(R); for (const p of t.players) t.clear(p); t.stage = 'gameover'; R.paused = false; R.endedAt = Date.now(); t.addLog('🏁 Game over'); });
    H('host:skip', R => skipReveal(R));
    // reset every bankroll to the starting chips and clear the history board (between spins)
    H('host:reset', R => { const t = R.table; if (t.stage === 'spinning') throw new Error('Wait for the ball to drop');
      for (const p of t.players) { p.bets = {}; p.lastBets = null; p.chips = t.startChips; p.buyins = 1; p.won = p.lost = p.spins = p.hits = p.best = p.lastNet = 0; }
      t.history = []; t.counts = Array(38).fill(0); t.spinNo = 0; t.last = null; t.biggest = { amt: 0, name: '', n: null }; t.addLog('🔄 Host reset every bankroll to ' + fmt(t.startChips)); });
    H('host:addBot', (R, o) => { const t = R.table, lv = String(o.level || '').toLowerCase(); if (!Bots.LEVELS.includes(lv)) throw new Error('Pick a level'); if (t.players.length >= MAX_SEATS) throw new Error('Table is full (' + MAX_SEATS + ' seats)'); if (t.stage === 'gameover') throw new Error('Game over');
      const name = Bots.pickName(lv, t.players.map(p => p.name)), id = 'b' + crypto.randomBytes(4).toString('hex'); t.addPlayer(id, name); R.seats[id] = { token: tok(), sid: null, bot: lv, betAt: Date.now() + 800 }; t.addLog('🤖 ' + name + ' (' + Bots.LABELS[lv] + ') joined the table'); });
    H('host:playAgain', R => { const t = R.table; if (t.stage !== 'gameover') throw new Error('Game not over'); applySettings(R);
      for (const p of t.players) { p.bets = {}; p.lastBets = null; p.chips = t.startChips; p.buyins = 1; p.won = p.lost = p.spins = p.hits = p.best = p.lastNet = 0; }
      t.history = []; t.counts = Array(38).fill(0); t.spinNo = 0; t.last = null; t.biggest = { amt: 0, name: '', n: null }; t.stage = 'lobby'; for (const k in R.seats) R.seats[k].ready = false; R.paused = false; R.endedAt = null; t.addLog('New game - waiting for the host'); });
    if (E.TEST_HOOKS === '1') s.on('test:rig', (o = {}, cb) => { const R = hostRoom(); if (R && Array.isArray(o.numbers)) R.rig = o.numbers.map(Number); cb && cb({ ok: 1 }); });
    // ---- players ----
    function bindSeat(R, id, cb, how) { const st = R.seats[id], p = R.table.get(id); if (!st || !p) return err(cb, 'No such seat');
      if (st.sid && st.sid !== s.id) nsp.to(st.sid).emit('kicked', { soft: true, msg: 'Your seat was opened on another screen.' });
      const was = st.sid; st.sid = s.id; st.sittingOut = false; s.data.pin = R.pin; s.data.pid = id; if (was !== s.id && how) R.table.addLog(p.name + ' ' + how); ok(cb, { token: st.token, id, name: p.name, pin: R.pin }); after(R); }
    s.on('join', (o = {}, cb) => {
      const R = rooms[String(o.pin || '').trim()]; if (!R) return err(cb, 'Game not found - check the PIN', 'noGame'); const t = R.table;
      if (o.token) { const id = Object.keys(R.seats).find(k => R.seats[k].token === o.token); if (id) return bindSeat(R, id, cb, 'reconnected'); if (!o.name) return err(cb, 'Session expired - please join again', 'expired'); }
      const name = String(o.name || '').replace(/\s+/g, ' ').trim().slice(0, 16); if (!name) return err(cb, 'Enter a nickname');
      if (t.stage === 'gameover') return err(cb, 'This game is over - wait for the host to start the next one');
      const same = t.players.find(q => q.name.toLowerCase() === name.toLowerCase());
      if (same) { if (isBot(R, same.id)) return err(cb, 'Nickname taken'); const st = R.seats[same.id]; if (sockAlive(st.sid)) return err(cb, same.name + ' is already at the table on another phone', 'taken'); st.token = tok(); return bindSeat(R, same.id, cb, 'rejoined their seat'); }
      if (t.players.length >= MAX_SEATS) return err(cb, 'Table is full (' + MAX_SEATS + ' seats)');
      const id = 'p' + crypto.randomBytes(4).toString('hex'), token = tok(); t.addPlayer(id, name); R.seats[id] = { token, sid: s.id };
      t.addLog(name + ' joined the table'); s.data.pin = R.pin; s.data.pid = id; ok(cb, { token, id, name, pin: R.pin }); after(R);
    });
    s.on('seat:check', (o = {}, cb) => { const R = rooms[s.data.pin], id = s.data.pid, st = R && R.seats[id], bound = !!(st && st.sid === s.id); ok(cb, { bound, game: !!R }); if (bound && R.table.get(id)) s.emit('state', { ...publicView(R), me: meView(R, id) }); });
    const P = (ev, fn) => s.on(ev, (o = {}, cb) => { const R = rooms[s.data.pin], id = s.data.pid; if (!R || !R.seats[id] || R.seats[id].sid !== s.id) return err(cb, 'Not in a game', 'rebind'); if (R.paused && ev !== 'sitout' && ev !== 'leave') return err(cb, 'Paused by the host');
      try { const x = fn(R, id, o || {}); if (x && x.error) err(cb, x.error); else ok(cb, x || {}); } catch (e) { err(cb, e.message); } after(R); });
    const unready = (R, id) => { R.seats[id].ready = false; };
    P('bet', (R, id, o) => { open(R); unready(R, id); return R.table.place(R.table.get(id), String(o.key), Math.round(+o.amount)); });
    // a racetrack call bet (voisins, tiers, orphelins, jeu zero, or a number + neighbours) goes down as a group or not at all
    P('bet:call', (R, id, o) => { open(R); const t = R.table, p = t.get(id), list = expandCall(String(o.call), Math.round(+o.chip), t.wheel, +o.n, +o.k || 2); if (!list) throw new Error('That call bet is not on this wheel');
      const need = list.reduce((a, [, v]) => a + v, 0); if (need > p.chips) throw new Error('Not enough chips for that (' + fmt(need) + ')');
      const sim = { ...p, bets: { ...p.bets }, chips: p.chips }; for (const [k, v] of list) { const why = t.check(sim, k, v); if (why) throw new Error(betName(k) + ': ' + why); sim.bets[k] = (sim.bets[k] || 0) + v; sim.chips -= v; }
      for (const [k, v] of list) t.place(p, k, v); unready(R, id); return { placed: need, keys: list }; });
    P('bet:remove', (R, id, o) => { open(R); unready(R, id); return R.table.remove(R.table.get(id), String(o.key), Math.round(+o.amount || 0)); });
    P('bet:clear', (R, id) => { open(R); unready(R, id); return { back: R.table.clear(R.table.get(id)) }; });
    P('bet:rebet', (R, id, o) => { open(R); unready(R, id); return R.table.rebet(R.table.get(id), !!o.double); });
    P('ready', (R, id, o) => { R.seats[id].ready = o.on !== false; });
    P('skip', (R) => skipReveal(R));
    P('rebuy', (R, id) => { const t = R.table, p = t.get(id); if (t.stage === 'lobby' || t.stage === 'gameover') throw new Error('Only during a game'); if (p.chips + t.onTable(p) >= t.min) throw new Error('You still have chips to bet'); p.chips += t.startChips; p.buyins++; t.addLog('🪙 ' + p.name + ' took ' + fmt(t.startChips) + ' more play chips'); });
    P('sitout', (R, id, o) => { R.seats[id].sittingOut = !!o.on; R.table.addLog(R.table.get(id).name + ' ' + (o.on ? 'is sitting out' : 'is back')); });
    P('leave', (R, id) => { const t = R.table, p = t.get(id); if (t.stage === 'spinning') throw new Error('Wait for the ball to drop'); delete R.seats[id]; t.removePlayer(id); t.addLog(p.name + ' left the table'); s.data.pin = null; });
    s.on('disconnect', () => { const R = rooms[s.data.pin]; if (R) { const st = R.seats[s.data.pid]; if (st && st.sid === s.id) { st.sid = null; after(R); } } const H2 = rooms[s.data.hostPin]; if (H2 && H2.hostSid === s.id) H2.hostSid = null; });
  });
  return { has: pin => Object.prototype.hasOwnProperty.call(rooms, String(pin)), health: () => ({ rooms: Object.keys(rooms).length, errors: Object.values(rooms).reduce((a, R) => a + (R.errors || 0), 0), botErrors: Object.values(rooms).reduce((a, R) => a + (R.botErrors || 0), 0) }) };
};
