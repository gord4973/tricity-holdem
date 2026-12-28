// Hub mode (APP_MODE=hub) and Club mode (APP_MODE=club) main entrance tests.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');

function startServer(appMode, portOffset) {
  const port = 4700 + portOffset + Math.floor(Math.random() * 40);
  const base = 'http://127.0.0.1:' + port;
  const pin = String(crypto.randomInt(100000, 999999));
  const env = { ...process.env, PORT: String(port), HOST_PIN: pin, RENDER_GIT_COMMIT: 'hub1234567' };
  if (appMode) env.APP_MODE = appMode;
  else delete env.APP_MODE;
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  return { srv, base };
}

async function waitReady(base) {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start at ' + base);
}

test('APP_MODE=hub serves main Casino + Club entrance at / with back links on /casino and /club', async () => {
  const { srv, base } = startServer('hub', 0);
  try {
    await waitReady(base);
    const root = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(root.status, 200);
    assert.match(root.headers.get('cache-control') || '', /no-store/);
    const html = await root.text();
    assert.ok(html.includes('TRICITY'), 'hub title');
    assert.ok(html.includes('href=/casino'), 'Casino door');
    assert.ok(html.includes('href=/club'), 'Club door');
    assert.ok(html.includes('/hub/hub.css?v=hub1234567'), 'versioned hub css');
    assert.ok(html.includes('/hub/hub.js?v=hub1234567'), 'versioned hub js');

    const casino = await fetch(base + '/casino', { redirect: 'manual' });
    assert.equal(casino.status, 200);
    assert.match(casino.headers.get('cache-control') || '', /no-store/);
    const casinoHtml = await casino.text();
    assert.ok(casinoHtml.includes('href=/host/casino') && casinoHtml.includes('href=/casino/play'), 'casino host/player doors');
    assert.ok(casinoHtml.includes('class="pill hubBack" href=/'), 'casino back link to main entrance');

    const club = await fetch(base + '/club', { redirect: 'manual' });
    assert.equal(club.status, 200);
    assert.match(club.headers.get('cache-control') || '', /no-store/);
    const clubHtml = await club.text();
    assert.ok(clubHtml.includes('href=/host/club') && clubHtml.includes('href=/club/play'), 'club host/guest doors');
    assert.ok(clubHtml.includes('class="pill hubBack" href=/'), 'club back link to main entrance');
  } finally {
    srv.kill();
  }
});

test('APP_MODE=club keeps serving Club entrance at / without hub back link', async () => {
  const { srv, base } = startServer('club', 60);
  try {
    await waitReady(base);
    const root = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(root.status, 200);
    assert.match(root.headers.get('cache-control') || '', /no-store/);
    const html = await root.text();
    assert.ok(html.includes('TRICITY CLUB') && html.includes('href=/host/club') && html.includes('href=/club/play'));
    assert.ok(!html.includes('hubBack'), 'no hubBack pill in club mode');
  } finally {
    srv.kill();
  }
});
