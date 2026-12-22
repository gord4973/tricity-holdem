// TriCity Jukebox: routes, demo library, queue, party-mode PIN, Range streaming.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http');
const { io } = require('socket.io-client');
const PORT = 4700 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv;
const STATE = path.join('/tmp', 'jukebox-state-' + PORT + '-' + process.pid + '.json');

function rawGet(urlPath, headers) {
  return new Promise((resolve, reject) => {
    http.get(B + urlPath, { headers: headers || {} }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

test.before(async () => {
  try { require('node:fs').unlinkSync(STATE); } catch (e) {}
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, JUKEBOX_STATE_PATH: STATE, JUKEBOX_REFRESH_MS: '3600000', RENDER_GIT_COMMIT: 'abc1234567' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });
const get = (p, o) => fetch(B + p, { redirect: 'manual', ...o });

test('jukebox routes and club hub links', async () => {
  for (const p of ['/jukebox', '/host/jukebox', '/jukebox/remote', '/club', '/host/club', '/casino']) {
    const r = await get(p); assert.equal(r.status, 200, p);
  }
  const page = await (await get('/jukebox')).text();
  assert.ok(page.includes('MusicCenter') && page.includes('Jukebox') && page.includes('id="queueStrip"') && page.includes('id="dock"'));
  assert.ok(page.includes('/jukebox/jukebox.js?v=abc1234567') && page.includes('/jukebox/jukebox.css?v=abc1234567'));
  const remote = await (await get('/jukebox/remote')).text();
  assert.ok(remote.includes('Jukebox Remote') && remote.includes('/jukebox/remote.js?v=abc1234567'));
  assert.ok(remote.includes('/jukebox/jukebox.css?v=abc1234567'));
  const club = await (await get('/club')).text();
  assert.ok(club.includes('href=/jukebox') && club.includes('JUKEBOX'));
  const host = await (await get('/host/club')).text();
  assert.ok(host.includes('href=/host/jukebox') && host.includes('Jukebox'));
  const guest = await (await get('/club/play')).text();
  assert.ok(guest.includes('href=/jukebox/remote'));
  assert.ok(!guest.includes('/host/dj'), 'guest page must not link the DJ mixer');
  const health = await (await get('/healthz')).json();
  assert.equal(health.ok, 1);
  assert.ok(health.jukebox && health.jukebox.tracks >= 18);
});

test('demo library, search, browse, album, covers, range stream', async () => {
  const lib = await (await get('/api/jukebox/library')).json();
  assert.equal(lib.ok, 1);
  assert.equal(lib.demo, true);
  assert.ok(lib.albums.length >= 18);
  assert.ok(lib.tracks.length >= 50);
  assert.equal(lib.folderId, '12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E');
  const search = await (await get('/api/jukebox/search?q=amber')).json();
  assert.ok(search.hits.length >= 1);
  const albums = await (await get('/api/jukebox/browse?view=albums')).json();
  assert.ok(albums.items.length >= 18);
  const artists = await (await get('/api/jukebox/browse?view=artists')).json();
  assert.ok(artists.items.length >= 10);
  const songs = await (await get('/api/jukebox/browse?view=songs&letter=A')).json();
  assert.ok(Array.isArray(songs.items));
  const album = await (await get('/api/jukebox/album/' + lib.albums[0].id)).json();
  assert.equal(album.ok, 1);
  assert.ok(album.album.trackList.length >= 2);
  const cover = await get(lib.albums[0].cover);
  assert.equal(cover.status, 200);
  const track = lib.tracks[0];
  const full = await rawGet(track.url);
  assert.equal(full.status, 200);
  assert.ok(full.body.length > 1000);
  const ranged = await rawGet(track.url, { Range: 'bytes=0-15' });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.body.length, 16);
  assert.match(String(ranged.headers['content-range'] || ''), /^bytes 0-15\//);
});

test('rescan requires host PIN and party mode locks skip', async () => {
  const denied = await get('/api/jukebox/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 401);
  const scan = await (await get('/api/jukebox/rescan', { method: 'POST', headers: { 'x-host-pin': PIN, 'Content-Type': 'application/json' }, body: '{}' })).json();
  assert.equal(scan.ok, 1);

  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
  await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
  const queued = await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
  assert.equal(queued.ok, 1);
  const locked = await new Promise(resolve => player.emit('control', { action: 'skip' }, resolve));
  assert.equal(locked.ok, 0);
  assert.equal(locked.locked, 1);
  const unlocked = await new Promise(resolve => player.emit('control', { action: 'unlock', pw: PIN }, resolve));
  assert.equal(unlocked.ok, 1);
  const skipped = await new Promise(resolve => player.emit('control', { action: 'skip', pw: PIN }, resolve));
  assert.equal(skipped.ok, 1);
  player.close();
});

test('existing casino root still redirects', async () => {
  const root = await get('/');
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/casino');
});
