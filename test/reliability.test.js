// Startup health, catalog cache, stream errors, YouTube seek policy, Drive retry/fallback.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { PassThrough, Writable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { pipeNodeStream } = require('../jukebox/pipe');
const YtSync = require('../public/club/yt-sync');
const Drive = require('../jukebox/drive');
const { Library } = require('../jukebox/library');

test('YouTube seek policy ignores tiny drift and rate-limits corrections', () => {
  assert.equal(YtSync.shouldSeekYouTube({ playing: true, currentTime: 10.02, targetTime: 10.0, lastSeekAt: 0, now: 5000 }), false);
  assert.equal(YtSync.shouldSeekYouTube({ playing: true, currentTime: 10.0, targetTime: 12.0, lastSeekAt: 0, now: 5000 }), true);
  assert.equal(YtSync.shouldSeekYouTube({ playing: true, currentTime: 10.0, targetTime: 12.0, lastSeekAt: 4500, now: 5000 }), false);
  assert.equal(YtSync.shouldSeekYouTube({ playing: true, force: true, currentTime: 10.0, targetTime: 10.0, lastSeekAt: 4900, now: 5000 }), true);
  assert.equal(YtSync.shouldSeekYouTube({ playing: false, currentTime: 1, targetTime: 9 }), false);
  const karaokeJs = fs.readFileSync(path.join(__dirname, '../public/club/karaoke.js'), 'utf8');
  const playJs = fs.readFileSync(path.join(__dirname, '../public/club/play.js'), 'utf8');
  assert.ok(karaokeJs.includes('KaraokeeYtSync') && karaokeJs.includes('shouldSeekYouTube'));
  assert.ok(!karaokeJs.includes('Math.abs(cur - pa) > 0.06'));
  assert.ok(playJs.includes('KaraokeeYtSync') && playJs.includes('shouldSeekYouTube'));
  assert.ok(!playJs.includes('Math.abs(cur - target) > 0.05'));
  assert.ok(karaokeJs.includes('host:resume') && karaokeJs.includes('rehydrateHostAfterResume') && karaokeJs.includes('karaokeeHostSong'));
});

test('pipeNodeStream destroys upstream on stream errors without throwing', async () => {
  const upstream = new PassThrough();
  const req = new EventEmitter();
  const res = new Writable({ write(chunk, enc, cb) { cb(); } });
  res.headersSent = false;
  res.statusCode = 200;
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; res.headersSent = true; };

  pipeNodeStream(req, res, upstream);
  upstream.write(Buffer.from('abc'));
  upstream.emit('error', Object.assign(new Error('terminated'), { code: 'ERR_HTTP2_STREAM_ERROR' }));
  await new Promise(r => setTimeout(r, 30));
  assert.equal(upstream.destroyed, true);
  assert.equal(res.statusCode, 502);
});

test('Drive Internal Error retries then falls back to the public listing', async () => {
  const prevFetch = global.fetch;
  const prevKey = process.env.GOOGLE_DRIVE_API_KEY;
  process.env.GOOGLE_DRIVE_API_KEY = 'test-key';
  let apiCalls = 0;
  global.fetch = async url => {
    const u = String(url);
    if (u.includes('googleapis.com/drive/v3/files')) {
      apiCalls += 1;
      return {
        ok: false,
        status: 500,
        json: async () => ({ error: { message: 'Internal Error' } }),
      };
    }
    return {
      ok: true,
      status: 200,
      url: u,
      text: async () => '<a href="/file/d/abcdefghijk123/view">Track One.mp3</a>',
    };
  };
  try {
    const listed = await Drive.listChildren('folder123456');
    assert.ok(apiCalls >= 4, 'transient Drive API errors should be retried');
    assert.equal(listed.via, 'public');
    assert.equal(listed.files.length, 1);
    assert.equal(listed.files[0].name, 'Track One.mp3');
  } finally {
    global.fetch = prevFetch;
    if (prevKey == null) delete process.env.GOOGLE_DRIVE_API_KEY;
    else process.env.GOOGLE_DRIVE_API_KEY = prevKey;
  }
});

test('failed Drive scan keeps the last good library in memory and on disk', async () => {
  const libPath = path.join('/tmp', 'jukebox-lib-retain-' + process.pid + '.json');
  try { fs.unlinkSync(libPath); } catch (e) {}
  const good = {
    ok: 1,
    albums: [{ id: 'alb-keep', title: 'Keep', artist: 'Keep', tracks: ['trk-keep'], trackCount: 1, cover: '' }],
    tracks: [{ id: 'trk-keep', title: 'Keep Song', artist: 'Keep', album: 'Keep', albumId: 'alb-keep', cover: '', url: '/x' }],
    note: 'good',
    files: 1,
  };
  const lib = new Library({
    driveConfigured: true,
    libraryPath: libPath,
    indexLibrary: async () => good,
  });
  const first = await lib.scan();
  assert.equal(first.tracks, 1);
  assert.equal(lib.tracks[0].id, 'trk-keep');
  lib.indexLibrary = async () => ({ ok: 0, error: 'Internal Error', albums: [], tracks: [], note: 'Google Drive scan failed.' });
  const failed = await lib.scan();
  assert.equal(failed.tracks, 1);
  assert.equal(lib.tracks[0].id, 'trk-keep');
  const restored = new Library({ driveConfigured: true, libraryPath: libPath, indexLibrary: async () => ({ ok: 0, tracks: [], albums: [] }) });
  assert.equal(restored.tracks.length, 1);
  assert.equal(restored.tracks[0].id, 'trk-keep');
  try { fs.unlinkSync(libPath); } catch (e) {}
});

test('healthz responds while the karaoke catalog is still loading', async () => {
  const PORT = 5100 + Math.floor(Math.random() * 80);
  const PIN = String(crypto.randomInt(100000, 999999));
  const STATE = path.join('/tmp', 'club-health-' + PORT + '-' + process.pid + '.json');
  const LIBRARY = path.join('/tmp', 'jukebox-health-' + PORT + '-' + process.pid + '.json');
  try { fs.unlinkSync(STATE); } catch (e) {}
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST_PIN: PIN,
      APP_MODE: 'club',
      CLUB_STATE_PATH: STATE,
      JUKEBOX_LIBRARY_PATH: LIBRARY,
      JUKEBOX_STATE_PATH: path.join('/tmp', 'jukebox-health-state-' + PORT + '.json'),
      CLUB_CATALOG_DELAY_MS: '1800',
      JUKEBOX_REFRESH_MS: '3600000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const B = 'http://127.0.0.1:' + PORT;
  try {
    const t0 = Date.now();
    let health = null;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(B + '/healthz');
        if (r.ok) { health = await r.json(); break; }
      } catch (e) {}
      await new Promise(r => setTimeout(r, 50));
    }
    const healthMs = Date.now() - t0;
    assert.ok(health && health.ok === 1, 'healthz should answer during catalog boot');
    assert.ok(healthMs < 1500, 'healthz should not wait for the delayed catalog, took ' + healthMs + 'ms');
    const hz2 = Date.now();
    const again = await fetch(B + '/healthz');
    assert.equal(again.ok, true);
    assert.ok(Date.now() - hz2 < 500, 'healthz should stay fast while catalog loads');
    let songs = 0;
    for (let i = 0; i < 80; i++) {
      try {
        const cat = await (await fetch(B + '/api/club/catalog')).json();
        songs = (cat.songs || []).length;
        if (songs >= 5537) break;
      } catch (e) {}
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(songs >= 5537, 'catalog should become available after async boot');
    const src = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    assert.ok(src.includes('[event-loop-stall]') && src.includes('lagMs='));
    assert.ok(src.includes("srv.listen(PORT, '0.0.0.0'"));
    const club = fs.readFileSync(path.join(__dirname, '../club/server.js'), 'utf8');
    assert.ok(club.includes('zlib.gzip(') && !club.includes('gzipSync'));
    const juke = fs.readFileSync(path.join(__dirname, '../jukebox/server.js'), 'utf8');
    assert.ok(juke.includes('pipeNodeStream'));
  } finally {
    await stopServer(srv);
  }
});

function stopServer(child) {
  return new Promise(resolve => {
    if (!child || child.exitCode != null) return resolve();
    child.once('exit', resolve);
    try { child.kill(); } catch (e) { resolve(); }
    setTimeout(resolve, 1500);
  });
}

test('host resume restores persisted song state after a process restart', async () => {
  const PORT = 5200 + Math.floor(Math.random() * 70);
  const PIN = String(crypto.randomInt(100000, 999999));
  const STATE = path.join('/tmp', 'club-resume-' + PORT + '-' + process.pid + '.json');
  const LIBRARY = path.join('/tmp', 'jukebox-resume-' + PORT + '-' + process.pid + '.json');
  try { fs.unlinkSync(STATE); } catch (e) {}
  const env = {
    ...process.env,
    PORT: String(PORT),
    HOST_PIN: PIN,
    APP_MODE: 'club',
    CLUB_STATE_PATH: STATE,
    JUKEBOX_LIBRARY_PATH: LIBRARY,
    JUKEBOX_STATE_PATH: path.join('/tmp', 'jukebox-resume-state-' + PORT + '.json'),
    JUKEBOX_REFRESH_MS: '3600000',
  };
  const start = () => spawn(process.execPath, [path.join(__dirname, '../server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const waitCatalog = async () => {
    const B = 'http://127.0.0.1:' + PORT;
    for (let i = 0; i < 80; i++) {
      try {
        const cat = await (await fetch(B + '/api/club/catalog')).json();
        if (cat.songs && cat.songs.length >= 5537) return B;
      } catch (e) {}
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('catalog did not boot');
  };
  let srv = start();
  try {
    const B = await waitCatalog();
    const { io } = require('socket.io-client');
    const host = io(B + '/club', { transports: ['websocket'], forceNew: true });
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1, auth.error);
    const loaded = await new Promise(res => host.emit('host:load', { song: { id: 'south-of-the-water', title: 'South of the Water', artist: 'Actions', source: 'studio', stems: true } }, res));
    assert.equal(loaded.ok, 1, loaded.error);
    assert.equal(loaded.state.song.title, 'South of the Water');
    host.close();
    await new Promise(r => setTimeout(r, 400));
    await stopServer(srv);
    srv = start();
    const B2 = await waitCatalog();
    const host2 = io(B2 + '/club', { transports: ['websocket'], forceNew: true });
    const resumed = await new Promise(res => host2.emit('host:resume', { pw: PIN }, res));
    assert.equal(resumed.ok, 1, resumed.error);
    assert.equal(resumed.pin, auth.pin);
    assert.equal(resumed.state.song && resumed.state.song.title, 'South of the Water');
    host2.close();
  } finally {
    await stopServer(srv);
  }
});

function isWav(buf) {
  return Buffer.isBuffer(buf) && buf.length > 44 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WAVE';
}

function startLagMonitor(intervalMs) {
  const step = intervalMs || 20;
  let maxLag = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    maxLag = Math.max(maxLag, now - last - step);
    last = now;
  }, step);
  return {
    maxLag: () => maxLag,
    stop() { clearInterval(timer); return maxLag; },
  };
}

function fakeDriveFiles(count) {
  const files = [];
  const folders = 400;
  for (let n = 1; n <= count; n++) {
    const album = Math.floor((n - 1) / Math.ceil(count / folders));
    const track = ((n - 1) % Math.ceil(count / folders)) + 1;
    const name = String(track).padStart(2, '0') + ' - Track ' + n + '.mp3';
    files.push({
      id: 'file' + String(n).padStart(10, '0'),
      name,
      mimeType: 'audio/mpeg',
      path: ['Genre', 'Artist ' + album, 'Album ' + album, name],
    });
  }
  return files;
}

test('cold startup with no data directory keeps healthz and event-loop lag under 500ms', async () => {
  const PORT = 5300 + Math.floor(Math.random() * 70);
  const PIN = String(crypto.randomInt(100000, 999999));
  const ROOT = path.join('/tmp', 'cold-boot-' + PORT + '-' + process.pid);
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(ROOT, { recursive: true });
  const JUKE_DEMO = path.join(ROOT, 'jukebox-demo');
  const CLUB_DEMO = path.join(ROOT, 'club-demo');
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST_PIN: PIN,
      APP_MODE: 'club',
      CLUB_STATE_PATH: path.join(ROOT, 'club-state.json'),
      JUKEBOX_LIBRARY_PATH: path.join(ROOT, 'jukebox-library.json'),
      JUKEBOX_STATE_PATH: path.join(ROOT, 'jukebox-state.json'),
      JUKEBOX_DEMO_DIR: JUKE_DEMO,
      CLUB_DEMO_DIR: CLUB_DEMO,
      JUKEBOX_REFRESH_MS: '3600000',
      GOOGLE_DRIVE_API_KEY: '',
      GOOGLE_DRIVE_ACCESS_TOKEN: '',
      GOOGLE_SERVICE_ACCOUNT_JSON: '',
      GOOGLE_DRIVE_SERVICE_ACCOUNT: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  srv.stderr.on('data', chunk => { stderr += chunk.toString(); });
  srv.stdout.on('data', chunk => { stderr += chunk.toString(); });
  const B = 'http://127.0.0.1:' + PORT;
  const healthTimes = [];
  try {
    const t0 = Date.now();
    let health = null;
    while (Date.now() - t0 < 8000) {
      const started = Date.now();
      try {
        const r = await fetch(B + '/healthz');
        const ms = Date.now() - started;
        healthTimes.push(ms);
        if (r.ok) { health = await r.json(); break; }
      } catch (e) {}
      await new Promise(r => setTimeout(r, 20));
    }
    assert.ok(health && health.ok === 1, 'healthz should answer on cold startup');
    const bootUntil = Date.now() + 2500;
    while (Date.now() < bootUntil) {
      const started = Date.now();
      const r = await fetch(B + '/healthz');
      healthTimes.push(Date.now() - started);
      assert.equal(r.ok, true);
      await new Promise(r => setTimeout(r, 40));
    }
    const maxHealth = Math.max(...healthTimes);
    assert.ok(maxHealth < 500, 'healthz max latency should stay under 500ms, got ' + maxHealth + 'ms');
    const stalls = [...stderr.matchAll(/\[event-loop-stall\].*?lagMs=(\d+)/g)].map(m => Number(m[1]));
    assert.ok(stalls.every(lag => lag < 500), 'startup event-loop lag should stay under 500ms, got ' + stalls.join(','));
    const jukeWavs = fs.existsSync(JUKE_DEMO) ? fs.readdirSync(JUKE_DEMO).filter(f => f.endsWith('.wav')) : [];
    const clubEntries = fs.existsSync(CLUB_DEMO) ? fs.readdirSync(CLUB_DEMO) : [];
    assert.equal(jukeWavs.length, 0, 'cold startup should not synthesize jukebox demo WAVs');
    assert.equal(clubEntries.length, 0, 'cold startup should not synthesize club demo WAVs');
  } finally {
    await stopServer(srv);
    fs.rmSync(ROOT, { recursive: true, force: true });
  }
});

test('demo tracks and karaoke songs still serve valid WAV audio on first request', async () => {
  const PORT = 5400 + Math.floor(Math.random() * 70);
  const PIN = String(crypto.randomInt(100000, 999999));
  const ROOT = path.join('/tmp', 'demo-wav-' + PORT + '-' + process.pid);
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(ROOT, { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST_PIN: PIN,
      APP_MODE: 'club',
      CLUB_STATE_PATH: path.join(ROOT, 'club-state.json'),
      JUKEBOX_LIBRARY_PATH: path.join(ROOT, 'jukebox-library.json'),
      JUKEBOX_STATE_PATH: path.join(ROOT, 'jukebox-state.json'),
      JUKEBOX_DEMO_DIR: path.join(ROOT, 'jukebox-demo'),
      CLUB_DEMO_DIR: path.join(ROOT, 'club-demo'),
      JUKEBOX_REFRESH_MS: '3600000',
      GOOGLE_DRIVE_API_KEY: '',
      GOOGLE_DRIVE_ACCESS_TOKEN: '',
      GOOGLE_SERVICE_ACCOUNT_JSON: '',
      GOOGLE_DRIVE_SERVICE_ACCOUNT: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const B = 'http://127.0.0.1:' + PORT;
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const lib = await (await fetch(B + '/api/jukebox/library')).json();
        const cat = await (await fetch(B + '/api/club/catalog')).json();
        if (lib.tracks && lib.tracks.length >= 18 && cat.songs && cat.songs.some(s => s.source === 'demo')) { ready = true; break; }
      } catch (e) {}
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(ready, true, 'demo catalogs should boot without pre-rendered WAVs');
    const juke = await fetch(B + '/api/jukebox/demo/amber-nights-1.wav');
    assert.equal(juke.status, 200);
    const jukeBuf = Buffer.from(await juke.arrayBuffer());
    assert.equal(isWav(jukeBuf), true, 'jukebox demo track should be a WAV');
    const ranged = await fetch(B + '/api/jukebox/demo/amber-nights-1.wav', { headers: { Range: 'bytes=0-15' } });
    assert.equal(ranged.status, 206);
    const club = await fetch(B + '/club/demo/neon-nights/guide.wav');
    assert.equal(club.status, 200);
    assert.equal(isWav(Buffer.from(await club.arrayBuffer())), true, 'club demo guide stem should be a WAV');
    const filler = await fetch(B + '/club/demo/filler/filler.wav');
    assert.equal(filler.status, 200);
    assert.equal(isWav(Buffer.from(await filler.arrayBuffer())), true, 'club filler should be a WAV');
  } finally {
    await stopServer(srv);
    fs.rmSync(ROOT, { recursive: true, force: true });
  }
});

test('building and saving a 13,000+ track Jukebox library does not block the event loop over 500ms', async () => {
  const Drive = require('../jukebox/drive');
  const files = fakeDriveFiles(13261);
  const libPath = path.join('/tmp', 'jukebox-lib-13k-' + process.pid + '.json');
  try { fs.unlinkSync(libPath); } catch (e) {}
  const lag = startLagMonitor(20);
  try {
    const built = await Drive.buildLibraryAsync(files);
    assert.ok(built.tracks.length >= 13000, 'async library build should index 13,000+ tracks');
    const lib = new Library({
      deferInit: true,
      driveConfigured: true,
      libraryPath: libPath,
      indexLibrary: async () => ({
        ok: 1,
        albums: built.albums,
        tracks: built.tracks,
        files: files.length,
        note: 'Indexed ' + built.tracks.length + ' track(s) from Google Drive.',
      }),
    });
    await lib.initAsync();
    const scanned = await lib.scan();
    await new Promise(r => setTimeout(r, 40));
    const maxLag = lag.stop();
    assert.ok(scanned.tracks >= 13000, 'scan should keep the 13,000+ track library');
    assert.ok(maxLag < 500, 'library finish/save should keep event-loop lag under 500ms, got ' + maxLag + 'ms');
    const saved = JSON.parse(fs.readFileSync(libPath, 'utf8'));
    assert.ok(saved.tracks.length >= 13000, 'saved jukebox-library.json should contain the built tracks');
  } finally {
    lag.stop();
    try { fs.unlinkSync(libPath); } catch (e) {}
    try { fs.unlinkSync(libPath + '.tmp'); } catch (e) {}
  }
});

function realisticDriveFiles(count) {
  const files = [];
  for (let n = 1; n <= count; n++) {
    const artistN = n % 1800;
    const albumN = n % 2400;
    const name = String((n % 18) + 1).padStart(2, '0') + ' Song ' + n + '.mp3';
    let pathParts;
    if (n % 17 === 0) pathParts = ['Compilations', 'Greatest Hits', name];
    else if (n % 13 === 0) pathParts = ['Years', String(1960 + (n % 50)), name];
    else if (n % 11 === 0) pathParts = ['Rock', 'Artist ' + artistN, 'Greatest Hits', name];
    else if (n % 9 === 0) pathParts = ['Pop', 'Artist ' + artistN, 'Live', 'CD 1', name];
    else pathParts = ['Genre ' + (n % 12), 'Artist ' + artistN, 'Album ' + albumN, name];
    files.push({
      id: 'file' + String(n).padStart(10, '0'),
      name,
      mimeType: 'audio/mpeg',
      size: 1000000 + n,
      modifiedTime: '2020-01-01T00:00:00.000Z',
      path: pathParts,
    });
  }
  return files;
}

test('building a 28,000 track Jukebox catalog keeps event-loop lag under 250ms', async () => {
  const files = realisticDriveFiles(28000);
  const libPath = path.join('/tmp', 'jukebox-lib-28k-' + process.pid + '.json');
  try { fs.unlinkSync(libPath); } catch (e) {}
  const lag = startLagMonitor(20);
  const heapBefore = process.memoryUsage().heapUsed;
  try {
    const built = await Drive.buildLibraryAsync(files);
    assert.ok(built.tracks.length >= 25000, 'async library build should index 25,000+ tracks');
    const lib = new Library({
      deferInit: true,
      driveConfigured: true,
      libraryPath: libPath,
      indexLibrary: async () => ({
        ok: 1,
        albums: built.albums,
        tracks: built.tracks,
        files: files.length,
        note: 'Indexed ' + built.tracks.length + ' track(s) from Google Drive.',
      }),
    });
    await lib.initAsync();
    const scanned = await lib.scan();
    const json = await lib.catalogJson();
    const parsed = JSON.parse(json);
    const songs = lib.browse({ view: 'songs' });
    await new Promise(r => setTimeout(r, 40));
    const maxLag = lag.stop();
    const heapMb = Math.round(process.memoryUsage().heapUsed / 1048576);
    assert.equal(scanned.tracks, built.tracks.length);
    assert.equal(parsed.tracks.length, built.tracks.length);
    assert.equal(songs.length, built.tracks.length);
    assert.ok(maxLag < 250, '28,000-track catalog build should keep event-loop lag under 250ms, got ' + maxLag + 'ms');
    assert.ok(heapMb < 400, '28,000-track catalog heap should stay reasonable, got ' + heapMb + 'MB');
    assert.ok(process.memoryUsage().heapUsed - heapBefore < 350 * 1048576, 'catalog build should not balloon heap');
  } finally {
    lag.stop();
    try { fs.unlinkSync(libPath); } catch (e) {}
    try { fs.unlinkSync(libPath + '.tmp'); } catch (e) {}
  }
});
