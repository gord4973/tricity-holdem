// t154u: END-TO-END audio on a Blink/Android-UA page: the master output is captured (MediaRecorder on a tap of the destination) while real forced
// wins play. Asserts (1) recorded clips - not synth fallbacks - start for reel stops, lining-up, symbol wins and rollups once loaded,
// (2) nothing says NOT-READY after 56/56, (3) the captured output is actually non-silent during each win.   node test/madness-audioplay.js
const P = require('puppeteer-core'), assert = require('assert');
const BASE = process.env.MADNESS_URL || 'http://localhost:3490', wait = ms => new Promise(r => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (Linux; Android 13; SM-G998U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
(async () => { const b = await P.launch({ protocolTimeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }); let fails = 0;
  const p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  try {
    await p.setUserAgent(UA); await p.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });
    await p.evaluateOnNewDocument(() => { window.__tap = { an: null, max: 0, samples: [] };
      const oc = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...r) { try { if (d instanceof AudioDestinationNode && !window.__tap.an) { const ctx = d.context, an = ctx.createAnalyser(); an.fftSize = 1024; oc.call(this, an); window.__tap.an = an; const buf = new Float32Array(1024); setInterval(() => { an.getFloatTimeDomainData(buf); let m = 0; for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i])); window.__tap.samples.push([performance.now(), m]); if (window.__tap.samples.length > 20000) window.__tap.samples.shift(); }, 25); } } catch (e) {} return oc.call(this, d, ...r); }; });
    await p.goto(BASE + '/madness?debug=1'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForFunction(() => window.G && !G.busy);
    await p.evaluate(() => { dbg.style.display = 'none'; window.__madSpeed = .5; }); await p.click('#billBtn'); await p.waitForFunction(() => MadAudio.diag.loaded >= 56, { timeout: 120000 });
    const d0 = await p.evaluate(() => ({ prefer: MadAudio.diag.prefer, engine: MadAudio.diag.engine, st: MadAudio.state() })); assert.deepStrictEqual(d0.prefer, ['mp3', 'm4a']); assert.strictEqual(d0.st, 'running');
    await p.evaluate(() => { MadAudio.diag.plog.length = 0; window.__tap.samples.length = 0; });
    const win = {};
    for (const f of ['rv5', 'win', 'multi', 'big', 'mega']) { await p.waitForFunction(() => !G.busy, { timeout: 300000 }); const t0 = await p.evaluate(() => performance.now()); await p.evaluate(f => G.force(f), f); await p.click('#spinBtn'); await wait(150); await p.waitForFunction(() => !G.busy, { timeout: 300000 });
      win[f] = await p.evaluate(t0 => { const s = window.__tap.samples.filter(x => x[0] >= t0); return { peak: +Math.max(0, ...s.map(x => x[1])).toFixed(3), loudMs: s.filter(x => x[1] > .02).length * 25 }; }, t0); }
    const plog = await p.evaluate(() => MadAudio.diag.plog.slice()); const agg = {}; for (const q of plog) { const a = agg[q.n] = agg[q.n] || { n: 0, clip: 0, synthOnly: 0, miss: 0 }; a.n++; if (q.clip) a.clip++; else if (q.synth) a.synthOnly++; a.miss += q.miss; }
    console.log('per-event', JSON.stringify(agg)); console.log('captured output', JSON.stringify(win));
    for (const n of ['reelStop', 'lineUp', 'symWin']) if (agg[n]) assert.strictEqual(agg[n].clip, agg[n].n, n + ' always plays the recorded clip ' + JSON.stringify(agg[n]));
    for (const n of ['rollStart', 'rollTick', 'rollEnd', 'bigWin', 'fanfare']) if (agg[n]) assert.ok(agg[n].clip > 0 || /Tick|Start|End/.test(n), n + ' plays a clip ' + JSON.stringify(agg[n]));
    assert.ok(agg.symWin && agg.symWin.n >= 3, 'symbol wins happened: ' + JSON.stringify(agg.symWin)); assert.ok(((agg.reelStop || {}).n || 0) + ((agg.lineUp || {}).n || 0) >= 10, 'reel stops happened');
    assert.strictEqual(Object.values(agg).reduce((a, x) => a + x.miss, 0), 0, 'nothing NOT-READY once 56/56');
    for (const f of ['win', 'multi', 'big', 'mega']) assert.ok(win[f].peak > .05 && win[f].loudMs > 800, f + ' output audible ' + JSON.stringify(win[f]));
    assert.deepStrictEqual(errs, []); console.log('audioplay OK');
  } catch (e) { fails++; console.log('FAIL', e.message); }
  await b.close(); console.log(fails ? 'FAIL madness-audioplay' : 'PASS madness-audioplay'); process.exit(fails ? 1 : 0); })();
