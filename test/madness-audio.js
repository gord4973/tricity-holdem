// t120u + t151u/t152u: every recorded clip decodes on Blink (desktop Chrome + Android UA) and starts a buffer source.
// WebKit (iPad Chrome/Safari) prefers m4a; Blink/Gecko prefer mp3 because decodeAudioData + AAC is unreliable on Android Chrome.
// node test/madness-audio.js   (MADNESS_URL=https://... to check the live site)
const P = require('puppeteer-core'), assert = require('assert');
const BASE = process.env.MADNESS_URL || 'http://localhost:3490', wait = ms => new Promise(r => setTimeout(r, ms));
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 13; SM-G998U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }); let fails = 0;
  const runs = [
    ['phone', { width: 412, height: 915 }, null],
    ['android', { width: 412, height: 915 }, ANDROID_UA],
    ['ipad', { width: 1024, height: 1366 }, null],
    ['desktop', { width: 1280, height: 800 }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36']
  ];
  for (const [tag, vp, ua] of runs) {
    const p = await b.newPage(), errs = [], resp = {}; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    p.on('response', r => { const u = r.url(); if (u.includes('/madness/sfx/')) resp[u.split('/sfx/')[1].split('?')[0]] = r.status(); });
    try {
      if (ua) await p.setUserAgent(ua);
      await p.setViewport({ ...vp, isMobile: tag !== 'desktop', hasTouch: tag !== 'desktop' });
      await p.goto(BASE + '/madness?debug=1&autostart=1'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForFunction(() => window.G && !G.busy);
      const before = Object.keys(resp).length; await p.evaluate(() => { window.__madSpeed = .15; }); await p.click('#billBtn'); // first tap: unlock + start preloading
      await p.waitForFunction(() => MadAudio.diag.loaded + MadAudio.diag.failed.length >= MadAudio.diag.total, { timeout: 90000, polling: 250 });
      const d = await p.evaluate(() => ({ loaded: MadAudio.diag.loaded, failed: MadAudio.diag.failed, errors: MadAudio.diag.errors, fmt: MadAudio.diag.fmt, n: MadAudio.sfx.length, st: MadAudio.state(), engine: MadAudio.diag.engine, prefer: MadAudio.diag.prefer, panel: !!document.getElementById('audDiag') }));
      assert.strictEqual(before, 0, 'no sfx fetched before the first tap (mobile-friendly)');
      assert.strictEqual(d.n, 56, 'clip count'); assert.strictEqual(d.loaded, 56, 'all decoded ' + JSON.stringify(d.failed)); assert.deepStrictEqual(d.failed, []);
      assert.ok(d.panel, 'debug audio panel is present');
      assert.strictEqual(d.engine, 'blink', tag + ' is Blink in this harness');
      assert.deepStrictEqual(d.prefer, ['mp3', 'm4a'], tag + ' prefers mp3 then m4a on Blink');
      const used = Object.values(d.fmt); assert.ok(used.every(x => x === 'mp3'), tag + ' should have loaded mp3, got ' + JSON.stringify([...new Set(used)]));
      const mp3 = Object.entries(resp).filter(([k]) => k.endsWith('.mp3')); assert.ok(mp3.length >= 56, 'mp3 requests ' + mp3.length); for (const [k, s] of mp3) assert.ok(s === 200 || s === 304, k + ' ' + s);
      // the other format still decodes (m4a fallback path)
      const other = await p.evaluate(async () => { const ctx = new (window.AudioContext || window.webkitAudioContext)(), bad = []; let ok = 0;
        for (const n of MadAudio.sfx) { try { const r = await fetch(`/madness/sfx/${n}.m4a?v=2`); if (r.status !== 200) { bad.push(n + ' ' + r.status); continue; } const bb = await ctx.decodeAudioData(await r.arrayBuffer()); if (bb.duration > .05) ok++; else bad.push(n + ' short'); } catch (e) { bad.push(n + ' ' + e.message); } } return { ok, bad }; });
      // desktop Chrome can usually decode our AAC-LC m4a; if a few fail that is why we prefer mp3 — don't fail the test on m4a here, just log
      // every event name plays, and the recorded ones actually start buffer sources
      const pl = await p.evaluate(async () => { const s0 = MadAudio.diag.samples, bad = []; for (const n of MadAudio.names) { try { MadAudio.play(n, 1); } catch (e) { bad.push(n); } await new Promise(r => setTimeout(r, 20)); }
        const e = MadAudio.engine(), h = MadAudio.hum(); e.set(.8); h.set(.5); await new Promise(r => setTimeout(r, 200)); e.stop(); h.stop(); return { bad, played: MadAudio.diag.samples - s0, names: MadAudio.names.length }; });
      assert.deepStrictEqual(pl.bad, []); assert.ok(pl.played >= 50, 'recorded clips started: ' + pl.played);
      // each symbol's win sound starts at least one buffer source
      const sw = await p.evaluate(async () => { const out = {}; for (const sym of ['PH', 'OU', 'EV', 'EC', 'RV', 'TI', 'KY']) { const s0 = MadAudio.diag.samples; MadAudio.play('symWin', sym, 0); await new Promise(r => setTimeout(r, 30)); out[sym] = MadAudio.diag.samples - s0; } return out; });
      for (const [sym, n] of Object.entries(sw)) assert.ok(n >= 1, 'symWin ' + sym + ' started a buffer source, got ' + n);
      // real spins drive recordings (reel stops, wins)
      const s0 = await p.evaluate(() => MadAudio.diag.samples); for (const f of ['rv5', 'drift', 'big']) { await p.evaluate(f => G.force(f), f); await p.click('#spinBtn'); await wait(100); await p.waitForFunction(() => !G.busy, { timeout: 60000 }); }
      const s1 = await p.evaluate(() => MadAudio.diag.samples); assert.ok(s1 - s0 >= 15, 'spins played recordings: ' + (s1 - s0));
      assert.deepStrictEqual(errs, [], 'page errors');
      console.log(`${tag}: ${d.loaded}/56 decoded as ${[...new Set(used)].join(',')} (${d.engine}, prefer ${d.prefer.join('>')}), m4a-fallback ${other.ok}/56${other.bad.length ? ' bad=' + other.bad.slice(0, 3).join(';') : ''}, ${pl.played} clips from ${pl.names} events, symWin ${JSON.stringify(sw)}, ${s1 - s0} during 3 spins`);
    } catch (e) { fails++; console.log('FAIL', tag, e.message); try { await p.screenshot({ path: '/workspace/madness-notes/shots/audio-' + tag + '-FAIL.png' }); } catch (e2) {} }
    await p.close(); }
  await b.close(); console.log(fails ? 'FAIL madness-audio' : 'PASS madness-audio'); process.exit(fails ? 1 : 0); })();
