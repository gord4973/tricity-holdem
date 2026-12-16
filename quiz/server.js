'use strict';
// Tricity Team Quiz: live hosted multiplayer quiz (ported from tricityquiz's QuizBlast). socket.io namespace /teamquiz.
// Host big screen + phones. Same host PIN as the other casino games. 20 s per question, speed scoring 100 -> 10, up to 150 players.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const GAMES_DIR = path.join(__dirname, '../public/quiz/games');
const MAX_PLAYERS = 150;

module.exports = function attach({ io, pwOk, pinTaken }) {
  const nsp = io.of('/teamquiz'), rooms = {}, E = process.env;
  const QT = +E.QUIZ_QT_MS || 20000;
  const pts = ms => Math.max(10, Math.round(100 - 90 * Math.min(ms, QT) / QT));
  const tok = () => crypto.randomBytes(16).toString('hex');
  function newPin() { let p; do p = String(crypto.randomInt(1000, 9999)); while (rooms[p] || (pinTaken && pinTaken(p))); return p; }
  function games() { return fs.readdirSync(GAMES_DIR).filter(f => f.endsWith('.json')).map(f => { const g = JSON.parse(fs.readFileSync(path.join(GAMES_DIR, f), 'utf8')); return { id: g.id || f.replace(/\.json$/, ''), title: g.title, questions: g.questions }; }); }
  const board = R => Object.values(R.players).sort((a, b) => b.score - a.score || a.joined - b.joined).map((p, i) => ({ name: p.name, score: p.score, rank: i + 1 }));
  const names = R => Object.values(R.players).map(p => ({ name: p.name, on: !!p.sid }));
  const ok = (cb, x) => typeof cb === 'function' && cb({ ok: 1, ...(x || {}) }), err = (cb, e) => typeof cb === 'function' && cb({ error: e });
  const toHost = (R, ev, d) => { if (R.hostSid) nsp.to(R.hostSid).emit(ev, d); };
  function qView(R) { const q = R.game.questions[R.qi]; return { i: R.qi, n: R.game.questions.length, text: q.text, answers: q.answers, image: q.image || null, dur: QT, serverStart: R.start, serverNow: Date.now() }; }
  function revealView(R) { const q = R.game.questions[R.qi], dist = [0, 0, 0, 0]; Object.values(R.players).forEach(p => { const a = p.ans[R.qi]; if (a) dist[a.c]++; }); return { i: R.qi, n: R.game.questions.length, correct: q.correct, dist, top: board(R).slice(0, 5) }; }
  function resultFor(R, p) { const a = p.ans[R.qi]; return { correct: !!(a && a.ok), gained: a ? a.pts : 0, score: p.score, rank: board(R).findIndex(x => x.name === p.name) + 1, answer: R.game.questions[R.qi].answers[R.game.questions[R.qi].correct] }; }
  function endQ(R) { if (R.state !== 'q') return; R.state = 'reveal'; clearTimeout(R.timer); R.lastActive = Date.now();
    nsp.to(R.pin).emit('reveal', revealView(R));
    for (const p of Object.values(R.players)) if (p.sid) nsp.to(p.sid).emit('result', resultFor(R, p)); }
  function next(R) { if (R.state === 'q') return; R.qi++; R.lastActive = Date.now();
    if (R.qi >= R.game.questions.length) { R.state = 'end'; R.final = board(R); setTimeout(() => { if (rooms[R.pin] === R) delete rooms[R.pin]; }, 30 * 60000).unref(); return nsp.to(R.pin).emit('end', { top: R.final.slice(0, 5), all: R.final }); }
    R.state = 'q'; R.start = Date.now(); nsp.to(R.pin).emit('question', qView(R)); R.timer = setTimeout(() => endQ(R), QT + 300); }
  // sync a (re)joining socket to the current stage
  function sync(R, s, p) {
    if (R.state === 'q') { s.emit('question', qView(R)); if (p && p.ans[R.qi]) s.emit('locked'); }
    else if (R.state === 'reveal') { s.emit('reveal', revealView(R)); if (p) s.emit('result', resultFor(R, p)); }
    else if (R.state === 'end') s.emit('end', { top: R.final.slice(0, 5), all: R.final }); }
  setInterval(() => { const now = Date.now(); for (const [pin, R] of Object.entries(rooms)) if (now - R.lastActive > 3 * 3600000) { clearTimeout(R.timer); delete rooms[pin]; } }, 600000).unref();

  nsp.on('connection', s => {
    s.on('host:games', (o = {}, cb) => { if (!pwOk(o.pw)) return err(cb, 'Wrong host PIN'); ok(cb, { games: games().map(g => ({ id: g.id, title: g.title, n: g.questions.length })) }); });
    s.on('host:create', (o = {}, cb) => { if (!pwOk(o.pw)) return err(cb, 'Wrong host PIN'); const g = games().find(x => x.id === o.gameId); if (!g) return err(cb, 'Quiz not found');
      const pin = newPin(); const R = rooms[pin] = { pin, game: g, hostSid: s.id, players: {}, qi: -1, state: 'lobby', created: Date.now(), lastActive: Date.now() };
      s.join(pin); s.data.hostPin = pin; ok(cb, { pin, title: g.title, n: g.questions.length }); });
    s.on('host:resume', (o = {}, cb) => { const R = rooms[o.pin]; if (!pwOk(o.pw) || !R || R.state === 'end') return err(cb, 'Game not found'); clearTimeout(R.gone); R.hostSid = s.id; s.join(R.pin); s.data.hostPin = R.pin;
      ok(cb, { pin: R.pin, title: R.game.title, n: R.game.questions.length, state: R.state, qi: R.qi }); s.emit('players', names(R)); sync(R, s); });
    const H = fn => (o, cb) => { const R = rooms[s.data.hostPin]; if (!R || R.hostSid !== s.id) return err(typeof o === 'function' ? o : cb, 'Not the host'); fn(R); ok(typeof o === 'function' ? o : cb); };
    s.on('host:next', H(next));
    s.on('host:skip', H(endQ));
    s.on('host:end', H(R => { clearTimeout(R.timer); nsp.to(R.pin).emit('hostgone'); delete rooms[R.pin]; }));
    // End quiz while it's in progress: stop the timer and show the final standings so far to the host and every player. The room stays for late reloads but can no longer be resumed.
    s.on('host:finish', H(R => { if (R.state === 'end') return; clearTimeout(R.timer); R.state = 'end'; R.endedEarly = true; R.final = board(R); R.lastActive = Date.now();
      setTimeout(() => { if (rooms[R.pin] === R) delete rooms[R.pin]; }, 30 * 60000).unref(); nsp.to(R.pin).emit('end', { top: R.final.slice(0, 5), all: R.final, endedEarly: true }); }));
    s.on('host:kick', (o = {}, cb) => { const R = rooms[s.data.hostPin]; if (!R || R.hostSid !== s.id) return err(cb, 'Not the host'); const e = Object.entries(R.players).find(([, p]) => p.name === o.name); if (!e) return err(cb, 'No such player');
      if (e[1].sid) nsp.to(e[1].sid).emit('kicked'); delete R.players[e[0]]; toHost(R, 'players', names(R)); ok(cb); });
    s.on('join', (o = {}, cb) => { const R = rooms[String(o.pin || '').trim()]; if (!R) return err(cb, 'Game not found. Check the PIN on the big screen.');
      if (o.token) { const e = Object.entries(R.players).find(([, p]) => p.token === o.token); if (e) { const p = e[1]; p.sid = s.id; s.join(R.pin); s.data.pin = R.pin; s.data.pid = e[0]; ok(cb, { title: R.game.title, name: p.name, token: p.token, rejoined: 1 }); toHost(R, 'players', names(R)); sync(R, s, p); return; } }
      const name = String(o.name || '').trim().replace(/\s+/g, ' ').slice(0, 20); if (!name) return err(cb, 'Enter a nickname');
      if (R.state !== 'lobby') return err(cb, 'This quiz has already started');
      if (Object.keys(R.players).length >= MAX_PLAYERS) return err(cb, 'The quiz is full (150 players)');
      if (Object.values(R.players).some(p => p.name.toLowerCase() === name.toLowerCase())) return err(cb, 'That nickname is taken');
      const id = tok(), p = R.players[id] = { sid: s.id, name, score: 0, ans: {}, token: tok(), joined: Date.now() }; s.join(R.pin); s.data.pin = R.pin; s.data.pid = id;
      ok(cb, { title: R.game.title, name, token: p.token }); toHost(R, 'players', names(R)); });
    s.on('answer', (c, cb) => { const R = rooms[s.data.pin], p = R && R.players[s.data.pid]; if (!p || R.state !== 'q' || p.ans[R.qi]) return err(cb, 'locked');
      c = +c; if (!(c >= 0 && c <= 3)) return err(cb, 'bad answer'); const el = Date.now() - R.start; if (el > QT) return err(cb, 'locked');
      const good = c === R.game.questions[R.qi].correct, g = good ? pts(el) : 0; p.ans[R.qi] = { c, ok: good, pts: g }; p.score += g; ok(cb);
      const live = Object.values(R.players).filter(x => x.sid), cnt = Object.values(R.players).filter(x => x.ans[R.qi]).length; toHost(R, 'answered', cnt);
      if (live.every(x => x.ans[R.qi])) endQ(R); });
    s.on('disconnect', () => {
      const hp = s.data.hostPin, R0 = rooms[hp]; if (R0 && R0.hostSid === s.id) { R0.hostSid = null; R0.gone = setTimeout(() => { clearTimeout(R0.timer); nsp.to(hp).emit('hostgone'); delete rooms[hp]; }, 10 * 60000); }
      const R = rooms[s.data.pin], p = R && R.players[s.data.pid]; if (p && p.sid === s.id) { if (R.state === 'lobby') delete R.players[s.data.pid]; else p.sid = null; toHost(R, 'players', names(R)); } });
  });
  return { has: pin => Object.prototype.hasOwnProperty.call(rooms, String(pin)), health: () => ({ rooms: Object.values(rooms).filter(R => R.state !== 'end').length }), pts, _rooms: rooms };
};
