// Team Quiz server: create, join, answer, score, reveal, end. Spawns its own server.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto'), fs = require('node:fs');
const { io } = require('socket.io-client');
const PORT = 4000 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
const GAME = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/quiz/games/mitsubishi-2027.json'), 'utf8'));
let srv; const socks = [];
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, QUIZ_QT_MS: '4000', RENDER_GIT_COMMIT: 'abc1234567' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { socks.forEach(s => s.close()); srv && srv.kill(); });
const sock = () => { const s = io(B + '/teamquiz', { transports: ['websocket'], forceNew: true }); socks.push(s); return s; };
const emit = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const once = (s, ev) => new Promise(r => s.once(ev, r));

test('pages: host route, join routes, solo quizzes untouched', async () => {
  for (const [p, n] of [['/host/quiz', 'id=pw'], ['/quiz/join', 'id=nick'], ['/quiz/j/1234', 'id=nick']]) { const r = await fetch(B + p); assert.equal(r.status, 200, p); const h = await r.text(); assert.ok(h.includes(n), p); assert.ok(h.includes('/quiz/team.css?v=abc1234567'), p + ' versioned'); assert.ok(h.includes('class=casinoBack'), p + ' back link'); assert.ok(h.includes('TQInstall.open()') && h.includes('/quiz/install.js?v=abc1234567'), p + ' add to home screen'); assert.ok(h.includes(p === '/host/quiz' ? '/manifest-teamquiz-host.json?v=abc1234567' : '/manifest-teamquiz.json?v=abc1234567'), p + ' manifest'); assert.ok(!h.includes('<' + '\\/script>') && h.includes('<\/script>'), p + ' script tags'); }
  assert.equal((await fetch(B + '/quiz/mitsubishi-2027')).status, 200);
  assert.equal((await fetch(B + '/quiz/team-host.js')).status, 200);
  assert.equal((await fetch(B + '/casino/art/teamquiz.jpg')).status, 200);
});

test('team quiz manifests: host and player apps are separate', async () => {
  const P = await (await fetch(B + '/manifest-teamquiz.json')).json(), H = await (await fetch(B + '/manifest-teamquiz-host.json')).json();
  assert.equal(P.start_url, '/quiz/join'); assert.equal(H.start_url, '/host/quiz'); assert.equal(H.scope, '/host/quiz'); assert.notEqual(P.id, H.id);
  for (const i of [...P.icons, ...H.icons]) assert.equal((await fetch(B + i.src)).status, 200, i.src);
});
test('host auth and quiz list', async () => {
  const h = sock();
  assert.equal((await emit(h, 'host:games', { pw: '000' })).error, 'Wrong host PIN');
  assert.equal((await emit(h, 'host:create', { pw: '000', gameId: GAME.id })).error, 'Wrong host PIN');
  const g = await emit(h, 'host:games', { pw: PIN }); assert.ok(g.games.length >= 5); assert.ok(g.games.some(x => x.id === GAME.id && x.n === GAME.questions.length));
  assert.equal((await emit(h, 'host:create', { pw: PIN, gameId: 'nope' })).error, 'Quiz not found');
});

test('full game: join rules, speed scoring, early reveal, leaderboard, podium', async () => {
  const h = sock(); const c = await emit(h, 'host:create', { pw: PIN, gameId: GAME.id }); assert.match(c.pin, /^\d{4}$/); assert.equal(c.n, GAME.questions.length);
  const pr = await (await fetch(B + '/api/casino/pin/' + c.pin)).json(); assert.ok(JSON.stringify(pr).includes('/quiz/j/' + c.pin));
  assert.equal((await (await fetch(B + '/api/casino/live')).json()).teamquiz >= 1, true);
  const [a, b, d] = [sock(), sock(), sock()];
  assert.match((await emit(a, 'join', { pin: '0000', name: 'X' })).error, /not found/);
  assert.equal((await emit(a, 'join', { pin: c.pin, name: '  ' })).error, 'Enter a nickname');
  const plist = once(h, 'players');
  const ja = await emit(a, 'join', { pin: c.pin, name: 'Ann' }); assert.ok(ja.token);
  assert.equal((await plist).length, 1);
  assert.equal((await emit(b, 'join', { pin: c.pin, name: 'ann' })).error, 'That nickname is taken');
  await emit(b, 'join', { pin: c.pin, name: 'Bob' }); await emit(d, 'join', { pin: c.pin, name: 'Dee' });
  const q0 = once(a, 'question'); await emit(h, 'host:next'); const q = await q0;
  assert.equal(q.i, 0); assert.equal(q.answers.length, 4); assert.equal(q.correct, undefined, 'correct answer not leaked');
  assert.match((await emit(sock(), 'join', { pin: c.pin, name: 'Late' })).error, /already started/);
  const right = GAME.questions[0].correct, wrong = (right + 1) % 4;
  const rv = once(h, 'reveal'), ra = once(a, 'result'), rb = once(b, 'result');
  await emit(a, 'answer', right);
  assert.equal((await emit(a, 'answer', right)).error, 'locked', 'one answer per question');
  await new Promise(r => setTimeout(r, 600)); await emit(b, 'answer', right); await emit(d, 'answer', wrong);
  const v = await rv; assert.equal(v.correct, right); assert.equal(v.dist[right], 2); assert.equal(v.dist[wrong], 1);
  const A = await ra, Bb = await rb; assert.ok(A.correct && A.gained > Bb.gained && Bb.gained >= 10 && A.gained <= 100, 'faster scores more');
  assert.equal(A.rank, 1); assert.equal(v.top[0].name, 'Ann'); assert.equal(v.top[2].score, 0);
  // reconnect with token keeps score
  const a2 = sock(); const rj = await emit(a2, 'join', { pin: c.pin, token: ja.token }); assert.equal(rj.rejoined, 1); assert.equal(rj.name, 'Ann');
  // timer expiry: nobody answers
  const q1 = once(a2, 'question'); await emit(h, 'host:next'); await q1;
  const rv2 = await once(h, 'reveal'); assert.deepEqual(rv2.dist, [0, 0, 0, 0]);
  // skip through the rest
  for (let i = 2; i < GAME.questions.length; i++) { const qq = once(h, 'question'); await emit(h, 'host:next'); await qq; const r = once(h, 'reveal'); await emit(h, 'host:skip'); await r; }
  const en = once(b, 'end'); await emit(h, 'host:next'); const e = await en;
  assert.equal(e.top[0].name, 'Ann'); assert.equal(e.all.length, 3); assert.deepEqual(e.all.map(x => x.rank), [1, 2, 3]);
});

test('scoring formula', () => {
  const pts = require('../quiz/server')({ io: { of: () => ({ on() {} }) }, pwOk: () => false }).pts;
  assert.equal(pts(0), 100); assert.equal(pts(10000), 55); assert.equal(pts(20000), 10); assert.equal(pts(99999), 10);
});
