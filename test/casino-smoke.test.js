// Casino lobby smoke test: routes, back links, manifests (no scope overlap), icons, PIN routing. Spawns its own server.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');
const { io } = require('socket.io-client');
const PORT = 3900 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, RENDER_GIT_COMMIT: 'abc1234567' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });
const get = (p, o) => fetch(B + p, { redirect: 'manual', ...o });

test('casino pages load, are no-store and carry versioned assets', async () => {
  for (const [p, man, needle] of [['/casino', 'manifest-casino.json', 'ENTER AS'], ['/casino/play', 'manifest-casino.json', 'id=pin'], ['/host/casino', 'manifest-casino-host.json', 'HOST FLOOR'], ['/casino/j/1234', 'manifest-casino.json', 'id=pin']]) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control'), /no-store/);
    const h = await r.text(); assert.ok(h.includes('/' + man + '?v=abc1234567'), p + ' manifest'); assert.ok(h.includes(needle), p + ' content');
    assert.ok(h.includes('/casino/casino.js?v=abc1234567') && h.includes('/casino/casino.css?v=abc1234567'), p + ' versioned assets');
  }
  const e = await (await get('/casino')).text();
  assert.ok(e.includes('href=/host/casino') && e.includes('href=/casino/play'), 'entrance doors');
});
test('redirects: / to casino, old links still work', async () => {
  for (const [p, to] of [['/', '/casino'], ['/casino/host', '/host/casino'], ['/host', '/host/holdem'], ['/j/4321', '/play/j/4321'], ['/craps/host', '/host/craps'], ['/blackjack/host', '/host/blackjack'], ['/roulette/host', '/host/roulette'], ['/bj/host', '/host/blackjack']]) {
    const r = await get(p); assert.ok(r.status === 301 || r.status === 302, p + ' ' + r.status); assert.equal(r.headers.get('location'), to, p);
  }
});
test('every game route still loads, with a way back to the casino on start screens', async () => {
  const back = { '/play': '/casino/play', '/play/j/1234': '/casino/play', '/host/holdem': '/host/casino', '/craps': '/casino/play', '/craps/j/1234': '/casino/play', '/host/craps': '/host/casino', '/blackjack': '/casino/play', '/blackjack/j/1234': '/casino/play', '/host/blackjack': '/host/casino', '/roulette': '/casino/play', '/roulette/j/1234': '/casino/play', '/host/roulette': '/host/casino', '/madness': null, '/gorilla': null };
  for (const [p, b] of Object.entries(back)) { const r = await get(p); assert.equal(r.status, 200, p); const h = await r.text(); if (b) assert.ok(h.includes('class=casinoBack href=' + b), p + ' back link'); }
});
test('casino manifests: names, ids, start urls, scopes that do not swallow other apps', async () => {
  const all = {};
  for (const f of ['manifest-casino.json', 'manifest-casino-host.json', 'manifest.json', 'manifest-host.json', 'manifest-craps.json', 'manifest-craps-host.json', 'manifest-bj.json', 'manifest-bj-host.json', 'manifest-madness.json', 'manifest-gorilla.json', 'manifest-roulette.json', 'manifest-roulette-host.json', 'manifest-teamquiz.json', 'manifest-teamquiz-host.json']) {
    const r = await get('/' + f); assert.equal(r.status, 200, f); assert.match(r.headers.get('content-type'), /manifest\+json/); all[f] = await r.json(); }
  const P = all['manifest-casino.json'], H = all['manifest-casino-host.json'];
  assert.equal(P.name, 'Casino Player'); assert.equal(H.name, 'Casino Host'); assert.notEqual(P.id, H.id);
  assert.equal(P.start_url, '/casino/play'); assert.equal(H.start_url, '/host/casino'); assert.ok(P.theme_color && H.theme_color);
  const inScope = (u, s) => u === s || u.startsWith(s.endsWith('/') ? s : s + '/') || u.startsWith(s + '?');
  for (const m of Object.values(all)) assert.ok(inScope(m.start_url, m.scope), m.name + ' start_url in scope');
  for (const [f, m] of Object.entries(all)) for (const [g, n] of Object.entries(all)) if (f !== g) assert.ok(!inScope(n.start_url, m.scope), f + ' scope swallows ' + g);
  for (const u of ['/casino', '/casino/play']) for (const [f, m] of Object.entries(all)) if (f !== 'manifest-casino.json') assert.ok(!inScope(u, m.scope), f + ' swallows ' + u);
  for (const m of [P, H]) for (const i of m.icons) { assert.match(i.src, /\?v=abc1234567$/); const r = await get(i.src); assert.equal(r.status, 200, i.src); assert.equal(r.headers.get('content-type'), 'image/png'); }
});
test('icons, favicons and art are served', async () => {
  for (const p of ['/icon-casino-player-512.png', '/icon-casino-host-512.png', '/apple-touch-icon-casino-player.png', '/apple-touch-icon-casino-host.png', '/favicon-casino-player.png', '/favicon-casino-host.png', '/casino/art/entrance-wide.jpg', '/casino/art/entrance-tall.jpg', '/casino/art/floor.jpg', ...['craps', 'roulette', 'holdem', 'blackjack', 'madness', 'gorilla', 'showdown', 'teamquiz', 'teamtraining'].map(g => '/casino/art/' + g + '.jpg'), '/icon-teamquiz-host-512.png', '/icon-teamquiz-player-512.png', '/apple-touch-icon-teamquiz-host.png', '/favicon-teamquiz-player.png']) {
    const r = await get(p); assert.equal(r.status, 200, p); }
});
test('PIN join routes to the right game', async () => {
  const mk = (ns, ev, extra) => new Promise((res, rej) => { const s = io(B + ns, { transports: ['websocket'] }); s.emit(ev, { pw: PIN, ...extra }, r => r && r.pin ? res([s, r.pin]) : rej(new Error(ns + ' ' + JSON.stringify(r)))); });
  const [cs, cpin] = await mk('/craps', 'host:create', {}), [hs, hpin] = await mk('/', 'host:create', { levelMin: 10, turnSec: 0 }), [bs, bpin] = await mk('/bj', 'host:create', {}), [rs, rpin] = await mk('/roulette', 'host:create', {});
  try {
    for (const [pin, game, url] of [[cpin, 'craps', '/craps/j/'], [hpin, 'holdem', '/play/j/'], [bpin, 'blackjack', '/blackjack/j/'], [rpin, 'roulette', '/roulette/j/']]) {
      const j = await (await get('/api/casino/pin/' + pin)).json(); assert.equal(j.ok, 1); assert.ok(j.games.some(g => g.game === game && g.url === url + pin), game + ' routed');
    }
    let free = '0000'; for (let i = 1000; i < 10000; i++) { const p = String(i); if (![cpin, hpin, bpin, rpin].includes(p)) { free = p; break; } }
    const none = await (await get('/api/casino/pin/' + free)).json(); assert.deepEqual(none.games, []);
    const bad = await (await get('/api/casino/pin/12a')).json(); assert.equal(bad.ok, 0);
    const live = await (await get('/api/casino/live')).json(); assert.ok(live.craps >= 1 && live.holdem >= 1 && live.blackjack >= 1 && live.roulette >= 1);
  } finally { cs.close(); hs.close(); bs.close(); rs.close(); }
});

test('Sales Floor Showdown station on both casino floors, labelled as a training game', async () => {
  const js = await (await get('/casino/casino.js')).text();
  assert.ok(js.includes("show: 'https://sales-floor-showdown.onrender.com'") && js.includes("tv: 'https://sales-floor-showdown.onrender.com/tv'"), 'showdown links');
  assert.ok(js.includes("'TRAINING GAME'") && js.includes('TV board'), 'label and TV button');
});

test('roulette pages, manifests and icons', async () => {
  for (const [p, man] of [['/roulette', 'manifest-roulette.json'], ['/roulette/j/4321', 'manifest-roulette.json'], ['/host/roulette', 'manifest-roulette-host.json']]) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control'), /no-store/); const h = await r.text();
    assert.ok(h.includes('/' + man + '?v=abc1234567'), p + ' manifest'); for (const f of ['common.js', 'audio.js', 'roulette.css', 'voice/manifest.js']) assert.ok(h.includes('/roulette/' + f + '?v=abc1234567'), p + ' ' + f);
    assert.ok(h.includes('a2hsBtn') && h.includes('RouletteInstall.open()'), p + ' add to home screen'); }
  const P = await (await get('/manifest-roulette.json')).json(), H = await (await get('/manifest-roulette-host.json')).json();
  assert.equal(P.scope, '/roulette'); assert.equal(P.start_url, '/roulette'); assert.equal(H.scope, '/host/roulette'); assert.equal(H.start_url, '/host/roulette'); assert.notEqual(P.id, H.id);
  for (const m of [P, H]) { assert.equal(m.icons.length, 4); assert.ok(m.icons.some(i => i.purpose === 'maskable')); for (const i of m.icons) { assert.match(i.src, /\?v=abc1234567$/); const r = await get(i.src); assert.equal(r.status, 200, i.src); assert.equal(r.headers.get('content-type'), 'image/png'); } }
  for (const k of ['player', 'host']) for (const f of ['/apple-touch-icon-roulette-' + k + '.png', '/favicon-roulette-' + k + '.png', '/icon-roulette-' + k + '-192.png']) assert.equal((await get(f)).status, 200, f);
  for (const v of ['m1', 'f1']) for (const k of ['placeBets_0', 'noMoreBets_0', 'n17_0', 'n0_0', 'sample_0']) for (const ext of ['mp3', 'm4a']) assert.equal((await fetch(B + '/roulette/voice/' + v + '/' + k + '.' + ext)).status, 200, v + k + ext);
  const js = await (await get('/casino/casino.js')).text(); assert.ok(js.includes("host: '/host/roulette', join: '/roulette'"), 'roulette station on the casino floors');
});
