// Casino lobby screenshots: node test/casino-shots.js <url>  (OUT=/workspace/casino-notes/shots)
const P = require('puppeteer-core'), fs = require('fs');
const URL = process.argv[2] || 'http://localhost:3488', OUT = process.env.OUT || '/workspace/casino-notes/shots';
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
  const open = async (path, w, h, mob, keepPopup) => { const ctx = await b.createBrowserContext(), p = await ctx.newPage(); p.on('pageerror', e => errs.push(path + ' ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(path + ' console ' + m.text()); });
    await p.setViewport({ width: w, height: h, isMobile: mob, hasTouch: mob, deviceScaleFactor: mob ? 3 : 1 });
    if (!keepPopup) await p.evaluateOnNewDocument(() => { try { localStorage.setItem('casino-a2hs-dismissed-player', '1'); localStorage.setItem('casino-a2hs-dismissed-host', '1'); } catch (e) {} });
    await p.goto(URL + path, { waitUntil: 'networkidle0' }); await p.evaluate(() => document.fonts.ready); await sleep(1300); return p; };
  const shots = [['/casino', 412, 915, true, 'entrance-phone'], ['/casino', 1440, 900, false, 'entrance-desktop'], ['/casino', 1366, 1024, false, 'entrance-ipad-landscape'], ['/casino', 1024, 1366, true, 'entrance-ipad-portrait'], ['/casino', 915, 412, true, 'entrance-phone-landscape'],
    ['/casino/play', 412, 915, true, 'player-floor-phone'], ['/host/casino', 412, 915, true, 'host-floor-phone'], ['/casino/play', 1366, 1024, false, 'player-floor-ipad'], ['/host/casino', 1366, 1024, false, 'host-floor-ipad']];
  for (const [path, w, h, mob, name] of shots) { const p = await open(path, w, h, mob); await p.screenshot({ path: OUT + '/' + name + '.png' }); if (/floor-phone/.test(name)) await p.screenshot({ path: OUT + '/' + name + '-full.png', fullPage: true }); await p.close(); }
  // install popups (auto)
  for (const [path, name] of [['/casino/play', 'install-popup-player'], ['/host/casino', 'install-popup-host'], ['/casino', 'install-popup-entrance']]) { const p = await open(path, 412, 915, true, true); await p.waitForSelector('#a2hsModal', { timeout: 5000 }); await sleep(300); await p.screenshot({ path: OUT + '/' + name + '.png' }); await p.close(); }
  // door transition mid-way
  { const p = await open('/casino', 412, 915, true); await p.evaluate(() => { window.__nav = 0; }); await p.click('#doorPlayer'); await sleep(380); await p.screenshot({ path: OUT + '/entrance-door-transition.png' }); await p.close(); }
  console.log(errs.length ? errs.join('\n') : 'no page errors'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
