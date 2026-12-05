// Camera framing check: many simulated rolls on every aspect ratio; at the end of the zoom BOTH dice must project fully inside the view.
// node test/craps-camera.js <url> [rollsPerView]   (also saves a close-up screenshot per view in craps-notes/shots/camera-*.png)
const P = require('puppeteer-core'), assert = require('assert');
const URL = process.argv[2] || 'http://localhost:3471', N = +(process.argv[3] || 25), OUT = process.env.OUT || '/workspace/craps-notes/shots';
const VIEWS = [['phone-portrait', 412, 915, 'phone', 0], ['phone-landscape', 915, 412, 'phone', 0], ['ipad-portrait', 1024, 1366, 'phone', 0], ['ipad-host', 1366, 1024, 'host', 0], ['ipad-host-stats', 1366, 1024, 'host', 330], ['tv-host', 1920, 1080, 'host', 0]];
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'], protocolTimeout: 900000 }); let fails = 0, total = 0;
  for (const [nm, w, h, mode, inset] of VIEWS) { const p = await b.newPage(); p.on('pageerror', e => console.log('pageerror', e.message)); await p.setViewport({ width: w, height: h });
    await p.goto(URL + '/craps/host'); await p.waitForFunction('window.CrapsLayout');
    const r = await p.evaluate(async (mode, inset, N) => { document.body.innerHTML = '<div id=cv style="position:fixed;inset:0;background:#000"></div>'; const V = document.querySelector('meta[name=craps-v]').content;
      const M = await import('/craps/dice3d.js?v=' + V); const sc = new M.CrapsScene(document.getElementById('cv'), { mode, layoutCanvas: true }); window.__sc = sc; if (inset) sc.setInset(inset); sc.resize();
      const frames = n => new Promise(res => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      const res = []; let worstSpread = 0;
      for (let k = 0; k < N; k++) { const seed = (k * 7919 + 13) | 0, power = (k % 5) / 4, angle = ((k * 37) % 21 - 10) / 10;
        await sc.roll([1 + k % 6, 1 + (k * 5) % 6], { seed, power, angle, budget: 4.9, elapsed: 99 }); await frames(45);
        const o = sc.diceOnScreen(); const a = sc.dice[0].position, c = sc.dice[1].position; const spread = Math.hypot(a.x - c.x, a.z - c.z); worstSpread = Math.max(worstSpread, spread);
        res.push({ k, ok: o.ok, spread: +spread.toFixed(2), d: o.dice.map(d => [d.x0, d.y0, d.x1, d.y1].map(Math.round)) }); if (k < N - 1) { sc.endRoll(0); await frames(2); } }
      return { res, worstSpread }; }, mode, inset, N);
    const bad = r.res.filter(x => !x.ok); total += r.res.length; fails += bad.length;
    console.log(`${nm} ${w}x${h}${inset ? ' inset ' + inset : ''}: ${r.res.length - bad.length}/${r.res.length} both dice in frame, widest spread ${r.worstSpread.toFixed(2)} (table 22 wide)` + (bad.length ? ' BAD ' + JSON.stringify(bad.slice(0, 3)) : ''));
    await p.screenshot({ path: `${OUT}/camera-${nm}.png` }); await p.close(); }
  await b.close(); console.log(`camera: ${total - fails}/${total} rolls framed both dice`); assert.equal(fails, 0); console.log('CAMERA OK'); })().catch(e => { console.error('CAMERA FAIL', e.message); process.exit(1); });
