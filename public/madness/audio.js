// MITSUBISHI MADNESS - t120u RECORDED sound layer (CC0 recordings in /madness/sfx, AAC .m4a + .mp3 fallback, credits in madness-notes/audio-credits.md)
// on top of the original synthesized sounds, which remain the fallback for any clip that has not loaded / decoded yet.
// window.MadAudio.play(name, ...args); loops: engine() / hum() return handles with .set() / .stop().
(function () {
  let ctx = null, master = null, muted = localStorage.getItem('madMuteV2') === '1', noiseBuf = null, musicT = null;
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
  function init() { if (ctx) { if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); return true; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : .8; const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 5; comp.attack.value = .003; comp.release.value = .2; master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // t112u richer sound: a short generated "garage" reverb send + a soft-clip drive bus for engines
    try { const L = Math.round(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, L, ctx.sampleRate); for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < L; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2); }
      verb = ctx.createConvolver(); verb.buffer = ir; const vg = ctx.createGain(); vg.gain.value = .22; verb.connect(vg); vg.connect(master);
      drive = ctx.createWaveShaper(); const cu = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; cu[i] = Math.tanh(x * 3.2) * .8; } drive.curve = cu; drive.oversample = '2x'; const dg = ctx.createGain(); dg.gain.value = .9; drive.connect(dg); dg.connect(master); dg.connect(verb); } catch (e) { verb = null; drive = null; }
    return true; }
  let verb = null, drive = null; const diag = { unlocks: 0, plays: 0, last: '', media: 'none' };
  // iOS: playing a (silent) HTML media element inside the first gesture moves Safari onto the media/playback audio path, so
  // WebAudio is not silenced by the ring/silent switch on older iOS (17+ also gets navigator.audioSession = 'playback' above).
  let silentEl = null; function mediaUnlock() { if (silentEl) return; try { silentEl = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='); silentEl.playsInline = true; silentEl.setAttribute('playsinline', ''); silentEl.loop = false; silentEl.volume = 0.01;
      const pr = silentEl.play(); pr && pr.then(() => diag.media = 'ok').catch(() => diag.media = 'blocked'); } catch (e) { diag.media = 'error'; } }
  const unlock = () => { init(); mediaUnlock(); if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); if (ctx) { diag.unlocks++; try { const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0); } catch (e) {} } };
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown']) addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); }); addEventListener('pageshow', unlock); addEventListener('focus', unlock);
  const now = () => ctx.currentTime;
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, .0002), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function osc(type, f0, f1, t, dur, peak, dest, a = .005) { diag.synth = (diag.synth || 0) + 1; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, a, peak, dur); o.connect(g); g.connect(dest || master); o.start(t); o.stop(t + a + dur + .05); return o; }
  function noise(t, dur, peak, type, freq, q, dest, a = .005) { diag.synth = (diag.synth || 0) + 1; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; s.loop = true; f.type = type || 'lowpass'; f.frequency.value = freq || 1000; f.Q.value = q || 1; env(g, t, a, peak, dur); s.connect(f); f.connect(g); g.connect(dest || master); s.start(t, Math.random()); s.stop(t + a + dur + .05); return { s, f, g }; }
  const N = n => 440 * Math.pow(2, (n - 69) / 12);
  const chord = (notes, t, dur, peak, type = 'triangle') => notes.forEach((n, i) => osc(type, N(n), 0, t + i * .0, dur, peak));
  const arp = (notes, t, step, dur, peak, type = 'square') => notes.forEach((n, i) => osc(type, N(n), 0, t + i * step, dur, peak));
  const S = {
    click() { osc('square', 1800, 900, now(), .04, .07); },
    spin() {}, // t140u: the old spin-start clip (reelSpin) was a mechanical ratchet/clack at the start of every spin; stops and lining-up are unchanged
    reelStop(i = 0) { const t = now(); osc('sine', 120 - i * 6, 42, t, .16, .32); osc('square', 180 - i * 12, 60, t, .06, .12); noise(t, .05, .22, 'lowpass', 1600); if (verb) noise(t, .08, .06, 'bandpass', 900, 2, verb); },
    tick() { osc('square', 2400, 0, now(), .02, .04); },
    rollStart(q = 0) { const t = now(); osc('sawtooth', 70, 260 + q * 60, t, 1.2, .14); },
    rollTick(u = 0, q = 0, n = 1) { const t = now(), f = 1400 + u * 2200; osc('square', f, 0, t, .05, .06); osc('square', f * 1.5, 0, t + .05, .08, .05); },
    jpSlam() { const t = now(); osc('sine', 90, 30, t, .5, .5); arp([60, 64, 67, 72, 76, 79], t + .05, .08, .4, .12, 'square'); },
    jpLand() { const t = now(); arp([60, 64, 67, 72, 76, 79, 84, 88], t, .09, .5, .1, 'square'); chord([72, 76, 79, 84], t + .8, 1.6, .1, 'sawtooth'); },
    jpThunder() { const t = now(); noise(t, .9, .5, 'lowpass', 500); osc('sine', 70, 28, t, .8, .5); },
    rollEnd(q = 0) { const t = now(); arp([60, 64, 67, 72, 76, 79, 84, 88], t, .08, .5, .1, 'square'); chord([72, 76, 79, 84], t + .7, 1.4, .1, 'sawtooth'); },
    boostMorph(ph = 0) { const t = now(); osc('sawtooth', 90 + ph * 120, 500 + ph * 400, t, .9, .14); if (ph === 3) { arp([72, 76, 79, 84], t, .07, .25, .12, 'square'); noise(t, .3, .3, 'highpass', 3000); } },
    win(n = 0) { const t = now(); arp([72, 76, 79, 84].map(x => x + (n % 3) * 2), t, .07, .18, .1, 'triangle'); },
    // t151u: heard only if the recorded symbol clip has not decoded yet (so Android never gets silence on a win)
    symWin(sym, lvl = 0) { const t = now(), k = ({ PH: 0, OU: 2, EV: 4, EC: 1, RV: 3, TI: 5, KY: 7 }[sym] || 0); arp([72, 76, 79, 84].map(x => x + k), t, .07, .2 + (lvl || 0) * .05, .1 + (lvl || 0) * .02, 'triangle'); },
    bigWin() { const t = now(); arp([60, 64, 67, 72, 76, 79, 84], t, .09, .4, .12, 'square'); chord([72, 76, 79], t + .7, 1.2, .1, 'sawtooth'); noise(t + .65, .9, .12, 'highpass', 5000); },
    fanfare() { const t = now(); [[67, 0], [67, .12], [67, .24], [72, .4], [76, .7], [79, .9]].forEach(([n, d]) => { osc('sawtooth', N(n), 0, t + d, .3, .1); osc('square', N(n - 12), 0, t + d, .3, .06); }); chord([72, 76, 79, 84], t + 1.1, 1.4, .09, 'sawtooth'); },
    coin(i = 0) { const t = now(), f = 1600 + (i % 7) * 140; osc('square', f, 0, t, .06, .07); osc('square', f * 1.5, 0, t + .06, .12, .06); },
    revOld(len = 1.2) { const t = now(), o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.Q.value = 6;
      o.frequency.setValueAtTime(45, t); o.frequency.exponentialRampToValueAtTime(190, t + len * .55); o.frequency.exponentialRampToValueAtTime(120, t + len * .7); o.frequency.exponentialRampToValueAtTime(230, t + len); o2.frequency.setValueAtTime(22, t); o2.frequency.exponentialRampToValueAtTime(115, t + len);
      f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2600, t + len); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.35, t + .08); g.gain.setValueAtTime(.35, t + len - .1); g.gain.exponentialRampToValueAtTime(.0001, t + len + .25);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(t); o2.start(t); o.stop(t + len + .3); o2.stop(t + len + .3); },
    rev(len = 1.2) { const t = now(), out = drive || master, g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3800, t + len * .55); f.frequency.exponentialRampToValueAtTime(700, t + len);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.22, t + .06); g.gain.setValueAtTime(.22, t + len * .7); g.gain.exponentialRampToValueAtTime(.0001, t + len); f.connect(g); g.connect(out);
      [[1, 'sawtooth', .5], [2, 'square', .25], [.5, 'sawtooth', .6], [3.01, 'sawtooth', .12]].forEach(([h, ty, a]) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = ty; og.gain.value = a; o.frequency.setValueAtTime(42 * h, t); o.frequency.exponentialRampToValueAtTime(190 * h, t + len * .55); o.frequency.exponentialRampToValueAtTime(70 * h, t + len); o.connect(og); og.connect(f); o.start(t); o.stop(t + len + .05); });
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.setValueAtTime(18, t); lfo.frequency.exponentialRampToValueAtTime(60, t + len * .55); lg.gain.value = .1; lfo.connect(lg); lg.connect(g.gain); lfo.start(t); lfo.stop(t + len + .05);
      if (len > .9) setTimeout(() => S.blowoff(), len * 620); },
    blowoff() { const t = now(), n = noise(t, .38, .22, 'bandpass', 5200, 4, verb ? null : null); n.f.frequency.exponentialRampToValueAtTime(900, t + .35); if (verb) { const n2 = noise(t, .3, .08, 'highpass', 6000, 1, verb); } osc('sine', 2600, 700, t, .18, .03); },
    screech(len = .9) { const t = now(); [2500, 2950].forEach((fq, i) => { const n = noise(t, len, .16, 'bandpass', fq, 18); n.f.frequency.setValueAtTime(fq, t); n.f.frequency.linearRampToValueAtTime(fq * .78, t + len); });
      const o = ctx.createOscillator(), g = ctx.createGain(), m = ctx.createOscillator(), mg = ctx.createGain(); o.type = 'triangle'; o.frequency.value = 2200; m.frequency.value = 23; mg.gain.value = 140; m.connect(mg); mg.connect(o.frequency); env(g, t, .02, .05, len); o.connect(g); g.connect(master); if (verb) g.connect(verb); o.start(t); m.start(t); o.stop(t + len + .1); m.stop(t + len + .1); },
    screechOld(len = .9) { const t = now(), n = noise(t, len, .2, 'bandpass', 2600, 12); n.f.frequency.linearRampToValueAtTime(1800, t + len); osc('sine', 2100, 1500, t, len, .03); },
    turbo() { const t = now(); osc('sine', 900, 4200, t, .7, .08, null, .2); const n = noise(t + .7, .35, .25, 'highpass', 3000); },
    whoosh() { const t = now(), n = noise(t, .5, .3, 'bandpass', 300, 1.5); n.f.frequency.exponentialRampToValueAtTime(4000, t + .45); },
    zap(i = 0) { const t = now(); for (let k = 0; k < 3; k++) osc('sawtooth', 2000 + Math.random() * 3000, 200, t + k * .025, .05, .08); noise(t, .12, .18, 'highpass', 4000 + i * 200); },
    plug() { const t = now(); osc('square', 140, 60, t, .09, .3); noise(t, .06, .3, 'lowpass', 800); osc('sine', 600, 1800, t + .12, .4, .1); },
    surge() { const t = now(); for (let k = 0; k < 10; k++) noise(t + k * .04, .05, .3, 'bandpass', 1000 + Math.random() * 5000, 3); osc('sawtooth', 900, 40, t + .1, .9, .25); osc('square', 60, 30, t + .1, .9, .2); },
    full() { const t = now(); osc('sine', 300, 2400, t, .8, .15, null, .1); S.fanfare(); for (let k = 0; k < 6; k++) setTimeout(() => S.zap(k), 900 + k * 120); },
    flag(i = 0) { const t = now(); noise(t, .08, .3, 'bandpass', 1200 + i * 300, 3); osc('triangle', N(76 + i * 4), 0, t, .25, .12); osc('triangle', N(83 + i * 4), 0, t + .08, .3, .1); },
    tease() { const t = now(); for (let k = 0; k < 8; k++) osc('triangle', N(64 + k), 0, t + k * .16, .14, .06); },
    lights(i = 0) { osc('square', i < 3 ? 440 : 880, 0, now(), i < 3 ? .25 : .7, .14); },
    horn() { const t = now(); osc('sawtooth', 392, 0, t, .5, .1, null, .02); osc('sawtooth', 494, 0, t, .5, .08, null, .02); },
    crowd(len = 2.5) { const t = now(), n = noise(t, len, .14, 'bandpass', 1100, .7, null, .5); },
    crack() { const t = now(); noise(t, .2, .5, 'highpass', 1500); osc('square', 90, 40, t, .2, .3); },
    unlock() { const t = now(); S.crack(); arp([72, 79, 84, 91], t + .1, .06, .2, .1, 'square'); },
    wheelTick() { osc('square', 1300, 600, now(), .03, .06); },
    deny() { const t = now(); osc('square', 220, 0, t, .12, .12); osc('square', 165, 0, t + .14, .2, .12); },
    bill() { const t = now(); for (let k = 0; k < 8; k++) osc('square', 90 + k * 6, 0, t + k * .1, .08, .07); },
    ticket() { const t = now(); for (let k = 0; k < 14; k++) noise(t + k * .07, .05, .1, 'bandpass', 2600, 4); },
    sparkle() { const t = now(); for (let k = 0; k < 5; k++) osc('sine', 2000 + Math.random() * 2500, 0, t + k * .05, .12, .04); },
    mud() { const t = now(); noise(t, .6, .3, 'lowpass', 300, 2); osc('sawtooth', 60, 40, t, .6, .2); },
    stuck() { const t = now(); osc('sawtooth', 120, 50, t, .8, .2); noise(t, .8, .2, 'lowpass', 400); },
    pick() { const t = now(); osc('triangle', 660, 990, t, .1, .12); },
    gear() { const t = now(); osc('square', 300, 0, t, .05, .2); S.rev(.9); setTimeout(S.turbo, 800); },
  };
  // continuous engine for the race / drift (set(rpm 0..1))
  function engine() { if (!ctx || muted) return { set() {}, stop() {} }; const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.Q.value = 4; f.frequency.value = 600; g.gain.value = .0001;
    o.frequency.value = 50; o2.frequency.value = 25; o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(); o2.start(); g.gain.exponentialRampToValueAtTime(.16, now() + .3);
    return { set(r) { const t = now(); o.frequency.setTargetAtTime(50 + r * 170, t, .08); o2.frequency.setTargetAtTime(25 + r * 85, t, .08); f.frequency.setTargetAtTime(500 + r * 2400, t, .08); }, stop() { if (this.s) return; this.s = 1; const t = now(); g.gain.setTargetAtTime(.0001, t, .15); o.stop(t + .8); o2.stop(t + .8); } }; }
  // charging hum (set(level 0..1))
  function hum() { if (!ctx || muted) return { set() {}, stop() {} }; const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o2.type = 'triangle'; o.frequency.value = 120; o2.frequency.value = 241; g.gain.value = .0001; o.connect(g); o2.connect(g); g.connect(master); o.start(); o2.start(); g.gain.exponentialRampToValueAtTime(.06, now() + .3);
    return { set(l) { const t = now(); o.frequency.setTargetAtTime(120 + l * 380, t, .1); o2.frequency.setTargetAtTime(241 + l * 760, t, .1); g.gain.setTargetAtTime(.05 + l * .05, t, .1); }, stop() { if (this.s) return; this.s = 1; const t = now(); g.gain.setTargetAtTime(.0001, t, .1); o.stop(t + .6); o2.stop(t + .6); } }; }
  // bonus music: a driving synth bassline + hats (quiet)
  function music(on) { clearInterval(musicT); musicT = null; if (!on || !ctx || muted) return; let step = 0; const bass = [40, 40, 52, 40, 43, 43, 55, 43, 38, 38, 50, 38, 45, 45, 47, 49];
    musicT = setInterval(() => { if (!ctx || muted) return; const t = now(); osc('sawtooth', N(bass[step % 16]), 0, t, .12, .05); if (step % 2) noise(t, .03, .04, 'highpass', 8000); if (step % 4 === 0) osc('sine', 110, 40, t, .12, .12); step++; }, 125); }

  // ================= t120u recorded samples =================
  const SFX_V = '2';
  // per-clip playback gain (clips are peak-normalised; transient / sparse clips get a lift, dense beds are pulled down)
  const GAIN = { applause: 1, beep: .45, beepGo: .55, bill: 1, blowoff: 1, boom: 1, burnout: .9, chaching: 1.1, cheer: .9, chime: 1, click: .8, coin: .9, coins: 1.2, crowd: .9, drift: 1, engineLoop: .55, engineLoop2: .6,
    engineStart: 1.2, fanfare: 1, fanfareBig: 1, fireworks: 1.6, gear: 1, gravel: .8, gravelHit: 1, horn: 1, humLoop: .45, impact: .9, launch: 1, limiter: .9, mud: 1.1, passby: .9, passby2: 1.1, passby3: 1, plug: 1.3,
    powerUp: 1.1, rallyStart: .9, reelSpin: 1, reelStop: 1, reelStopHeavy: .9, rev: 1, rev2: 1, screech: .85, screechShort: .85, spark: 1, sparks: 1.3, surge: 1, tada: 1, tick: .8, ticket: .9, turbo: 1.4, unlock: 1.3, zap: 1, plugIn: 1.1,
    wheelSpin: 1.3, whoosh: .9, whoosh2: 1 };
  const ALL = Object.keys(GAIN);
  // loaded right after the first tap (what a base spin needs); everything else streams in afterwards, a few at a time
  const CORE = ['reelSpin', 'reelStop', 'reelStopHeavy', 'click', 'tick', 'coin', 'coins', 'whoosh', 'rev', 'rev2', 'screechShort', 'limiter', 'engineLoop', 'chaching', 'drift', 'turbo', 'fanfare', 'crowd', 'fireworks', 'impact', 'whoosh2', 'horn', 'chime', 'spark', 'plug', 'plugIn', 'surge', 'powerUp', 'blowoff', 'beep', 'unlock', 'humLoop', 'fanfareBig', 'limiter', 'burnout', 'screech', 'boom', 'tada', 'applause', 'cheer', 'zap', 'launch', 'engineStart', 'passby', 'coins'];
  const buf = {}, loading = {}; let sbus = null, preloaded = false;
  Object.assign(diag, { total: ALL.length, loaded: 0, failed: [], errors: [], fmt: {}, http: {}, samples: 0 });
  // t151u/t152u: canPlayType tests the HTML <audio> element, NOT decodeAudioData. Chrome (Blink, including Android and desktop) often
  // reports AAC/m4a as playable, then decodeAudioData hangs or fails — and a hung decode left later clips (symbol wins) unloaded.
  // WebKit (Safari and iPad Chrome) decodes m4a perfectly, so it still prefers m4a. Everyone else prefers mp3, which decodeAudioData handles reliably.
  // If the first format fails or times out, the other format is tried. Failed loads are retried on the next play.
  const isWebKit = /Apple Computer/.test(navigator.vendor) || /iP(ad|hone|od)/.test(navigator.userAgent);
  const prefer = isWebKit ? ['m4a', 'mp3'] : ['mp3', 'm4a'];
  const DEC_N = /Android/i.test(navigator.userAgent) ? 1 : 2;
  Object.assign(diag, { engine: isWebKit ? 'webkit' : (/firefox/i.test(navigator.userAgent) ? 'gecko' : 'blink'), prefer: prefer.slice(), vendor: navigator.vendor || '' });
  function decode(ab) { const copy = ab.slice(0); return new Promise((res, rej) => { let done = false;
      const ok = b => { if (done) return; if (!b || !b.length || b.duration < .005) return bad(new Error('empty buffer')); done = true; clearTimeout(tm); res(b); };
      const bad = e => { if (done) return; done = true; clearTimeout(tm); rej(e || new Error('decode failed')); };
      const tm = setTimeout(() => bad(new Error('decode timeout')), 5000);
      try { const p = ctx.decodeAudioData(copy, ok, bad); if (p && p.then) p.then(ok, bad); } catch (e) { bad(e); } }); }
  let decActive = 0, decWait = [];
  const decLock = () => new Promise(r => { if (decActive < DEC_N) { decActive++; r(); } else decWait.push(() => { decActive++; r(); }); });
  const decUnlock = () => { decActive--; if (decWait.length) decWait.shift()(); };
  function load(n) { if (buf[n]) return Promise.resolve(buf[n]); if (loading[n]) return loading[n];
    return loading[n] = (async () => { const errs = [];
      for (const ext of prefer) { try { const r = await fetch(`/madness/sfx/${n}.${ext}?v=${SFX_V}`); diag.http[n + '.' + ext] = r.status; if (!r.ok) { errs.push(n + '.' + ext + ': HTTP ' + r.status); continue; }
          const ab = await r.arrayBuffer(); await decLock(); let b; try { b = await decode(ab); } finally { decUnlock(); }
          buf[n] = b; diag.loaded++; diag.fmt[n] = ext; if (errs.length) diag.errors.push(...errs); return b; }
        catch (e) { errs.push(n + '.' + ext + ': ' + ((e && e.message) || e)); } }
      diag.errors.push(...errs); diag.failed.push(n); delete loading[n]; return null; })(); }
  async function pool(list, k) { k = k || DEC_N; const q = list.slice(); await Promise.all([...Array(k)].map(async () => { while (q.length) await load(q.shift()); })); }
  function preload() { if (preloaded || !ctx) return; preloaded = true; pool(CORE, DEC_N).then(() => { const rest = ALL.filter(n => !CORE.includes(n) && !buf[n]); const go = () => pool(rest, DEC_N); (window.requestIdleCallback || (f => setTimeout(f, 400)))(go); }); }
  window.MadAudio_loadAll = () => { preloaded = true; return pool(ALL, DEC_N); };
  window.MadAudio_retry = () => { (diag.failed.splice(0) || []).forEach(n => { delete loading[n]; load(n); }); };
  function bus() { if (!sbus) { sbus = ctx.createGain(); sbus.gain.value = 1; sbus.connect(master); } return sbus; }
  // play one clip; returns the node pair, or null (and starts loading it) if it isn't decoded yet
  function smp(n, o = {}) { const b = buf[n]; if (!b) { diag.miss = (diag.miss || 0) + 1; (diag.missNames = diag.missNames || {})[n] = (diag.missNames[n] || 0) + 1; load(n); return null; } const t = now() + (o.delay || 0), src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; src.playbackRate.value = o.rate || 1; src.loop = !!o.loop; g.gain.value = (GAIN[n] || 1) * (o.gain == null ? 1 : o.gain); src.connect(g); g.connect(bus()); if (o.verb && verb) { const vs = ctx.createGain(); vs.gain.value = o.verb; g.connect(vs); vs.connect(verb); }
    src.start(t, o.offset || 0); if (o.dur) { g.gain.setValueAtTime(g.gain.value, t + o.dur - .15); g.gain.linearRampToValueAtTime(0, t + o.dur); src.stop(t + o.dur + .05); } diag.samples++; return { src, g }; }
  let hbT = 0;
  const rnd = (a, b) => a + Math.random() * (b - a); let alt = 0;
  // event -> recorded clips. Return a truthy value when a clip played; otherwise the synth version plays.
  const R = {
    click: () => smp('click', { gain: .8 }),
    spin: () => 1, // t140u: do not play reelSpin+whoosh at spin start
    reelStop: (i = 0, heavy) => smp(heavy ? 'reelStopHeavy' : 'reelStop', { rate: 1 - i * .03, verb: .15 }),
    tick: () => smp('tick', { gain: .5, rate: rnd(.95, 1.1) }),
    win: (n = 0) => { const r = smp('coins', { gain: .8, rate: 1 + (n % 3) * .05 }); if (r) S.win(n); return r; },
    bigWin: () => smp('chaching', { gain: .9 }) && (smp('crowd', { gain: .8, delay: .3 }), smp('fireworks', { gain: .9, delay: .5 }), smp('burnout', { gain: .55, delay: .1 }), 1),
    fanfare: () => smp('fanfare') && (smp('cheer', { gain: .5, delay: .4 }), 1),
    coin: (i = 0) => smp('coin', { gain: .7, rate: 1 + (i % 7) * .04 }),
    rev: (len = 1.2) => smp(len >= 1.3 ? 'rev' : 'rev2', { rate: rnd(.95, 1.05), verb: .2 }),
    blowoff: () => smp('blowoff'),
    screech: (len = .9) => smp(len >= .95 ? 'screech' : 'screechShort', { verb: .2 }),
    turbo: () => smp('turbo'),
    whoosh: () => smp((alt++ & 1) ? 'whoosh2' : 'whoosh'),
    zap: () => smp('zap', { rate: rnd(.85, 1.2) }) && (smp('spark', { gain: .6, rate: rnd(.9, 1.2) }), 1),
    plug: () => smp('plug') && (smp('powerUp', { gain: .6, delay: .25 }), 1),
    surge: () => smp('surge'),
    full: () => smp('chime') && (smp('powerUp', { gain: .6 }), smp('fanfareBig', { gain: .9, delay: .5 }), smp('applause', { gain: .7, delay: .9 }), smp('sparks', { gain: .5, delay: .2 }), 1),
    flag: (i = 0) => { const r = smp('impact', { gain: .35 + i * .15, rate: 1.3 + i * .15, dur: .6 }); smp('whoosh2', { gain: .35, rate: 1 + i * .08 }); S.flag(i); return r || 1; },
    tease: () => smp('limiter', { gain: .8 }),
    lights: (i = 0) => smp(i < 3 ? 'beep' : 'beepGo'),
    horn: () => smp('horn'),
    crowd: (len = 2.5) => smp(len > 4 ? 'cheer' : 'crowd', { gain: .8 }),
    crack: () => smp('impact', { gain: .7 }),
    unlock: () => { const r = smp('unlock'); if (r) arp([72, 79, 84, 91], now() + .1, .06, .2, .07, 'square'); return r; },
    wheelTick: () => smp('tick', { gain: .6, rate: 1.15 }),
    bill: () => smp('bill'),
    ticket: () => smp('ticket', { gain: .8 }),
    sparkle: () => { const r = smp('spark', { gain: .35, rate: rnd(1, 1.3) }); S.sparkle(); return r || 1; },
    mud: () => smp('mud') && (smp('gravelHit', { gain: .5, delay: .1 }), 1),
    stuck: () => smp('limiter', { gain: .7, rate: .75 }) && (smp('mud', { gain: .6, delay: .3 }), 1),
    pick: () => { const r = smp('click', { gain: .7 }); S.pick(); return r || 1; },
    gear: () => smp('gear', { gain: .8 }) && (smp('rev2', { gain: .9, delay: .25 }), smp('turbo', { gain: .9, delay: .9 }), 1),
    // t127u 'lining up' on a reel stop: revs climb higher and louder with every reel in the chain, plus a rising tone; 5 in a row adds a crowd lift
    // t127u/t131u 'lining up' on a reel stop: a bright bell that climbs a step per matching reel (like Gorilla) + revs climbing higher and louder; 4 adds a whoosh, 5 a crowd lift
    lineUp: (n = 2, rank = 0) => { const k = Math.max(0, Math.min(3, n - 2)), t = now(), st = [0, 4, 7, 12][k]; const r = smp('reelStop', { gain: .7, rate: 1.05 + k * .05 }); if (!r) S.reelStop(n - 1);
      smp('chime', { gain: .9 + k * .15, rate: Math.pow(2, (st + 2) / 12), dur: .9 }); smp('rev2', { gain: .6 + k * .2, rate: .95 + k * .14, dur: .5 + k * .15, offset: .2 });
      osc('triangle', N(76 + st), 0, t, .35 + k * .05, .16 + k * .03); osc('sine', N(88 + st), 0, t + .05, .3, .08 + k * .02); if (n >= 4) smp('whoosh2', { gain: .5 }); if (n >= 5) smp('crowd', { gain: .6, dur: 1.4 }); diag.lineUps = (diag.lineUps || 0) + 1; return r || 1; },
    // t131u each symbol's own win sound; lvl 0 = win, 1 = big, 2 = mega, 3 = madness (scales the layers and the volume)
    symWin: (sym, lvl = 0) => { const L = Math.max(0, Math.min(3, lvl | 0)), G = .8 + .12 * L, o = (n, x = {}) => smp(n, Object.assign({}, x, { gain: (x.gain == null ? 1 : x.gain) * G })); let r;
      switch (sym) {
        case 'TI': r = o('screech', { verb: .2 }); if (L) o('burnout', { gain: .6, delay: .4 }); break;                                   // performance tire: screeching tires
        case 'PH': r = o('surge', { gain: .9, dur: 2.2 }); o('powerUp', { gain: .7, delay: .1 }); o('chime', { gain: .8, delay: .9 }); o(L ? 'fanfareBig' : 'fanfare', { gain: .7, delay: .7 }); break; // PHEV: electric surge + premium fanfare
        case 'OU': r = o('rev', { gain: 1.1, rate: .88, verb: .25 }); if (L) o('limiter', { gain: .7, delay: .9 }); break;                 // Outlander: big V6-style roar
        case 'EV': r = o('whoosh2', { gain: .9, rate: .8 }); o('humLoop', { gain: .8, rate: 1.7, dur: 1.4, delay: .1 }); o('zap', { gain: .45, rate: 1.4, delay: .35 }); if (L) o('powerUp', { gain: .6, rate: 1.3, delay: .4 }); break; // Sportback EV: futuristic electric whoosh + hum
        case 'EC': r = o('turbo', { gain: .9 }); o('blowoff', { gain: .9, delay: .75 }); o('rev2', { gain: .6, delay: .95 }); break;      // Eclipse Cross: turbo spool + blow-off + rev
        case 'RV': r = o('horn', { gain: .75, dur: .45 }); o('horn', { gain: .75, dur: .35, delay: .5 }); o('rev2', { gain: .8, delay: .9 }); break; // RVR: horn toot-toot + rev
        case 'KY': r = o('beep', { gain: .8, rate: 1.3 }); o('beep', { gain: .8, rate: 1.3, delay: .2 }); o('unlock', { gain: .8, delay: .45 }); break; // smart key: fob chirp-chirp + unlock
        default: r = o('coins'); }
      if (L >= 2) o('crowd', { gain: .6, delay: .5 }); if (!r) S.symWin(sym, L); (diag.symWins = diag.symWins || []).push(sym); if (diag.symWins.length > 40) diag.symWins.shift(); return r || 1; },
    phLand: (n = 0) => smp('horn', { gain: .45, rate: 1.1 }) && (smp('chime', { gain: .35, rate: 1.2 }), 1),
    // t129u CHARGE plug lands: connector clunk snapping in + zap/crackle + rising power-up hum; the 2nd and 3rd plug zap harder and hum higher
    plugLand: (k = 1) => { k = Math.max(1, Math.min(3, k)); const r = smp('plugIn', { gain: .8 + k * .12, rate: 1 + (k - 1) * .09 });
      if (k >= 2) smp('zap', { gain: .45 + (k - 2) * .3, rate: 1.05 + k * .08, delay: .08 }); if (k >= 3) { smp('sparks', { gain: .55, rate: 1.15, dur: 1.1, delay: .05 }); smp('powerUp', { gain: .6, rate: 1.3, dur: 1.4, delay: .2 }); }
      if (!r) { const t = now(); osc('square', 180, 60, t, .06, .3); noise(t + .05, .25 + k * .05, .25 + k * .08, 'bandpass', 3200, 2); osc('sawtooth', 90 + k * 30, 260 + k * 120, t + .12, .9, .12 + k * .03); } return 1; },
    // t138u BOOST GAUGE lands: turbo spool + blow-off chirp, higher and harder on the 2nd; the 3rd adds a rev and a launch
    boostLand: (k = 1) => { k = Math.max(1, Math.min(3, k)); const r = smp('turbo', { gain: .55 + k * .15, rate: .95 + (k - 1) * .14, dur: .9 });
      smp('blowoff', { gain: .45 + k * .15, rate: 1 + (k - 1) * .1, delay: .35 }); smp('chime', { gain: .3 + k * .1, rate: Math.pow(2, (k * 4) / 12), delay: .05 }); if (k >= 2) smp('rev2', { gain: .35 + (k - 2) * .3, rate: 1 + k * .06, dur: 1, delay: .1 }); if (k >= 3) smp('launch', { gain: .7, delay: .3 });
      if (!r) { const t = now(); osc('sawtooth', 300 + k * 120, 1400 + k * 300, t, .5, .12 + k * .03); noise(t + .4, .2, .2, 'highpass', 2500); } return 1; },
    // t138u 3 BOOST GAUGES: the needle sweeps to FULL - turbo spool, climbing rev, blow-off, exhaust flames (burnout) and a crowd roar
    // t157u gauge -> 3rd flag flight: ph0 charge-up (turbo spool + rev), ph1 detach (louder, higher), ph2 fly (whoosh + launch), ph3 morph (impact + fanfare + chime + crowd)
    boostMorph: (ph = 0) => { let r;
      if (ph === 0) { r = smp('turbo', { gain: 1, rate: .9, dur: 1.5 }); smp('rev2', { gain: .7, rate: .9, dur: 1.2, delay: .15 }); smp('humLoop', { gain: .6, rate: 1.2, dur: 1.2 }); }
      else if (ph === 1) { r = smp('rev2', { gain: 1, rate: 1.15, dur: 1.9 }); smp('turbo', { gain: 1.1, rate: 1.2, dur: 1.8, delay: .1 }); smp('sparks', { gain: .5, dur: 1.5, delay: .1 }); }
      else if (ph === 2) { r = smp('whoosh2', { gain: 1, rate: .9 }); smp('launch', { gain: .8, delay: .05 }); smp('rev2', { gain: .8, rate: 1.4, dur: .9 }); }
      else { r = smp('impact', { gain: 1.1 }); smp('fanfare', { gain: .8, delay: .1 }); smp('chime', { gain: .9, rate: 2, delay: .1 }); smp('crowd', { gain: .4, delay: .3 }); smp('zap', { gain: .6, delay: .02 }); }
      return r ? 1 : 0; },
    boostFill: () => { const r = smp('turbo', { gain: 1, rate: 1.1, dur: 1.6 }); smp('rev2', { gain: .9, rate: 1.15, dur: 1.7, delay: .1 }); smp('blowoff', { gain: .9, delay: 1.55 }); smp('burnout', { gain: .6, dur: 1.4, delay: 1.5 }); smp('crowd', { gain: .5, delay: 1.7 });
      if (!r) { const t = now(); osc('sawtooth', 80, 900, t, 1.6, .2); noise(t + 1.5, .5, .35, 'bandpass', 900, 1); } return 1; },
    // t141u BONUS-WIN FINALE rollup: rollStart = engine spool-up (louder/longer per tier q 0-3); rollTick(u 0..1, q, n) = coin that climbs in pitch+gain as the
    // total accelerates, a bell every 3rd tick rising a step, rev blips; rollEnd = fanfare + cha-ching + crowd (+ burnout/horn/applause for bigger tiers)
    // t145u JACKPOT SHOWCASE (lvl 1 RVR MINI .. 4 PHEV GRAND): each beat of the reveal has its own composite, louder / longer / more layered per level
    jpDark: (l = 1) => { smp('boom', { gain: .75, rate: .55 }); smp('humLoop', { gain: .55, rate: .7, dur: 2.2 + l * .4 }); if (l >= 3) smp('crowd', { gain: .25, rate: .6, dur: 3, delay: .4 }); diag.jp = (diag.jp || []).concat('dark'); return 1; },
    jpSpot: (l = 1) => { smp('unlock', { gain: .9 }); smp('whoosh2', { gain: .55, rate: .8, delay: .05 }); smp('click', { gain: .8, delay: .02 }); if (l >= 2) smp('spark', { gain: .7, delay: .25 }); diag.jp = (diag.jp || []).concat('spot'); return 1; },
    jpDrive: (l = 1) => { smp('engineStart', { gain: 1 }); smp('rev2', { gain: .85 + l * .05, delay: .55, dur: 1.4 + l * .35 }); smp('passby', { gain: .9, delay: .35 }); if (l >= 2) smp('turbo', { gain: .8, delay: .7 }); if (l >= 3) smp('launch', { gain: .8, delay: .9 }); diag.jp = (diag.jp || []).concat('drive'); return 1; },
    jpStop: (l = 1) => { smp('screech', { gain: .8, dur: 1.2 }); smp('burnout', { gain: .9, delay: .1, dur: 1.5 + l * .5 }); smp('horn', { gain: .85, delay: .5 }); smp('horn', { gain: .85, delay: .95 }); if (l >= 3) smp('horn', { gain: .9, delay: 1.4 }); diag.jp = (diag.jp || []).concat('stop'); return 1; },
    jpSlam: (l = 1) => { smp('boom', { gain: 1 }); smp('impact', { gain: 1, rate: .7 }); smp('fanfareBig', { gain: .95 + l * .02, delay: .05 }); smp('cheer', { gain: .8, delay: .3 }); if (l >= 2) smp('fireworks', { gain: .9, delay: .2 }); if (l >= 3) { smp('applause', { gain: .8, delay: .4 }); smp('crowd', { gain: .8, delay: .1 }); } if (l >= 4) { smp('boom', { gain: 1, rate: .6, delay: .25 }); smp('launch', { gain: 1, delay: .1 }); smp('zap', { gain: .9, delay: .05 }); } diag.jp = (diag.jp || []).concat('slam'); return 1; },
    jpLand: (l = 1) => { smp('fanfareBig', { gain: 1 }); smp('tada', { gain: .9, delay: .1 }); smp('chaching', { gain: 1 }); smp('coins', { gain: 1.1, delay: .1, dur: 1.5 + l * .6 }); smp('crowd', { gain: .5 + l * .1, delay: .2 }); smp('applause', { gain: .6 + l * .08, delay: .4 }); if (l >= 2) smp('horn', { gain: .8, delay: .3 }); if (l >= 3) smp('fireworks', { gain: 1, delay: .3 }); if (l >= 4) { smp('boom', { gain: 1, delay: .05 }); smp('cheer', { gain: 1, delay: .6 }); smp('fireworks', { gain: 1, delay: .9 }); } diag.jp = (diag.jp || []).concat('land'); return 1; },
    jpThunder: () => { smp('boom', { gain: 1, rate: .45, dur: 2 }); smp('zap', { gain: .9, rate: .8 }); smp('impact', { gain: .8, rate: .4, delay: .12 }); diag.jp = (diag.jp || []).concat('thunder'); return 1; },
    jpCharge: (p = 0) => { smp(p <= .02 ? 'plugIn' : 'zap', { gain: .45 + .5 * p, rate: .8 + p * .9 }); if (p > .02) smp('surge', { gain: .3 + .4 * p, rate: .8 + p * .6, dur: .6 }); if (p >= .99) { smp('powerUp', { gain: 1 }); smp('boom', { gain: .9, delay: .2 }); } diag.jpCharge = (diag.jpCharge || 0) + 1; return 1; },
    jpCrowd: () => { smp('crowd', { gain: 1 }); smp('cheer', { gain: .9, delay: .2 }); smp('applause', { gain: .8, delay: .5 }); diag.jp = (diag.jp || []).concat('crowd'); return 1; },
    rollStart: (q = 0) => { const r = smp('rev2', { gain: .7 + q * .15, rate: .9, dur: 1.4 + q * .5 }); if (q >= 1) smp('turbo', { gain: .5 + q * .15, rate: .9 + q * .04, delay: .1 }); if (q >= 2) smp('launch', { gain: .6, delay: .25 }); return r || 1; },
    rollTick: (u = 0, q = 0, n = 1) => { const r = smp('coin', { gain: .45 + .5 * u, rate: .9 + u * 1.1 + (n % 4) * .03 });
      if (n % 3 === 0) smp('chime', { gain: .35 + .25 * u, rate: Math.pow(2, Math.min(24, Math.floor(u * 14) * 1) / 12) });
      if (n % 7 === 0 && q >= 1) smp('rev', { gain: .35 + .2 * q, rate: .95 + u * .5, dur: .5 }); (diag.rollTicks = (diag.rollTicks || 0) + 1); return r || 1; },
    rollEnd: (q = 0) => { smp('fanfareBig', { gain: .9 + q * .05 }); smp('chaching', { gain: 1 }); smp('crowd', { gain: .6 + q * .1, delay: .2 }); smp('coins', { gain: 1, delay: .1, dur: 1.2 + q * .6 }); if (q >= 1) smp('cheer', { gain: .7, delay: .35 }); if (q >= 2) { smp('applause', { gain: .8, delay: .6 }); smp('horn', { gain: .6, delay: .15 }); smp('fireworks', { gain: .9, delay: .3 }); } if (q >= 3) { smp('burnout', { gain: .8, delay: .1 }); smp('boom', { gain: .9, delay: .05 }); } diag.rollEnds = (diag.rollEnds || 0) + 1; return 1; },
    // t142u NEAR MISS: tension heartbeat (thumps that quicken) while the last reel crawls; the near-miss sting = rev-limiter hit, low boom, deflating blow-off
    heartbeat: (on) => { clearInterval(hbT); hbT = 0; if (!on) return 1; let n = 0, gap = 720; const beat = () => { if (!ctx || muted || n > 14) { if (n > 14) { clearInterval(hbT); hbT = 0; } return; } const t = now(); const g = 1 + Math.min(.6, n * .05);
        smp('impact', { gain: .55 * g, rate: .55, dur: .22 }) || osc('sine', 70, 38, t, .22, .5); setTimeout(() => smp('impact', { gain: .4 * g, rate: .5, dur: .18 }) || osc('sine', 62, 34, now(), .18, .38), 160); diag.beats = (diag.beats || 0) + 1; n++; clearInterval(hbT); gap = Math.max(380, gap - 40); hbT = setInterval(beat, gap); }; beat(); hbT = setInterval(beat, gap); return 1; },
    nearMiss: () => { const r = smp('limiter', { gain: 1 }); smp('boom', { gain: .8, rate: .6, delay: .12 }); smp('blowoff', { gain: .9, rate: .8, delay: .3 }); smp('whoosh2', { gain: .5, rate: .7, delay: .05 });
      if (!r) { const t = now(); osc('sawtooth', 420, 70, t, .9, .2); noise(t + .4, .4, .25, 'lowpass', 900); } diag.nearMiss = (diag.nearMiss || 0) + 1; return 1; },
    // recorded-only events (no synth version)
    passby: (g = 1) => smp(['passby', 'passby2', 'passby3'][Math.floor(Math.random() * 3)], { gain: g }),
    launch: (g = 1) => smp('launch', { gain: g, verb: .15 }),
    rallyStart: () => smp('rallyStart'),
    drift: () => smp('drift', { verb: .2 }),
    burnout: () => smp('burnout'),
    fireworks: () => smp('fireworks'),
    boom: () => smp('boom'),
    engineStart: () => smp('engineStart'),
    gravel: (dur = 1.5) => smp('gravel', { dur, offset: Math.random() * 3 }) && (smp('gravelHit', { gain: .6 }), 1),
    wheelSpin: () => smp('wheelSpin'),
    chaching: () => smp('chaching'),
  };
  addEventListener('pointerdown', () => { if (ctx) preload(); }, { passive: true }); addEventListener('touchend', () => { if (ctx) preload(); }, { passive: true }); addEventListener('click', () => { if (ctx) preload(); }, { passive: true });
  // continuous engine / charging hum: looped recordings (rate follows rpm / charge level), synth fallback until they load
  const engineSynth = engine, humSynth = hum;
  function loopHandle(n, base, rate0, rateK, gK) { const v = smp(n, { loop: true, gain: 0, rate: rate0 }); if (!v) return null; const t = now(); v.g.gain.setValueAtTime(0, t); v.g.gain.linearRampToValueAtTime(GAIN[n] * base, t + .25);
    return { set(x) { const t = now(); v.src.playbackRate.setTargetAtTime(rate0 + x * rateK, t, .08); v.g.gain.setTargetAtTime(GAIN[n] * (base + x * gK), t, .1); }, stop() { if (this.s) return; this.s = 1; const t = now(); v.g.gain.setTargetAtTime(0, t, .12); v.src.stop(t + .8); } }; }
  engine = function () { if (!ctx || muted) return { set() {}, stop() {} }; return loopHandle('engineLoop', .8, .7, 1.3, .4) || engineSynth(); };
  hum = function () { if (!ctx || muted) return { set() {}, stop() {} }; return loopHandle('humLoop', .7, .85, .5, .5) || humSynth(); };
  // t151u: ?debug=1 shows a live clip-status panel (tap the header to expand) so a phone can confirm every sound decoded
  function audioPanel() { if (!/[?&]debug=/.test(location.search)) return;
    const boot = () => { if (document.getElementById('audDiag')) return; const el = document.createElement('div'); el.id = 'audDiag'; el.className = 'min';
      el.innerHTML = '<header>AUDIO <small id=audDiagSum></small><span><button type=button id=audDiagTest>test</button> <button type=button id=audDiagRetry>retry</button> <button type=button id=audDiagX>show</button></span></header><pre id=audDiagPre></pre>';
      (document.getElementById('app') || document.body).appendChild(el);
      const btn = el.querySelector('#audDiagX'); el.querySelector('header').addEventListener('click', e => { if (e.target.closest('button') && e.target.id !== 'audDiagX') return; const on = el.classList.toggle('min'); btn.textContent = on ? 'show' : 'hide'; });
      // 'test' walks through the symbol win sounds (lowest to biggest) and the key events, one every 1.3 s, so you can hear each on this device
      el.querySelector('#audDiagTest').addEventListener('click', e => { e.stopPropagation(); init(); const seq = [['symWin', 'PH', 0], ['symWin', 'OU', 0], ['symWin', 'EV', 0], ['symWin', 'EC', 0], ['symWin', 'RV', 0], ['symWin', 'TI', 0], ['symWin', 'KY', 0], ['lineUp', 3, 0], ['lineUp', 5, 0], ['bigWin'], ['fanfare'], ['jpSlam'], ['plugLand', 3], ['boostLand', 3]]; let i = 0; const go = () => { if (i >= seq.length) return; const [n, ...a] = seq[i++]; window.MadAudio.play(n, ...a); setTimeout(go, 1300); }; go(); });
      el.querySelector('#audDiagRetry').addEventListener('click', e => { e.stopPropagation(); if (window.MadAudio_retry) window.MadAudio_retry(); });
      const paint = () => { const sm = document.getElementById('audDiagSum'), pre = document.getElementById('audDiagPre'); if (!sm) return;
        const fail = diag.failed.length; sm.textContent = `${diag.loaded}/${diag.total} ${diag.engine || ''} ${ctx ? ctx.state : 'none'}${fail ? ' FAIL ' + fail : ''}`;
        sm.style.color = fail || (ctx && ctx.state !== 'running') ? '#f66' : '#9f6';
        if (el.classList.contains('min')) return;
        const lines = [`prefer ${(diag.prefer || []).join(' then ')}  muted ${muted ? 'YES' : 'no'}  ctx ${ctx ? ctx.state + ' ' + ctx.sampleRate + 'Hz' : 'none'}`, `plays ${diag.plays}  clips ${diag.samples}  synth ${diag.synth || 0}  not-ready ${diag.miss || 0}`, '', 'LAST PLAYS (clip = recording, synth = fallback)'];
        for (const q of (diag.plog || []).slice(-20).reverse()) lines.push(`${q.n.padEnd(11)} ${q.clip ? 'clip x' + q.clip : '        '}${q.synth ? ' synth x' + q.synth : ''}${q.miss ? ' NOT-READY x' + q.miss : ''}`);
        lines.push('', 'CLIPS');
        for (const n of ALL) { const st = buf[n] ? 'OK' : (diag.failed.includes(n) ? 'FAIL' : (loading[n] ? '...' : '—')); const dur = buf[n] ? (buf[n].duration.toFixed(2) + 's') : ''; lines.push(`${st.padEnd(5)}${n.padEnd(14)}${(diag.fmt[n] || '').padEnd(5)}${dur}`); }
        if (diag.errors.length) { lines.push('', 'errors:'); diag.errors.slice(-16).forEach(e => lines.push(e)); }
        pre.textContent = lines.join('\n'); };
      paint(); setInterval(paint, 500);
      // t154u: debug mode only - post a compact summary (device, decode status, clip-vs-synth counts) to the existing /madness/log so a remote check is possible
      let lastSent = 0; setInterval(() => { try { if (!diag.plays || diag.plays === lastSent) return; lastSent = diag.plays; const byName = {}; (diag.plog || []).forEach(q => { const o = byName[q.n] = byName[q.n] || { c: 0, s: 0, m: 0, n: 0 }; o.n++; o.c += q.clip ? 1 : 0; o.s += q.synth ? 1 : 0; o.m += q.miss ? 1 : 0; });
        fetch('/madness/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'audio', engine: diag.engine, ctx: ctx && ctx.state, rate: ctx && ctx.sampleRate, loaded: diag.loaded, failed: diag.failed.length, fmt: [...new Set(Object.values(diag.fmt))].join(','), plays: diag.plays, clips: diag.samples, synth: diag.synth || 0, notReady: diag.miss || 0, muted, last20: JSON.stringify(byName).slice(0, 290), ua: navigator.userAgent.slice(0, 120) }) }).catch(() => {}); } catch (e) {} }, 4000); };
    if (document.body) boot(); else addEventListener('DOMContentLoaded', boot); }
  audioPanel();
    window.MadAudio = { init, unlock, music, engine, hum, state: () => ctx ? ctx.state : 'none', play(name, ...a) { if (!ctx || muted) { if (ctx && muted) diag.mutedSkips = (diag.mutedSkips || 0) + 1; return; } const c0 = diag.samples, s0 = diag.synth || 0, miss0 = diag.miss || 0;
      try { if (!(R[name] && R[name](...a)) && S[name]) S[name](...a); diag.plays++; diag.last = name; (diag.log = diag.log || []).push(name); if (diag.log.length > 80) diag.log.shift(); } catch (e) { console.warn(e); diag.errors.push('play ' + name + ': ' + ((e && e.message) || e)); }
      // t154u: what actually sounded - recorded clips started vs synth voices vs clips that were not decoded yet
      const L = (diag.plog = diag.plog || []); L.push({ n: name, clip: diag.samples - c0, synth: (diag.synth || 0) - s0, miss: (diag.miss || 0) - miss0, st: ctx.state, at: Math.round(performance.now()) }); if (L.length > 400) L.shift(); }, load, preload, loaded: () => Object.keys(buf), sfx: ALL, diag, get muted() { return muted; },
    setMuted(m) { muted = m; localStorage.setItem('madMuteV2', m ? '1' : '0'); if (master) master.gain.value = m ? 0 : .8; if (m) music(false); }, names: [...new Set([...Object.keys(S), ...Object.keys(R)])] };
})();
