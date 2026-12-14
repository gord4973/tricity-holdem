// Tricity Roulette table over socket.io: host PIN, joins, bets, no-more-bets lock, payouts, inside minimum, call bets, rebet, reset, pause, end.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');
const { io } = require('socket.io-client');
const PORT = 3990 + Math.floor(Math.random() * 9), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv; const socks = [];
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, TEST_HOOKS: '1', ROULETTE_SPIN_MS: '400', ROULETTE_REVEAL_MS: '150', ROULETTE_BOT_MS: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { for (const s of socks) s.close(); srv && srv.kill(); });
const sock = () => { const s = io(B + '/roulette', { transports: ['websocket'] }); socks.push(s); s.last = null; s.on("state", x => { x._off = Date.now() - x.serverNow; s.last = x; }); return s; };
const call = (s, ev, o = {}) => new Promise(r => s.emit(ev, o, r));
const until = async (s, f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (s.last && f(s.last)) return s.last; await new Promise(r => setTimeout(r, 40)); } throw new Error('timeout; stage=' + (s.last && s.last.stage)); };
const open = x => x.stage === 'betting' && !x.paused && Date.now() - (Date.now() - x.serverNow) >= 0 && Date.now() - x._off >= x.betReadyAt;
const me = (s) => s.last.players.find(p => p.id === s.last.me.id);

test('a full roulette game', async () => {
  const h = sock();
  assert.match((await call(h, 'host:create', { pw: 'nope' })).error, /Wrong/);
  const c = await call(h, 'host:create', { pw: PIN, min: 5, startChips: 1000, betSec: 0, winSec: 5, wheel: 'eu', voice: 'f2' }); assert.match(c.pin, /^\d{4}$/);
  const routed = await (await fetch(B + '/api/casino/pin/' + c.pin)).json(); assert.ok(routed.games.some(g => g.game === 'roulette' && g.url === '/roulette/j/' + c.pin));
  const a = sock(), b = sock();
  const ja = await call(a, 'join', { pin: c.pin, name: 'Ann' }), jb = await call(b, 'join', { pin: c.pin, name: 'Bob' }); assert.ok(ja.token && jb.token);
  const dup = sock(); assert.equal((await call(dup, 'join', { pin: c.pin, name: 'ann' })).code, 'taken');
  assert.match((await call(a, 'bet', { key: 'n:17', amount: 500 })).error, /closed/);
  assert.ok((await call(h, 'host:start')).ok);
  await until(a, x => x.stage === 'betting' && Date.now() - x._off >= x.betReadyAt + 1300);
  assert.equal(a.last.settings.voice, 'f2'); assert.equal(a.last.settings.wheel, 'eu');
  assert.ok((await call(a, 'bet', { key: 'n:17', amount: 500 })).ok); assert.ok((await call(a, 'bet', { key: 'red', amount: 500 })).ok);
  assert.match((await call(a, 'bet', { key: 'sp:1-3', amount: 500 })).error, /not on this layout/);
  assert.match((await call(a, 'bet', { key: 'red', amount: 300000 })).error, /max|chips/);
  assert.ok((await call(b, 'bet', { key: 'black', amount: 1000 })).ok);
  const v = await call(b, 'bet:call', { call: 'voisins', chip: 100 }); assert.equal(v.placed, 900); assert.equal(v.keys.length, 7);
  assert.match((await call(b, 'bet:call', { call: 'nb', chip: 100, n: 99 })).error, /not on this wheel/);
  await call(h, 'test:rig', { numbers: [17, 5, 32] });
  await call(a, 'ready'); await call(b, 'ready');
  const sp = await until(h, x => x.stage === 'spinning'); assert.equal(sp.spin.n, 17); assert.ok(sp.spin.endAt > sp.spin.at && sp.spin.seed);
  assert.match((await call(a, 'bet', { key: 'n:1', amount: 500 })).error, /No more bets/);
  await until(a, x => x.stage === 'betting' && x.last && x.last.spin === 1);
  assert.equal(me(a).chips, 100000 - 1000 + 500 * 36); assert.equal(me(b).chips, 100000 - 1900 + 2000);
  assert.equal(a.last.last.res[a.last.me.id].net, 17000); assert.ok(a.last.last.res[a.last.me.id].straight); assert.equal(a.last.stats.recent[0], 17);
  // inside minimum: a lone $1 straight comes back before the spin
  await until(a, x => x.stage === 'betting' && Date.now() - x._off >= x.betReadyAt + 1300);
  const before = me(a).chips; assert.ok((await call(a, 'bet', { key: 'n:5', amount: 100 })).ok);
  const rb = await call(b, 'bet:rebet', {}); assert.equal(rb.placed, 1900);
  await call(h, 'host:spin'); await until(a, x => x.stage === 'betting' && x.last && x.last.spin === 2);
  assert.equal(me(a).chips, before, 'inside chips returned, no payout on 5'); assert.ok(!a.last.last.res[a.last.me.id], 'Ann had no bet left');
  assert.equal(me(b).chips, 100000 - 1900 + 2000 - 1900, 'Bob lost the repeat on 5');
  // pause blocks bets; resume
  await until(a, x => x.stage === 'betting' && Date.now() - x._off >= x.betReadyAt);
  await call(h, 'host:pause', { paused: true }); assert.match((await call(a, 'bet', { key: 'red', amount: 500 })).error, /Paused/); await call(h, 'host:pause', { paused: false });
  assert.match((await call(a, 'rebuy')).error, /still have chips/);
  // reset bankrolls
  assert.ok((await call(h, 'host:reset')).ok); await until(a, x => x.spinNo === 0); assert.equal(me(a).chips, 100000); assert.equal(me(b).chips, 100000);
  // bots
  assert.ok((await call(h, 'host:addBot', { level: 'pro' })).ok); assert.ok((await call(h, 'host:addBot', { level: 'highroller' })).ok);
  await call(a, 'bet', { key: 'dz:2', amount: 500 }); await call(a, 'ready'); await call(b, 'bet', { key: 'odd', amount: 500 }); await call(b, 'ready');
  await until(h, x => x.stage === 'betting' && x.last && x.last.spin === 1, 12000); const bots = h.last.last.res; assert.ok(Object.keys(bots).length >= 3, 'bots bet too');
  // end + play again
  assert.ok((await call(h, 'host:end')).ok); const over = await until(a, x => x.stage === 'gameover'); assert.equal(over.standings.length, 4); assert.ok(over.standings.every(r => r.rank >= 1));
  assert.match((await call(sock(), 'join', { pin: c.pin, name: 'Late' })).error, /over/);
  assert.ok((await call(h, 'host:playAgain')).ok); const lob = await until(a, x => x.stage === 'lobby'); assert.ok(lob.players.every(p => p.chips === 100000));
  // reconnect with the saved token
  const a2 = sock(); const rj = await call(a2, 'join', { pin: c.pin, token: ja.token }); assert.equal(rj.name, 'Ann');
  const live = await (await fetch(B + '/api/casino/live')).json(); assert.ok(live.roulette >= 1);
});
test('double-zero wheel: 00 bets, top line', async () => {
  const h = sock(); const c = await call(h, 'host:create', { pw: PIN, min: 1, betSec: 0, wheel: 'us', partage: true });
  const a = sock(); await call(a, 'join', { pin: c.pin, name: 'Zed' }); await call(h, 'host:start');
  await until(a, x => x.stage === 'betting' && Date.now() - x._off >= x.betReadyAt + 1300); assert.equal(a.last.settings.wheel, 'us');
  assert.ok((await call(a, 'bet', { key: 'n:37', amount: 100 })).ok); assert.ok((await call(a, 'bet', { key: 'tl', amount: 100 })).ok); assert.match((await call(a, 'bet', { key: 'ff', amount: 100 })).error, /not on this layout/);
  assert.match((await call(a, 'bet:call', { call: 'tiers', chip: 100 })).error, /not on this wheel/);
  await call(h, 'test:rig', { numbers: [37] }); await call(a, 'ready'); await until(a, x => x.last && x.last.spin === 1);
  assert.equal(a.last.last.res[a.last.me.id].net, 3500 + 600); assert.equal(a.last.last.color, 'green');
});
