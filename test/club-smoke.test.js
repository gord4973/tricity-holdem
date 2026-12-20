// TriCity Club smoke: routes, casino untouched, socket queue, guide-vocal latch.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');
const { io } = require('socket.io-client');
const PORT = 4500 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, RENDER_GIT_COMMIT: 'abc1234567', CLUB_STATE_PATH: path.join('/tmp', 'club-state-' + PORT + '.json') }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 120; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });
const get = (p, o) => fetch(B + p, { redirect: 'manual', ...o });

test('casino root and club routes', async () => {
  const root = await get('/'); assert.equal(root.status, 302); assert.equal(root.headers.get('location'), '/casino');
  for (const p of ['/casino', '/club', '/host/club', '/club/play', '/host/karaoke', '/host/dj', '/stage', '/k/1234']) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control') || '', /no-store/);
  }
  const club = await (await get('/club')).text();
  assert.ok(club.includes('TRICITY CLUB') && club.includes('KARAOKEE') && club.includes('ENTER AS') && club.includes('/host/club') && club.includes('/club/play'));
  assert.ok(club.includes('club-entrance-wide.jpg') && club.includes('club-entrance-tall.jpg'));
  const guest = await (await get('/club/play')).text();
  assert.ok(!guest.includes('/host/dj'), 'guest page must not link the DJ mixer');
  assert.equal((await get('/club/art/club-entrance-wide.jpg')).status, 200);
  assert.equal((await get('/club/art/club-entrance-tall.jpg')).status, 200);
  const cat = await (await get('/api/club/catalog')).json();
  assert.ok(cat.songs.length >= 3);
  assert.equal((await get(cat.songs[0].guide)).status, 200);
  const rtc = await (await get('/api/club/rtc/status')).json();
  assert.equal(rtc.fallback, true);
});

test('socket room, queue, rotation, singalong', async () => {
  const host = io(B + '/club', { transports: ['websocket'] });
  const guest = io(B + '/club', { transports: ['websocket'] });
  const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
  assert.equal(auth.ok, 1); assert.match(auth.pin, /^\d{4}$/);
  const song = auth.catalog[0];
  const joined = await new Promise(res => guest.emit('guest:join', { pin: auth.pin, name: 'Ada' }, res));
  assert.equal(joined.ok, 1, joined.error);
  const req = await new Promise(res => guest.emit('guest:request', { song }, res));
  assert.equal(req.ok, 1);
  await new Promise(res => host.emit('host:next', {}, res));
  const sing = await new Promise(res => host.emit('host:guest:singalong', { id: joined.id, on: true }, res));
  assert.equal(sing.ok, 1);
  try {
    const preset = await new Promise(res => host.emit('host:preset', { preset: 'solo' }, res));
    assert.equal(preset.ok, 1);
    const mixer = await new Promise(res => host.emit('host:mixer', { guide: 0.7, guideLatched: false }, res));
    assert.equal(mixer.ok, 1);
  } finally { host.close(); guest.close(); }
});

test('APP_MODE=club serves entrance at /', async () => {
  const port = PORT + 90;
  const child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(port), HOST_PIN: PIN, APP_MODE: 'club', CLUB_STATE_PATH: path.join('/tmp', 'club-state-' + port + '.json') }, stdio: 'ignore' });
  try {
    let ok = false;
    for (let i = 0; i < 80; i++) { try { const r = await fetch('http://127.0.0.1:' + port + '/healthz'); if (r.ok) { ok = true; break; } } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
    assert.ok(ok);
    const r = await fetch('http://127.0.0.1:' + port + '/', { redirect: 'manual' });
    assert.equal(r.status, 200);
    const h = await r.text(); assert.ok(h.includes('TRICITY CLUB'));
    const casino = await fetch('http://127.0.0.1:' + port + '/casino'); assert.equal(casino.status, 200);
  } finally { child.kill(); }
});
