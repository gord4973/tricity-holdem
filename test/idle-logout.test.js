// Shared idle logout: timeout, warning, activity reset, playback/live-game exceptions, sleep, multi-tab.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const Idle = require('../public/idle-logout');

function clock(start) {
  let t = start || 1_000_000;
  return { now: () => t, add(ms) { t += ms; return t; }, set(v) { t = v; } };
}

test('timeouts default to 30 minutes and 60 seconds, with query overrides', () => {
  assert.equal(Idle.DEFAULT_IDLE_MS, 30 * 60 * 1000);
  assert.equal(Idle.DEFAULT_WARN_MS, 60 * 1000);
  const d = Idle.readTimeouts('', Idle.DEFAULT_IDLE_MS, Idle.DEFAULT_WARN_MS);
  assert.equal(d.idleMs, 30 * 60 * 1000);
  assert.equal(d.warnMs, 60 * 1000);
  const o = Idle.readTimeouts('?idleMs=4000&idleWarnMs=1500');
  assert.equal(o.idleMs, 4000);
  assert.equal(o.warnMs, 1500);
});

test('idle timeout shows a warning, then logs out', () => {
  const c = clock();
  const events = [];
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    onWarn: left => events.push(['warn', left]),
    onLogout: () => events.push(['logout']),
  });
  assert.equal(s.tick(), 'ok');
  c.add(1999);
  assert.equal(s.tick(), 'ok');
  c.add(1);
  assert.equal(s.tick(), 'warn');
  assert.ok(s.warning);
  c.add(400);
  assert.equal(s.tick(), 'warn');
  c.add(600);
  assert.equal(s.tick(), 'logout');
  assert.equal(s.loggedOut, true);
  assert.deepEqual(events.map(e => e[0]), ['warn', 'warn', 'logout']);
});

test('touch, click or key-style activity resets the timer and cancels the warning', () => {
  const c = clock();
  let hidden = 0;
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    onHideWarn: () => { hidden++; },
  });
  c.add(2100);
  assert.equal(s.tick(), 'warn');
  s.noteActivity();
  assert.equal(s.warning, false);
  assert.ok(hidden >= 1);
  c.add(1999);
  assert.equal(s.tick(), 'ok');
  c.add(1);
  assert.equal(s.tick(), 'warn');
});

test('playback and live-game busy hold the timeout; the 30 minutes start when busy ends', () => {
  const c = clock();
  let busy = true;
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    isBusy: () => busy,
  });
  c.add(10000);
  assert.equal(s.tick(), 'busy');
  assert.equal(s.loggedOut, false);
  busy = false;
  assert.equal(s.tick(), 'ok');
  c.add(1999);
  assert.equal(s.tick(), 'ok');
  c.add(1);
  assert.equal(s.tick(), 'warn');
  c.add(1000);
  assert.equal(s.tick(), 'logout');
});

test('wake from sleep after more than the timeout logs out immediately', () => {
  const c = clock();
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    initialActivity: c.now(),
  });
  c.add(3500);
  assert.equal(s.wake(), 'logout');
});

test('wake from sleep inside the warning window shows the warning', () => {
  const c = clock();
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    initialActivity: c.now(),
  });
  c.add(2500);
  assert.equal(s.wake(), 'warn');
  assert.equal(s.loggedOut, false);
});

test('an idle tab does not treat another in-use tab as idle, and logout reports the other tab', () => {
  const now = 50_000;
  const tabs = {
    idle: { t: now - 40_000, busy: false, at: now },
    live: { t: now - 1000, busy: false, at: now },
  };
  assert.equal(Idle.otherTabActive(tabs, 'idle', now, 30_000), true);
  assert.equal(Idle.otherTabActive({ idle: tabs.idle }, 'idle', now, 30_000), false);
  assert.equal(Idle.otherTabActive({ live: { t: now - 40_000, busy: true, at: now } }, 'idle', now, 30_000), true);

  const c = clock(now);
  let seen = null;
  const s = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now, initialActivity: now - 4000,
    otherTabActive: () => Idle.otherTabActive(tabs, 'idle', c.now(), 3000),
    onLogout: info => { seen = info; },
  });
  assert.equal(s.tick(), 'logout');
  assert.equal(seen.otherTabActive, true);
});

test('live table detection ignores lobby, pause, auto-away actions and counts human bets/actions', () => {
  assert.equal(Idle.isLiveTable({ stage: 'lobby', players: [] }), false);
  assert.equal(Idle.isLiveTable({ stage: 'preflop', paused: true, players: [{ id: 'a' }] }), false);
  assert.equal(Idle.isLiveTable({ stage: 'preflop', players: [{ id: 'a' }] }), true);
  assert.equal(Idle.isLiveTable({ stage: 'betting', players: [{ id: 'a' }] }), true);
  assert.equal(Idle.isAutoAction('fold (away)'), true);
  assert.equal(Idle.isAutoAction('check (time)'), true);
  assert.equal(Idle.isAutoAction('raise 4'), false);
  const idle = Idle.humanPlayFingerprint({ players: [{ id: 'h', lastAction: 'fold (away)', bet: { main: 0 } }, { id: 'b', bot: 'easy', lastAction: 'call' }] });
  const acted = Idle.humanPlayFingerprint({ players: [{ id: 'h', lastAction: 'call', bet: { main: 0 } }, { id: 'b', bot: 'easy', lastAction: 'call' }] });
  const bet = Idle.humanPlayFingerprint({ players: [{ id: 'h', lastAction: '', bet: { main: 500, ready: true } }] });
  assert.notEqual(idle, acted);
  assert.notEqual(Idle.humanPlayFingerprint({ players: [{ id: 'h', bet: { main: 0 } }] }), bet);
});

test('host session keys cleared on logout are the PIN memories, not saved games or prefs', () => {
  assert.deepEqual(Idle.HOST_SESSION_KEYS, ['holdemPw', 'clubPw', 'jukeboxPw']);
});

test('a normal entrance or link visit starts a fresh idle clock; reload and back-forward restore it', () => {
  const now = 90_000;
  const saved = { lastActivity: now - 40_000, lastBusyEnded: 0, path: '/casino' };
  const fresh = Idle.resolveInitialActivity({ navType: 'navigate', saved, path: '/casino', now });
  assert.equal(fresh.restored, false);
  assert.equal(fresh.lastActivity, now);
  const reload = Idle.resolveInitialActivity({ navType: 'reload', saved, path: '/casino', now });
  assert.equal(reload.restored, true);
  assert.equal(reload.lastActivity, saved.lastActivity);
  const back = Idle.resolveInitialActivity({ navType: 'back_forward', saved, path: '/casino', now });
  assert.equal(back.restored, true);
  const other = Idle.resolveInitialActivity({ navType: 'reload', saved, path: '/club', now });
  assert.equal(other.restored, false);
  assert.equal(other.lastActivity, now);

  const c = clock(now);
  const restored = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    initialActivity: reload.lastActivity,
  });
  assert.equal(restored.tick(), 'logout');
  const entered = Idle.createIdleSession({
    idleMs: 3000, warnMs: 1000, now: c.now,
    initialActivity: fresh.lastActivity,
  });
  assert.equal(entered.tick(), 'ok');
});

test('a dropped socket cannot keep a screen busy on stale playing state', () => {
  assert.equal(Idle.anySocketConnected([]), false);
  assert.equal(Idle.anySocketConnected([{ connected: false }]), false);
  assert.equal(Idle.anySocketConnected([{ connected: false }, { connected: true }]), true);
  const stalePlaying = { playing: true };
  const socketsDown = [{ connected: false }];
  const socketsUp = [{ connected: true }];
  const busyFromSocket = (sockets, st) => Idle.anySocketConnected(sockets) && !!(st && st.playing);
  assert.equal(busyFromSocket(socketsUp, stalePlaying), true);
  assert.equal(busyFromSocket(socketsDown, stalePlaying), false);
});

const PORT = 4800 + Math.floor(Math.random() * 80);
const B = 'http://127.0.0.1:' + PORT;
let srv;

test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST_PIN: String(crypto.randomInt(100000, 999999)), APP_MODE: 'hub', RENDER_GIT_COMMIT: 'idle123456' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });

test('app screens load the shared idle-logout script; the hub entrance does not', async () => {
  const hub = await (await fetch(B + '/')).text();
  assert.ok(hub.includes('data-page=hub'));
  assert.ok(!hub.includes('/idle-logout.js'), 'hub stays quiet');
  for (const p of ['/casino', '/club', '/host/casino', '/casino/play', '/host/club', '/club/play', '/host/karaoke', '/stage', '/jukebox', '/jukebox/remote', '/host/holdem', '/play', '/host/craps', '/craps', '/host/blackjack', '/blackjack', '/host/roulette', '/roulette', '/host/quiz', '/quiz/join', '/gorilla', '/madness', '/finder', '/trim', '/casino/training', '/host/training', '/host/dj']) {
    const r = await fetch(B + p, { redirect: 'manual' });
    assert.equal(r.status, 200, p);
    const html = await r.text();
    assert.ok(html.includes('/idle-logout.js?v=idle123456'), p + ' missing idle logout');
  }
  for (const p of ['/finder', '/trim', '/finder/trim']) {
    const html = await (await fetch(B + p)).text();
    assert.ok(html.includes('/media-config.js'), p + ' missing media-config');
    assert.ok(html.includes('/media.js?v=idle123456'), p + ' missing media.js');
    assert.ok(html.includes('/idle-logout.js?v=idle123456'), p + ' missing idle logout');
  }
  const js = await fetch(B + '/idle-logout.js');
  assert.equal(js.status, 200);
  const src = await js.text();
  assert.ok(src.includes('DEFAULT_IDLE_MS = 30 * 60 * 1000'));
  assert.ok(src.includes('DEFAULT_WARN_MS = 60 * 1000'));
});

test('logout clears the host session cookie', async () => {
  const pin = (await (await fetch(B + '/healthz')).json());
  assert.ok(pin);
  const login = await fetch(B + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw: 'nope' }) });
  assert.equal((await login.json()).ok, 0);
  const out = await fetch(B + '/api/logout', { method: 'POST' });
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie') || '', /tc_host=;/);
  assert.match(out.headers.get('set-cookie') || '', /Max-Age=0/);
});
