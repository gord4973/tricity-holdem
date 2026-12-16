// Team Training: station pages, guide list, PDFs served inline as application/pdf. Spawns its own server.
const test = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), fs = require('node:fs'), vm = require('node:vm');
const PORT = 4200 + Math.floor(Math.random() * 90), B = 'http://127.0.0.1:' + PORT;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), RENDER_GIT_COMMIT: 'abc1234567' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => srv && srv.kill());
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/training/guides.js'), 'utf8'), ctx);
const GUIDES = ctx.window.TRAINING_GUIDES;

test('training pages load for players and host, no-store, versioned assets', async () => {
  for (const p of ['/casino/training', '/host/training']) {
    const r = await fetch(B + p); assert.equal(r.status, 200, p); assert.match(r.headers.get('cache-control'), /no-store/);
    const h = await r.text(); assert.ok(h.includes('Team Training'), p); assert.ok(h.includes('/training/guides.js?v=abc1234567') && h.includes('/training/training.css?v=abc1234567'), p + ' versioned');
    assert.ok(!h.includes('<' + '\\/script>'));
  }
});

test('every configured guide has a PDF (200, application/pdf, inline) and a thumbnail; list sorted by year', async () => {
  assert.ok(GUIDES.length >= 7);
  for (let i = 1; i < GUIDES.length; i++) assert.ok(GUIDES[i].year >= GUIDES[i - 1].year, 'ordered by model year');
  for (const g of GUIDES) {
    const r = await fetch(B + '/training/' + g.file + '.pdf'); assert.equal(r.status, 200, g.file);
    assert.match(r.headers.get('content-type'), /application\/pdf/, g.file); assert.equal(r.headers.get('content-disposition'), 'inline', g.file);
    const buf = Buffer.from(await r.arrayBuffer()); assert.equal(buf.subarray(0, 5).toString(), '%PDF-', g.file);
    assert.equal((await fetch(B + '/training/' + g.file + '-thumb.jpg')).status, 200, g.file + ' thumb');
  }
  const files = fs.readdirSync(path.join(__dirname, '../public/training')).filter(f => f.endsWith('.pdf')).map(f => f.replace(/\.pdf$/, ''));
  assert.deepEqual(files.sort(), GUIDES.map(g => g.file).sort(), 'every PDF in public/training is listed in guides.js');
});

test('floors link to Team Training; existing sections unchanged', async () => {
  const js = await (await fetch(B + '/casino/casino.js')).text();
  assert.ok(js.includes("id: 'teamtraining'") && js.includes("play: '/casino/training', host: '/host/training'"));
  assert.ok(js.includes("id: 'teamquiz'") && js.includes('const VEHICLE_TOOLS') && js.includes('const SALES_QUIZZES'));
  assert.equal((await fetch(B + '/casino/art/teamtraining.jpg')).status, 200);
});
