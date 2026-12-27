// Mitsubishi vehicle selection tools + solo sales quizzes served from the casino, and the player-floor sections that link them.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto');
const PORT = 3990 + Math.floor(Math.random() * 9), B = 'http://127.0.0.1:' + PORT;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: String(crypto.randomInt(100000, 999999)), RENDER_GIT_COMMIT: 'abc1234567' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });
const get = p => fetch(B + p, { redirect: 'manual' });

test('finder and trim tool are served on the casino domain, no-store, versioned, same data as the source', async () => {
  for (const [p, needle] of [['/finder', 'Find Your Perfect Mitsubishi'], ['/finder/', 'Find Your Perfect Mitsubishi'], ['/trim', 'Choose the Right Trim'], ['/trim/', 'Choose the Right Trim'], ['/finder/trim', 'Choose the Right Trim']]) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control'), /no-store/);
    const h = await r.text(); assert.ok(h.includes(needle), p); assert.ok(h.includes('/finder/payments.js?v=abc1234567'), p + ' versioned'); assert.ok(h.includes('href="/casino/play"'), p + ' back to casino');
  }
  for (const f of ['finder-data.json', 'trim-data.json', 'payments.js', 'finder.js', 'trim.js']) assert.equal((await get('/finder/' + f)).status, 200, f);
  assert.equal((await fetch(B + '/finder/img/rvr.png')).status, 200, 'img/rvr.png');
});
test('solo quizzes: pages, data, 404 for unknown ids, /quiz redirects to the section', async () => {
  const ids = fs.readdirSync(path.join(__dirname, '../public/quiz/games')).map(f => f.replace(/\.json$/, ''));
  assert.equal(ids.length, 9); assert.ok(ids.includes('eclipse-cross-2026-training') && ids.includes('outlander-2027-training') && ids.includes('rvr-2027-training') && ids.includes('rvr-2026-training'));
  for (const id of ids) {
    const r = await get('/quiz/' + id); assert.equal(r.status, 200, id); assert.match(r.headers.get('cache-control'), /no-store/);
    assert.ok((await r.text()).includes('/quiz/quiz.js?v=abc1234567')); assert.equal((await get('/quiz/quiz.js')).status, 200); assert.equal((await get('/quiz/quiz.css')).status, 200);
    const g = await (await get('/quiz/games/' + id + '.json')).json(); assert.equal(g.questions.length, 30, id);
  }
  assert.equal((await get('/quiz/does-not-exist')).status, 404);
  const q = await get('/quiz'); assert.equal(q.status, 302); assert.equal(q.headers.get('location'), '/casino/play#quizzes');
});
test('player floor config lists both sections; host floor does not render them', async () => {
  const js = await (await get('/casino/casino.js')).text();
  assert.ok(js.includes('const VEHICLE_TOOLS') && js.includes('const SALES_QUIZZES'));
  assert.ok(js.includes("PAGE !== 'play'") && js.includes("href: '/finder'") && js.includes("href: '/trim'"));
  for (const id of ['mitsubishi-2027', 'outlander-2026-training', 'outlander-phev-training', 'eclipse-sportback-2027-training', 'zelda-ultimate-fan']) assert.ok(js.includes("href: '/quiz/" + id + "'"), id);
  assert.ok((await (await get('/casino/play')).text()).includes('id=extraSections'));
});
