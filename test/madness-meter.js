// t155u/t156u: a FULL boost meter no longer pays on 1 flag. The filling spin only CHARGES it (BOOST READY pill + gauge 100%); 1 flag while charged = SO CLOSE and
// stays charged; exactly 2 flags = the Madness Wheel (same tier-1 wheel, pays unchanged) and the gauge empties. Rules explain it.
// node test/madness-meter.js   env: MT_VP=phone|ipad
const P = require('puppeteer-core'), assert = require('assert');
const BASE = process.env.MADNESS_URL || 'http://localhost:3490', wait = ms => new Promise(r => setTimeout(r, ms));
const VPS = { phone: { width: 412, height: 915 }, ipad: { width: 1024, height: 1366 } }, tag = process.env.MT_VP || 'phone', SH = '/workspace/madness-notes/shots';
(async () => { const b = await P.launch({ protocolTimeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }); let fails = 0;
  const p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  try {
    await p.setViewport({ ...VPS[tag], isMobile: true, hasTouch: true }); await p.goto(BASE + '/madness?debug=1&autostart=1&speed=0.5'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForFunction(() => window.G && !G.busy);
    await p.evaluate(() => { dbg.style.display = 'none'; }); await p.click('#billBtn'); await p.waitForFunction(() => !G.busy && G.st.cents > 0, { timeout: 30000 }); await wait(300);
    const spin = async f => { await p.waitForFunction(() => !G.busy, { timeout: 300000 }); await p.evaluate(f => { window.__near = null; G.force(f); }, f); await p.click('#spinBtn'); };
    const state = () => p.evaluate(() => ({ meter: G.st.meter, max: G.M.METER_MAX, pill: !document.getElementById('boostReady').classList.contains('hidden'), trig: window.__lastSpin && window.__lastSpin.trigger, near: window.__near && window.__near.what, gauge: MadShow.state.meter, busy: G.busy }));
    // 1) the filling spin charges the meter but does NOT fire
    await spin('meter'); await p.waitForFunction(() => window.__boostReady, { timeout: 60000 }); await p.waitForFunction(() => !G.busy, { timeout: 300000 }); await wait(500); let s = await state();
    assert.strictEqual(s.meter, s.max, 'meter charged'); assert.ok(!s.trig, 'no wheel on the filling spin'); assert.ok(s.pill, 'BOOST READY pill visible'); assert.ok(s.gauge > .95, 'gauge 100% ' + s.gauge);
    const txt = await p.$eval('#boostReady', e => e.textContent); assert.ok(/BOOST READY/.test(txt) && /2/.test(txt), 'pill text ' + txt); await p.screenshot({ path: `${SH}/meter-ready-${tag}.png` });
    // 2) charged + 1 flag = SO CLOSE, stays charged
    await spin('meter1'); await p.waitForFunction(() => window.__near, { timeout: 60000 }); await wait(500); await p.screenshot({ path: `${SH}/meter-soclose-${tag}.png` }); await p.waitForFunction(() => !G.busy, { timeout: 300000 }); s = await state();
    assert.ok(/1 CHECKERED FLAG/.test(s.near), 'so-close for 1 flag: ' + s.near); assert.ok(!s.trig, 'no wheel on 1 flag'); assert.strictEqual(s.meter, s.max, 'still charged'); assert.ok(s.pill);
    // 3) charged + 2 flags: the gauge GROWS, DETACHES, FLIES to an empty reel cell and MORPHS into the 3rd flag (~4.5 s at speed 1), THEN the tier-1 wheel fires and the gauge is empty
    await p.evaluate(() => { window.__madSpeed = 1; window.__tr = null; setInterval(() => { const t = window.__lastSpin && window.__lastSpin.trigger; if (t && t.via === 'meter' && !window.__tr) window.__tr = t; }, 30); });
    const t0 = Date.now(); await spin('meterready'); const seen = {}, gauges = {};
    for (const ph of ['charge', 'rise', 'fly', 'morph']) { await p.waitForFunction(ph => window.__boostFly && window.__boostFly.phase === ph, { timeout: 90000, polling: 30 }, ph); seen[ph] = Date.now() - t0; gauges[ph] = await p.evaluate(() => ({ g: MadShow.state.meter, f: window.__boostFly.u, x: window.__boostFly.x, y: window.__boostFly.y })); if (ph !== 'charge') await p.screenshot({ path: `${SH}/meter-fly-${ph}-${tag}.png` }); }
    await p.waitForFunction(() => window.__boostFly.phase === 'done', { timeout: 30000, polling: 30 }); const marks = await p.evaluate(() => window.__boostFly.marks), bm = await p.evaluate(() => window.__boostMorph);
    const total = marks.find(m => m[0] === 'done')[1]; assert.ok(total > 3800 && total < 6500, 'flight lasts ~4.5 s: ' + total + ' ' + JSON.stringify(marks)); assert.ok(gauges.charge.g > .95, 'gauge still FULL while charging ' + JSON.stringify(gauges.charge)); assert.ok(gauges.rise.g < .05, 'real gauge emptied at detach ' + JSON.stringify(gauges.rise));
    assert.ok(bm && bm.morphed && bm.target, 'morphed into a cell ' + JSON.stringify(bm));
    const fl = await p.evaluate(() => { let n = 0; window.__lastSpin.grid.forEach(c => c.forEach(x => { if (x.s === 'FL') n++; })); return { n, tgt: window.__boostMorph.target, rows: window.__lastSpin.grid.map(c => c.map(x => x.s).join('')) }; }); assert.strictEqual(fl.n, 3, 'reels show 3 flags ' + JSON.stringify(fl));
    await p.waitForFunction(() => window.__tr, { timeout: 90000 }); await p.waitForFunction(() => !G.busy, { timeout: 300000 }); await wait(400); s = await state(); s.trig = await p.evaluate(() => window.__tr);
    assert.ok(s.trig && s.trig.via === 'meter' && s.trig.tier === 1, 'wheel fired via meter ' + JSON.stringify(s.trig)); assert.strictEqual(s.meter, 0, 'meter emptied'); assert.ok(!s.pill, 'pill hidden after firing');
    console.log('  flight', total + 'ms', JSON.stringify(marks), 'target reel,row', fl.tgt, fl.rows.join(' '));
    // 4) rules text
    const rules = await p.evaluate(() => { document.getElementById('menuBtn').click(); document.getElementById('rulesBtn').click(); return document.getElementById('menu').innerHTML; }); assert.ok(/BOOST READY/.test(rules) && /2 checkered flags/i.test(rules), 'rules mention BOOST READY + 2 flags');
    assert.deepStrictEqual(errs, []); console.log(`meter ${tag}: fill -> READY (no wheel), 1 flag = SO CLOSE & still charged, 2 flags = gauge flies to become the 3rd flag then wheel tier 1 + emptied, rules updated`);
  } catch (e) { fails++; console.log('FAIL', e.message); try { await p.screenshot({ path: `${SH}/meter-FAIL-${tag}.png` }); } catch (e2) {} }
  await b.close(); console.log(fails ? 'FAIL madness-meter' : 'PASS madness-meter'); process.exit(fails ? 1 : 0); })();
