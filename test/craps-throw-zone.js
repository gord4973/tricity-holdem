// Smoke: as the shooter, bet spots that used to sit under the tall throw pad (Field, Don't Pass, Pass Line)
// stay tappable, and a swipe must start on one of the two dice to roll.
// node test/craps-throw-zone.js <url>   (server needs TEST_HOOKS=1)
const P = require('puppeteer-core'), fs = require('fs'), path = require('path'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3471', OUT = process.env.OUT || '/workspace/craps-notes/shots';
const PW = fs.readFileSync(path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000 });
  const errs = []; const mk = async (w, h, mob, nm) => { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(nm + ' ' + e.message)); await p.setViewport({ width: w, height: h, isMobile: mob, hasTouch: mob, deviceScaleFactor: 1 }); return p; };
  const host = await mk(1180, 820, false, 'host'); await host.goto(URL + '/craps/host'); await host.type('#pw', PW); await host.select('#bt', '0');
  await host.evaluate(() => create()); await host.waitForSelector('#lobby:not(.hidden)'); const pin = await host.evaluate(() => st.pin);
  const ph = await mk(412, 915, true, 'phone'); await ph.goto(URL + '/craps/j/' + pin); await ph.type('#jname', 'Gord'); await ph.evaluate(() => join()); await ph.waitForSelector('#waitS:not(.hidden)');
  await host.evaluate(() => addBot('regular')); await host.evaluate(() => cmd('host:start')); await ph.waitForSelector('#game:not(.hidden)');
  await ph.waitForFunction('canThrow()', { timeout: 45000, polling: 200 }); await sleep(400);
  const geo = await ph.evaluate(() => {
    const r = id => { const e = document.querySelector(id); if (!e) return null; const b = e.getBoundingClientRect(), cs = getComputedStyle(e); return { x: b.x, y: b.y, w: b.width, h: b.height, pe: cs.pointerEvents, bottom: b.bottom, top: b.top, left: b.left, right: b.right }; };
    const pad = r('#throwPad'), dz = r('#throwPad .dz'), tray = r('#tray'), field = r('.tap[data-spot="field"]'), dp = r('.tap[data-spot="dp"]'), pass = r('.tap[data-spot="pass"]'), come = r('.tap[data-spot="come"]'), h6 = r('.tap[data-spot="h6"]');
    const hits = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const cx = el => ({ x: el.left + el.w / 2, y: el.top + el.h / 2 });
    const inDz = (el) => { const p = cx(el); return p.x >= dz.left && p.x <= dz.right && p.y >= dz.top && p.y <= dz.bottom; };
    return { pad, dz, tray, field, dp, pass, come, pePad: pad.pe, peDz: dz.pe,
      fieldUnderDice: inDz(field), dpUnderDice: inDz(dp), comeUnderDice: inDz(come), h6UnderDice: inDz(h6),
      fieldHitsPad: hits(field, pad), fieldHitsDz: hits(field, dz),
      padH: +pad.h.toFixed(1), dzH: +dz.h.toFixed(1), vh: innerHeight };
  });
  console.log('zone', JSON.stringify(geo, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v));
  assert.equal(geo.pePad, 'none', 'throw pad itself does not capture taps');
  assert.equal(geo.peDz, 'auto', 'the two dice capture the swipe');
  assert.ok(geo.dzH < 160, 'dice hit area is compact, not a lower-screen slab');
  assert.ok(geo.padH < geo.vh * .28, 'the hint+dice cluster is much shorter than the old 42vh overlay');
  assert.ok(!geo.fieldUnderDice && !geo.dpUnderDice && !geo.comeUnderDice && !geo.h6UnderDice, 'Field / Don\'t Pass / Come / Hard 6 centers are not under the dice');
  await ph.screenshot({ path: OUT + '/phone-shooter-dice-zone.png' });

  // Field (used to sit under the overlay) must take a bet
  const fieldBefore = await ph.evaluate(() => { const p = st.players.find(q => q.id === me.id); return (p.bets && p.bets.field) || 0; });
  await ph.evaluate(() => document.querySelector('.tap[data-spot="field"]').click());
  await sleep(400);
  const fieldAfter = await ph.evaluate(() => { const p = st.players.find(q => q.id === me.id); return (p.bets && p.bets.field) || 0; });
  console.log('field bet', fieldBefore, '->', fieldAfter);
  assert.ok(fieldAfter > fieldBefore, 'Field (formerly under the throw pad) is tappable');

  // a swipe that starts on the felt (not on a die) must not roll
  const stage0 = await ph.evaluate(() => st.stage);
  const felt = await ph.evaluate(() => { const f = document.querySelector('.tap[data-spot="field"]').getBoundingClientRect(); return { x: f.left + f.width / 2, y: f.top + f.height / 2 }; });
  await ph.mouse.move(felt.x, felt.y); await ph.mouse.down();
  for (let i = 1; i <= 6; i++) { await ph.mouse.move(felt.x, felt.y - i * 30); await sleep(16); }
  await ph.mouse.up(); await sleep(300);
  assert.equal(await ph.evaluate(() => st.stage), stage0, 'a swipe that does not start on a die does not roll');

  // swipe up starting on a die does roll
  const r = await ph.evaluate(() => { const b = document.querySelector('#throwPad .dz').getBoundingClientRect(); return { x: b.x + b.width * .25, y: b.y + b.height / 2 }; });
  await ph.mouse.move(r.x, r.y); await ph.mouse.down();
  for (let i = 1; i <= 6; i++) { await ph.mouse.move(r.x, r.y - i * 30); await sleep(16); }
  await ph.mouse.up();
  await ph.waitForFunction('st.stage==="rolling"', { timeout: 10000, polling: 100 });
  console.log('swipe from a die started the roll');
  console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'no page errors');
  await b.close(); if (errs.length) process.exit(2); console.log('THROW ZONE OK');
})().catch(e => { console.error('THROW ZONE FAIL', e.message); process.exit(1); });
