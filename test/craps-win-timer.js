// Host win-display timer: lobby options + default 7s, mid-game change, no-win window unchanged, Continue still skips.
// node test/craps-win-timer.js <url>   (TEST_HOOKS=1; do not set CRAPS_REVEAL_MS)
const P = require('puppeteer-core'), fs = require('fs'), path = require('path'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3471', OUT = process.env.OUT || '/workspace/craps-notes/shots';
const PW = fs.readFileSync(path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000 });
  const errs = []; const mk = async (w, h, mob, nm) => { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(nm + ' ' + e.message)); await p.setViewport({ width: w, height: h, isMobile: mob, hasTouch: mob, deviceScaleFactor: 1 }); return p; };
  const host = await mk(1180, 820, false, 'host'); await host.goto(URL + '/craps/host'); await host.type('#pw', PW);
  const opts = await host.$$eval('#wt option', o => o.map(x => x.value + (x.selected ? '*' : '')));
  console.log('win display options', opts.join(' '));
  assert.deepEqual(opts, ['5', '7*', '10', '12', '15', '20']);
  await host.screenshot({ path: OUT + '/host-win-timer.png' });
  await host.select('#wt', '5'); await host.select('#bt', '0');
  await host.evaluate(() => create()); await host.waitForSelector('#lobby:not(.hidden)');
  assert.equal(await host.evaluate(() => st.settings.winSec), 5);
  const pin = await host.evaluate(() => st.pin);
  const ph = await mk(412, 915, true, 'phone'); await ph.goto(URL + '/craps/j/' + pin); await ph.type('#jname', 'Gord'); await ph.evaluate(() => join()); await ph.waitForSelector('#waitS:not(.hidden)');
  await host.evaluate(() => addBot('regular')); await host.evaluate(() => cmd('host:start')); await ph.waitForSelector('#game:not(.hidden)');
  await host.evaluate(() => new Promise(r => s.emit('test:rig', { rolls: [[3, 3], [4, 2], [2, 3], [3, 2]] }, r)));
  const waitBet = () => ph.waitForFunction('canThrow()', { timeout: 45000, polling: 100 });
  const tap = async sp => { await waitBet(); await ph.evaluate(s => document.querySelector(`.tap[data-spot="${s}"]`).click(), sp); };
  const thr = async () => { await waitBet(); await ph.evaluate(() => throwNow(.7, 0)); };
  await tap('pass'); await thr();
  await ph.waitForFunction('st.lastRoll && st.lastRoll.n===1 && st.stage==="betting"', { timeout: 45000, polling: 100 });
  const gap1 = await host.evaluate(() => st.throwReadyAt - Date.now());
  console.log('after come-out (no line win) ms left', gap1);
  assert.ok(gap1 > 6000 && gap1 < 8500, 'no-win window stays about 7.6s');
  await tap('pass'); await thr();
  await ph.waitForFunction('st.lastRoll && st.lastRoll.n===2 && st.stage==="betting"', { timeout: 45000, polling: 100 });
  const gapW = await host.evaluate(() => st.throwReadyAt - Date.now());
  console.log('after point-made (winSec=5) ms left', gapW);
  assert.ok(gapW > 3500 && gapW < 5800, 'win window follows the 5s host setting');
  // mid-game change to 15s
  await host.evaluate(() => openTimers());
  await host.select('#wtLive', '15'); await host.evaluate(() => saveTimers());
  await host.waitForFunction('st.settings.winSec===15', { timeout: 8000, polling: 100 });
  console.log('mid-game winSec', await host.evaluate(() => st.settings.winSec));
  await ph.waitForFunction('canThrow()', { timeout: 20000, polling: 100 });
  await thr(); // come-out 2+3 = point 5
  await ph.waitForFunction('st.lastRoll && st.lastRoll.n===3 && st.stage==="betting"', { timeout: 45000, polling: 100 });
  const g3 = await host.evaluate(() => st.throwReadyAt - Date.now());
  console.log('after come-out 5 (no line win) ms left', g3);
  assert.ok(g3 > 6000 && g3 < 8500, 'no-win window still ~7.6s after the mid-game change');
  await ph.waitForFunction('canThrow()', { timeout: 20000, polling: 100 });
  await tap('pass'); await thr(); // 3+2 = point 5 made
  await ph.waitForFunction('st.lastRoll && st.lastRoll.n===4 && st.stage==="betting"', { timeout: 45000, polling: 100 });
  const g15 = await host.evaluate(() => st.throwReadyAt - Date.now());
  console.log('after point-made (winSec=15) ms left', g15);
  assert.ok(g15 > 12000 && g15 < 16500, 'win window follows the mid-game 15s setting');
  const before = await ph.evaluate(() => st.throwReadyAt - (Date.now() - offset));
  await ph.evaluate(() => act('skip'));
  await ph.waitForFunction('canThrow()', { timeout: 8000, polling: 50 });
  const after = await ph.evaluate(() => st.throwReadyAt - (Date.now() - offset));
  console.log('continue skipped', before, '->', after);
  assert.ok(before > 5000 && after < 500, 'Continue still ends the win window early');
  console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'no page errors');
  await b.close(); if (errs.length) process.exit(2); console.log('WIN TIMER OK');
})().catch(e => { console.error('WIN TIMER FAIL', e.message); process.exit(1); });
