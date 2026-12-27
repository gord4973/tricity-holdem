// Offloaded media: URL helper, Render redirects, cache headers, @2x encoding, leftover manifests.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto');
const Media = require('../media-base');
const PORT = 4600 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT;
let srv;

test('mediaUrl encodes @2x and keeps manifests on Render paths', () => {
  assert.equal(Media.mediaUrl('/gorilla/media/v4/art/wheel@2x.webp'), Media.mediaBase() + '/gorilla/media/v4/art/wheel%402x.webp');
  assert.equal(Media.mediaUrl('/madness/art/BG@2x.webp?v=1'), Media.mediaBase() + '/madness/art/BG%402x.webp?v=1');
  assert.equal(Media.mediaUrl('/craps/voice/manifest.js'), '/craps/voice/manifest.js');
  assert.equal(Media.mediaUrl('/roulette/voice/manifest.js'), '/roulette/voice/manifest.js');
  assert.equal(Media.mediaUrl('/gorilla/media/manifest.json'), '/gorilla/media/manifest.json');
  assert.equal(Media.mediaUrl('/host/dj/manual/console-overview.png'), Media.mediaBase() + '/host-dj/manual/console-overview.png');
  assert.equal(Media.isOffloadedPath('/training/guides.js'), false);
  assert.equal(Media.isOffloadedPath('/training/2026-rvr-trim-sales-guide.pdf'), true);
  assert.match(Media.staticCacheControl('/tmp/style.css'), /max-age=86400/);
  assert.match(Media.staticCacheControl('/tmp/index.html'), /no-store/);
  assert.match(Media.staticCacheControl('/tmp/sw.js'), /no-cache/);
});

test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: String(crypto.randomInt(100000, 999999)), APP_MODE: 'club', RENDER_GIT_COMMIT: 'abc1234567' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 120; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });

test('pages inject media helper and remaining static assets are cacheable', async () => {
  const club = await fetch(B + '/');
  assert.equal(club.status, 200);
  const html = await club.text();
  assert.ok(html.includes('/media-config.js') && html.includes('/media.js?v=abc1234567'));
  const cfg = await fetch(B + '/media-config.js');
  assert.equal(cfg.status, 200);
  assert.match(await cfg.text(), /MEDIA_BASE_URL/);
  const css = await fetch(B + '/style.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('cache-control') || '', /max-age=86400/);
  const man = await fetch(B + '/craps/voice/manifest.js');
  assert.equal(man.status, 200);
  assert.ok((await man.text()).includes('CRAPS_VOICE'));
  const madCss = await (await fetch(B + '/madness/madness.css')).text();
  assert.ok(madCss.includes(Media.mediaBase() + '/madness/photo/bg-cabinet.webp'));
  assert.ok(!madCss.includes('url(/madness/photo/'));
});

test('offloaded media redirects to Supabase and @2x files return 200', async () => {
  const samples = [
    '/gorilla/media/v4/art/wheel@2x.webp',
    '/gorilla/media/v3/poster.jpg',
    '/madness/art/BG@2x.webp',
    '/madness/photo/bg-cabinet.webp',
    '/finder/img/rvr.png',
    '/craps/sfx/chips.mp3',
    '/craps/voice/f1/sample_0.mp3',
    '/roulette/voice/m1/sample_0.mp3',
    '/training/2026-rvr-trim-sales-guide.pdf',
    '/host/dj/manual/console-overview.png',
    '/host/dj/manual/videos/video-play.mp4',
    '/club/songs/south-of-the-water/lyrics.lrc',
  ];
  for (const p of samples) {
    const hop = await fetch(B + p, { redirect: 'manual' });
    assert.equal(hop.status, 302, p);
    const loc = hop.headers.get('location') || '';
    assert.ok(loc.startsWith(Media.mediaBase()), p + ' -> ' + loc);
    if (p.includes('@2x')) assert.ok(loc.includes('%40'), p + ' encodes @ as %40: ' + loc);
    const got = await fetch(loc);
    assert.equal(got.status, 200, loc);
  }
  const idx = await fetch(B + '/host/dj/manual/videos/index.json');
  assert.equal(idx.status, 200);
  assert.ok(Array.isArray(await idx.json()));
});

test('heavy media files are gone from public/ while manifests remain', () => {
  const gone = [
    'public/gorilla/media/v3/poster.jpg',
    'public/club/songs/south-of-the-water/instrumental.mp3',
    'public/craps/sfx/chips.mp3',
    'public/finder/img/rvr.png',
    'public/training/2026-rvr-trim-sales-guide.pdf',
    'public/host-dj/manual/console-overview.png',
  ];
  for (const f of gone) assert.equal(fs.existsSync(path.join(__dirname, '..', f)), false, f);
  for (const f of ['public/craps/voice/manifest.js', 'public/roulette/voice/manifest.js', 'public/gorilla/media/manifest.json', 'public/host-dj/manual/videos/index.json', 'public/training/guides.js']) {
    assert.equal(fs.existsSync(path.join(__dirname, '..', f)), true, f);
  }
});
