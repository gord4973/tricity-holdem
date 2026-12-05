// 20-seat load test: 14 socket "phones" + 6 bots, buy-ins on, random bets, many rolls. Checks seat cap, chip conservation, no server errors.
// Start server: CRAPS_ROLL_MS=600 CRAPS_REVEAL_MS=150 CRAPS_BOT_MS=50 TEST_HOOKS=1 PORT=3472 node server.js ; then node test/craps-load.js http://localhost:3472 [rolls]
const io = require('socket.io-client'), fs = require('fs'), path = require('path'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3472', ROLLS = +(process.argv[3] || 150), PW = fs.readFileSync(path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
const call = (s, ev, o) => new Promise(r => s.emit(ev, o, r)), sleep = ms => new Promise(r => setTimeout(r, ms));
const SPOTS = ['pass', 'dp', 'come', 'dc', 'field', 'p6', 'p8', 'p5', 'p9', 'p4', 'p10', 'h6', 'h8', 'h4', 'h10', 'any7', 'craps', 'y11', 'y2', 'y3', 'y12', 'horn', 'po', 'dpo'];
(async () => { const t0 = Date.now(); const host = io(URL + '/craps', { transports: ['websocket'] }); let hs = null; host.on('state', x => hs = x);
  const c = await call(host, 'host:create', { pw: PW, min: 5, odds: '345', startChips: 1000, betSec: 0, stats: true, tips: true, buyIn: { on: true, amount: 20, email: 'pot@example.com' } }); assert.ok(c.ok, JSON.stringify(c)); const pin = c.pin;
  const phones = []; for (let i = 0; i < 14; i++) { const s = io(URL + '/craps', { transports: ['websocket'] }); s.st = null; s.on('state', x => s.st = x); const r = await call(s, 'join', { pin, name: 'Phone' + (i + 1) }); assert.ok(r.ok, JSON.stringify(r)); s.id2 = r.id; phones.push(s); }
  for (const l of ['beginner', 'regular', 'pro', 'highroller', 'regular', 'pro']) assert.ok((await call(host, 'host:addBot', { level: l })).ok);
  const full = await call(host, 'host:addBot', { level: 'pro' }); assert.ok(!full.ok && /full/i.test(full.error), 'bot cap at 20');
  const x21 = io(URL + '/craps', { transports: ['websocket'] }); const r21 = await call(x21, 'join', { pin, name: 'TooMany' }); assert.ok(!r21.ok && /full/i.test(r21.error), '21st player rejected'); x21.close();
  for (const s of phones) assert.ok((await call(host, 'host:confirm', { id: s.id2, on: true })).ok);
  assert.ok((await call(host, 'host:start', {})).ok); await sleep(300);
  let lastN = 0, bets = 0, betErr = 0, throws = 0, sumNet = 0; const startTotal = hs.players.reduce((a, p) => a + p.chips + p.onTable, 0);
  const seenEv = new Set(); let lat = [];
  while (hs.rollNo < ROLLS) { if (Date.now() - t0 > 600000) throw new Error('timeout');
    if (hs.lastRoll && hs.lastRoll.n !== lastN) { lastN = hs.lastRoll.n; for (const k in hs.lastRoll.results) sumNet += hs.lastRoll.results[k].net; hs.lastRoll.events.forEach(e => seenEv.add(e.k)); }
    if (hs.stage === 'betting') { await Promise.all(phones.map(async s => { if (!s.st || Math.random() < .5) return; const sp = SPOTS[Math.floor(Math.random() * SPOTS.length)]; const t = Date.now(); const r = await call(s, 'bet', { spot: sp, amount: [100, 500, 500, 2500][Math.floor(Math.random() * 4)] }); lat.push(Date.now() - t); bets++; if (!r.ok) betErr++;
        if (s.st.me && s.st.me.chips < 500 && Math.random() < .3) await call(s, 'rebuy', {}); }));
      const sh = phones.find(s => s.id2 === hs.shooterId); if (sh && Date.now() >= hs.throwReadyAt) { const r = await call(sh, 'throw', { power: Math.random(), angle: Math.random() - .5 }); if (r.ok) throws++; } }
    await sleep(60); }
  await sleep(1500); if (hs.lastRoll && hs.lastRoll.n !== lastN) { for (const k in hs.lastRoll.results) sumNet += hs.lastRoll.results[k].net; }
  const endTotal = hs.players.reduce((a, p) => a + p.chips + p.onTable, 0), rebuys = hs.players.reduce((a, p) => a + p.buyins - 1, 0) * 100000;
  assert.equal(endTotal, startTotal + sumNet + rebuys, 'chips conserved: every cent moved is accounted for by roll results and rebuys');
  assert.equal(hs.players.length, 20); const hz = await (await fetch(URL + '/healthz')).json(); assert.equal(hz.craps.errors, 0); assert.equal(hz.craps.botErrors, 0);
  lat.sort((a, b) => a - b);
  console.log(JSON.stringify({ seats: hs.players.length, rolls: hs.rollNo, humanThrows: throws, bets, rejected: betErr, events: [...seenEv], betLatencyMs: { p50: lat[lat.length >> 1], p95: lat[Math.floor(lat.length * .95)], max: lat[lat.length - 1] }, pot: hs.buyIn, secs: Math.round((Date.now() - t0) / 1000) }));
  await call(host, 'host:end', {}); await sleep(200); assert.equal(hs.stage, 'gameover'); console.log('LOAD OK'); process.exit(0); })().catch(e => { console.error('LOAD FAIL', e); process.exit(1); });
