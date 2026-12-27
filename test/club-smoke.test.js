// TriCity Club smoke: routes, casino untouched, socket queue, guide-vocal latch.
const test = require('node:test'), { describe } = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http'), zlib = require('node:zlib');
const { io } = require('socket.io-client');
const PORT = 4500 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv, catalogSongs = [];
const STATE = path.join('/tmp', 'club-state-' + PORT + '-' + process.pid + '.json');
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
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, RENDER_GIT_COMMIT: 'abc1234567', CLUB_STATE_PATH: STATE }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 120; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  for (let i = 0; i < 80; i++) {
    try {
      const cat = await (await fetch(B + '/api/club/catalog')).json();
      if (cat.songs && cat.songs.length >= 5537) { catalogSongs = cat.songs; return; }
    } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });
const get = (p, o) => fetch(B + p, { redirect: 'manual', ...o });

test('casino root and club routes', async () => {
  const root = await get('/'); assert.equal(root.status, 302); assert.equal(root.headers.get('location'), '/casino');
  for (const p of ['/casino', '/club', '/host/club', '/club/play', '/host/karaoke', '/host/dj', '/stage', '/stage?pin=1234', '/k/1234']) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control') || '', /no-store/);
  }
  const club = await (await get('/club')).text();
  assert.ok(club.includes('TRICITY CLUB') && club.includes('KARAOKEE') && club.includes('ENTER AS') && club.includes('/host/club') && club.includes('/club/play'));
  assert.ok(club.includes('club-entrance-wide.jpg') && club.includes('club-entrance-tall.jpg'));
  const guest = await (await get('/club/play')).text();
  assert.ok(!guest.includes('/host/dj'), 'guest page must not link the DJ mixer');
  assert.ok(guest.includes('Mic ON') && guest.includes('Waiting for host approval') === false);
  assert.ok(guest.includes('id=micBtn') && guest.includes('micStatus'));
  const dj = await (await get('/host/dj')).text();
  assert.ok(dj.includes('DeckCraft Pro'), 'host DJ route serves DeckCraft Pro');
  assert.ok(dj.includes('/host/dj/assets/') && dj.includes('host-gate'));
  const karaokeHtml = await (await get('/host/karaoke')).text();
  assert.ok(karaokeHtml.includes('SONG REQUESTS') && karaokeHtml.includes('pendingRequests'));
  assert.ok(karaokeHtml.includes('id=stageLink') && karaokeHtml.includes('href=/stage'));
  const karaokeJs = await (await get('/club/karaoke.js')).text();
  assert.ok(karaokeJs.includes('/stage?pin='), 'Host Studio Stage button should pass the active room PIN');
  const stageHtml = await (await get('/stage')).text();
  assert.ok(stageHtml.includes('id=stageJoin') && stageHtml.includes('Scan to Join'));
  assert.ok(stageHtml.includes('id=stageQr') && stageHtml.includes('id=stagePin') && stageHtml.includes('id=stageJoinUrl'));
  const stageJs = await (await get('/club/stage.js')).text();
  assert.ok(stageJs.includes('stage:watch') && stageJs.includes('/api/qr?u=') && stageJs.includes('/k/'));
  assert.ok(stageJs.includes("get('pin')") && stageJs.includes('s.pin'));
  assert.ok(!dj.includes('/club/dj.js'), 'legacy custom mixer is not served at /host/dj');
  for (const w of ['deck-processor.js', 'bitcrush-processor.js', 'recorder-processor.js']) {
    const wr = await get('/host/dj/worklets/' + w);
    assert.equal(wr.status, 200, '/host/dj/worklets/' + w);
    const body = await wr.text();
    assert.ok(body.length > 40, w + ' should not be empty');
  }
  for (const asset of [
    '/host/dj/manual/console-overview.png',
    '/host/dj/manual/deck-controls.png',
    '/host/dj/manual/topbar-drawers.png',
    '/host/dj/manual/mixer-fx.png',
    '/host/dj/manual/videos/index.json',
    '/host/dj/manual/videos/video-automix.mp4',
    '/host/dj/manual/videos/video-play.mp4',
    '/host/dj/manual/videos/video-onedrive.mp4',
    '/host/dj/manifest.webmanifest',
    '/host/dj/icons/icon-192.png',
  ]) {
    const ar = await fetch(B + asset);
    assert.equal(ar.status, 200, asset);
    const buf = Buffer.from(await ar.arrayBuffer());
    assert.ok(buf.length > 40, asset + ' should not be empty');
  }
  const builtJs = require('node:fs').readdirSync(path.join(__dirname, '../public/host-dj/assets')).find(f => f.endsWith('.js'));
  const built = require('node:fs').readFileSync(path.join(__dirname, '../public/host-dj/assets', builtJs), 'utf8');
  assert.ok(built.includes('/host/dj/') && built.includes('worklets/deck-processor.js'), 'worklets resolve under /host/dj/');
  assert.ok(built.includes('manual/videos/') && built.includes('/manual/console-overview.png'), 'manual assets resolve under /host/dj/');
  assert.ok(!built.includes('serviceWorker.register'), 'embedded DeckCraft must not register a service worker');
  assert.ok(dj.includes('← TriCity Club') && dj.includes('/host/club'));
  assert.equal((await get('/host-dj/')).status, 404);
  assert.equal((await get('/club/art/club-entrance-wide.jpg')).status, 200);
  assert.equal((await get('/club/art/club-entrance-tall.jpg')).status, 200);
  const cat = await (await get('/api/club/catalog')).json();
  assert.ok(cat.songs.length === 14102, 'catalog should include 4 studio, 14,093 library songs (Top 300/year 1972-2026), and 5 demo songs');
  assert.equal(cat.songs[0].id, 'south-of-the-water');
  assert.equal(cat.songs[0].source, 'studio');
  assert.equal(cat.songs[0].stems, true);
  assert.equal(cat.songs[3].id, 'over-the-top');
  assert.equal(cat.songs.filter(s => s.source === 'studio').length, 4);
  assert.equal(cat.songs.filter(s => s.source === 'drive-catalog').length, 500);
  assert.equal(cat.songs.filter(s => s.source === 'billboard').length, 13593);
  assert.equal(cat.songs.filter(s => s.source === 'demo').length, 5);
  const billboard = cat.songs.filter(s => s.source === 'billboard');
  assert.ok(billboard.every(s => s.chartYear && s.chartRank && s.decade && s.genre && s.youtubeQuery));
  const years = new Set(billboard.map(s => s.chartYear));
  assert.equal(Math.min(...years), 1970);
  assert.equal(Math.max(...years), 2026);
  assert.equal(years.size, 57);
  const yearHits = y => cat.songs.filter(s => s.chartYear === y || (s.chartYears || []).includes(y)).length;
  assert.ok(yearHits(1970) >= 90);
  assert.ok(yearHits(2026) >= 250, 'Top 300 expansion should add 1972-2026 ranks 101-300');
  const top300 = cat.songs.filter(s => s.chartTier === 'top300');
  assert.equal(top300.length, 8565);
  assert.ok(top300.every(s => s.source === 'billboard' && s.chartRank >= 101 && s.chartRank <= 300 && s.chartYear >= 1972 && s.chartYear <= 2026));
  assert.equal(cat.library.sheetUrl, 'https://docs.google.com/spreadsheets/d/1FgokOaErJdmFUH6wnqMPDCv6vLauWEaFQsqJLl-4DAs/edit');
  assert.ok(billboard.some(s => s.chartYear === 1970 && s.id.startsWith('bb-1970-')));
  assert.ok(billboard.some(s => s.chartYear === 2026 && s.id.startsWith('bb-2026-')));
  const decade = await (await get('/api/club/catalog?decade=1980s')).json();
  assert.ok(decade.songs.length >= 1);
  assert.ok(decade.songs.every(s => s.decade === '1980s'));
  const hot = await (await get('/api/club/catalog?source=billboard')).json();
  assert.equal(hot.songs.length, 13593);
  const hot300 = await (await get('/api/club/catalog?source=billboard-top-300')).json();
  assert.equal(hot300.songs.length, 13593);
  const plain = await rawGet('/api/club/catalog', { 'Accept-Encoding': 'identity' });
  assert.equal(plain.status, 200);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.match(String(plain.headers.vary || ''), /Accept-Encoding/i);
  assert.ok(plain.headers.etag);
  const gz = await rawGet('/api/club/catalog', { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.status, 200);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.match(String(gz.headers.vary || ''), /Accept-Encoding/i);
  assert.equal(gz.headers.etag, plain.headers.etag);
  assert.ok(gz.body.length < plain.body.length * 0.4, 'gzip catalog should be far smaller than raw JSON');
  const inflated = JSON.parse(zlib.gunzipSync(gz.body).toString('utf8'));
  assert.equal(inflated.songs.length, cat.songs.length);
  const cached = await rawGet('/api/club/catalog', { 'Accept-Encoding': 'gzip', 'If-None-Match': gz.headers.etag });
  assert.equal(cached.status, 304);
  assert.match(cat.songs[0].guide, /^https:\/\/.+\/club\/songs\//);
  assert.equal((await fetch(cat.songs[0].guide)).status, 200);
  for (const id of ['south-of-the-water', 'milk-cow-blues', 'im-alright', 'over-the-top']) {
    for (const file of ['instrumental.mp3', 'vocals.mp3', 'lyrics.lrc']) {
      const r = await fetch(B + '/club/songs/' + id + '/' + file);
      assert.equal(r.status, 200, '/club/songs/' + id + '/' + file);
    }
    const lrc = await (await fetch(B + '/club/songs/' + id + '/lyrics.lrc')).text();
    assert.match(lrc, /\[\d{2}:\d{2}\.\d{2}\]/);
  }
  const journey = await (await get('/api/club/catalog?q=journey&genre=Classic%20Rock')).json();
  assert.ok(journey.songs.length >= 1);
  assert.ok(journey.songs.every(s => /journey/i.test(s.artist + s.title) && s.genre === 'Classic Rock'));
  const top = cat.songs.find(s => s.id === 'na-001-dont-stop-believin');
  assert.equal(top.artist, 'Journey');
  assert.equal(top.youtubeQuery.includes('karaoke'), true);
  const yt = await (await get('/api/club/youtube-search?q=' + encodeURIComponent(top.youtubeQuery))).json();
  assert.equal(yt.ok, 1, yt.error);
  assert.ok(yt.best && /^[\w-]{11}$/.test(yt.best), 'youtube-search should resolve a video id');
  assert.ok((yt.results || []).length >= 1);
  const driveDenied = await get('/api/club/drive-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(driveDenied.status, 401);
  const drive = await (await get('/api/club/drive-sync', { method: 'POST', headers: { 'x-host-pin': PIN, 'Content-Type': 'application/json' }, body: '{}' })).json();
  assert.equal(drive.ok, 1);
  assert.equal(drive.folderId, '1bDYLrU2vQ7sBy1zT284Uu1xCdUb_fak9');
  if (drive.private) assert.match(drive.note, /Anyone with the link can view/);
  const rtc = await (await get('/api/club/rtc/status')).json();
  assert.equal(rtc.fallback, true);
});

describe('club session', { concurrency: 1 }, () => {
test('stage receives the room PIN and join QR target', async () => {
  const host = io(B + '/club', { transports: ['websocket'] });
  const stage = io(B + '/club', { transports: ['websocket'] });
  try {
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1); assert.match(auth.pin, /^\d{4}$/);
    const watched = await new Promise(res => stage.emit('stage:watch', {}, res));
    assert.equal(watched.ok, 1, watched.error);
    assert.equal(watched.state.pin, auth.pin);
    assert.equal(watched.pin, auth.pin);
    assert.equal(watched.joinPath, '/k/' + auth.pin);
    const live = await new Promise(res => { stage.once('state', res); host.emit('host:ticker', { text: 'stage-join' }, () => {}); });
    assert.equal(live.pin, auth.pin);
    const join = B + '/k/' + auth.pin;
    const qr = await get('/api/qr?u=' + encodeURIComponent(join));
    assert.equal(qr.status, 200);
    assert.match(qr.headers.get('content-type') || '', /svg/);
    const svg = await qr.text();
    assert.match(svg, /<svg/i);
    const pinPage = await get('/stage?pin=' + auth.pin);
    assert.equal(pinPage.status, 200);
    const guestJoin = await get('/k/' + auth.pin);
    assert.equal(guestJoin.status, 200);
  } finally { host.close(); stage.close(); }
});

test('socket room, queue, rotation, singalong', async () => {
  const host = io(B + '/club', { transports: ['websocket'] });
  const guest = io(B + '/club', { transports: ['websocket'] });
  try {
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1); assert.match(auth.pin, /^\d{4}$/);
    const song = catalogSongs[0];
    const joined = await new Promise(res => guest.emit('guest:join', { pin: auth.pin, name: 'Ada' + PORT }, res));
    assert.equal(joined.ok, 1, joined.error);
    const req = await new Promise(res => guest.emit('guest:request', { song }, res));
    assert.equal(req.ok, 1);
    assert.equal(req.item.status, 'pending');
    const approved = await new Promise(res => host.emit('host:queue:approve', { id: req.item.id }, res));
    assert.equal(approved.ok, 1, approved.error);
    await new Promise(res => host.emit('host:next', {}, res));
    const sing = await new Promise(res => host.emit('host:guest:singalong', { id: joined.id, on: true }, res));
    assert.equal(sing.ok, 1);
    const preset = await new Promise(res => host.emit('host:preset', { preset: 'solo' }, res));
    assert.equal(preset.ok, 1);
    const mixer = await new Promise(res => host.emit('host:mixer', { guide: 0.7, guideLatched: false }, res));
    assert.equal(mixer.ok, 1);
  } finally { host.close(); guest.close(); }
});

test('render blueprint keeps tricity-club on the free plan', async () => {
  const y = require('node:fs').readFileSync(path.join(__dirname, '../render.yaml'), 'utf8');
  const club = y.split('name: tricity-club')[1] || '';
  assert.match(club, /plan: free/);
  assert.doesNotMatch(club, /plan: (starter|standard|pro)/);
  assert.doesNotMatch(y, /type: pspg|postgres/);
});

test('karaoke scoring uses the casino quiz point band and leaderboard', async () => {
  const Score = require('../club/score');
  const Quiz = require('../quiz/server')({ io: { of: () => ({ on() {} }) }, pwOk: () => false });
  assert.equal(Score.pts(0), Quiz.pts(0));
  assert.equal(Score.pts(20000), Quiz.pts(20000));
  assert.equal(Score.qualityPts(1), 100);
  assert.equal(Score.qualityPts(0), 10);
  const rows = Score.board({
    a: { id: 'a', name: 'Ada', score: 80, joined: 2 },
    b: { id: 'b', name: 'Bea', score: 100, joined: 3 },
    c: { id: 'c', name: 'Cy', score: 80, joined: 1 },
  });
  assert.deepEqual(rows.map(r => [r.rank, r.name, r.score, r.badge]), [[1, 'Bea', 100, '🥇'], [2, 'Cy', 80, '🥈'], [3, 'Ada', 80, '🥉']]);

  const host = io(B + '/club', { transports: ['websocket'] });
  const singer = io(B + '/club', { transports: ['websocket'] });
  const voter = io(B + '/club', { transports: ['websocket'] });
  try {
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1);
    const a = await new Promise(res => singer.emit('guest:join', { pin: auth.pin, name: 'Singer' + PORT }, res));
    const v = await new Promise(res => voter.emit('guest:join', { pin: auth.pin, name: 'Voter' + PORT }, res));
    assert.equal(a.ok, 1, a.error); assert.equal(v.ok, 1, v.error);
    const off = await new Promise(res => voter.emit('guest:vote', { stars: 5 }, res));
    assert.ok(off.error);
    await new Promise(res => host.emit('host:settings', { scoring: true }, res));
    const scoredReq = await new Promise(res => singer.emit('guest:request', { song: catalogSongs[0] }, res));
    assert.equal(scoredReq.ok, 1);
    assert.equal(scoredReq.item.status, 'pending');
    await new Promise(res => host.emit('host:queue:approve', { id: scoredReq.item.id }, res));
    await new Promise(res => host.emit('host:next', {}, res));
    await new Promise(res => host.emit('host:score:open', {}, res));
    const voted = await new Promise(res => voter.emit('guest:vote', { stars: 5 }, res));
    assert.equal(voted.ok, 1, voted.error);
    await new Promise(res => host.emit('host:pitch', { score: 100 }, res));
    const awarded = await new Promise(res => host.emit('host:award', {}, res));
    assert.equal(awarded.ok, 1, awarded.error);
    const st = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'score' }, () => {}); });
    assert.equal(st.scoring, true);
    assert.equal(st.leaderboard[0].name, 'Singer' + PORT);
    assert.equal(st.leaderboard[0].score, 100);
    assert.equal(st.leaderboard[0].rank, 1);
    assert.equal(st.lastAward.gained, 100);
    await new Promise(res => host.emit('host:finish', {}, res));
  } finally { host.close(); singer.close(); voter.close(); }
});
});

test('guest song requests stay pending until the host approves or declines', async () => {
  const host = io(B + '/club', { transports: ['websocket'] });
  const guest = io(B + '/club', { transports: ['websocket'] });
  try {
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1);
    const joined = await new Promise(res => guest.emit('guest:join', { pin: auth.pin, name: 'Req' + PORT }, res));
    assert.equal(joined.ok, 1, joined.error);
    const pendingReq = await new Promise(res => guest.emit('guest:request', { song: catalogSongs[0] }, res));
    assert.equal(pendingReq.ok, 1, pendingReq.error);
    assert.equal(pendingReq.item.status, 'pending');
    assert.equal(pendingReq.item.song.artist, catalogSongs[0].artist);
    assert.equal(pendingReq.item.song.source, 'studio');
    const afterRequest = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'pending-check' }, () => {}); });
    assert.ok(afterRequest.queue.some(q => q.id === pendingReq.item.id && q.status === 'pending'));
    assert.ok(!afterRequest.queue.some(q => q.id === pendingReq.item.id && (q.status === 'approved' || q.status === 'queued' || q.status === 'playing')));
    await new Promise(res => host.emit('host:next', {}, res));
    const afterNext = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'next-check' }, () => {}); });
    assert.ok(!afterNext.now || afterNext.now.id !== pendingReq.item.id);
    assert.ok(afterNext.queue.some(q => q.id === pendingReq.item.id && q.status === 'pending'));
    const hostAdd = await new Promise(res => host.emit('host:queue:add', { song: catalogSongs[1] || catalogSongs[0] }, res));
    assert.equal(hostAdd.ok, 1, hostAdd.error);
    const afterHostAdd = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'host-add' }, () => {}); });
    assert.ok(afterHostAdd.queue.some(q => q.name === 'Host' && q.status === 'approved'));
    const topSong = catalogSongs.find(s => s.source === 'drive-catalog');
    const declined = await new Promise(res => guest.emit('guest:request', { song: topSong }, res));
    assert.equal(declined.ok, 1, declined.error);
    assert.equal(declined.item.status, 'pending');
    assert.equal(declined.item.song.artist, topSong.artist);
    assert.equal(declined.item.song.genre, topSong.genre);
    assert.equal(declined.item.song.decade, topSong.decade);
    assert.equal(declined.item.song.youtubeQuery, topSong.youtubeQuery);
    assert.equal(declined.item.song.crowdPleaser, !!topSong.crowdPleaser);
    assert.equal(declined.item.song.source, 'drive-catalog');
    const reject = await new Promise(res => host.emit('host:queue:reject', { id: declined.item.id }, res));
    assert.equal(reject.ok, 1, reject.error);
    const afterReject = await new Promise(res => { guest.once('state', res); host.emit('host:ticker', { text: 'reject-check' }, () => {}); });
    assert.ok(afterReject.queue.some(q => q.id === declined.item.id && q.status === 'rejected'));
    const approve = await new Promise(res => host.emit('host:queue:approve', { id: pendingReq.item.id }, res));
    assert.equal(approve.ok, 1, approve.error);
    const afterApprove = approve.state || await new Promise(res => { guest.once('state', res); host.emit('host:ticker', { text: 'approve-check' }, () => {}); });
    assert.ok(afterApprove.queue.some(q => q.id === pendingReq.item.id && q.status === 'approved'));
    const mic = await new Promise(res => guest.emit('guest:mic', { status: 'on', on: true, level: 0.4 }, res));
    assert.equal(mic.ok, 1, mic.error);
    const afterMic = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'mic-check' }, () => {}); });
    const row = afterMic.guests.find(g => g.id === joined.id);
    assert.equal(row.micStatus, 'on');
    const sing = await new Promise(res => host.emit('host:guest:singalong', { id: joined.id, on: true }, res));
    assert.equal(sing.ok, 1);
    const afterSlot = await new Promise(res => { guest.once('state', res); host.emit('host:ticker', { text: 'slot-check' }, () => {}); });
    assert.equal(afterSlot.guests.find(g => g.id === joined.id).singalong, true);
  } finally { host.close(); guest.close(); }
});

test('singerLeadMs and lyricOffsetMs persist, broadcast, and Auto-Sync clamps', async () => {
  const Sync = require('../club/sync');
  assert.equal(Sync.autoSyncLeadMs(187), 190);
  assert.equal(Sync.autoSyncLeadMs(4), 0);
  assert.equal(Sync.autoSyncLeadMs(812), 810);
  assert.equal(Sync.autoSyncLeadMs(2600), 2500);
  assert.equal(Sync.paDelayMs(400), 400);
  assert.equal(Sync.paDelayMs(-250), 0);
  assert.equal(Sync.voiceDelayMs(-250), 250);
  assert.equal(Sync.voiceDelayMs(400), 0);
  assert.equal(Sync.paPlayheadSec(1, 400, 0), 0.6);
  assert.equal(Sync.paPlayheadSec(0.2, 400, 0), 0);
  assert.equal(Sync.autoSyncLeadMs(-40), 0);
  assert.equal(Sync.SINGER_LEAD_MIN_MS, -5000);
  assert.equal(Sync.SINGER_LEAD_MAX_MS, 5000);
  assert.equal(Sync.LYRIC_OFFSET_MIN_MS, -10000);
  assert.equal(Sync.LYRIC_OFFSET_MAX_MS, 10000);
  assert.equal(Sync.clampSingerLeadMs(224), 224);
  assert.equal(Sync.clampSingerLeadMs(1), 1);
  assert.equal(Sync.clampSingerLeadMs(-1), -1);
  assert.equal(Sync.clampSingerLeadMs(1.4), 1);
  assert.equal(Sync.clampSingerLeadMs(1.6), 2);
  assert.equal(Sync.clampSingerLeadMs(1400), 1400);
  assert.equal(Sync.clampSingerLeadMs(6000), 5000);
  assert.equal(Sync.clampSingerLeadMs(-6400), -5000);
  assert.equal(Sync.clampSingerLeadMs(200 + 1), 201);
  assert.equal(Sync.clampSingerLeadMs(200 - 1), 199);
  assert.equal(Sync.clampLyricOffsetMs(40), 40);
  assert.equal(Sync.clampLyricOffsetMs(1), 1);
  assert.equal(Sync.clampLyricOffsetMs(-1), -1);
  assert.equal(Sync.clampLyricOffsetMs(1.4), 1);
  assert.equal(Sync.clampLyricOffsetMs(1.6), 2);
  assert.equal(Sync.clampLyricOffsetMs(-2600), -2600);
  assert.equal(Sync.clampLyricOffsetMs(12000), 10000);
  assert.equal(Sync.clampLyricOffsetMs(-12000), -10000);
  assert.equal(Sync.clampLyricOffsetMs(75 + 1), 76);
  assert.equal(Sync.clampLyricOffsetMs(75 - 1), 74);

  const karaokeHtml = await (await get('/host/karaoke')).text();
  assert.ok(karaokeHtml.includes('SYNC &amp; LATENCY') && karaokeHtml.includes('id=autoSyncBtn') && karaokeHtml.includes('id=singerLead') && karaokeHtml.includes('id=lyricOff'));
  assert.ok(karaokeHtml.includes('phone earbuds or sing from phone lyrics'));
  assert.ok(karaokeHtml.includes('cannot be reversed past 0 ms'));
  assert.ok(karaokeHtml.includes('id=singerLead type=range min=-5000 max=5000 step=1'));
  assert.ok(karaokeHtml.includes('id=lyricOff type=range min=-10000 max=10000 step=1'));
  assert.ok(karaokeHtml.includes('data-lead="-50">-50') && karaokeHtml.includes('data-lead="-10">-10') && karaokeHtml.includes('data-lead="-1">-1 ms'));
  assert.ok(karaokeHtml.includes('data-lead="1">+1 ms') && karaokeHtml.includes('data-lead="10">+10') && karaokeHtml.includes('data-lead="50">+50'));
  assert.ok(karaokeHtml.includes('data-lyric="-100">-100') && karaokeHtml.includes('data-lyric="-25">-25') && karaokeHtml.includes('data-lyric="-1">-1 ms'));
  assert.ok(karaokeHtml.includes('data-lyric="1">+1 ms') && karaokeHtml.includes('data-lyric="25">+25') && karaokeHtml.includes('data-lyric="100">+100'));
  assert.ok(!karaokeHtml.includes('>-1s<') && !karaokeHtml.includes('>+1s<'));
  const karaokeJs = await (await get('/club/karaoke.js')).text();
  assert.ok(karaokeJs.includes('SINGER_LEAD_MIN_MS = -5000') && karaokeJs.includes('SINGER_LEAD_MAX_MS = 5000'));
  assert.ok(karaokeJs.includes('LYRIC_OFFSET_MIN_MS = -10000') && karaokeJs.includes('LYRIC_OFFSET_MAX_MS = 10000'));
  assert.ok(karaokeJs.includes('const n = Math.round(+v);'));
  assert.ok(!karaokeJs.includes('/ 10) * 10') && !karaokeJs.includes('/ 25) * 25'));
  assert.ok(karaokeJs.includes("return sign + Math.abs(ms) + ' ms'"));
  assert.ok(karaokeJs.includes('clampSingerLeadMs(singerLeadMs() + (+b.dataset.lead))'));
  assert.ok(karaokeJs.includes('clampLyricOffsetMs(lyricOffsetMs() + (+b.dataset.lyric))'));
  assert.ok(karaokeJs.includes('applyHostSingerLead') && karaokeJs.includes('ytPaPlayhead') && karaokeJs.includes('hostPaPlayhead'));
  assert.ok(karaokeJs.includes('engine.setSingerLeadMs'));
  const engineJs = await (await get('/club/audio-engine.js')).text();
  assert.ok(engineJs.includes('createDelay(5)') && engineJs.includes('audiblePlayhead') && engineJs.includes('setSingerLeadMs'));
  assert.ok(engineJs.includes('this.musicBus.connect(this.musicDelay)') && engineJs.includes('this.singerBus.connect(this.singerDelay)'));
  const playJs = await (await get('/club/play.js')).text();
  assert.ok(playJs.includes('const n = Math.round(+v);'));
  assert.ok(!playJs.includes('/ 10) * 10') && !playJs.includes('/ 25) * 25'));
  assert.ok(playJs.includes('performancePlayhead') && playJs.includes('hostPerformancePlayhead') && playJs.includes('hostPaPlayhead'));
  const stageJs = await (await get('/club/stage.js')).text();
  assert.ok(stageJs.includes('stagePaPlayhead') && stageJs.includes('performancePlayhead'));
  const guestHtml = await (await get('/club/play')).text();
  assert.ok(guestHtml.includes('id=syncBadge') && guestHtml.includes('Earbud / Phone Audio') && guestHtml.includes('id=hearSongBtn'));
  const liveJs = await (await get('/club/live-audio.js')).text();
  assert.ok(liveJs.includes("latencyHint: 'interactive'") && liveJs.includes('playoutDelayHint') && liveJs.includes('jitterBufferTarget'));
  assert.ok(engineJs.includes("latencyHint: 'interactive'"));
  assert.ok(playJs.includes('enablePhoneSongAudio') && playJs.includes('hearSongBtn'));
  assert.ok(karaokeJs.includes('previewSingerLead') && karaokeJs.includes('ytForceSeek'));

  const host = io(B + '/club', { transports: ['websocket'] });
  const guest = io(B + '/club', { transports: ['websocket'] });
  const stage = io(B + '/club', { transports: ['websocket'] });
  try {
    const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
    assert.equal(auth.ok, 1);
    assert.equal(auth.state.settings.singerLeadMs, 0);
    assert.equal(auth.state.settings.lyricOffsetMs, 0);
    const joined = await new Promise(res => guest.emit('guest:join', { pin: auth.pin, name: 'Sync' + PORT }, res));
    assert.equal(joined.ok, 1, joined.error);
    const watched = await new Promise(res => stage.emit('stage:watch', {}, res));
    assert.equal(watched.ok, 1, watched.error);

    const guestSync = new Promise(res => guest.once('karaoke:sync', res));
    const stageSync = new Promise(res => stage.once('karaoke:sync', res));
    const guestState = new Promise(res => guest.once('state', res));
    const stageState = new Promise(res => stage.once('state', res));
    const synced = await new Promise(res => host.emit('host:sync', { singerLeadMs: 220, lyricOffsetMs: 75 }, res));
    assert.equal(synced.ok, 1, synced.error);
    assert.equal(synced.state.settings.singerLeadMs, 220);
    assert.equal(synced.state.settings.lyricOffsetMs, 75);
    assert.equal(synced.state.settings.lyricsOffset, 75);
    const gSync = await guestSync;
    const sSync = await stageSync;
    assert.equal(gSync.singerLeadMs, 220);
    assert.equal(gSync.lyricOffsetMs, 75);
    assert.equal(sSync.singerLeadMs, 220);
    assert.equal(sSync.lyricOffsetMs, 75);
    const gState = await guestState;
    const stState = await stageState;
    assert.equal(gState.settings.singerLeadMs, 220);
    assert.equal(stState.settings.lyricOffsetMs, 75);

    const held = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'sync-persist' }, () => {}); });
    assert.equal(held.settings.singerLeadMs, 220);
    assert.equal(held.settings.lyricOffsetMs, 75);

    const widened = await new Promise(res => host.emit('host:sync', { singerLeadMs: 1400, lyricOffsetMs: -2600 }, res));
    assert.equal(widened.state.settings.singerLeadMs, 1400);
    assert.equal(widened.state.settings.lyricOffsetMs, -2600);

    const jumped = await new Promise(res => host.emit('host:sync', { singerLeadMs: 1400 + 1, lyricOffsetMs: -2600 + 1 }, res));
    assert.equal(jumped.state.settings.singerLeadMs, 1401);
    assert.equal(jumped.state.settings.lyricOffsetMs, -2599);

    const oneMs = await new Promise(res => host.emit('host:sync', { singerLeadMs: 1, lyricOffsetMs: -1 }, res));
    assert.equal(oneMs.state.settings.singerLeadMs, 1);
    assert.equal(oneMs.state.settings.lyricOffsetMs, -1);
    const exactMs = await new Promise(res => host.emit('host:sync', { singerLeadMs: 221, lyricOffsetMs: 1201 }, res));
    assert.equal(exactMs.state.settings.singerLeadMs, 221);
    assert.equal(exactMs.state.settings.lyricOffsetMs, 1201);

    const clamped = await new Promise(res => host.emit('host:sync', { singerLeadMs: 6400, lyricOffsetMs: -12000 }, res));
    assert.equal(clamped.state.settings.singerLeadMs, 5000);
    assert.equal(clamped.state.settings.lyricOffsetMs, -10000);

    const auto = await new Promise(res => host.emit('host:sync', { autoSync: true, measuredMs: 187 }, res));
    assert.equal(auto.ok, 1, auto.error);
    assert.equal(auto.state.settings.singerLeadMs, 190);
    const autoHi = await new Promise(res => host.emit('host:sync', { autoSync: true, measuredMs: 940 }, res));
    assert.equal(autoHi.state.settings.singerLeadMs, 940);
    const autoCap = await new Promise(res => host.emit('host:sync', { autoSync: true, measuredMs: 2800 }, res));
    assert.equal(autoCap.state.settings.singerLeadMs, 2500);
    const autoLo = await new Promise(res => host.emit('host:sync', { autoSync: true, measuredMs: -12 }, res));
    assert.equal(autoLo.state.settings.singerLeadMs, 0);

    const ping = await new Promise(res => host.emit('karaoke:ping', { t: Date.now() }, res));
    assert.equal(ping.ok, 1);
  } finally { host.close(); guest.close(); stage.close(); }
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
