// TriCity Jukebox: routes, demo library, queue, party-mode PIN, Range streaming.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http');
const { io } = require('socket.io-client');
const PORT = 4700 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv;
const STATE = path.join('/tmp', 'jukebox-state-' + PORT + '-' + process.pid + '.json');
const LIBRARY = path.join('/tmp', 'jukebox-library-' + PORT + '-' + process.pid + '.json');
const PLAYLISTS = path.join('/tmp', 'jukebox-playlists-' + PORT + '-' + process.pid + '.json');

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
  try { require('node:fs').unlinkSync(LIBRARY); } catch (e) {}
  try { require('node:fs').unlinkSync(PLAYLISTS); } catch (e) {}
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, JUKEBOX_STATE_PATH: STATE, JUKEBOX_LIBRARY_PATH: LIBRARY, JUKEBOX_PLAYLISTS_PATH: PLAYLISTS, JUKEBOX_REFRESH_MS: '3600000', JUKEBOX_SCAN_COOLDOWN_MS: '700', JUKEBOX_SCAN_DELAY_MS: '180', RENDER_GIT_COMMIT: 'abc1234567' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let up = false;
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(B + '/healthz'); if (r.ok) { up = true; break; } } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  if (!up) throw new Error('server did not start');
  for (let i = 0; i < 80; i++) {
    try {
      const st = await (await fetch(B + '/api/jukebox/status')).json();
      if (st.tracks >= 18) return;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('jukebox library did not boot');
});
test.after(() => { srv && srv.kill(); });
const get = (p, o) => fetch(B + p, { redirect: 'manual', ...o });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function jukeStatus() { return (await get('/api/jukebox/status')).json(); }
async function waitIdle() {
  for (let i = 0; i < 80; i++) {
    const st = await jukeStatus();
    if (!st.scanning) return st;
    await sleep(50);
  }
  throw new Error('jukebox scan did not finish');
}
async function waitCooldown() {
  const st = await waitIdle();
  const wait = Math.max(0, (st.scannedAt || 0) + 750 - Date.now());
  if (wait) await sleep(wait);
  return jukeStatus();
}

test('jukebox routes and club hub links', async () => {
  for (const p of ['/jukebox', '/host/jukebox', '/jukebox/remote', '/club', '/host/club', '/casino']) {
    const r = await get(p); assert.equal(r.status, 200, p);
  }
  const page = await (await get('/jukebox')).text();
  assert.ok(page.includes('MusicCenter') && page.includes('Jukebox') && page.includes('id="queueStrip"') && page.includes('id="dock"'));
  assert.ok(page.includes('id="pillGrid"') && page.includes('id="listHead"') && page.includes('id="themeName"') && page.includes('id="pagePane"'));
  assert.ok(page.includes('id="loadCard"') && page.includes('id="detailAddAll"') && page.includes('Add all') && page.includes('id="cube"'));
  assert.ok(page.includes('id="detailView"') && page.includes('id="searchView"') && page.includes('id="genreBar"') && page.includes('id="detailBack"'));
  assert.ok(page.includes('id="playlistView"') && page.includes('id="plTracks"') && page.includes('id="playlistSheet"'));
  assert.ok(page.includes('<span>Albums</span>') && page.includes('<span>Artists</span>') && page.includes('<span>Home</span>'));
  assert.ok(page.includes('/jukebox/jukebox.js?v=abc1234567') && page.includes('/jukebox/jukebox.css?v=abc1234567'));
  assert.ok(page.includes('/jukebox/player.js?v=abc1234567'));
  assert.ok(page.includes('preload="none"'));
  assert.equal(page.includes('preload="auto"'), false);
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

test('library scan coalesces concurrent callers onto one Drive walk', async () => {
  const { Library } = require('../jukebox/library');
  let calls = 0;
  const lib = new Library({
    scanDelayMs: 80,
    indexLibrary: async () => {
      calls += 1;
      return { albums: [{ id: 'alb-mock', title: 'Mock', artist: 'Mock', tracks: ['trk-mock'], trackCount: 1, cover: '' }], tracks: [{ id: 'trk-mock', title: 'Mock Song', artist: 'Mock', album: 'Mock', albumId: 'alb-mock', cover: '', url: '/x' }], note: 'mock', files: 1 };
    },
  });
  const first = lib.scan();
  const second = lib.scan();
  assert.equal(lib.scanning, true);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.equal(lib.scanCount, 1);
  assert.equal(a.tracks, 1);
  assert.equal(b.tracks, 1);
});

test('opening the jukebox starts a PIN-free background scan and coalesces overlaps', async () => {
  await waitCooldown();
  const before = await jukeStatus();
  const page = await (await get('/jukebox')).text();
  assert.ok(page.includes('id="scanBadge"') && page.includes('Checking Drive for new music'));
  const refresh = await (await get('/api/jukebox/refresh', { method: 'POST' })).json();
  assert.equal(refresh.ok, 1);
  assert.equal(refresh.started, 1);
  const overlap = await Promise.all([
    get('/api/jukebox/refresh', { method: 'POST' }).then(r => r.json()),
    get('/api/jukebox/refresh', { method: 'POST' }).then(r => r.json()),
  ]);
  assert.ok(overlap.every(r => r.ok === 1 && (r.coalesced === 1 || r.scanning)));
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
  const sockRefresh = await new Promise(resolve => player.emit('refresh', { reason: 'open' }, resolve));
  assert.equal(sockRefresh.ok, 1);
  assert.ok(sockRefresh.coalesced === 1 || sockRefresh.scanning || sockRefresh.skipped === 1);
  player.close();
  const after = await waitIdle();
  assert.equal(after.scanCount, before.scanCount + 1);
});

test('automatic open scans honor cooldown while Settings rescan forces a fresh scan', async () => {
  await waitIdle();
  const cooled = await (await get('/api/jukebox/refresh', { method: 'POST' })).json();
  assert.equal(cooled.ok, 1);
  assert.equal(cooled.skipped, 1);
  const denied = await get('/api/jukebox/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 401);
  const before = await jukeStatus();
  const forced = await (await get('/api/jukebox/rescan', { method: 'POST', headers: { 'x-host-pin': PIN, 'Content-Type': 'application/json' }, body: '{}' })).json();
  assert.equal(forced.ok, 1);
  const after = await waitIdle();
  assert.equal(after.scanCount, before.scanCount + 1);
});

test('background library refresh does not reset now playing or the queue', async () => {
  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  const remote = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await Promise.all([
      new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); }),
      new Promise((resolve, reject) => { remote.on('connect', resolve); remote.on('connect_error', reject); }),
    ]);
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await new Promise(resolve => remote.emit('hello', { role: 'remote', name: 'Phone' }, resolve));
    const queuedNow = await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
    assert.equal(queuedNow.ok, 1);
    const queuedNext = await new Promise(resolve => player.emit('queue', { id: lib.tracks[1].id }, resolve));
    assert.equal(queuedNext.ok, 1);
    const before = await jukeStatus();
    assert.equal(before.state.now.id, lib.tracks[0].id);
    assert.equal(before.state.playing, true);
    assert.ok(before.state.queue.some(q => q.id === lib.tracks[1].id));
    const libraryPush = new Promise(resolve => remote.once('library', resolve));
    const scanDone = new Promise(resolve => remote.on('scan', info => { if (info && !info.scanning) resolve(info); }));
    const forced = await (await get('/api/jukebox/rescan', { method: 'POST', headers: { 'x-host-pin': PIN, 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert.equal(forced.ok, 1);
    await Promise.race([libraryPush, sleep(8000).then(() => { throw new Error('library broadcast missing'); })]);
    await Promise.race([scanDone, sleep(8000).then(() => { throw new Error('scan complete missing'); })]);
    const after = await jukeStatus();
    assert.equal(after.state.now.qid, before.state.now.qid);
    assert.equal(after.state.now.id, before.state.now.id);
    assert.equal(after.state.playing, true);
    assert.deepEqual(after.state.queue.map(q => q.qid), before.state.queue.map(q => q.qid));
  } finally {
    player.close();
    remote.close();
  }
});

test('drive artist names strip trailing dashes and whitespace', () => {
  const { cleanLabel, parseArtistTitle, buildLibrary } = require('../jukebox/drive');
  assert.equal(cleanLabel('Aerosmith -'), 'Aerosmith');
  assert.equal(cleanLabel('Aerosmith –  '), 'Aerosmith');
  assert.equal(cleanLabel('Aerosmith—'), 'Aerosmith');
  assert.equal(cleanLabel('Jay-Z'), 'Jay-Z');
  assert.deepEqual(parseArtistTitle('Aerosmith - Dream On.mp3'), { artist: 'Aerosmith', title: 'Dream On' });
  const lib = buildLibrary([
    { id: 'aaaaaaaaaa1', name: '01 Dream On.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Aerosmith -', 'Greatest Hits', '01 Dream On.mp3'] },
    { id: 'aaaaaaaaaa2', name: '01 Walk This Way.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Aerosmith', 'Toys in the Attic', '01 Walk This Way.mp3'] },
  ]);
  const artists = [...new Set(lib.albums.map(a => a.artist))];
  assert.deepEqual(artists, ['Aerosmith']);
  assert.equal(lib.tracks.every(t => t.artist === 'Aerosmith'), true);
});

test('numbered compilation filenames drop track prefixes from artist names', () => {
  const { cleanArtist, parseArtistTitle, parseTrackNumber, stripTrackPrefix, buildLibrary } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');

  const compilations = [
    ['0001. Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
    ['0027. Aerosmith - Dream On.mp3', 27, 'Aerosmith', 'Dream On'],
    ['01 - Metallica - Enter Sandman.mp3', 1, 'Metallica', 'Enter Sandman'],
    ['[05] Eagles - Hotel California.mp3', 5, 'Eagles', 'Hotel California'],
    ['0102 Nirvana - Smells Like Teen Spirit.mp3', 102, 'Nirvana', 'Smells Like Teen Spirit'],
    ['(01) Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
    ['01_Artist - Title.mp3', 1, 'Artist', 'Title'],
    ['1-01. Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
    ['001 Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
    ['1. Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
    ['01) Queen - Bohemian Rhapsody.mp3', 1, 'Queen', 'Bohemian Rhapsody'],
  ];
  for (const [filename, track, artist, title] of compilations) {
    assert.equal(parseTrackNumber(filename), track, filename);
    assert.deepEqual(parseArtistTitle(filename), { artist, title }, filename);
    assert.equal(stripTrackPrefix(filename).startsWith(artist), true, filename);
  }

  assert.equal(cleanArtist('0001. Queen'), 'Queen');
  assert.equal(cleanArtist('0002. Metallica'), 'Metallica');
  assert.equal(cleanArtist('0027. Aerosmith'), 'Aerosmith');
  assert.equal(cleanArtist('Aerosmith -'), 'Aerosmith');

  const numericArtists = [
    ['3 Doors Down - Kryptonite.mp3', '3 Doors Down', 'Kryptonite'],
    ['50 Cent - In Da Club.mp3', '50 Cent', 'In Da Club'],
    ['38 Special - Hold On Loosely.mp3', '38 Special', 'Hold On Loosely'],
    ['10cc - Im Not In Love.mp3', '10cc', 'Im Not In Love'],
    ['311 - Down.mp3', '311', 'Down'],
    ['98 Degrees - Because Of You.mp3', '98 Degrees', 'Because Of You'],
    ['4 Non Blondes - Whats Up.mp3', '4 Non Blondes', 'Whats Up'],
    ['2Pac - California Love.mp3', '2Pac', 'California Love'],
    ['2 Chainz - No Lie.mp3', '2 Chainz', 'No Lie'],
    ['10,000 Maniacs - These Are Days.mp3', '10,000 Maniacs', 'These Are Days'],
    ['21 Savage - Bank Account.mp3', '21 Savage', 'Bank Account'],
    ['The 1975 - Chocolate.mp3', 'The 1975', 'Chocolate'],
  ];
  for (const [filename, artist, title] of numericArtists) {
    assert.equal(parseTrackNumber(filename), 0, filename);
    assert.deepEqual(parseArtistTitle(filename), { artist, title }, filename);
    assert.equal(cleanArtist(artist), artist, artist);
  }
  assert.equal(cleanArtist('1975'), '1975');
  assert.equal(cleanArtist('The 1975'), 'The 1975');
  assert.equal(cleanArtist('Twenty One Pilots'), 'Twenty One Pilots');

  const files = compilations.slice(0, 5).map((row, i) => ({
    id: 'bbbbbbbbbb' + i,
    name: row[0],
    mimeType: 'audio/mpeg',
    path: ['Compilations', 'M1 Radio All Time Top 1000 Oldies', row[0]],
  }));
  const built = buildLibrary(files);
  const byTitle = Object.fromEntries(built.tracks.map(t => [t.title, t]));
  assert.equal(byTitle['Bohemian Rhapsody'].artist, 'Queen');
  assert.equal(byTitle['Bohemian Rhapsody'].track, 1);
  assert.equal(byTitle['Dream On'].artist, 'Aerosmith');
  assert.equal(byTitle['Dream On'].track, 27);
  assert.equal(byTitle['Enter Sandman'].artist, 'Metallica');
  assert.equal(byTitle['Hotel California'].artist, 'Eagles');
  assert.equal(byTitle['Smells Like Teen Spirit'].artist, 'Nirvana');
  assert.equal(byTitle['Smells Like Teen Spirit'].track, 102);
  assert.equal(built.tracks.some(t => /^\d/.test(t.artist) && /Queen|Metallica|Aerosmith|Eagles|Nirvana/.test(t.artist)), false);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist).sort();
  assert.deepEqual(artists, ['Aerosmith', 'Eagles', 'Metallica', 'Nirvana', 'Queen']);
  assert.equal(lib.browse({ view: 'artists', letter: 'Q' }).some(item => item.artist === 'Queen'), true);
});

test('playlist files are never indexed as audio tracks', () => {
  const { isAudioFile, isPlaylistFile, buildLibrary } = require('../jukebox/drive');
  assert.equal(isPlaylistFile({ name: 'Road Songs.m3u', mimeType: 'audio/x-mpegurl' }), true);
  assert.equal(isPlaylistFile({ name: 'live.m3u8', mimeType: 'application/vnd.apple.mpegurl' }), true);
  assert.equal(isPlaylistFile({ name: 'hits.pls', mimeType: 'audio/x-scpls' }), true);
  assert.equal(isAudioFile({ name: 'Road Songs.m3u', mimeType: 'audio/x-mpegurl' }), false);
  assert.equal(isAudioFile({ name: 'live.m3u8', mimeType: 'audio/mpegurl' }), false);
  assert.equal(isAudioFile({ name: 'hits.pls', mimeType: 'audio/x-scpls' }), false);
  assert.equal(isAudioFile({ name: 'song.mp3', mimeType: 'audio/mpeg' }), true);
  assert.equal(isAudioFile({ name: 'song.opus', mimeType: 'audio/ogg' }), true);
  const lib = buildLibrary([
    { id: 'cccccccccc1', name: '01 Real Song.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Queen', 'Hits', '01 Real Song.mp3'] },
    { id: 'cccccccccc2', name: 'Hits.m3u', mimeType: 'audio/x-mpegurl', path: ['Rock', 'Queen', 'Hits', 'Hits.m3u'] },
    { id: 'cccccccccc3', name: 'Hits.m3u8', mimeType: 'application/vnd.apple.mpegurl', path: ['Rock', 'Queen', 'Hits', 'Hits.m3u8'] },
    { id: 'cccccccccc4', name: 'Hits.pls', mimeType: 'audio/x-scpls', path: ['Rock', 'Queen', 'Hits', 'Hits.pls'] },
  ]);
  assert.equal(lib.tracks.length, 1);
  assert.equal(lib.tracks[0].title, 'Real Song');
  assert.equal(lib.tracks.some(t => /\.(m3u8?|pls)$/i.test(t.title) || /Hits\.m3u/i.test(t.title)), false);
});

test('bare-number compilation filenames never become the artist', () => {
  const { parseArtistTitle, parseTrackNumber, cleanArtist, buildLibrary } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');
  assert.equal(parseTrackNumber('10 - Forever Young.mp3'), 10);
  assert.deepEqual(parseArtistTitle('10 - Forever Young.mp3'), { artist: '', title: 'Forever Young' });
  assert.deepEqual(parseArtistTitle('11 - Some Song.mp3'), { artist: '', title: 'Some Song' });
  assert.deepEqual(parseArtistTitle('10 - Queen - Bohemian Rhapsody.mp3'), { artist: 'Queen', title: 'Bohemian Rhapsody' });
  assert.deepEqual(parseArtistTitle('21 - Madonna - Like a Prayer.mp3'), { artist: 'Madonna', title: 'Like a Prayer' });
  assert.equal(cleanArtist('10'), '');
  assert.equal(cleanArtist('31'), '');
  assert.equal(cleanArtist('311'), '311');
  assert.equal(cleanArtist('1975'), '1975');
  assert.deepEqual(parseArtistTitle('311 - Down.mp3'), { artist: '311', title: 'Down' });

  const built = buildLibrary([
    { id: 'dddddddddd1', name: '10 - Forever Young.mp3', mimeType: 'audio/mpeg', path: ['Top 100 Hits Forever Hits', '10 - Forever Young.mp3'] },
    { id: 'dddddddddd2', name: '11 - Born to Be Wild.mp3', mimeType: 'audio/mpeg', path: ['Harley Davidson Road Songs', '11 - Born to Be Wild.mp3'] },
    { id: 'dddddddddd3', name: '12 - Queen - Bohemian Rhapsody.mp3', mimeType: 'audio/mpeg', path: ['Rolling Stone 500', '12 - Queen - Bohemian Rhapsody.mp3'] },
    { id: 'dddddddddd4', name: '13 - Title Track.mp3', mimeType: 'audio/mpeg', path: ['The Descendants', '13 - Title Track.mp3'] },
  ]);
  assert.equal(built.tracks.every(t => !/^\d{1,2}$/.test(t.artist)), true);
  const byTitle = Object.fromEntries(built.tracks.map(t => [t.title, t]));
  assert.equal(byTitle['Forever Young'].artist, 'Top 100 Hits Forever Hits');
  assert.equal(byTitle['Born to Be Wild'].artist, 'Harley Davidson Road Songs');
  assert.equal(byTitle['Bohemian Rhapsody'].artist, 'Queen');
  assert.equal(byTitle['Title Track'].artist, 'The Descendants');
  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist);
  assert.equal(artists.some(name => /^\d{1,2}$/.test(name)), false);
});

test('artists that differ only by capitalization merge to one canonical name', () => {
  const { buildLibrary, canonicalizeArtists } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');
  const built = buildLibrary([
    { id: 'eeeeeeeeee1', name: '01 Like a Prayer.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'MADONNA', 'Like a Prayer', '01 Like a Prayer.mp3'] },
    { id: 'eeeeeeeeee2', name: 'Madonna - Vogue.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Madonna', 'Vogue', 'Madonna - Vogue.mp3'] },
    { id: 'eeeeeeeeee3', name: '01 It Must Have Been Love.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'ROXETTE', 'Joyride', '01 It Must Have Been Love.mp3'] },
    { id: 'eeeeeeeeee4', name: 'Roxette - Listen To Your Heart.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Roxette', 'Look Sharp', 'Roxette - Listen To Your Heart.mp3'] },
    { id: 'eeeeeeeeee5', name: '01 Dream On.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'aerosmith', 'Hits', '01 Dream On.mp3'] },
    { id: 'eeeeeeeeee6', name: 'Aerosmith - Walk This Way.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Aerosmith', 'Toys', 'Aerosmith - Walk This Way.mp3'] },
  ]);
  const artists = [...new Set(built.tracks.map(t => t.artist))].sort();
  assert.deepEqual(artists, ['Aerosmith', 'Madonna', 'Roxette']);
  assert.equal(built.albums.every(a => ['Aerosmith', 'Madonna', 'Roxette'].includes(a.artist)), true);
  const mixed = [{ artist: 'MADONNA' }, { artist: 'Madonna' }];
  canonicalizeArtists([], mixed);
  assert.deepEqual(mixed.map(t => t.artist), ['Madonna', 'Madonna']);
  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const browse = lib.browse({ view: 'artists' }).map(item => item.artist).sort();
  assert.deepEqual(browse, ['Aerosmith', 'Madonna', 'Roxette']);
});

test('song titles drop leading dashes and track separators without harming real titles', () => {
  const { cleanTitle, parseArtistTitle, cleanLabel, buildLibrary } = require('../jukebox/drive');
  const { Library, letterOf } = require('../jukebox/library');

  const dashed = [
    "-Ain't No Fun",
    '-Are You Ready',
    "-Baby Please Don't Go",
    '-Back In Black',
    '-Back In Business',
    '-Bad Boy Boogie',
  ];
  for (const title of dashed) {
    assert.equal(cleanTitle(title), title.replace(/^-+/, ''), title);
    assert.equal(parseArtistTitle(title + '.mp3').title, title.replace(/^-+/, ''), title);
  }
  assert.equal(cleanTitle('–Whole Lotta Rosie'), 'Whole Lotta Rosie');
  assert.equal(cleanTitle('—Highway To Hell'), 'Highway To Hell');
  assert.equal(cleanTitle('_Dirty Deeds'), 'Dirty Deeds');
  assert.equal(cleanTitle('.Steve Miller Band'), 'Steve Miller Band');
  assert.equal(cleanLabel('-Back In Black'), 'Back In Black');
  assert.deepEqual(parseArtistTitle("AC/DC - -Back In Black.mp3"), { artist: 'AC/DC', title: 'Back In Black' });
  assert.deepEqual(parseArtistTitle("01 - AC/DC - -Ain't No Fun.mp3"), { artist: 'AC/DC', title: "Ain't No Fun" });
  assert.deepEqual(parseArtistTitle("Artist - -Title.mp3"), { artist: 'Artist', title: 'Title' });
  assert.equal(parseArtistTitle('01 -Ain\'t No Fun.mp3').title, "Ain't No Fun");
  assert.equal(parseArtistTitle('1-02 The Great Pretender.mp3').title, 'The Great Pretender');
  assert.equal(parseArtistTitle('CD1 - 03 Song.mp3').title, 'Song');
  assert.equal(cleanTitle("'74-'75"), "'74-'75");
  assert.equal(cleanTitle("(I Can't Get No) Satisfaction"), "(I Can't Get No) Satisfaction");
  assert.equal(cleanTitle('...Baby One More Time'), '...Baby One More Time');
  assert.equal(cleanTitle('...And In Every Home'), '...And In Every Home');
  assert.equal(cleanTitle('.. (A Merman I Should Turn To Be)'), '.. (A Merman I Should Turn To Be)');

  const built = buildLibrary([
    { id: 'dashsong001', name: "-Ain't No Fun.mp3", mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'Dirty Deeds', "-Ain't No Fun.mp3"] },
    { id: 'dashsong002', name: '-Are You Ready.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'Flick Of The Switch', '-Are You Ready.mp3'] },
    { id: 'dashsong003', name: "-Baby Please Don't Go.mp3", mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'High Voltage', "-Baby Please Don't Go.mp3"] },
    { id: 'dashsong004', name: 'AC/DC - -Back In Black.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'Back In Black', 'AC/DC - -Back In Black.mp3'] },
    { id: 'dashsong005', name: '-Back In Business.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'Flick Of The Switch', '-Back In Business.mp3'] },
    { id: 'dashsong006', name: '-Bad Boy Boogie.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'AC/DC', 'Live', '-Bad Boy Boogie.mp3'] },
    { id: 'dashsong007', name: '...Baby One More Time.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Britney Spears', 'Baby', '...Baby One More Time.mp3'] },
  ]);
  const titles = built.tracks.map(t => t.title).sort();
  assert.deepEqual(titles, [
    '...Baby One More Time',
    "Ain't No Fun",
    'Are You Ready',
    "Baby Please Don't Go",
    'Back In Black',
    'Back In Business',
    'Bad Boy Boogie',
  ]);
  assert.equal(built.tracks.some(t => /^[-–—]/.test(t.title)), false);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const songs = lib.browse({ view: 'songs' }).map(item => item.title);
  assert.equal(songs[0].startsWith('-'), false);
  assert.equal(lib.browse({ view: 'songs', letter: 'A' }).some(item => item.title === "Ain't No Fun"), true);
  assert.equal(letterOf("Ain't No Fun"), 'A');
});

test('artist names drop chart and track prefixes while keeping real numeric bands', () => {
  const { cleanArtist, parseArtistTitle, buildLibrary, isKnownNumericArtist } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');

  const hyphenated = [
    ['203-andy williams', 'andy williams'],
    ['204-adam faith', 'adam faith'],
    ['205-Night Ranger', 'Night Ranger'],
    ['205-bobby helms', 'bobby helms'],
    ['206-the cadillacs', 'the cadillacs'],
    ['207-alma cogan', 'alma cogan'],
    ['208-nat king cole and his trio', 'nat king cole and his trio'],
    ['209-dean martin', 'dean martin'],
    ['211-andy williams', 'andy williams'],
    ['212-bing crosby', 'bing crosby'],
    ['213-peggy lee', 'peggy lee'],
    ['214-Sheriff', 'Sheriff'],
    ['214-kay starr', 'kay starr'],
    ['215-dean martin', 'dean martin'],
    ['216-alma cogan', 'alma cogan'],
    ['217-les baxter', 'les baxter'],
  ];
  for (const [raw, cleaned] of hyphenated) {
    assert.equal(cleanArtist(raw), cleaned, raw);
    assert.equal(parseArtistTitle(raw + ' - Song.mp3').artist, cleaned, raw);
  }
  assert.equal(cleanArtist('01. Queen'), 'Queen');
  assert.equal(cleanArtist('(01) Queen'), 'Queen');
  assert.equal(cleanArtist('[01] Queen'), 'Queen');
  assert.equal(cleanArtist('2-03 Poison'), 'Poison');
  assert.equal(cleanArtist('4-Track'), '4-Track');
  assert.equal(cleanArtist('Blink-182'), 'Blink-182');

  const preserved = [
    '10 CC', '10cc', '4 Non Blondes', '4 Strings', '4PM', '5 Seconds Of Summer', '5th Dimension',
    '7 Skies', '8 Wonders', '8th Day', '3 Doors Down', '38 Special', '50 Cent', '98 Degrees',
    '10,000 Maniacs', '10 Years', '2 Unlimited', '2 Live Crew', '69 Boyz', '21 Pilots',
    '30 Seconds To Mars', '1910 Fruitgum Company', '100 Proof Aged In Soul', '12 Flake', '20 Fingers',
  ];
  for (const artist of preserved) {
    assert.equal(cleanArtist(artist), artist, artist);
    assert.equal(isKnownNumericArtist(artist), true, artist);
    assert.deepEqual(parseArtistTitle(artist + ' - Song.mp3'), { artist, title: 'Song' }, artist);
  }

  const files = [
    { id: 'chartart001', name: 'Poison - Unskinny Bop.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Poison', 'Open Up', 'Poison - Unskinny Bop.mp3'] },
    { id: 'chartart002', name: 'Deep Purple - Hush.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Deep Purple', 'Hits', 'Deep Purple - Hush.mp3'] },
    { id: 'chartart003', name: 'Kelly Clarkson - Since U Been Gone.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Kelly Clarkson', 'Breakaway', 'Kelly Clarkson - Since U Been Gone.mp3'] },
    { id: 'chartart004', name: 'Luther Vandross - Never Too Much.mp3', mimeType: 'audio/mpeg', path: ['Soul', 'Luther Vandross', 'Never Too Much', 'Luther Vandross - Never Too Much.mp3'] },
    { id: 'chartart005', name: 'Chris Brown - Forever.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Chris Brown', 'Exclusive', 'Chris Brown - Forever.mp3'] },
    { id: 'chartart006', name: '10 Poison - Every Rose Has Its Thorn.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Best of Poison', '10 Poison - Every Rose Has Its Thorn.mp3'] },
    { id: 'chartart007', name: '10 Deep Purple - Smoke On The Water.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Greatest Hits', '10 Deep Purple - Smoke On The Water.mp3'] },
    { id: 'chartart008', name: '10 Kelly Clarkson - Because Of You.mp3', mimeType: 'audio/mpeg', path: ['Pop', 'Kelly Clarkson', 'All I Ever Wanted', '10 Kelly Clarkson - Because Of You.mp3'] },
    { id: 'chartart009', name: '10 Luther Vandross - Here And Now.mp3', mimeType: 'audio/mpeg', path: ['Soul', 'Luther Vandross', 'Love Songs', '10 Luther Vandross - Here And Now.mp3'] },
    { id: 'chartart010', name: '100 Chris Brown - Forever Chart.mp3', mimeType: 'audio/mpeg', path: ['Billboard Top 100 Hits Of 1956-2012', '2009', '100 Chris Brown - Forever Chart.mp3'] },
    { id: 'chartart011', name: '205 Night Ranger - Sister Christian.mp3', mimeType: 'audio/mpeg', path: ['Compilations', "80's Soft Rock", '205 Night Ranger - Sister Christian.mp3'] },
    { id: 'chartart012', name: '214 Sheriff - When I\'m With You.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Monster Ballads Platinum', '214 Sheriff - When I\'m With You.mp3'] },
    { id: 'chartart013', name: '01 Queen - Radio Ga Ga.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Now Thats What I Call Music', '01 Queen - Radio Ga Ga.mp3'] },
    { id: 'chartart014', name: '02 Metallica - One.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Top 40', '02 Metallica - One.mp3'] },
    { id: 'chartart015', name: '12 Madonna - Vogue.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Hits', '12 Madonna - Vogue.mp3'] },
    { id: 'chartart016', name: '203-andy williams - Moon River.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Christmas', '203-andy williams - Moon River.mp3'] },
    { id: 'chartart017', name: 'Andy Williams - Love Story.mp3', mimeType: 'audio/mpeg', path: ['Easy', 'Andy Williams', 'Hits', 'Andy Williams - Love Story.mp3'] },
    { id: 'chartart018', name: '207-alma cogan - Dreamboat.mp3', mimeType: 'audio/mpeg', path: ['Oldies', '207-alma cogan', 'Hits', '207-alma cogan - Dreamboat.mp3'] },
    { id: 'chartart019', name: '217-les baxter - Unchained Melody.mp3', mimeType: 'audio/mpeg', path: ['Oldies', '217-les baxter', 'Hits', '217-les baxter - Unchained Melody.mp3'] },
    { id: 'chartart020', name: '209-dean martin - Volare.mp3', mimeType: 'audio/mpeg', path: ['Oldies', '209-dean martin', 'Hits', '209-dean martin - Volare.mp3'] },
    { id: 'chartart021', name: '10 CC - Donna.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Oldies', '10 CC - Donna.mp3'] },
    { id: 'chartart022', name: '10cc - Im Not In Love.mp3', mimeType: 'audio/mpeg', path: ['Rock', '10cc', 'Hits', '10cc - Im Not In Love.mp3'] },
    { id: 'chartart023', name: '4 Non Blondes - Whats Up.mp3', mimeType: 'audio/mpeg', path: ['Rock', '4 Non Blondes', 'Bigger Better Faster', '4 Non Blondes - Whats Up.mp3'] },
    { id: 'chartart024', name: '5 Seconds Of Summer - She Looks So Perfect.mp3', mimeType: 'audio/mpeg', path: ['Pop', '5 Seconds Of Summer', '5SOS', '5 Seconds Of Summer - She Looks So Perfect.mp3'] },
    { id: 'chartart025', name: '50 Cent - In Da Club.mp3', mimeType: 'audio/mpeg', path: ['Rap', '50 Cent', 'Get Rich', '50 Cent - In Da Club.mp3'] },
    { id: 'chartart026', name: '38 Special - Hold On Loosely.mp3', mimeType: 'audio/mpeg', path: ['Rock', '38 Special', 'Wild Eyed', '38 Special - Hold On Loosely.mp3'] },
    { id: 'chartart027', name: '98 Degrees - Because Of You.mp3', mimeType: 'audio/mpeg', path: ['Pop', '98 Degrees', '98 Degrees', '98 Degrees - Because Of You.mp3'] },
    { id: 'chartart028', name: '10 Years - Wasteland.mp3', mimeType: 'audio/mpeg', path: ['Rock', '10 Years', 'Division', '10 Years - Wasteland.mp3'] },
    { id: 'chartart029', name: '7 Skies - Music.mp3', mimeType: 'audio/mpeg', path: ['Trance', '7 Skies', 'Music', '7 Skies - Music.mp3'] },
    { id: 'chartart030', name: '8 Wonders - Will You Remember.mp3', mimeType: 'audio/mpeg', path: ['Pop', '8 Wonders', 'Hits', '8 Wonders - Will You Remember.mp3'] },
    { id: 'chartart031', name: '4 Strings - Take Me Away.mp3', mimeType: 'audio/mpeg', path: ['Trance', '4 Strings', 'Hits', '4 Strings - Take Me Away.mp3'] },
    { id: 'chartart032', name: '4PM - Sukiyaki.mp3', mimeType: 'audio/mpeg', path: ['Pop', '4PM', 'Hits', '4PM - Sukiyaki.mp3'] },
    { id: 'chartart033', name: '5th Dimension - Aquarius.mp3', mimeType: 'audio/mpeg', path: ['Pop', '5th Dimension', 'Hits', '5th Dimension - Aquarius.mp3'] },
    { id: 'chartart034', name: '10,000 Maniacs - These Are Days.mp3', mimeType: 'audio/mpeg', path: ['Rock', '10,000 Maniacs', 'Our Time', '10,000 Maniacs - These Are Days.mp3'] },
    { id: 'chartart035', name: '3 Doors Down - Kryptonite.mp3', mimeType: 'audio/mpeg', path: ['Rock', '3 Doors Down', 'Better Life', '3 Doors Down - Kryptonite.mp3'] },
    { id: 'chartart036', name: '8th Day - She Is A Lady.mp3', mimeType: 'audio/mpeg', path: ['Soul', '8th Day', 'Hits', '8th Day - She Is A Lady.mp3'] },
  ];
  const built = buildLibrary(files);
  const byTitle = Object.fromEntries(built.tracks.map(t => [t.title, t]));
  assert.equal(byTitle['Every Rose Has Its Thorn'].artist, 'Poison');
  assert.equal(byTitle['Smoke On The Water'].artist, 'Deep Purple');
  assert.equal(byTitle['Because Of You'].artist === 'Kelly Clarkson' || byTitle['Because Of You'].artist === '98 Degrees', true);
  assert.equal(built.tracks.find(t => t.title === 'Because Of You' && t.album.includes('All I Ever Wanted')).artist, 'Kelly Clarkson');
  assert.equal(byTitle['Here And Now'].artist, 'Luther Vandross');
  assert.equal(byTitle['Forever Chart'].artist, 'Chris Brown');
  assert.equal(byTitle['Sister Christian'].artist, 'Night Ranger');
  assert.equal(byTitle["When I'm With You"].artist, 'Sheriff');
  assert.equal(byTitle['Radio Ga Ga'].artist, 'Queen');
  assert.equal(byTitle['One'].artist, 'Metallica');
  assert.equal(byTitle['Vogue'].artist, 'Madonna');
  assert.equal(byTitle['Moon River'].artist, 'Andy Williams');
  assert.equal(byTitle['Love Story'].artist, 'Andy Williams');
  assert.equal(byTitle['Dreamboat'].artist, 'Alma Cogan');
  assert.equal(byTitle['Unchained Melody'].artist, 'Les Baxter');
  assert.equal(byTitle['Volare'].artist, 'Dean Martin');
  assert.equal(byTitle['Donna'].artist, '10 CC');
  assert.equal(byTitle['Im Not In Love'].artist, '10cc');
  assert.equal(byTitle['Whats Up'].artist, '4 Non Blondes');
  assert.equal(byTitle['She Looks So Perfect'].artist, '5 Seconds Of Summer');
  assert.equal(byTitle['In Da Club'].artist, '50 Cent');
  assert.equal(byTitle['Hold On Loosely'].artist, '38 Special');
  assert.equal(built.tracks.find(t => t.title === 'Because Of You' && t.artist === '98 Degrees').artist, '98 Degrees');
  assert.equal(byTitle['Wasteland'].artist, '10 Years');
  assert.equal(byTitle['Music'].artist, '7 Skies');
  assert.equal(byTitle['Will You Remember'].artist, '8 Wonders');
  assert.equal(byTitle['Take Me Away'].artist, '4 Strings');
  assert.equal(byTitle['Sukiyaki'].artist, '4PM');
  assert.equal(byTitle['Aquarius'].artist, '5th Dimension');
  assert.equal(byTitle['These Are Days'].artist, '10,000 Maniacs');
  assert.equal(byTitle['Kryptonite'].artist, '3 Doors Down');
  assert.equal(byTitle['She Is A Lady'].artist, '8th Day');
  assert.equal(built.tracks.some(t => /^(?:10 Poison|10 Deep Purple|10 Kelly Clarkson|10 Luther Vandross|100 Chris Brown|205 Night Ranger|214 Sheriff|203-andy williams)$/.test(t.artist)), false);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist);
  assert.equal(artists.includes('Poison'), true);
  assert.equal(artists.includes('10 Poison'), false);
  assert.equal(artists.includes('Andy Williams'), true);
  assert.equal(artists.includes('Alma Cogan'), true);
  assert.equal(artists.includes('Les Baxter'), true);
  assert.equal(artists.includes('10 CC'), true);
  assert.equal(artists.includes('10cc'), true);
  assert.equal(artists.includes('4 Non Blondes'), true);
  assert.equal(artists.includes('5 Seconds Of Summer'), true);
  assert.equal(lib.browse({ view: 'artists', letter: 'A' }).some(item => item.artist === 'Andy Williams'), true);
  assert.equal(lib.browse({ view: 'artists', letter: 'P' }).some(item => item.artist === 'Poison'), true);
});

test('A-Z browse filter keeps only names starting with the chosen letter', () => {
  const { Library, letterOf } = require('../jukebox/library');
  const lib = new Library();
  lib.rebuild();
  assert.equal(letterOf('Madonna'), 'M');
  assert.equal(letterOf('10cc'), '#');
  assert.equal(letterOf('The Amber Lights'), 'T');
  const allArtists = lib.browse({ view: 'artists' });
  const cArtists = lib.browse({ view: 'artists', letter: 'C' });
  assert.ok(cArtists.length >= 1);
  assert.equal(cArtists.every(item => letterOf(item.artist) === 'C'), true);
  assert.ok(cArtists.length < allArtists.length);
  const hash = lib.browse({ view: 'artists', letter: '#' });
  assert.equal(hash.every(item => letterOf(item.artist) === '#'), true);
  const albumsS = lib.browse({ view: 'albums', letter: 'S' });
  assert.equal(albumsS.every(item => letterOf(item.title) === 'S'), true);
  const songsA = lib.browse({ view: 'songs', letter: 'A' });
  assert.ok(songsA.length >= 1);
  assert.equal(songsA.every(item => letterOf(item.title) === 'A'), true);
  const cleared = lib.browse({ view: 'artists', letter: 'ALL' });
  assert.equal(cleared.length, allArtists.length);
  const lightning = lib.browse({ view: 'artists', letter: '⚡' });
  assert.equal(lightning.length, allArtists.length);
  const tilde = lib.browse({ view: 'artists', letter: '~' });
  assert.equal(tilde.length, allArtists.length);
  const none = lib.browse({ view: 'artists', letter: 'X' });
  assert.equal(none.length, 0);
});

test('queue play-now and queue delete sync without a host PIN', async () => {
  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  const remote = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await Promise.all([
      new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); }),
      new Promise((resolve, reject) => { remote.on('connect', resolve); remote.on('connect_error', reject); }),
    ]);
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await new Promise(resolve => remote.emit('hello', { role: 'remote', name: 'Phone' }, resolve));
    await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
    const second = await new Promise(resolve => player.emit('queue', { id: lib.tracks[1].id }, resolve));
    const third = await new Promise(resolve => player.emit('queue', { id: lib.tracks[2].id }, resolve));
    assert.equal(second.ok, 1);
    assert.equal(third.ok, 1);
    const before = await jukeStatus();
    assert.equal(before.state.now.id, lib.tracks[0].id);
    assert.equal(before.state.queue.length >= 2, true);
    const jump = before.state.queue[1];
    const remoteState = new Promise(resolve => remote.once('state', resolve));
    const played = await new Promise(resolve => remote.emit('playQueue', { qid: jump.qid }, resolve));
    assert.equal(played.ok, 1);
    const afterPlay = await Promise.race([remoteState, sleep(4000).then(() => { throw new Error('playQueue state missing'); })]);
    assert.equal(afterPlay.now.id, jump.id);
    assert.equal(afterPlay.playing, true);
    assert.equal(afterPlay.queue.some(q => q.qid === jump.qid), false);
    const httpPlayTarget = afterPlay.queue[0];
    if (httpPlayTarget) {
      const httpPlay = await (await get('/api/jukebox/queue/play-now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qid: httpPlayTarget.qid }) })).json();
      assert.equal(httpPlay.ok, 1);
      assert.equal(httpPlay.state.now.qid, httpPlayTarget.qid);
    }
    const queuedAgain = await new Promise(resolve => player.emit('queue', { id: lib.tracks[3].id }, resolve));
    assert.equal(queuedAgain.ok, 1);
    const mid = await jukeStatus();
    const victim = mid.state.queue[mid.state.queue.length - 1];
    const removed = await new Promise(resolve => remote.emit('removeQueue', { qid: victim.qid }, resolve));
    assert.equal(removed.ok, 1);
    const afterRemove = await jukeStatus();
    assert.equal(afterRemove.state.queue.some(q => q.qid === victim.qid), false);
    const extra = await new Promise(resolve => player.emit('queue', { id: lib.tracks[4].id }, resolve));
    const httpRemove = await (await get('/api/jukebox/queue/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qid: extra.item.qid }) })).json();
    assert.equal(httpRemove.ok, 1);
    const finalState = await jukeStatus();
    assert.equal(finalState.state.queue.some(q => q.qid === extra.item.qid), false);
    const lockedSkip = await new Promise(resolve => player.emit('control', { action: 'skip' }, resolve));
    assert.equal(lockedSkip.locked, 1);
  } finally {
    player.close();
    remote.close();
  }
});

test('jukebox client filters by letter and uses queue gestures', async () => {
  const js = await (await get('/jukebox/jukebox.js')).text();
  const remote = await (await get('/jukebox/remote.js')).text();
  const page = await (await get('/jukebox')).text();
  assert.ok(js.includes('applyLetterFilter') && js.includes('No ') && js.includes('starting with'));
  assert.ok(js.includes("letter === '⚡'") && js.includes('playQueue') && js.includes('removeQueue'));
  assert.ok(js.includes('skipQueued') && js.includes('player.prime') && js.includes('MediaTrackNext'));
  assert.ok(js.includes('Delete from queue') === false);
  assert.ok(page.includes('Delete from queue') && page.includes('id="queueConfirm"'));
  assert.ok(remote.includes('playQueue') && remote.includes('removeQueue') && remote.includes('data-queued'));
  assert.ok(js.includes("ui.view === 'artists'") && js.includes('cardMeta'));
  assert.ok(js.includes('openSongOptions') && js.includes('playNext') && js.includes('Playing in:'));
  assert.ok(page.includes('id="songOptions"') && page.includes('Play as next') && page.includes('Show songs from'));
});

test('search keyboard has a period key under delete', async () => {
  const js = await (await get('/jukebox/jukebox.js')).text();
  const keysMatch = js.match(/const keys = \[([^\]]+)\]/);
  assert.ok(keysMatch, 'search keyboard keys array');
  const keys = keysMatch[1].split(',').map(part => part.trim().replace(/^'|'$/g, ''));
  assert.equal(keys.length, 40);
  assert.equal(keys.length % 10, 0);
  assert.equal(keys[29], '⌫');
  assert.equal(keys[39], '.');
  assert.equal(keys[38], '-');
  assert.ok(js.includes("inp.value += k === ' ' ? ' ' : k.toLowerCase()"));
});

test('search matching ignores periods, apostrophes, and hyphens', () => {
  const { matchQuery, foldSearch, Library } = require('../jukebox/library');
  assert.equal(foldSearch('Mr. Bojangles'), 'mr bojangles');
  assert.equal(foldSearch("Don't"), 'dont');
  assert.equal(foldSearch('Jay-Z'), 'jay z');
  const dotted = { title: 'Mr. Bojangles', artist: 'Nitty Gritty Dirt Band', album: 'Uncle Charlie', genre: 'Country' };
  const plain = { title: 'Mr Bojangles', artist: 'Nitty Gritty Dirt Band', album: 'Uncle Charlie', genre: 'Country' };
  const apostrophe = { title: "Don't Stop Believin'", artist: 'Journey', album: 'Escape', genre: 'Rock' };
  assert.equal(matchQuery(dotted, 'mr. bojangles'), true);
  assert.equal(matchQuery(dotted, 'mr bojangles'), true);
  assert.equal(matchQuery(plain, 'mr. bojangles'), true);
  assert.equal(matchQuery(plain, 'mr bojangles'), true);
  assert.equal(matchQuery(apostrophe, 'dont'), true);
  assert.equal(matchQuery(apostrophe, "don't"), true);
  assert.equal(matchQuery(dotted, 'amber'), false);

  const built = {
    albums: [
      { id: 'alb-bojangles', title: 'Uncle Charlie', artist: 'Nitty Gritty Dirt Band', tracks: ['trk-dotted', 'trk-plain'], trackCount: 2, cover: '', genre: 'Country', year: 1970 },
    ],
    tracks: [
      { id: 'trk-dotted', title: 'Mr. Bojangles', artist: 'Nitty Gritty Dirt Band', album: 'Uncle Charlie', albumId: 'alb-bojangles', cover: '', url: '/x', genre: 'Country' },
      { id: 'trk-plain', title: 'Mr Bojangles', artist: 'Nitty Gritty Dirt Band', album: 'Uncle Charlie', albumId: 'alb-bojangles', cover: '', url: '/y', genre: 'Country' },
    ],
    note: 'mock',
    files: 2,
  };
  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const dottedHits = lib.search('mr. bojangles').filter(hit => hit.type === 'track').map(hit => hit.title).sort();
  const plainHits = lib.search('mr bojangles').filter(hit => hit.type === 'track').map(hit => hit.title).sort();
  assert.deepEqual(dottedHits, ['Mr Bojangles', 'Mr. Bojangles']);
  assert.deepEqual(plainHits, ['Mr Bojangles', 'Mr. Bojangles']);
});

test('duplicate albums consolidate across folders, punctuation, and discs', () => {
  const { buildLibrary, parseDiscLabel, normalizeAlbumTitle } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');

  assert.deepEqual(parseDiscLabel('Greatest Hits CD1'), { disc: 1, title: 'Greatest Hits' });
  assert.deepEqual(parseDiscLabel('Greatest Hits CD 2'), { disc: 2, title: 'Greatest Hits' });
  assert.deepEqual(parseDiscLabel('Disc 1'), { disc: 1, title: '' });
  assert.deepEqual(parseDiscLabel('Trance Classics (1 of 2)'), { disc: 1, title: 'Trance Classics' });
  assert.deepEqual(parseDiscLabel('Trance Classics (2 of 2)'), { disc: 2, title: 'Trance Classics' });
  assert.deepEqual(parseDiscLabel('Hits (Disc 1 of 2)'), { disc: 1, title: 'Hits' });
  assert.deepEqual(parseDiscLabel('Hits (CD 2 of 2)'), { disc: 2, title: 'Hits' });
  assert.deepEqual(parseDiscLabel('Hits Part 1 of 2'), { disc: 1, title: 'Hits' });
  assert.equal(normalizeAlbumTitle('A Night at the Opera!'), normalizeAlbumTitle('a night at the opera'));
  assert.equal(normalizeAlbumTitle('Trance Classics (1 of 2)'), normalizeAlbumTitle('Trance Classics (2 of 2)'));

  const built = buildLibrary([
    { id: 'fffffffffff1', name: '01 Dream On.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Aerosmith', 'Greatest Hits', '01 Dream On.mp3'] },
    { id: 'fffffffffff2', name: '02 Walk This Way.mp3', mimeType: 'audio/mpeg', path: ['Backup', 'Aerosmith', 'Greatest Hits', '02 Walk This Way.mp3'] },
    { id: 'fffffffffff3', name: '01 Dream On.mp3', mimeType: 'audio/mpeg', path: ['Copies', 'aerosmith', 'greatest hits!', '01 Dream On.mp3'] },
    { id: 'fffffffffff4', name: '01 Love of My Life.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Queen', 'A Night at the Opera CD1', '01 Love of My Life.mp3'] },
    { id: 'fffffffffff5', name: '01 Bohemian Rhapsody.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Queen', 'A Night at the Opera CD2', '01 Bohemian Rhapsody.mp3'] },
    { id: 'fffffffffff6', name: 'cover.jpg', mimeType: 'image/jpeg', path: ['Rock', 'Queen', 'A Night at the Opera CD2', 'cover.jpg'] },
    { id: 'fffffffffff7', name: '01 Killer Queen.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Queen', 'Greatest Hits', '01 Killer Queen.mp3'] },
    { id: 'fffffffffff8', name: '01 Rocket Man.mp3', mimeType: 'audio/mpeg', path: ['Rock', 'Elton John', 'Greatest Hits', '01 Rocket Man.mp3'] },
    { id: 'fffffffffff9', name: '01 Stayin Alive.mp3', mimeType: 'audio/mpeg', path: ['Compilations', 'Various Artists', 'Disco Hits', '01 Stayin Alive.mp3'] },
    { id: 'ffffffffff10', name: '02 YMCA.mp3', mimeType: 'audio/mpeg', path: ['More Compilations', 'Library', 'Disco Hits', '02 YMCA.mp3'] },
  ]);

  const aerosmithHits = built.albums.filter(a => normalizeAlbumTitle(a.title) === 'greatest hits' && a.artist === 'Aerosmith');
  assert.equal(aerosmithHits.length, 1);
  assert.equal(aerosmithHits[0].trackCount, 2);
  assert.deepEqual(built.tracks.filter(t => t.albumId === aerosmithHits[0].id).map(t => t.title).sort(), ['Dream On', 'Walk This Way']);

  const opera = built.albums.filter(a => normalizeAlbumTitle(a.title) === 'a night at the opera');
  assert.equal(opera.length, 1);
  assert.equal(opera[0].artist, 'Queen');
  assert.equal(opera[0].trackCount, 2);
  assert.equal(/\/api\/jukebox\/stream\//.test(opera[0].cover), true);
  const operaTracks = built.tracks.filter(t => t.albumId === opera[0].id).sort((a, b) => (a.disc - b.disc) || (a.track - b.track));
  assert.deepEqual(operaTracks.map(t => t.title), ['Love of My Life', 'Bohemian Rhapsody']);
  assert.deepEqual(operaTracks.map(t => t.disc), [1, 2]);

  const greatestHits = built.albums.filter(a => normalizeAlbumTitle(a.title) === 'greatest hits');
  assert.equal(greatestHits.length, 3);
  assert.deepEqual(greatestHits.map(a => a.artist).sort(), ['Aerosmith', 'Elton John', 'Queen']);

  const disco = built.albums.filter(a => normalizeAlbumTitle(a.title) === 'disco hits');
  assert.equal(disco.length, 1);
  assert.equal(disco[0].trackCount, 2);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const browsed = lib.browse({ view: 'albums' });
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'greatest hits').length, 3);
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'a night at the opera').length, 1);
  assert.equal(lib.albums.length, browsed.length);
  assert.equal(lib.status().albums, lib.albums.length);
});

test('multi-artist and multi-disc Drive albums consolidate to one album entry', () => {
  const { buildLibrary, normalizeAlbumTitle } = require('../jukebox/drive');
  const { Library } = require('../jukebox/library');
  const file = (id, name, path) => ({ id, name, mimeType: 'audio/mpeg', path });

  const built = buildLibrary([
    file('junos000001', '12 (Make Me Do) Anything You Want.mp3', ['A Foot In Coldwater', 'Junos 1996 - Disk 1', '12 (Make Me Do) Anything You Want.mp3']),
    file('junos000002', '17 You Oughta Know.mp3', ['Alanis Morissette', 'Junos 1996 - Disk 2', '17 You Oughta Know.mp3']),
    file('junos000003', 'Black Velvet.mp3', ['Alannah Myles', 'Junos 1996 - Disk 3', 'Black Velvet.mp3']),
    file('junos000004', '01 Snowbird.mp3', ['Anne Murray', 'Junos 1996 - Disk 3', '01 Snowbird.mp3']),
    file('junos000005', '11 You Needed Me.mp3', ['Anne Murray', 'Junos 1996 - Disk 4', '11 You Needed Me.mp3']),
    file('junos000006', 'cover.jpg', ['Anne Murray', 'Junos 1996 - Disk 4', 'cover.jpg']),

    file('onthe60001', '12 Talk About Us.mp3', ['7 Mile Claytoven Richardson Dan Shea', 'On the 6', '12 Talk About Us.mp3']),
    file('onthe60002', '03 Too Late.mp3', ['Al West Corey Rooney Jennifer Lopez', 'On the 6', '03 Too Late.mp3']),
    file('onthe60003', '09 Open Off My Love.mp3', ['Al West Jennifer Lopez Kyra Lawrence', 'On the 6', '09 Open Off My Love.mp3']),
    file('onthe60004', '06 Could This Be Love.mp3', ['Angie Chirino Edwin Bonilla Jack Sta', 'On the 6', '06 Could This Be Love.mp3']),
    file('onthe60005', '05 Let\'s Get Loud.mp3', ['Betty Wright Donna Allen Edwin Bonil', 'On the 6', '05 Let\'s Get Loud.mp3']),
    file('onthe60006', 'Jennifer Lopez - Waiting For Tonight.mp3', ['Pop', 'Jennifer Lopez', 'On the 6 Radio', 'Jennifer Lopez - Waiting For Tonight.mp3']),

    file('dance920001', '16 Twilight Zone.mp3', ['2 Unlimited', 'Dance Mix \'92', '16 Twilight Zone.mp3']),
    file('dance920002', '17 Get Ready For This.mp3', ['2 Unlimited', 'Dance Mix \'92', '17 Get Ready For This.mp3']),
    file('dance920003', '12 Killer.mp3', ['Adamski', 'Dance Mix \'92', '12 Killer.mp3']),
    file('dance920004', '15 Doin\' The Do.mp3', ['Betty Boo', 'Dance Mix \'92', '15 Doin\' The Do.mp3']),

    file('countryh001', 'I wouldn\'t have it any other way.mp3', ['Aaron Tippin', 'Country Heat 3', 'I wouldn\'t have it any other way.mp3']),
    file('countryh002', 'I\'m in a hurry.mp3', ['Alabama', 'Country Heat 3', 'I\'m in a hurry.mp3']),
    file('countryh003', 'Don\'t Rock the Jukebox.mp3', ['Alan Jackson', 'Country Heat 3', 'Don\'t Rock the Jukebox.mp3']),

    file('cajon00001', 'La Bomba.mp3', ['Azul Azul', 'Las De Cajon', 'La Bomba.mp3']),
    file('cajon00002', '13 Al Gato y Al Raton.mp3', ['Banda Machos', 'Las De Cajon', '13 Al Gato y Al Raton.mp3']),
    file('cajon00003', 'La Chica Fresa.mp3', ['Banda Zeta', 'Las De Cajon', 'La Chica Fresa.mp3']),

    file('wedding0001', '13 Somebody Kill Me.mp3', ['Adam sandler', 'The Wedding Singer', '13 Somebody Kill Me.mp3']),
    file('wedding0002', '08 White Wedding.mp3', ['Billy Idol', 'The Wedding Singer', '08 White Wedding.mp3']),
    file('wedding0003', '01 Come On, Come On.mp3', ['Billy Idol', 'Billy Idol', '01 Come On, Come On.mp3']),

    file('rattle0001', '07 Freedom for My People.mp3', ['U2', 'Rattle and Hum', '07 Freedom for My People.mp3']),
    file('rattle0002', '01 Desire.mp3', ['U2', 'Rattle and Hum', '01 Desire.mp3']),
    file('rattle0003', '02 Hawkmoon 269.mp3', ['U2', 'Rattle and Hum', '02 Hawkmoon 269.mp3']),
    file('rattle0004', '15 The Star Spangled Banner.mp3', ['Jimi Hendrix', 'Rattle and Hum', '15 The Star Spangled Banner.mp3']),
    file('rattle0005', 'cover.jpg', ['U2', 'Rattle and Hum', 'cover.jpg']),

    file('trance0001', '01 Encore une Fois.mp3', ['Trance Classics (1 of 2)', '01 Encore une Fois.mp3']),
    file('trance0002', '02 Sandstorm.mp3', ['Trance Classics (1 of 2)', '02 Sandstorm.mp3']),
    file('trance0003', '07 9pm (Till I Come).mp3', ['ATB', 'Trance Classics (1 of 2)', '07 9pm (Till I Come).mp3']),
    file('trance0004', '01 Zombie Nation.mp3', ['Trance Classics (2 of 2)', '01 Zombie Nation.mp3']),
    file('trance0005', '03 Seven Days & One Week.mp3', ['Bbe', 'Trance Classics (2 of 2)', '03 Seven Days & One Week.mp3']),
    file('trance0006', 'cover.jpg', ['Trance Classics (1 of 2)', 'cover.jpg']),

    file('generic0001', '01 Dream On.mp3', ['Aerosmith', 'Greatest Hits', '01 Dream On.mp3']),
    file('generic0002', '01 Livin On A Prayer.mp3', ['Bon Jovi', 'Greatest Hits', '01 Livin On A Prayer.mp3']),
    file('generic0003', '01 Best Song.mp3', ['Queen', 'Best Of', '01 Best Song.mp3']),
    file('generic0004', '01 Other Best.mp3', ['Eagles', 'Best Of', '01 Other Best.mp3']),

    file('billbd0001', '01 Rock Around the Clock.mp3', ['Billboard Top 100 Hits Of 1956-2012', '1956', '01 Rock Around the Clock.mp3']),
    file('billbd0002', '01 Jailhouse Rock.mp3', ['Billboard Top 100 Hits Of 1956-2012', '1957', '01 Jailhouse Rock.mp3']),
    file('billbd0003', '01 The Twist.mp3', ['Billboard Top 100 Hits Of 1956-2012', '1960', '01 The Twist.mp3']),
  ]);

  const albumNamed = title => built.albums.filter(a => normalizeAlbumTitle(a.title) === normalizeAlbumTitle(title));
  const tracksOf = album => built.tracks.filter(t => t.albumId === album.id);

  const junos = albumNamed('Junos 1996');
  assert.equal(junos.length, 1);
  assert.equal(junos[0].artist, 'Various Artists');
  assert.equal(junos[0].trackCount, 5);
  assert.deepEqual(tracksOf(junos[0]).map(t => t.artist).sort(), ['A Foot In Coldwater', 'Alanis Morissette', 'Alannah Myles', 'Anne Murray', 'Anne Murray']);
  assert.equal(/\/api\/jukebox\/stream\//.test(junos[0].cover), true);

  const onThe6 = albumNamed('On the 6');
  assert.equal(onThe6.length, 1);
  assert.equal(onThe6[0].artist, 'Jennifer Lopez');
  assert.equal(onThe6[0].trackCount, 5);
  assert.equal(tracksOf(onThe6[0]).some(t => t.artist === 'Al West Corey Rooney Jennifer Lopez'), true);

  for (const title of ["Dance Mix '92", 'Country Heat 3', 'Las De Cajon', 'The Wedding Singer']) {
    const albums = albumNamed(title);
    assert.equal(albums.length, 1, title);
    assert.equal(albums[0].artist, 'Various Artists', title);
    assert.ok(albums[0].trackCount >= 2, title);
  }
  assert.equal(albumNamed('The Wedding Singer')[0].trackCount, 2);
  assert.deepEqual(tracksOf(albumNamed('The Wedding Singer')[0]).map(t => t.artist).sort(), ['Adam sandler', 'Billy Idol']);
  assert.equal(albumNamed('Billy Idol').length, 1);
  assert.equal(albumNamed('Billy Idol')[0].artist, 'Billy Idol');

  const rattle = albumNamed('Rattle and Hum');
  assert.equal(rattle.length, 1);
  assert.equal(rattle[0].artist, 'U2');
  assert.equal(rattle[0].trackCount, 4);
  assert.equal(tracksOf(rattle[0]).some(t => t.artist === 'Jimi Hendrix'), true);
  assert.equal(tracksOf(rattle[0]).filter(t => t.artist === 'U2').length, 3);
  const rattleOrder = tracksOf(rattle[0]).slice().sort((a, b) => (a.disc - b.disc) || (a.track - b.track) || a.title.localeCompare(b.title));
  assert.deepEqual(rattle[0].tracks, rattleOrder.map(t => t.id));

  const trance = albumNamed('Trance Classics');
  assert.equal(trance.length, 1);
  assert.equal(trance[0].title, 'Trance Classics');
  assert.equal(built.albums.some(a => /\(\s*\d+\s*of\s*\d+\s*\)/i.test(a.title)), false);
  assert.equal(trance[0].artist, 'Various Artists');
  assert.equal(trance[0].trackCount, 5);
  assert.equal(tracksOf(trance[0]).some(t => t.artist === 'ATB' || t.artist === 'Atb'), true);
  assert.equal(tracksOf(trance[0]).some(t => t.artist === 'Bbe'), true);
  const tranceTracks = tracksOf(trance[0]).slice().sort((a, b) => (a.disc - b.disc) || (a.track - b.track));
  assert.deepEqual([...new Set(tranceTracks.map(t => t.disc))], [1, 2]);

  const greatestHits = albumNamed('Greatest Hits');
  assert.equal(greatestHits.length, 2);
  assert.deepEqual(greatestHits.map(a => a.artist).sort(), ['Aerosmith', 'Bon Jovi']);
  const bestOf = albumNamed('Best Of');
  assert.equal(bestOf.length, 2);
  assert.deepEqual(bestOf.map(a => a.artist).sort(), ['Eagles', 'Queen']);

  const years = built.albums.filter(a => /^Billboard Top 100 Hits \d{4}$/.test(a.title)).sort((a, b) => a.year - b.year);
  assert.deepEqual(years.map(a => a.title), ['Billboard Top 100 Hits 1956', 'Billboard Top 100 Hits 1957', 'Billboard Top 100 Hits 1960']);
  assert.equal(years.every(a => a.artist === 'Various Artists'), true);
  assert.deepEqual(years.map(a => a.year), [1956, 1957, 1960]);
  assert.equal(new Set(years.map(a => a.id)).size, 3);
  assert.equal(built.albums.some(a => /^\d{4}$/.test(a.title)), false);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const browsed = lib.browse({ view: 'albums' });
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'junos 1996').length, 1);
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'on the 6').length, 1);
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'trance classics').length, 1);
  assert.equal(browsed.filter(a => normalizeAlbumTitle(a.title) === 'greatest hits').length, 2);
  const browsedBillboard = lib.browse({ view: 'albums', sort: 'title' }).filter(a => /^Billboard Top 100 Hits \d{4}$/.test(a.title));
  assert.deepEqual(browsedBillboard.map(a => a.title), ['Billboard Top 100 Hits 1956', 'Billboard Top 100 Hits 1957', 'Billboard Top 100 Hits 1960']);
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist);
  assert.equal(artists.includes('Jennifer Lopez'), true);
  assert.equal(artists.includes('U2'), true);
  assert.equal(artists.includes('Jimi Hendrix'), true);
  assert.equal(artists.includes('Billy Idol'), true);
  assert.equal(artists.includes('Billboard Top 100 Hits Of 1956-2012'), false);
});

test('Drive scanner names Billboard year collections, strips discography years, and cleans ranked folders', () => {
  const {
    buildLibrary, normalizeAlbumFolder, parseLeadingYearTitle, stripRankPrefix,
    parseArtistTitle, compareLibraryText, normalizeAlbumTitle,
  } = require('../jukebox/drive');
  const { Library, letterOf } = require('../jukebox/library');
  const file = (id, name, path) => ({ id, name, mimeType: 'audio/mpeg', path });

  assert.deepEqual(normalizeAlbumFolder('1956', 'Billboard Top 100 Hits Of 1956-2012'), {
    title: 'Billboard Top 100 Hits 1956', artist: 'Various Artists', year: 1956, disc: 0, collection: true,
  });
  assert.equal(normalizeAlbumFolder('2012', 'Billboard Top 100 Hits Of 1956-2012').title, 'Billboard Top 100 Hits 2012');
  assert.deepEqual(parseLeadingYearTitle('1975 - Toys In The Attic', { parentIsArtist: true }), { year: 1975, title: 'Toys In The Attic' });
  assert.deepEqual(parseLeadingYearTitle('1974 - Sheet Music', { parentIsArtist: true }), { year: 1974, title: 'Sheet Music' });
  assert.deepEqual(parseLeadingYearTitle('1995 Made In Heaven (Digital Remaster + Bonus tracks)', { parentIsArtist: true }), {
    year: 1995, title: 'Made In Heaven (Digital Remaster + Bonus tracks)',
  });
  assert.equal(parseLeadingYearTitle('1995 Juno Awards', { parentIsArtist: false }), null);
  assert.equal(normalizeAlbumFolder('1995 Juno Awards', '').title, '1995 Juno Awards');
  assert.equal(normalizeAlbumFolder('38 Special', '38 Special').title, '38 Special');
  assert.equal(stripRankPrefix('014 # Abbey Road - Beatles'), 'Abbey Road - Beatles');
  assert.equal(stripRankPrefix('04. Tommy'), 'Tommy');
  assert.equal(stripRankPrefix('38 Special'), '38 Special');
  assert.deepEqual(parseArtistTitle('Billboard Top 100 Hits Of 1956 - 001 - Elvis Presley - Heartbreak Hotel.mp3'), {
    artist: 'Elvis Presley', title: 'Heartbreak Hotel',
  });

  const files = [];
  for (let year = 1956; year <= 2012; year++) {
    const id = 'bill' + year + '0001';
    const name = 'Billboard Top 100 Hits Of ' + year + ' - 001 - Artist ' + year + ' - Song ' + year + '.mp3';
    files.push(file(id, name, ['Billboard Top 100 Hits Of 1956-2012', String(year), name]));
  }
  files.push(
    file('tencc19741', '01 Sheet Music Song.mp3', ['10CC [Discography]', '1974 - Sheet Music @320', '01 Sheet Music Song.mp3']),
    file('aeros19751', '01 Toys.mp3', ['Aerosmith - Complete Discography', '1975 - Toys In The Attic', '01 Toys.mp3']),
    file('aeros19741', '01 Wings.mp3', ['Aerosmith - Complete Discography', '1974 - Get Your Wings', '01 Wings.mp3']),
    file('queen19951', '01 Heaven.mp3', ['Queen', '1995 Made In Heaven (Digital Remaster + Bonus tracks) @320', '01 Heaven.mp3']),
    file('juno199501', '01 Juno Song.mp3', ['1995 Juno Awards', '01 Juno Song.mp3']),
    file('special3801', '01 Hold On Loosely.mp3', ['38 Special', '38 Special', '01 Hold On Loosely.mp3']),
    file('rollabbey1', '17 - Her Majesty.mp3', ['Rolling Stone Magazine 500 Greatest Albums Of All Time', '014 # Abbey Road - Beatles', '17 - Her Majesty.mp3']),
    file('rollwall01', '01 Comfortably Numb.mp3', ['Rolling Stone Magazine 500 Greatest Albums Of All Time', '087 # The Wall - Pink Floyd', '01 Comfortably Numb.mp3']),
    file('rolltommy1', '01 Pinball Wizard.mp3', ['Rolling Stone Magazine 500 Greatest Albums Of All Time', '096 # Tommy - Who', '01 Pinball Wizard.mp3']),
    file('whotommy01', "14. There's A Doctor.mp3", ['The Who', '04. Tommy', "14. There's A Doctor.mp3"]),
    file('shiny00001', '01 One.mp3', ['Compilations', 'Big Shiny Tunes 1', '01 One.mp3']),
    file('shiny00002', '01 Two.mp3', ['Compilations', 'Big Shiny Tunes 2', '01 Two.mp3']),
    file('shiny00010', '01 Ten.mp3', ['Compilations', 'Big Shiny Tunes 10', '01 Ten.mp3']),
    file('greathits1', '01 Dream On.mp3', ['Aerosmith', 'Greatest Hits', '01 Dream On.mp3']),
    file('greathits2', '01 Livin On A Prayer.mp3', ['Bon Jovi', 'Greatest Hits', '01 Livin On A Prayer.mp3']),
  );

  const built = buildLibrary(files);
  const albumNamed = title => built.albums.filter(a => normalizeAlbumTitle(a.title) === normalizeAlbumTitle(title));

  const billboard = built.albums.filter(a => /^Billboard Top 100 Hits \d{4}$/.test(a.title)).sort((a, b) => a.year - b.year);
  assert.equal(billboard.length, 57);
  assert.deepEqual(billboard.map(a => a.title), Array.from({ length: 57 }, (_, i) => 'Billboard Top 100 Hits ' + (1956 + i)));
  assert.equal(billboard.every(a => a.artist === 'Various Artists'), true);
  assert.deepEqual(billboard.map(a => a.year), Array.from({ length: 57 }, (_, i) => 1956 + i));
  assert.equal(built.tracks.filter(t => /^Billboard Top 100 Hits /.test(t.album)).every(t => t.year >= 1956 && t.artist !== 'Various Artists'), true);
  assert.equal(built.tracks.some(t => /Billboard Top 100 Hits Of/.test(t.artist)), false);

  assert.equal(albumNamed('Sheet Music')[0].artist, '10CC');
  assert.equal(albumNamed('Sheet Music')[0].year, 1974);
  assert.equal(albumNamed('Toys In The Attic')[0].title, 'Toys In The Attic');
  assert.equal(albumNamed('Toys In The Attic')[0].year, 1975);
  assert.equal(albumNamed('Get Your Wings')[0].year, 1974);
  assert.equal(albumNamed('Made In Heaven (Digital Remaster + Bonus tracks)')[0].artist, 'Queen');
  assert.equal(albumNamed('Made In Heaven (Digital Remaster + Bonus tracks)')[0].year, 1995);
  assert.equal(albumNamed('1995 Juno Awards').length, 1);
  assert.equal(albumNamed('1995 Juno Awards')[0].title, '1995 Juno Awards');
  assert.equal(albumNamed('38 Special')[0].title, '38 Special');
  assert.equal(albumNamed('38 Special')[0].artist, '38 Special');

  assert.equal(albumNamed('Abbey Road')[0].artist, 'Beatles');
  assert.equal(albumNamed('The Wall')[0].artist, 'Pink Floyd');
  const tommy = albumNamed('Tommy');
  assert.equal(tommy.length, 1);
  assert.ok(tommy[0].trackCount >= 2);
  assert.equal(built.albums.some(a => /^\d{1,4}\s*#/.test(a.title) || /^\d{1,3}\.\s+/.test(a.title)), false);

  const greatestHits = albumNamed('Greatest Hits');
  assert.equal(greatestHits.length, 2);
  assert.deepEqual(greatestHits.map(a => a.artist).sort(), ['Aerosmith', 'Bon Jovi']);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const browsed = lib.browse({ view: 'albums', sort: 'title' });
  const bAlbums = browsed.filter(a => letterOf(a.title) === 'B').map(a => a.title);
  const billboardBrowse = bAlbums.filter(title => /^Billboard Top 100 Hits \d{4}$/.test(title));
  assert.deepEqual(billboardBrowse, Array.from({ length: 57 }, (_, i) => 'Billboard Top 100 Hits ' + (1956 + i)));
  assert.equal(bAlbums.indexOf('Billboard Top 100 Hits 1956') < bAlbums.indexOf('Billboard Top 100 Hits 2012'), true);
  const shiny = browsed.filter(a => /^Big Shiny Tunes /.test(a.title)).map(a => a.title);
  assert.deepEqual(shiny, ['Big Shiny Tunes 1', 'Big Shiny Tunes 2', 'Big Shiny Tunes 10']);
  assert.equal(compareLibraryText('Big Shiny Tunes 2', 'Big Shiny Tunes 10') < 0, true);
  assert.equal(browsed.some(a => letterOf(a.title) === '#' && /^\d{4}$/.test(a.title)), false);
  assert.equal(lib.browse({ view: 'albums', letter: 'S' }).some(a => a.title === 'Sheet Music'), true);
  assert.equal(lib.browse({ view: 'albums', letter: 'T' }).some(a => a.title === 'Toys In The Attic'), true);
  assert.equal(lib.browse({ view: 'albums', letter: 'M' }).some(a => a.title.startsWith('Made In Heaven')), true);
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist);
  assert.equal(artists.includes('Billboard Top 100 Hits Of 1956-2012'), false);
  assert.equal(artists.includes('Rolling Stone Magazine 500 Greatest Albums Of All Time'), false);
  assert.equal(artists.includes('Elvis Presley') || artists.includes('Artist 1956'), true);
  assert.equal(artists.includes('Beatles'), true);
  assert.equal(artists.includes('Pink Floyd'), true);
  const years = lib.browse({ view: 'years' }).map(item => item.title);
  assert.equal(years.includes('1956'), true);
  assert.equal(years.includes('1975'), true);
  assert.equal(years.includes('1995'), true);
});

test('replaying the live Drive library structure keeps ZenPoint-style album grouping', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { buildLibrary, normalizeAlbumTitle, compareLibraryText } = require('../jukebox/drive');
  const { Library, letterOf } = require('../jukebox/library');
  const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'live-jukebox-library.json'), 'utf8'));
  const files = [];
  let n = 0;
  for (const album of snapshot.albums) {
    const tracks = album.tracks && album.tracks.length ? album.tracks : [{ title: 'Track', artist: album.artist }];
    tracks.forEach((track, i) => {
      n += 1;
      const id = 'live' + String(n).padStart(8, '0');
      const filename = (track.title || 'Track') + '.mp3';
      const folderPath = album.artist && album.artist !== album.title
        ? [album.artist, album.title, filename]
        : [album.title, filename];
      files.push({ id, name: filename, mimeType: 'audio/mpeg', path: folderPath });
    });
  }

  const built = buildLibrary(files);
  assert.ok(built.albums.length >= 100);
  assert.equal(built.albums.some(a => /^\d{4}$/.test(a.title) && /Billboard/i.test(a.artist)), false);
  assert.equal(built.albums.some(a => a.artist === 'Billboard Top 100 Hits Of 1956-2012'), false);
  assert.equal(built.albums.some(a => a.artist === 'Rolling Stone Magazine 500 Greatest Albums Of All Time'), false);
  assert.equal(built.albums.some(a => /^\d{1,4}\s*#\s*/.test(a.title)), false);
  assert.equal(built.albums.some(a => /^\d{1,3}\.\s+/.test(a.title)), false);
  assert.equal(built.albums.some(a => /^(?:19|20)\d{2}\s*[-–—]\s+\S/.test(a.title)), false);

  const billboard = built.albums.filter(a => /^Billboard Top 100 Hits \d{4}$/.test(a.title)).sort((a, b) => a.year - b.year);
  assert.ok(billboard.length >= 16);
  assert.equal(billboard.every(a => a.artist === 'Various Artists' && a.year === Number(a.title.slice(-4))), true);
  for (let i = 1; i < billboard.length; i++) assert.ok(billboard[i].year > billboard[i - 1].year);

  const sheet = built.albums.find(a => a.title === 'Sheet Music');
  assert.ok(sheet);
  assert.equal(sheet.artist, '10CC');
  assert.equal(sheet.year, 1974);
  const toys = built.albums.find(a => a.title === 'Toys In The Attic');
  assert.ok(toys);
  assert.equal(toys.year, 1975);
  const heaven = built.albums.find(a => /^Made In Heaven/.test(a.title));
  assert.ok(heaven);
  assert.equal(heaven.artist, 'Queen');
  assert.equal(heaven.year, 1995);
  const juno = built.albums.find(a => a.title === '1995 Juno Awards');
  assert.ok(juno);
  const special = built.albums.find(a => a.title === '38 Special' || a.artist === '38 Special');
  assert.ok(special);
  assert.equal(built.albums.some(a => a.title === 'Abbey Road' && a.artist === 'Beatles'), true);
  assert.equal(built.albums.some(a => a.title === 'The Wall' && a.artist === 'Pink Floyd'), true);
  assert.equal(built.albums.filter(a => normalizeAlbumTitle(a.title) === 'tommy').length, 1);
  assert.equal(built.albums.filter(a => normalizeAlbumTitle(a.title) === 'greatest hits').every(a => a.artist !== 'Various Artists' || a.trackCount >= 1), true);
  assert.equal(built.tracks.some(t => /^[-–—]/.test(t.title)), false);
  assert.equal(built.tracks.some(t => /^\d{2,4}\s*[-–—._]/.test(t.artist) && !/^\d{4}\s*[-–—]/.test(t.artist)), false);
  assert.equal(built.tracks.some(t => t.artist === '10CC' || t.artist === '10cc' || t.artist === '10 CC'), true);

  const lib = new Library({ indexLibrary: async () => built });
  lib.drive = built;
  lib.rebuild();
  const browsed = lib.browse({ view: 'albums', sort: 'title' });
  const titles = browsed.map(a => a.title);
  const sorted = titles.slice().sort(compareLibraryText);
  assert.deepEqual(titles, sorted);
  const bTitles = browsed.filter(a => letterOf(a.title) === 'B').map(a => a.title);
  const bBillboard = bTitles.filter(title => /^Billboard Top 100 Hits \d{4}$/.test(title));
  assert.deepEqual(bBillboard, bBillboard.slice().sort(compareLibraryText));
  assert.equal(bBillboard[0], 'Billboard Top 100 Hits 1956');
  const artists = lib.browse({ view: 'artists' }).map(item => item.artist);
  assert.equal(artists.includes('Billboard Top 100 Hits Of 1956-2012'), false);
  assert.equal(artists.includes('Rolling Stone Magazine 500 Greatest Albums Of All Time'), false);
  assert.equal(lib.browse({ view: 'years' }).some(item => item.title === '1956'), true);
});

test('background Drive rescan never switches a loaded Drive library to Demo', async () => {
  const { Library } = require('../jukebox/library');
  const driveLib = {
    ok: 1,
    albums: [{ id: 'alb-drive', title: 'Drive Album', artist: 'Drive Artist', tracks: ['trk-drive'], trackCount: 1, cover: '/api/jukebox/stream/cover1' }],
    tracks: [{ id: 'trk-drive', title: 'Drive Song', artist: 'Drive Artist', album: 'Drive Album', albumId: 'alb-drive', cover: '/api/jukebox/stream/cover1', url: '/api/jukebox/stream/trk-drive' }],
    note: 'drive',
    files: 1,
  };
  let phase = 'ok';
  let release;
  const lib = new Library({
    driveConfigured: true,
    scanDelayMs: 0,
    indexLibrary: async () => {
      if (phase === 'hang') await new Promise(resolve => { release = resolve; });
      if (phase === 'fail') return { ok: 0, albums: [], tracks: [], error: 'Drive unavailable', note: 'Drive unavailable' };
      if (phase === 'throw') throw new Error('Drive timed out');
      return driveLib;
    },
  });
  assert.equal(lib.status().demo, false);
  assert.equal(lib.tracks.length, 0);
  await lib.scan();
  assert.equal(lib.mode, 'drive');
  assert.equal(lib.status().demo, false);
  assert.equal(lib.tracks[0].id, 'trk-drive');

  phase = 'hang';
  const pending = lib.scan();
  for (let i = 0; i < 40 && !release; i++) await sleep(10);
  assert.equal(lib.scanning, true);
  assert.equal(lib.status().demo, false);
  assert.equal(lib.mode, 'drive');
  assert.equal(lib.catalog().demo, false);
  assert.equal(lib.tracks[0].id, 'trk-drive');
  assert.equal(lib.albums[0].id, 'alb-drive');
  release();
  await pending;
  assert.equal(lib.status().demo, false);
  assert.equal(lib.tracks[0].id, 'trk-drive');

  phase = 'fail';
  const failed = await lib.scan();
  assert.equal(failed.demo, false);
  assert.equal(lib.mode, 'drive');
  assert.equal(lib.tracks[0].id, 'trk-drive');
  assert.equal(lib.albums.length, 1);

  phase = 'throw';
  const timedOut = await lib.scan();
  assert.equal(timedOut.demo, false);
  assert.equal(lib.tracks[0].title, 'Drive Song');
  assert.equal(lib.status().demo, false);
});

test('client with a Drive library ignores transient demo payloads during a scan', () => {
  const Sync = require('../public/jukebox/library-sync');
  const drive = {
    demo: false,
    mode: 'drive',
    scanning: false,
    tracks: [{ id: 'trk-drive', title: 'Drive Song' }],
    albums: [{ id: 'alb-drive', title: 'Drive Album' }],
  };
  const demoScan = { demo: true, mode: 'demo', scanning: true, tracks: [{ id: 'amber-nights-1' }], albums: [{ id: 'amber-nights' }] };
  assert.equal(Sync.shouldIgnoreLibraryPayload(drive, demoScan), true);
  assert.equal(Sync.shouldIgnoreLibraryPayload(drive, { demo: true, scanning: false, tracks: [] }), true);
  assert.equal(Sync.shouldIgnoreLibraryPayload(null, demoScan), false);
  assert.equal(Sync.shouldIgnoreLibraryPayload(drive, { demo: false, scanning: true, tracks: drive.tracks, albums: drive.albums }), false);
  assert.equal(Sync.shouldShowDriveSearchOverlay(null, { driveConfigured: true, scanning: true, demo: false, tracks: [] }), true);
  assert.equal(Sync.shouldShowDriveSearchOverlay(drive, demoScan), false);
  assert.equal(Sync.formatScanProgress(null), 'Connecting to Google Drive…');
  assert.equal(Sync.formatScanProgress({ folders: 0, files: 0, queued: 1 }), 'Connecting to Google Drive…');
  assert.equal(Sync.formatScanProgress({ folders: 1581, files: 22057, queued: 650 }), '1,581 folders · 22,057 files found · 650 left');
  assert.equal(Sync.formatScanProgress({ folders: 2231, files: 26782, queued: 0 }), '2,231 folders · 26,782 files');
  assert.equal(Sync.formatScanProgress({ folders: 12, files: 0, queued: 0 }), 'Finishing up…');
  assert.equal(Sync.scanProgressPercent({ folders: 0, files: 0, queued: 0 }, true), 4);
  assert.equal(Sync.scanProgressPercent({ folders: 1581, queued: 650 }, true), Math.max(4, Math.min(96, (1581 / (1581 + 650)) * 100)));
  assert.equal(Sync.scanProgressPercent({ folders: 2231, queued: 0 }, true), 96);
  assert.equal(Sync.scanProgressPercent({ folders: 10, queued: 10 }, false), 100);
  assert.equal(Sync.scanBadgeLabel({ scanning: true, progress: { folders: 1581, files: 22057, queued: 650 } }), 'Checking Drive… 1,581 folders');
  assert.equal(Sync.scanBadgeLabel({ scanning: true, progress: { folders: 0, files: 0, queued: 1 } }), 'Checking Drive…');

  const store = {
    data: {},
    getItem(key) { return this.data[key] || null; },
    setItem(key, value) { this.data[key] = String(value); },
  };
  assert.equal(Sync.writeCachedDriveLibrary(drive, store), true);
  const cached = Sync.readCachedDriveLibrary(store);
  assert.equal(cached.demo, false);
  assert.equal(cached.tracks[0].id, 'trk-drive');
  store.setItem = () => { throw new Error('quota'); };
  assert.equal(Sync.writeCachedDriveLibrary(drive, store), false);
});

test('idle library reload skips unchanged scans and refreshes once after real changes', async () => {
  const Sync = require('../public/jukebox/library-sync');
  const loaded = {
    demo: false,
    mode: 'drive',
    albums: [{ id: 'alb-drive', title: 'Drive Album' }],
    tracks: [{ id: 'trk-drive', title: 'Drive Song' }],
  };
  const unchangedScan = { scanning: 0, changed: 0, tracks: 1, albums: 1, mode: 'drive', demo: false };
  const changedScan = { scanning: 0, changed: 1, tracks: 2, albums: 1, mode: 'drive', demo: false, addedTracks: 1 };
  const sameStatus = { scanning: false, tracks: 1, albums: 1, mode: 'drive', demo: false, scanCount: 9 };
  const grownStatus = { scanning: false, tracks: 2, albums: 1, mode: 'drive', demo: false, scanCount: 10 };
  const failedScan = { scanning: 0, ok: 0, error: 'Drive scan timed out', tracks: 1, albums: 1, mode: 'drive', demo: false };

  assert.equal(Sync.shouldReloadLibrary(loaded, unchangedScan, { fromScan: true }), false);
  assert.equal(Sync.shouldReloadLibrary(loaded, sameStatus, { fromLibraryEvent: true }), false);
  assert.equal(Sync.shouldReloadLibrary(loaded, sameStatus, { fromPoll: true }), false);
  assert.equal(Sync.shouldReloadLibrary(loaded, changedScan, { fromScan: true }), true);
  assert.equal(Sync.shouldReloadLibrary(loaded, grownStatus, { fromLibraryEvent: true }), true);
  assert.equal(Sync.shouldReloadLibrary(loaded, { scanning: 0, changed: 1, tracks: 1, albums: 1, mode: 'drive' }, { fromScan: true }), true);
  assert.equal(Sync.shouldReloadLibrary(loaded, sameStatus, { reconnect: true }), true);
  assert.equal(Sync.shouldReloadLibrary(loaded, failedScan, { fromScan: true }), false);
  assert.equal(Sync.shouldReloadLibrary(null, unchangedScan, { fromScan: true }), true);
  assert.equal(Sync.shouldReloadLibrary({ demo: false, mode: 'drive', tracks: [], albums: [] }, sameStatus, { fromLibraryEvent: true }), true);
  assert.equal(Sync.shouldReloadLibrary(loaded, { scanning: 1, tracks: 1, albums: 1 }, { fromScan: true }), false);
  assert.equal(Sync.shouldReloadLibrary(loaded, { scanning: false, tracks: 0, albums: 0, scanCount: 0 }, { fromLibraryEvent: true }), false);

  const js = await (await get('/jukebox/jukebox.js')).text();
  const remote = await (await get('/jukebox/remote.js')).text();
  assert.ok(js.includes('shouldReloadLibrary') && js.includes('maybeReloadLibrary') && js.includes('libraryNeedsSync'));
  assert.ok(remote.includes('shouldReloadLibrary') && remote.includes('maybeReloadLibrary') && remote.includes('libraryNeedsSync'));
  assert.equal(js.includes("sock.on('scan', info => {\n  applyLiveScan(info);\n  if (info && !info.scanning) loadLibrary({ silent: true });"), false);
  assert.equal(remote.includes('if (info && !info.scanning) load();'), false);
});

test('library scan exposes live Drive folder and file progress', async () => {
  const { Library } = require('../jukebox/library');
  let release;
  const seen = [];
  const lib = new Library({
    driveConfigured: true,
    scanDelayMs: 0,
    indexLibrary: async onProgress => {
      onProgress({ folders: 12, files: 40, queued: 8 });
      seen.push({ ...lib.status().progress, scanning: lib.scanning });
      await new Promise(resolve => { release = resolve; });
      onProgress({ folders: 20, files: 90, queued: 0 });
      seen.push({ ...lib.status().progress, scanning: lib.scanning });
      return {
        ok: 1,
        albums: [{ id: 'alb-drive', title: 'Drive Album', artist: 'Drive Artist', tracks: ['trk-drive'], trackCount: 1, cover: '' }],
        tracks: [{ id: 'trk-drive', title: 'Drive Song', artist: 'Drive Artist', album: 'Drive Album', albumId: 'alb-drive', cover: '', url: '/x' }],
        note: 'drive',
        files: 90,
      };
    },
  });
  const pending = lib.scan();
  for (let i = 0; i < 40 && !release; i++) await sleep(10);
  assert.equal(lib.scanning, true);
  assert.deepEqual(lib.status().progress, { folders: 12, files: 40, queued: 8 });
  release();
  await pending;
  assert.equal(lib.scanning, false);
  assert.equal(lib.status().progress, null);
  assert.equal(seen[0].folders, 12);
  assert.equal(seen[1].queued, 0);
});

test('jukebox page includes a live Drive scan progress readout', async () => {
  const page = await (await get('/jukebox')).text();
  assert.ok(page.includes('id="loadProgress"'));
  const js = await (await get('/jukebox/jukebox.js')).text();
  assert.ok(js.includes('formatScanProgress') && js.includes('/api/jukebox/status') && js.includes('scanProgressPercent'));
  const css = await (await get('/jukebox/jukebox.css')).text();
  assert.ok(css.includes('loadShimmer') && css.includes('.loadProgress'));
});

test('jukebox stylesheet keeps a filled portrait stage and compact chrome', async () => {
  const css = await (await get('/jukebox/jukebox.css')).text();
  assert.ok(css.includes('height:100dvh'));
  assert.ok(css.includes('flex:1 1 0'));
  assert.ok(css.includes('min-height:0'));
  assert.ok(css.includes('grid-template-columns:repeat(6,minmax(0,1fr))'));
  assert.ok(css.includes('#letters{display:flex;flex-wrap:wrap'));
  assert.ok(css.includes('flex:0 0 calc(50% - 6px)'));
  assert.ok(css.includes('.searchView .hit{') && css.includes('padding-inline:10px'));
  assert.ok(css.includes('.searchView .hit > div{min-width:0;padding-inline:4px;flex:0 0 auto}'));
  assert.ok(css.includes('.slot > div{min-width:0;overflow:hidden;padding-inline:8px}'));
  assert.ok(css.includes('.nowCard{padding:10px 12px;padding-inline:12px'));
});

async function unlockPlayer(player) {
  const unlocked = await new Promise(resolve => player.emit('control', { action: 'unlock', pw: PIN }, resolve));
  assert.equal(unlocked.ok, 1);
}

test('pressing Next with songs in the queue plays the next queued song and removes it from the queue', async () => {
  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await unlockPlayer(player);
    await new Promise(resolve => player.emit('control', { action: 'clear', pw: PIN }, resolve));
    const playing = await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'clear', pw: PIN }, resolve));
    const queued = await new Promise(resolve => player.emit('queue', { id: lib.tracks[1].id }, resolve));
    assert.equal(playing.ok, 1);
    assert.equal(queued.ok, 1);
    const before = await jukeStatus();
    assert.equal(before.state.now.id, lib.tracks[0].id);
    assert.equal(before.state.queue[0].id, lib.tracks[1].id);
    const skipped = await new Promise(resolve => player.emit('control', { action: 'skip', pw: PIN }, resolve));
    assert.equal(skipped.ok, 1);
    const after = await jukeStatus();
    assert.equal(after.state.now.id, lib.tracks[1].id);
    assert.equal(after.state.now.qid, queued.item.qid);
    assert.equal(after.state.queue.some(q => q.qid === queued.item.qid), false);
    assert.equal(after.state.playing, true);
    const httpSkip = await (await get('/api/jukebox/control', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': PIN }, body: JSON.stringify({ action: 'skip', pw: PIN }) })).json();
    assert.equal(httpSkip.ok, 1);
    assert.equal(httpSkip.state.now.qid, after.state.now.qid);
  } finally {
    player.close();
  }
});

test('pressing Next with an empty queue does nothing and does not play a library track', async () => {
  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await unlockPlayer(player);
    await new Promise(resolve => player.emit('control', { action: 'clear', pw: PIN }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'autoRandom', autoRandom: true, pw: PIN }, resolve));
    const playing = await new Promise(resolve => player.emit('queue', { id: lib.tracks[2].id, now: 1 }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'clear', pw: PIN }, resolve));
    assert.equal(playing.ok, 1);
    const before = await jukeStatus();
    assert.equal(before.state.now.id, lib.tracks[2].id);
    assert.equal(before.state.queue.length, 0);
    assert.equal(before.state.playing, true);
    await sleep(120);
    const mid = await jukeStatus();
    const skipped = await new Promise(resolve => player.emit('control', { action: 'skip', pw: PIN }, resolve));
    assert.equal(skipped.ok, 1);
    assert.equal(skipped.skipped, 0);
    const after = await jukeStatus();
    assert.equal(after.state.now.qid, before.state.now.qid);
    assert.equal(after.state.now.id, lib.tracks[2].id);
    assert.equal(after.state.playing, true);
    assert.equal(after.state.queue.length, 0);
    assert.ok(after.state.playhead + 0.001 >= mid.state.playhead);
    const httpSkip = await (await get('/api/jukebox/control', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': PIN }, body: JSON.stringify({ action: 'skip', pw: PIN }) })).json();
    assert.equal(httpSkip.ok, 1);
    assert.equal(httpSkip.skipped, 0);
    assert.equal(httpSkip.state.now.qid, before.state.now.qid);
    const libraryIds = new Set(lib.tracks.map(t => t.id));
    assert.equal(libraryIds.has(after.state.now.id), true);
    assert.equal(after.state.now.id, lib.tracks[2].id);
  } finally {
    player.close();
  }
});

function createFakeAudio() {
  const listeners = {};
  return {
    src: '',
    paused: true,
    volume: 1,
    currentTime: 0,
    duration: 12,
    dataset: {},
    preload: 'none',
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    removeAttribute(name) { if (name === 'src') this.src = ''; },
    getAttribute(name) { return name === 'src' ? this.src : null; },
    addEventListener(name, fn) { (listeners[name] ||= []).push(fn); },
    dispatch(name) { for (const fn of listeners[name] || []) fn(); },
  };
}

function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const rafs = new Map();
  return {
    now: () => now,
    schedule(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    unschedule(id) { timers.delete(id); },
    raf(fn) {
      const id = nextId++;
      rafs.set(id, fn);
      return id;
    },
    caf(id) { rafs.delete(id); },
    async advance(ms) {
      const target = now + ms;
      while (now < target) {
        now = Math.min(target, now + 16);
        const due = [...timers.entries()].filter(([, t]) => t.at <= now);
        for (const [id, t] of due) { timers.delete(id); t.fn(); }
        const frames = [...rafs.entries()];
        rafs.clear();
        for (const [, fn] of frames) fn(now);
        await Promise.resolve();
      }
    },
  };
}

test('double-tapping a queued song switches playback immediately and leaves Next responsive', async () => {
  const { createPlayer } = require('../public/jukebox/player');
  const clock = createFakeClock();
  const audioA = createFakeAudio();
  const audioB = createFakeAudio();
  const player = createPlayer({
    audioA, audioB,
    now: clock.now,
    raf: clock.raf,
    caf: clock.caf,
    schedule: clock.schedule,
    unschedule: clock.unschedule,
  });
  const songA = { qid: 'qid-a', url: '/a.wav', title: 'Witch Doctor' };
  const songB = { qid: 'qid-b', url: '/b.wav', title: "Don't" };
  const songC = { qid: 'qid-c', url: '/c.wav', title: 'Next Up' };

  await player.sync({ now: songA, playing: true, volume: 0.85, muted: false, crossfade: 7 });
  assert.equal(player.currentEl().dataset.qid, 'qid-a');
  assert.equal(player.currentEl().paused, false);

  player.prime(songB);
  const switching = player.sync({ now: songB, playing: true, volume: 0.85, muted: false, crossfade: 7 }, { cut: true });
  await switching;
  assert.equal(player.currentQid(), 'qid-b');
  assert.equal(player.currentEl().dataset.qid, 'qid-b');
  assert.equal(player.currentEl().paused, false);
  await clock.advance(400);
  assert.equal(player.isFading(), false);
  assert.equal(player.currentEl().dataset.qid, 'qid-b');
  assert.equal(player.currentEl().paused, false);
  assert.equal(audioA.paused && audioB.paused, false);
  const live = player.currentEl();
  const idle = player.otherEl();
  assert.equal(live.paused, false);
  assert.equal(idle.paused, true);
  assert.ok(live.volume > 0.8);

  player.prime(songC);
  await player.sync({ now: songC, playing: true, volume: 0.85, muted: false, crossfade: 7 }, { cut: true });
  await clock.advance(400);
  assert.equal(player.isFading(), false);
  assert.equal(player.currentEl().dataset.qid, 'qid-c');
  assert.equal(player.currentEl().paused, false);

  player.prime(songB);
  const first = player.sync({ now: songB, playing: true, volume: 0.85, muted: false, crossfade: 7 }, { cut: true });
  player.prime(songA);
  const second = player.sync({ now: songA, playing: true, volume: 0.85, muted: false, crossfade: 7 }, { cut: true });
  await Promise.all([first, second]);
  await clock.advance(400);
  assert.equal(player.isFading(), false);
  assert.equal(player.currentEl().dataset.qid, 'qid-a');
  assert.equal(player.currentEl().paused, false);
});

test('player reports audio errors so the queue can skip a failed track', async () => {
  const { createPlayer } = require('../public/jukebox/player');
  const clock = createFakeClock();
  const audioA = createFakeAudio();
  const audioB = createFakeAudio();
  const errors = [];
  const player = createPlayer({
    audioA, audioB,
    now: clock.now,
    raf: clock.raf,
    caf: clock.caf,
    schedule: clock.schedule,
    unschedule: clock.unschedule,
    onError(info) { errors.push(info); },
  });
  await player.sync({ now: { qid: 'qid-fail', url: '/missing.mp3' }, playing: true, volume: 0.8, crossfade: 0 });
  assert.equal(player.currentEl().preload, 'none');
  player.currentEl().dispatch('error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].qid, 'qid-fail');
});

test('player recovers if play() fails during a queued switch', async () => {
  const { createPlayer } = require('../public/jukebox/player');
  const clock = createFakeClock();
  const audioA = createFakeAudio();
  const audioB = createFakeAudio();
  let failNext = false;
  audioB.play = function () {
    if (failNext) { this.paused = true; return Promise.reject(new Error('NotAllowedError')); }
    this.paused = false;
    return Promise.resolve();
  };
  const player = createPlayer({
    audioA, audioB,
    now: clock.now,
    raf: clock.raf,
    caf: clock.caf,
    schedule: clock.schedule,
    unschedule: clock.unschedule,
    onNeedGesture() {},
  });
  await player.sync({ now: { qid: 'qid-a', url: '/a.wav' }, playing: true, volume: 0.8, crossfade: 4 });
  failNext = true;
  await player.sync({ now: { qid: 'qid-b', url: '/b.wav' }, playing: true, volume: 0.8, crossfade: 4 }, { cut: true });
  await clock.advance(400);
  assert.equal(player.isFading(), false);
  failNext = false;
  await player.sync({ now: { qid: 'qid-c', url: '/c.wav' }, playing: true, volume: 0.8, crossfade: 4 }, { cut: true });
  await clock.advance(400);
  assert.equal(player.currentQid(), 'qid-c');
  assert.equal(player.isFading(), false);
});

test('years browse lists decades first, then years, and skips garbage years', () => {
  const { Library, buildYearBrowseItems, validMusicYear, decadeLabel } = require('../jukebox/library');
  assert.equal(validMusicYear(6240), 0);
  assert.equal(validMusicYear(1978), 1978);
  assert.equal(decadeLabel(2014), '2010-2019');
  const grouped = buildYearBrowseItems([
    { id: 'a', year: 2014, albumId: 'alb-a', cover: 'a' },
    { id: 'b', year: 1999, albumId: 'alb-b', cover: 'b' },
    { id: 'c', year: 6240, albumId: 'alb-c', cover: 'c' },
    { id: 'd', year: 2011, albumId: 'alb-d', cover: 'd' },
    { id: 'e', year: 2014, albumId: 'alb-e', cover: 'e' },
  ], []);
  assert.deepEqual(grouped.map(item => item.title), ['2010-2019', '1990-1999', '2014', '2011', '1999']);
  assert.equal(grouped.some(item => String(item.title).includes('6240')), false);
  const lib = new Library();
  lib.rebuild();
  const years = lib.browse({ view: 'years' });
  const decadeIdx = years.findIndex(item => item.type === 'decade');
  const yearIdx = years.findIndex(item => item.type === 'year');
  assert.ok(decadeIdx >= 0 && yearIdx > decadeIdx);
  assert.equal(years.filter(item => item.type === 'decade').every((item, i, arr) => i === 0 || arr[i - 1].year >= item.year), true);
  assert.equal(years.filter(item => item.type === 'year').every((item, i, arr) => i === 0 || arr[i - 1].year >= item.year), true);
  const decadeTracks = lib.browse({ view: 'years', group: '2010-2019' });
  assert.ok(decadeTracks.length >= 1);
  const yearTracks = require('../jukebox/library').tracksForYearGroup(lib.tracks, lib.albums, '2012');
  assert.ok(yearTracks.length >= 1);
  assert.equal(yearTracks.every(t => Number(t.year) === 2012), true);
});

test('browse pagination and letter filters stay stable for bar views', async () => {
  const artists = await (await get('/api/jukebox/browse?view=artists')).json();
  const songs = await (await get('/api/jukebox/browse?view=songs')).json();
  const genres = await (await get('/api/jukebox/browse?view=genres')).json();
  const years = await (await get('/api/jukebox/browse?view=years')).json();
  assert.ok(artists.items.length >= 10);
  assert.ok(songs.items.length >= 16);
  assert.ok(genres.items.length >= 4);
  assert.ok(years.items.length >= 8);
  const page = songs.items.slice(0, 16);
  assert.equal(page.length, 16);
  assert.ok(page[0].duration);
  const letter = await (await get('/api/jukebox/browse?view=songs&letter=A')).json();
  assert.equal(letter.items.every(item => String(item.title || '').toUpperCase().startsWith('A')), true);
  const js = await (await get('/jukebox/jukebox.js')).text();
  assert.ok(js.includes("BAR_VIEWS") && js.includes('innerWidth <= 640 ? 8 : 16'));
  const css = await (await get('/jukebox/jukebox.css')).text();
  assert.ok(css.includes('grid-auto-flow:column') && css.includes('repeat(8,minmax(0,1fr))'));
});

test('saved playlists support create, save, edit, load, and persist', async () => {
  const lib = await (await get('/api/jukebox/library')).json();
  const ids = lib.tracks.slice(0, 4).map(t => t.id);
  const created = await (await get('/api/jukebox/playlists', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Friday Night', trackIds: ids.slice(0, 2) }),
  })).json();
  assert.equal(created.ok, 1);
  assert.equal(created.playlist.name, 'Friday Night');
  assert.equal(created.playlist.tracks.length, 2);
  const id = created.playlist.id;
  const renamed = await (await get('/api/jukebox/playlists/' + id, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Saturday Night' }),
  })).json();
  assert.equal(renamed.playlist.name, 'Saturday Night');
  const added = await (await get('/api/jukebox/playlists/' + id + '/tracks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackIds: [ids[2]] }),
  })).json();
  assert.equal(added.playlist.tracks.length, 3);
  const moved = await (await get('/api/jukebox/playlists/' + id + '/move', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 2, to: 0 }),
  })).json();
  assert.equal(moved.playlist.tracks[0].id, ids[2]);
  const removed = await (await get('/api/jukebox/playlists/' + id + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ index: 1 }),
  })).json();
  assert.equal(removed.playlist.tracks.length, 2);
  const shuffled = await (await get('/api/jukebox/playlists/' + id + '/shuffle', { method: 'POST' })).json();
  assert.equal(shuffled.playlist.tracks.length, 2);
  const listed = await (await get('/api/jukebox/playlists')).json();
  assert.equal(listed.playlists.some(p => p.id === id && p.name === 'Saturday Night'), true);
  const loaded = await (await get('/api/jukebox/playlists/' + id + '/load', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'queue' }),
  })).json();
  assert.equal(loaded.ok, 1);
  const played = await get('/api/jukebox/playlists/' + id + '/load', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': PIN },
    body: JSON.stringify({ mode: 'play', pw: PIN }),
  });
  assert.equal(played.status, 200);
  const fromQueue = await (await get('/api/jukebox/playlists', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'From Queue', fromQueue: true }),
  })).json();
  assert.equal(fromQueue.ok, 1);
  assert.ok(fromQueue.playlist.tracks.length >= 1);
  const cleared = await (await get('/api/jukebox/playlists/' + id + '/clear', { method: 'POST' })).json();
  assert.equal(cleared.playlist.tracks.length, 0);
  const deleted = await (await get('/api/jukebox/playlists/' + id, { method: 'DELETE' })).json();
  assert.equal(deleted.ok, 1);
  const missing = await get('/api/jukebox/playlists/' + id);
  assert.equal(missing.status, 404);
  const disk = JSON.parse(require('node:fs').readFileSync(PLAYLISTS, 'utf8'));
  assert.equal(disk.playlists.some(p => p.name === 'From Queue'), true);
});

test('song options wait time, delete, play now, and play as next', async () => {
  const { queueWaitSeconds, formatWait } = require('../jukebox/wait');
  const waitState = {
    now: { qid: 'now', duration: 200 },
    playing: true,
    playhead: 20,
    playheadAt: 1000,
    queue: [
      { qid: 'q1', duration: 100 },
      { qid: 'q2', duration: 80 },
    ],
  };
  assert.equal(queueWaitSeconds(waitState, 'now', 1000), 0);
  assert.equal(queueWaitSeconds(waitState, 'q1', 1000), 180);
  assert.equal(queueWaitSeconds(waitState, 'q2', 1000), 280);
  assert.equal(formatWait(112), '01:52');

  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
    await new Promise(resolve => player.emit('queue', { id: lib.tracks[1].id }, resolve));
    await new Promise(resolve => player.emit('queue', { id: lib.tracks[2].id }, resolve));
    await new Promise(resolve => player.emit('queue', { id: lib.tracks[3].id }, resolve));
    const before = await jukeStatus();
    assert.ok(before.state.queue.length >= 3);
    assert.equal(typeof before.state.queue[0].eta, 'number');
    assert.ok(before.state.queue[1].eta >= before.state.queue[0].eta);
    const third = before.state.queue[2];
    const moved = await new Promise(resolve => player.emit('playNext', { qid: third.qid }, resolve));
    assert.equal(moved.ok, 1);
    const afterNext = await jukeStatus();
    assert.equal(afterNext.state.queue[0].qid, third.qid);
    assert.equal(afterNext.state.now.id, lib.tracks[0].id);
    const httpNext = await (await get('/api/jukebox/queue/play-next', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qid: afterNext.state.queue[1].qid }),
    })).json();
    assert.equal(httpNext.ok, 1);
    assert.equal(httpNext.state.queue[0].qid, afterNext.state.queue[1].qid);
    const playTarget = httpNext.state.queue[1];
    const previousNow = httpNext.state.now;
    const played = await new Promise(resolve => player.emit('playQueue', { qid: playTarget.qid }, resolve));
    assert.equal(played.ok, 1);
    const afterPlay = await jukeStatus();
    assert.equal(afterPlay.state.now.qid, playTarget.qid);
    assert.equal(afterPlay.state.queue[0].id, previousNow.id);
    const victim = afterPlay.state.queue[afterPlay.state.queue.length - 1];
    const removed = await new Promise(resolve => player.emit('removeQueue', { qid: victim.qid }, resolve));
    assert.equal(removed.ok, 1);
    const afterDelete = await jukeStatus();
    assert.equal(afterDelete.state.queue.some(q => q.qid === victim.qid), false);
  } finally {
    player.close();
  }
});

test('player failed event skips the stuck track without a host PIN', async () => {
  await waitIdle();
  const lib = await (await get('/api/jukebox/library')).json();
  const player = io(B + '/jukebox', { transports: ['websocket'] });
  const remote = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    await new Promise((resolve, reject) => { player.on('connect', resolve); player.on('connect_error', reject); });
    await new Promise((resolve, reject) => { remote.on('connect', resolve); remote.on('connect_error', reject); });
    await new Promise(resolve => player.emit('hello', { role: 'player', name: 'Kiosk' }, resolve));
    await new Promise(resolve => remote.emit('hello', { role: 'remote', name: 'Phone' }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'unlock', pw: PIN }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'clear', pw: PIN }, resolve));
    await new Promise(resolve => player.emit('control', { action: 'autoRandom', autoRandom: false, pw: PIN }, resolve));
    for (let i = 0; i < 8; i++) {
      const st = await jukeStatus();
      if (!st.state.now) break;
      await new Promise(resolve => player.emit('failed', { qid: st.state.now.qid }, resolve));
    }
    const first = await new Promise(resolve => player.emit('queue', { id: lib.tracks[0].id, now: 1 }, resolve));
    const second = await new Promise(resolve => player.emit('queue', { id: lib.tracks[1].id }, resolve));
    assert.equal(first.ok, 1);
    assert.equal(second.ok, 1);
    const denied = await new Promise(resolve => remote.emit('failed', { qid: first.item.qid }, resolve));
    assert.equal(denied.ok, 0);
    const skipped = await new Promise(resolve => player.emit('failed', { qid: first.item.qid }, resolve));
    assert.equal(skipped.ok, 1);
    assert.equal(skipped.advanced, 1);
    const afterSkip = await jukeStatus();
    assert.equal(afterSkip.state.now.qid, second.item.qid);
    assert.equal(afterSkip.state.now.id, lib.tracks[1].id);
    assert.equal(afterSkip.state.playing, true);
    const cleared = await new Promise(resolve => player.emit('failed', { qid: afterSkip.state.now.qid }, resolve));
    assert.equal(cleared.ok, 1);
    const afterClear = await jukeStatus();
    assert.equal(afterClear.state.now, null);
    assert.equal(afterClear.state.playing, false);
    const again = await new Promise(resolve => player.emit('queue', { id: lib.tracks[2].id, now: 1 }, resolve));
    const stopped = await new Promise(resolve => player.emit('failed', { qid: again.item.qid, stop: 1 }, resolve));
    assert.equal(stopped.ok, 1);
    assert.equal(stopped.stopped, 1);
    const afterStop = await jukeStatus();
    assert.equal(afterStop.state.now.id, lib.tracks[2].id);
    assert.equal(afterStop.state.playing, false);
  } finally {
    player.close();
    remote.close();
  }
});

test('jukebox socket join reports the ready library instead of an empty catalog', async () => {
  await waitIdle();
  const st = await jukeStatus();
  const sock = io(B + '/jukebox', { transports: ['websocket'] });
  try {
    const payload = await new Promise((resolve, reject) => {
      sock.on('library', resolve);
      sock.on('connect_error', reject);
    });
    assert.equal(payload.tracks, st.tracks);
    assert.ok(payload.tracks >= 18);
    assert.ok(payload.scanCount >= 1);
  } finally {
    sock.close();
  }
});

test('existing casino root still redirects', async () => {
  const root = await get('/');
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/casino');
});
