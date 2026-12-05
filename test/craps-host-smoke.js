// quick visual smoke test of the craps host screen: node test/craps-host-smoke.js <url>
const P = require('puppeteer-core'), fs = require('fs'), path = require('path');
const URL = process.argv[2] || 'http://localhost:3471', OUT = process.env.OUT || '/workspace/craps-notes/shots', PW = fs.readFileSync(process.env.PWF || path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 300000 });
  const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push('pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await p.setViewport({ width: +(process.env.W || 1366), height: +(process.env.H || 1024) }); await p.goto(URL + '/craps/host');
  await p.type('#pw', PW); await p.click('#ston'); await p.evaluate(() => create()); await p.waitForSelector('#lobby:not(.hidden)');
  for (const l of ['beginner', 'regular', 'pro', 'highroller', 'regular', 'beginner']) { await p.evaluate(l => addBot(l), l); await new Promise(r => setTimeout(r, 150)); }
  await p.screenshot({ path: OUT + '/host-lobby.png' });
  await p.evaluate(() => { cmd('host:start'); setTimeout(() => cmd('host:pause', { paused: true }), 300); }); await p.waitForSelector('#tbl:not(.hidden)'); await p.waitForFunction('window.__scene', { timeout: 60000 }); await new Promise(r => setTimeout(r, 4000));
  await p.screenshot({ path: OUT + '/host-table.png' }); await p.evaluate(() => cmd('host:pause', { paused: false }));
  await p.waitForFunction('st && st.stage==="rolling"', { timeout: 60000, polling: 50 }); await new Promise(r => setTimeout(r, +(process.env.MID || 1500)));
  await p.screenshot({ path: OUT + '/host-roll-mid.png' });
  await p.waitForFunction('st && st.stage==="betting" && document.querySelector("#banners .bnr")', { timeout: 30000, polling: 50 }); await new Promise(r => setTimeout(r, 450));
  await p.screenshot({ path: OUT + '/host-result.png' });
  console.log(JSON.stringify(await p.evaluate(() => ({ roll: st.lastRoll && st.lastRoll.d, point: st.point, players: st.players.length, fps: 0 }))));
  console.log(errs.slice(0, 10).join('\n') || 'no errors'); await b.close(); })().catch(e => { console.error(e); process.exit(1); });
