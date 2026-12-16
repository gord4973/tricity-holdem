// Build a quiz guide: entry-screen buttons and the guide page.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');
const PORT = 4100 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + PORT;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: String(crypto.randomInt(100000, 999999)), RENDER_GIT_COMMIT: 'abc1234567' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => srv && srv.kill());
test('Team Quiz entry screen has Build a quiz buttons before and after login', async () => {
  const h = await (await fetch(B + '/host/quiz')).text();
  assert.equal((h.match(/class="btn ghost buildBtn" href=\/host\/quiz\/build/g) || []).length, 2);
  assert.ok(h.includes('🛠️ Build a quiz</a>') && h.includes('🛠️ Build a new quiz</a>'));
  assert.ok(h.indexOf('Build a quiz</a>') > h.indexOf('id=unlock'), 'under Choose a quiz');
});
test('build guide page: steps, chat link, back link', async () => {
  const r = await fetch(B + '/host/quiz/build'); assert.equal(r.status, 200); assert.match(r.headers.get('cache-control'), /no-store/);
  const h = await r.text();
  assert.match(h, /<a class=btn id=openChat href="grokbot:\/\/app\/v1\/agent\?id=07418241-8afc-4a89-9b63-9ae97245882c"/);
  assert.ok(h.includes('Open my quiz-building chat'));
  assert.ok(h.includes('Or just message Misc Mits Guides Quizes Games in Grok Bot and say: let\'s build a new quiz.'));
  assert.ok(h.includes('href=/host/quiz'));
  for (const n of ['1', '2', '3', '4']) assert.ok(h.includes('<span class=n>' + n + '</span>'));
  assert.ok(h.includes('/quiz/team.css?v=abc1234567'));
});
