// End-to-end: 1 host (iPad landscape) + 2 phones (412x915 portrait, 1 iPad portrait) + bots. Checks joining, betting, shooting, payouts, tips, stats.
// node test/craps-e2e.js <url>   (server with TEST_HOOKS=1 for rigged rolls)
const P = require('puppeteer-core'), fs = require('fs'), path = require('path'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3471', OUT = process.env.OUT || '/workspace/craps-notes/shots', PW = fs.readFileSync(process.env.PWF || path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000 });
  const errs = global.__errs = []; const page = async (w, h, name, mobile) => { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ' pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/manifest|404/.test(m.text())) errs.push(name + ' ' + m.text()); });
    await p.setViewport({ width: w, height: h, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: mobile ? 2 : 1 }); if (mobile) await p.setUserAgent('Mozilla/5.0 (Linux; Android 14; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'); return p; };
  const host = await page(1366, 1024, 'host'); await host.goto(URL + '/craps/host'); await host.type('#pw', PW); await host.click('#ston'); await host.select('#bt', '0'); await host.evaluate(() => create()); await host.waitForSelector('#lobby:not(.hidden)');
  const pin = await host.evaluate(() => st.pin);
  const ph1 = await page(412, 915, 'phone1', true), ph2 = await page(412, 915, 'phone2', true), pad = await page(1024, 1366, 'ipad');
  for (const [p, n] of [[ph1, 'Gord'], [ph2, 'Sam'], [pad, 'Tina']]) { await p.goto(URL + '/craps/j/' + pin); await p.type('#jname', n); await p.evaluate(() => join()); await p.waitForSelector('#waitS:not(.hidden)'); }
  await ph1.screenshot({ path: OUT + '/phone-lobby.png' });
  for (const l of ['beginner', 'regular', 'pro', 'highroller']) { await host.evaluate(l => addBot(l), l); await sleep(120); }
  await host.evaluate(() => cmd('host:start')); await ph1.waitForSelector('#game:not(.hidden)'); await sleep(1500);
  // phone1 is seat 1 -> shooter. Rig: come-out 3+3 (point 6), then 4+2 (point made), then 6+1 (natural), 2+2, 4+3 (seven out)
  await host.evaluate(() => new Promise(r => s.emit('test:rig', { rolls: [[3, 3], [4, 2], [5, 6], [2, 2], [4, 3]] }, r)));
  const st1 = await ph1.evaluate(() => ({ shooter: me.shooter, tips: !!document.querySelector('#tipBox .tip'), stage: st.stage }));
  assert.ok(st1.shooter, 'first human is the shooter'); assert.ok(st1.tips, 'tips show by default');
  // bets: phone1 pass line by tapping the felt; phone2 pass + field; ipad dont pass
  const tap = async (p, spot) => { await p.waitForFunction('st && st.stage==="betting" && Date.now() - offset >= st.throwReadyAt - 100', { timeout: 45000, polling: 100 }); await p.evaluate(sp => document.querySelector(`.tap[data-spot="${sp}"]`).click(), spot); await sleep(250); };
  await tap(ph1, 'pass'); await tap(ph2, 'pass'); await tap(ph2, 'field'); await tap(pad, 'dp');
  let bets = await host.evaluate(() => Object.fromEntries(st.players.map(p => [p.name, p.bets])));
  assert.equal(bets.Gord.pass, 500); assert.equal(bets.Sam.field, 500); assert.equal(bets.Tina.dp, 500);
  await ph1.screenshot({ path: OUT + '/phone-tips.png' }); await pad.screenshot({ path: OUT + '/ipad-portrait-bets.png' });
  // swipe up on the throw pad
  const swipe = async p => { await p.waitForFunction('canThrow()', { timeout: 45000, polling: 250 }).catch(async e => { console.log('DBG canThrow', await p.evaluate(() => JSON.stringify({ stage: st.stage, sh: me && me.shooter, shooterId: st.shooterId, paused: st.paused, wait: st.throwReadyAt - (Date.now() - offset), offset, rolling: !!st.rolling, seq: st.seq }))); throw e; }); const r = await p.evaluate(() => { const b = document.querySelector('#throwPad .dz').getBoundingClientRect(); const x = b.x + b.width / 2, y = b.y + b.height / 2, el = document.elementFromPoint(x, y); return { x, y, el: el && [el.tagName, el.parentElement.id, el.parentElement.className, el.parentElement.parentElement.id].join('|') }; }); console.log('DBG pad', r.el);
    await p.mouse.move(r.x, r.y); await p.mouse.down(); for (let i = 1; i <= 6; i++) { await p.mouse.move(r.x + i * 4, r.y - i * 30); await sleep(16); } await p.mouse.up(); };
  await swipe(ph1); await ph1.waitForFunction('st.stage==="rolling"', { timeout: 10000, polling: 100 }); await sleep(1400); await ph1.screenshot({ path: OUT + '/phone-roll-mid.png' });
  await ph1.waitForFunction('st.stage==="betting" && st.point===6', { timeout: 45000, polling: 250 }); await sleep(300); await ph1.screenshot({ path: OUT + '/phone-point-set.png' });
  // point on: odds behind pass (tap pass line -> odds), place 8, hard 6 on the iPad
  await tap(ph1, 'pass'); await tap(ph1, 'p8'); await tap(pad, 'h6');
  bets = await host.evaluate(() => Object.fromEntries(st.players.map(p => [p.name, p.bets]))); assert.equal(bets.Gord.po, 500); assert.equal(bets.Gord.p8, 600); assert.equal(bets.Tina.h6, 500);
  const t0 = Date.now(); const before = await host.evaluate(() => st.players.find(p => p.name === 'Gord').chips);
  for (const p of [host, ph1]) await p.evaluate(() => { window.__bnHold = 60000; const s = document.createElement('style'); s.id = 'freeze'; s.textContent = '.bnr{animation-delay:-1.2s!important;animation-play-state:paused!important}'; document.head.appendChild(s); });
  await host.evaluate(() => { window.__bn = []; new MutationObserver(() => { const t = document.querySelector('#banners').innerText; if (t) __bn.push(t); }).observe(document.querySelector('#banners'), { childList: true }); });
  await swipe(ph1); await host.waitForFunction('st.lastRoll && st.lastRoll.t===6 && st.stage==="betting" && st.lastRoll.n===2', { timeout: 45000, polling: 250 }).catch(async e => { console.log('DBG host', await host.evaluate(() => JSON.stringify({ stage: st.stage, rollNo: st.rollNo, lr: st.lastRoll && [st.lastRoll.n, st.lastRoll.t, st.lastRoll.seq], seq: st.seq, sh: st.shooterId }))); console.log('DBG ph', await ph1.evaluate(() => JSON.stringify({ stage: st.stage, rollNo: st.rollNo, err: document.querySelector('#toasts') && document.querySelector('#toasts').innerText }))); throw e; });
  await host.waitForFunction('__bn.length', { timeout: 15000, polling: 100 }); console.log('banners', await host.evaluate(() => __bn.join(' / '))); await sleep(600); await host.screenshot({ path: OUT + '/host-big-win.png' }); await ph1.waitForSelector('#banners .bnr', { timeout: 15000 }); await sleep(300); await ph1.screenshot({ path: OUT + '/phone-win.png' });
  for (const p of [host, ph1]) await p.evaluate(() => { window.__bnHold = 0; document.getElementById('freeze').remove(); document.getElementById('banners').innerHTML = ''; });
  console.log('DBG', JSON.stringify(await host.evaluate(() => ({ lr: { seq: st.lastRoll.seq, t: st.lastRoll.t, res: st.lastRoll.results }, ids: st.players.map(p => p.id + ':' + p.name) }))));
  const g = await host.evaluate(() => ({ chips: st.players.find(p => p.name === 'Gord').chips, res: st.lastRoll.results[st.players.find(p => p.name === 'Gord').id] }));
  // pass 5 wins 5 (stays up), odds 5 wins 6 and comes back: +5 +5+6 = chips +16 vs before (place 8 still up)
  assert.equal(g.chips - before, 1600, 'pass + odds paid correctly: ' + JSON.stringify(g.res));
  assert.equal((await host.evaluate(() => st.lastRoll.results[st.players.find(p => p.name === 'Tina').id].net)), -500 - 500, "Tina loses don't pass and hard 6 (easy 6)");
  // stats visible on phone + host
  assert.ok(await host.evaluate(() => !!document.querySelector('#side .stats'))); await ph1.evaluate(() => openStats()); await sleep(300); await ph1.screenshot({ path: OUT + '/phone-stats.png' }); await ph1.evaluate(() => closeSheet());
  // tips toggle per player
  await ph2.evaluate(() => toggleTips()); await sleep(200); assert.ok(await ph2.evaluate(() => !document.querySelector('#tipBox .tip')), 'phone2 tips off'); assert.ok(await ph1.evaluate(() => tipsEnabled()), 'phone1 still on');
  // let the rigged rolls play out to a seven-out, shooter passes to phone2 (next seat)
  for (let i = 0; i < 3; i++) { await swipe(ph1); await host.waitForFunction(n => st.lastRoll.n === n && st.stage === 'betting', { timeout: 45000, polling: 250 }, 3 + i); }
  const sh = await host.evaluate(() => ({ shooter: st.players.find(p => p.id === st.shooterId).name, ev: st.lastRoll.events.map(e => e.k) })); assert.ok(sh.ev.includes('sevenOut')); assert.equal(sh.shooter, 'Sam', 'dice pass to the next seat');
  await sleep(400); await host.screenshot({ path: OUT + '/host-seven-out.png' });
  // bot shooter path: Sam sits out -> his turn is skipped after the away timer
  await ph2.evaluate(() => act('sitout', { on: true })); await host.waitForFunction('st.shooterId && st.players.find(p=>p.id===st.shooterId).name!=="Sam"', { timeout: 15000, polling: 250 });
  await swipe(pad); await host.waitForFunction('st.rollNo>=6', { timeout: 60000, polling: 250 }); // Tina shoots from the iPad
  // buy-in toggle mid game + rebuy
  console.log(JSON.stringify(await host.evaluate(() => ({ rolls: st.rollNo, players: st.players.map(p => p.name + ':' + p.chips) }))));
  await ph1.setViewport({ width: 915, height: 412, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await sleep(800); await ph1.screenshot({ path: OUT + '/phone-landscape.png' });
  await host.evaluate(() => cmd('host:end')); await ph1.waitForSelector('#overS:not(.hidden)'); await host.screenshot({ path: OUT + '/host-gameover.png' });
  console.log(errs.length ? 'ERRORS:\n' + errs.slice(0, 15).join('\n') : 'no page errors'); await b.close(); if (errs.length) process.exit(2); console.log('E2E OK'); })().catch(e => { console.error('page errors', JSON.stringify(global.__errs || [])); console.error('E2E FAIL', e); process.exit(1); });
