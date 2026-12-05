// Add-to-home-screen on player and host: button, modal, copy link, icon, hide in standalone.
// node test/craps-a2hs.js <url>
const P = require('puppeteer-core'), fs = require('fs'), path = require('path'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3471';
const OUT = process.env.OUT || '/workspace/craps-notes/shots';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'], protocolTimeout: 120000 });
  const errs = [];
  const open = async (path, w, h, mob, perm) => {
    const ctx = await b.createBrowserContext();
    if (perm) await ctx.overridePermissions(URL, ['clipboard-read', 'clipboard-write']);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.setViewport({ width: w, height: h, isMobile: mob, hasTouch: mob, deviceScaleFactor: 2 });
    await p.goto(URL + path, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction('window.CrapsInstall');
    return p;
  };

  // ---- player join: auto-show on open (Hold'em-style install popup) ----
  const ph = await open('/craps', 412, 915, true, true);
  await ph.evaluate(() => localStorage.removeItem(CrapsInstall.KEY));
  await ph.evaluate(() => CrapsInstall.maybeAuto());
  await ph.waitForSelector('#a2hsModal', { timeout: 5000 });
  assert.equal(await ph.evaluate(() => CrapsInstall.standalone()), false);
  assert.ok(/icon-craps-player-512\.png/.test(await ph.$eval('.a2hsPreview', el => el.src)), 'auto popup uses player icon');
  await ph.screenshot({ path: OUT + '/phone-install-popup.png', fullPage: false });
  await ph.click('#a2hsModal button[onclick="CrapsInstall.close()"]');
  assert.equal(await ph.$('#a2hsModal'), null);
  assert.equal(await ph.evaluate(() => CrapsInstall.dismissed()), true, 'dismiss is remembered');
  await ph.reload({ waitUntil: 'domcontentloaded' });
  await ph.waitForFunction('window.CrapsInstall');
  await ph.evaluate(() => new Promise(r => setTimeout(r, 900)));
  assert.equal(await ph.$('#a2hsModal'), null, 'no auto popup after dismiss');
  assert.equal(await ph.$eval('.a2hsBtn', el => !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none'), true, 'player join button visible');
  await ph.click('.a2hsBtn');
  await ph.waitForSelector('#a2hsModal');
  const player = await ph.evaluate(() => ({
    preview: document.querySelector('.a2hsPreview').src,
    goHidden: document.getElementById('a2hsGo').hidden,
    title: document.querySelector('#a2hsModal .a2hsCard div').textContent,
    steps: document.querySelector('.a2hsSteps').innerText,
    help: document.querySelector('#a2hsModal a').getAttribute('href'),
  }));
  console.log('player modal', player.preview.replace(URL, ''), 'goHidden', player.goHidden);
  assert.ok(/icon-craps-player-512\.png/.test(player.preview), 'player icon preview');
  assert.ok(!/icon-craps-host-512|icon-holdem|icon-192/.test(player.preview), 'not a host or holdem icon');
  assert.ok(player.steps.includes('Add to Home'), 'install steps shown');
  assert.equal(player.help, '/craps/icons');
  await ph.screenshot({ path: OUT + '/phone-add-home.png', fullPage: false });

  await ph.click('#a2hsCopy');
  await ph.waitForFunction("document.getElementById('a2hsNote') && document.getElementById('a2hsNote').textContent.includes('Link copied')");
  const copied = await ph.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, URL + '/craps', 'copy is /craps with no PIN');
  console.log('copied player', copied);

  const fetched = await ph.evaluate(async () => {
    const r = await fetch(document.querySelector('.a2hsPreview').src);
    return { ok: r.ok, type: r.headers.get('content-type'), len: (await r.arrayBuffer()).byteLength };
  });
  assert.ok(fetched.ok && fetched.len > 1000, 'player icon downloadable');
  console.log('player icon', fetched);

  // fake Android install prompt then reopen
  await ph.evaluate(() => CrapsInstall.close());
  await ph.evaluate(() => {
    const ev = new Event('beforeinstallprompt');
    ev.prompt = () => { window.__prompted = true; return Promise.resolve(); };
    ev.userChoice = Promise.resolve({ outcome: 'accepted' });
    dispatchEvent(ev);
  });
  await ph.click('.a2hsBtn');
  await ph.waitForSelector('#a2hsGo:not([hidden])');
  await ph.click('#a2hsGo');
  assert.equal(await ph.evaluate(() => window.__prompted), true, 'beforeinstallprompt used');
  assert.equal(await ph.$('#a2hsModal'), null, 'modal closed after install');
  console.log('beforeinstallprompt ok');

  // standalone hides the button (JS class; Chrome's CDP cannot emulate display-mode)
  const hidden = await ph.evaluate(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = q => /display-mode:\s*(standalone|fullscreen)/.test(q)
      ? { matches: true, media: q, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){}, dispatchEvent(){ return false; }, onchange: null }
      : orig(q);
    CrapsInstall.sync();
    const el = document.querySelector('#joinS .a2hsBtn');
    return { js: el.classList.contains('hidden'), stand: CrapsInstall.standalone(), display: getComputedStyle(el).display };
  });
  console.log('standalone hide', hidden);
  assert.ok(hidden.stand && hidden.js && hidden.display === 'none', 'button hidden in standalone');

  // ---- host login auto-show (no PIN typed) ----
  const host = await open('/host/craps', 1180, 820, false, true);
  assert.equal(await host.evaluate(() => location.pathname), '/host/craps');
  await host.evaluate(() => localStorage.removeItem(CrapsInstall.KEY));
  await host.evaluate(() => CrapsInstall.maybeAuto());
  await host.waitForSelector('#a2hsModal', { timeout: 5000 });
  assert.ok(/icon-craps-host-512\.png/.test(await host.$eval('.a2hsPreview', el => el.src)), 'auto popup uses host icon');
  await host.screenshot({ path: OUT + '/host-install-popup.png' });
  // leaving the start screen closes an auto popup without remembering, so it can show next visit
  await host.evaluate(() => { show('tbl'); });
  assert.equal(await host.$('#a2hsModal'), null, 'auto popup hides on the live table');
  await host.evaluate(() => { show('login'); });
  await host.waitForSelector('#a2hsModal', { timeout: 5000 });
  await host.click('#a2hsModal button[onclick="CrapsInstall.close()"]');
  assert.equal(await host.evaluate(() => CrapsInstall.dismissed()), true, 'host dismiss remembered');
  assert.equal(await host.$eval('#login .a2hsBtn', el => !el.classList.contains('hidden')), true, 'host login button visible');
  await host.click('#login .a2hsBtn');
  await host.waitForSelector('#a2hsModal');
  const hm = await host.evaluate(() => ({
    preview: document.querySelector('.a2hsPreview').src,
    title: document.querySelector('#a2hsModal .a2hsCard div').textContent,
  }));
  console.log('host modal', hm.preview.replace(URL, ''), hm.title);
  assert.ok(/icon-craps-host-512\.png/.test(hm.preview), 'host icon preview');
  assert.ok(!/icon-craps-player-512/.test(hm.preview), 'not the player icon');
  assert.ok(/Host/i.test(hm.title), 'host title');
  // Confirm no host PIN leaked in the modal
  const modalTxt = await host.evaluate(() => document.getElementById('a2hsModal').innerText);
  assert.ok(!/\b\d{4}\b/.test(modalTxt), 'modal has no PIN');
  await host.screenshot({ path: OUT + '/host-add-home.png' });
  await host.click('#a2hsCopy');
  await host.waitForFunction("document.getElementById('a2hsNote') && document.getElementById('a2hsNote').textContent.includes('Link copied')");
  const hcopy = await host.evaluate(() => navigator.clipboard.readText());
  assert.equal(hcopy, URL + '/host/craps', 'copy is /host/craps with no PIN');
  console.log('copied host', hcopy);

  const hicon = await host.evaluate(async () => {
    const r = await fetch(document.querySelector('.a2hsPreview').src);
    return { ok: r.ok, len: (await r.arrayBuffer()).byteLength };
  });
  assert.ok(hicon.ok && hicon.len > 1000, 'host icon downloadable');

  // menu entry exists on the player after a mock openMenu isn't needed if source has the hook;
  // confirm play.js wired by fetching the script
  const playSrc = await ph.evaluate(async () => (await fetch('/craps/play.js')).text());
  assert.ok(playSrc.includes('CrapsInstall.open()') && playSrc.includes('Add to Home Screen'), 'in-game menu hook');
  const hostSrc = await host.evaluate(async () => document.querySelector('.tools .a2hsBtn') ? 'toolbar' : 'missing');
  // login page may have hidden #tbl tools still in DOM
  const tools = await host.evaluate(() => !!document.querySelector('.tools .a2hsBtn'));
  assert.ok(tools, 'host toolbar button present');
  console.log('toolbar', tools, 'play hook ok');

  if (errs.length) { console.error('page errors', errs); throw new Error(errs[0]); }
  await b.close();
  console.log('A2HS OK');
})().catch(e => { console.error('A2HS FAIL', e); process.exit(1); });