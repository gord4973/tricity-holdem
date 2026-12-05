// Phone landscape (915x412) + S21-size portrait layout check for the craps player screen. node test/craps-landscape.js <url>
const P = require('puppeteer-core'), io = require('socket.io-client'), fs = require('fs'), path = require('path');
const URL = process.argv[2] || 'http://localhost:3471', OUT = process.env.OUT || '/workspace/craps-notes/shots', PW = fs.readFileSync(path.join(__dirname, '../data/host_password.txt'), 'utf8').trim();
const call = (s, ev, o) => new Promise(r => s.emit(ev, o, r)), sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => { const h = io(URL + '/craps', { transports: ['websocket'] }); const c = await call(h, 'host:create', { pw: PW, min: 5, odds: '345', startChips: 1000, betSec: 0, stats: true, tips: true });
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] }); const errs = [];
  const res = {};
  for (const [w, hgt, nm] of [[915, 412, 'phone-landscape'], [740, 360, 'phone-landscape-small']]) { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.setViewport({ width: w, height: hgt, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await p.goto(URL + '/craps/j/' + c.pin); await p.type('#jname', nm.slice(-5) + w); await p.evaluate(() => join()); await p.waitForSelector('#waitS:not(.hidden), #game:not(.hidden)');
    if (!res.started) { await call(h, 'host:addBot', { level: 'pro' }); await call(h, 'host:start', {}); res.started = 1; }
    await p.waitForSelector('#game:not(.hidden)'); await sleep(1200);
    const m = await p.evaluate(() => { const r = document.querySelector('#boardWrap canvas').getBoundingClientRect(), t = document.getElementById('tray').getBoundingClientRect(); return { board: [Math.round(r.width), Math.round(r.height)], trayH: Math.round(t.height), overflow: document.documentElement.scrollHeight > innerHeight + 1 }; });
    res[nm] = m; await p.screenshot({ path: `${OUT}/${nm}.png` }); }
  console.log(JSON.stringify(res), errs.length ? errs : 'no page errors'); await b.close(); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });
