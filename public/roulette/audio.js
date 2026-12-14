// Tricity Roulette sound: the shared CC0 casino recordings (/craps/sfx, credits in sfx/CREDITS.md) + a live-synthesized ball (roll, frets, drop).
// Same loader rules as Mitsubishi Madness: WebKit prefers m4a, Blink/Gecko prefer mp3; 5 s decode timeout then the other
// format; Android decodes one clip at a time. window.RouletteAudio.play(name, opts) / .hit(kind, v) / .muted / .toggle()
(function () {
  let ctx = null, master = null, bus = null, muted = localStorage.getItem('rouletteMute') === '1', noiseBuf = null, amb = null;
  const V = (document.querySelector('meta[name=roulette-v]') || {}).content || '1';
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
  const isWebKit = /Apple Computer/.test(navigator.vendor) || /iP(ad|hone|od)/.test(navigator.userAgent), prefer = isWebKit ? ['m4a', 'mp3'] : ['mp3', 'm4a'], DEC_N = /Android/i.test(navigator.userAgent) ? 1 : 2;
  const CORE = ['chips', 'chipStack', 'coins'], ALL = [...CORE, 'chips2', 'coin', 'chaching', 'ambience'];
  const diag = { engine: isWebKit ? 'webkit' : 'blink', loaded: 0, failed: [], plays: 0 };
  function init() { if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return true; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : .9; const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4; master.connect(comp); comp.connect(ctx.destination); bus = ctx.createGain(); bus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; preload(); return true; }
  let silentEl = null; function mediaUnlock() { if (silentEl) return; try { silentEl = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='); silentEl.playsInline = true; silentEl.volume = .01; const p = silentEl.play(); p && p.catch(() => {}); } catch (e) {} }
  const unlock = () => { init(); mediaUnlock(); if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); try { const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0); } catch (e) {} } };
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
  const buf = {}, loading = {}; let decActive = 0; const decWait = [];
  const decLock = () => new Promise(r => { if (decActive < DEC_N) { decActive++; r(); } else decWait.push(() => { decActive++; r(); }); }), decUnlock = () => { decActive--; if (decWait.length) decWait.shift()(); };
  function decode(ab) { return new Promise((res, rej) => { let done = false; const tm = setTimeout(() => { if (!done) { done = true; rej(new Error('decode timeout')); } }, 5000);
    const ok = b => { if (done) return; done = true; clearTimeout(tm); b && b.length ? res(b) : rej(new Error('empty')); }, bad = e => { if (done) return; done = true; clearTimeout(tm); rej(e); };
    try { const p = ctx.decodeAudioData(ab.slice(0), ok, bad); if (p && p.then) p.then(ok, bad); } catch (e) { bad(e); } }); }
  function load(n) { if (buf[n]) return Promise.resolve(buf[n]); if (loading[n]) return loading[n];
    return loading[n] = (async () => { for (const ext of prefer) { try { const r = await fetch(`/craps/sfx/${n}.${ext}?v=${V}`); if (!r.ok) continue; const ab = await r.arrayBuffer(); await decLock(); try { buf[n] = await decode(ab); } finally { decUnlock(); } diag.loaded++; return buf[n]; } catch (e) {} }
      diag.failed.push(n); delete loading[n]; return null; })(); }
  let preloaded = false; async function preload() { if (preloaded) return; preloaded = true; for (const n of CORE) await load(n); const rest = ALL.filter(n => !CORE.includes(n)); const go = async () => { for (const n of rest) await load(n); }; (window.requestIdleCallback || (f => setTimeout(f, 300)))(go); }
  function clip(n, { vol = 1, rate = 1, when = 0, loop = false } = {}) { if (!ctx || muted) return null; const b = buf[n]; if (!b) { load(n); return null; }
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.playbackRate.value = rate; s.loop = loop; g.gain.value = vol; s.connect(g); g.connect(bus); s.start(ctx.currentTime + when); diag.plays++; return { s, g }; }
  // synthesized dice bounce: felt = soft thump, back wall = sharp rubbery clack, die-on-die = bright click
  function hit(kind, v = 4) { if (!ctx || muted) return; const t = ctx.currentTime, k = Math.min(1, v / 14), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf;
    const P = kind === 'back' || kind === 'side' || kind === 'near' ? [1900, 3, .55, .07] : kind === 'die' ? [4200, 6, .4, .035] : [650, 1.4, .7, .06]; f.type = 'bandpass'; f.frequency.value = P[0] * (.9 + Math.random() * .2); f.Q.value = P[1];
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.001, P[2] * k), t + .003); g.gain.exponentialRampToValueAtTime(.0001, t + P[3]); s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * .5); s.stop(t + P[3] + .02);
    if (kind !== 'die') { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(kind === 'felt' ? 140 : 320, t); o.frequency.exponentialRampToValueAtTime(60, t + .05); og.gain.setValueAtTime(.0001, t); og.gain.exponentialRampToValueAtTime(.25 * k, t + .003); og.gain.exponentialRampToValueAtTime(.0001, t + .06); o.connect(og); og.connect(bus); o.start(t); o.stop(t + .08); } }
  function tone(f0, f1, dur, vol = .08, type = 'triangle', when = 0) { if (!ctx || muted) return; const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + .05); }
  const synth = { click() { tone(1800, 900, .04, .05, 'square'); }, chip() { tone(2600 + Math.random() * 600, 0, .05, .05, 'square'); tone(3900, 0, .04, .03, 'square', .03); },
    point() { [0, .09, .18].forEach((d, i) => tone([523, 659, 784][i], 0, .25, .08, 'triangle', d)); }, fanfare() { [[523, 0], [659, .1], [784, .2], [1047, .32]].forEach(([f, d]) => tone(f, 0, .35, .09, 'sawtooth', d)); },
    sevenOut() { tone(392, 196, .7, .1, 'sawtooth'); tone(294, 147, .8, .08, 'square', .1); }, whoosh() { if (!ctx || muted) return; const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2600, t + .35); f.Q.value = 1.2; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.25, t + .1); g.gain.exponentialRampToValueAtTime(.0001, t + .4); s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + .45); } };
  const FALLBACK = { shake: () => { for (let i = 0; i < 8; i++) setTimeout(() => hit('die', 6), i * 70); }, chips: () => synth.chip(), chips2: () => synth.chip(), chipStack: () => { for (let i = 0; i < 5; i++) setTimeout(synth.chip, i * 60); }, aww: () => synth.sevenOut(), groan: () => synth.sevenOut(), land: () => hit('felt', 8), roll: () => {} };
  function play(n, o) { if (n === 'cheer' || n === 'applause' || n === 'crowd') return null; init(); if (synth[n]) return synth[n](); const r = clip(n, o); if (!r && FALLBACK[n]) FALLBACK[n](); return r; }
  function ambience(on) { init(); if (!ctx) return; if (on && !amb && !muted) { amb = clip('ambience', { vol: .16, loop: true }); if (!amb) setTimeout(() => ambience(true), 1500); } else if (!on && amb) { try { amb.s.stop(); } catch (e) {} amb = null; } }
  // ---- dealer voice: pre-rendered neural-TTS packs, /roulette/voice/<id>/<key>_<i>.(m4a|mp3), list in voice/manifest.js.
  // Only the chosen voice's pack is fetched (in the background, one decode at a time on Android). Calls queue so the dealer never
  // talks over himself; stale calls are dropped; other sound effects duck a little while he speaks.
  let vId = 'off', vMuted = localStorage.getItem('rouletteVoiceMute') === '1', vBusy = false, vQ = [], vTok = 0, vPrev = null; const vLast = {}, vbuf = {}, vload = {};
  function vLoad(id, f) { if (!init()) return Promise.resolve(null); const k = id + '/' + f; if (vbuf[k]) return Promise.resolve(vbuf[k]); if (vload[k]) return vload[k];
    return vload[k] = (async () => { for (const ext of prefer) { try { const r = await fetch(`/roulette/voice/${id}/${f}.${ext}?v=${V}`); if (!r.ok) continue; const ab = await r.arrayBuffer(); await decLock(); try { vbuf[k] = await decode(ab); } finally { decUnlock(); } return vbuf[k]; } catch (e) {} }
      delete vload[k]; return null; })(); }
  async function vPreload(id) { const M = window.ROULETTE_VOICE; if (!M || id === 'off') return; const tok = ++vTok, keys = Object.keys(M.lines), max = Math.max(...keys.map(k => M.lines[k]));
    for (let i = 0; i < max; i++) for (const k of keys) { if (tok !== vTok) return; if (i < M.lines[k]) await vLoad(id, `${k}_${i}`); } }
  function duck(on) { if (!bus) return; const t = ctx.currentTime; bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(on ? .5 : 1, t, on ? .05 : .25); }
  function vPlay(b, vol = 1) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(master); s.start(); return s; }
  function vPump() { if (vBusy || !vQ.length) return; const it = vQ.shift(); if (performance.now() - it.at > it.maxWait || it.id !== vId) return vPump(); vBusy = true;
    vLoad(it.id, it.f).then(b => { if (!b || muted || vMuted || it.id !== vId || performance.now() - it.at > it.maxWait + 1500) { vBusy = false; return vPump(); }
      duck(true); const s = vPlay(b, 1.05); s.onended = () => { vBusy = false; duck(false); setTimeout(vPump, 140); }; diag.voice = (diag.voice || 0) + 1; }); }
  const voice = {
    set(id) { id = String(id || 'off'); if (id === vId) return; vId = id; vQ = []; if (id !== 'off') vPreload(id); },
    get id() { return vId; },
    has(key) { const M = window.ROULETTE_VOICE; return !!(M && M.lines[key]); },
    // queue a call; maxWait = how long it may wait behind other calls before it is no longer worth saying
    say(key, o = {}) { const M = window.ROULETTE_VOICE; if (vId === 'off' || vMuted || muted || !M || !M.lines[key]) return false; const n = M.lines[key]; let i = Math.floor(Math.random() * n); if (n > 1 && i === vLast[key]) i = (i + 1) % n; vLast[key] = i;
      const it = { id: vId, f: `${key}_${i}`, at: performance.now(), maxWait: o.maxWait || 3000 }; if (o.delay) setTimeout(() => { it.at = performance.now(); vQ.push(it); vPump(); }, o.delay); else { vQ.push(it); vPump(); } return true; },
    clear() { vQ = []; },
    preview(id) { if (!id || id === 'off' || !init()) return; if (vPrev) try { vPrev.stop(); } catch (e) {} vLoad(id, 'sample_0').then(b => { if (!b || muted) return; duck(true); vPrev = vPlay(b, 1.05); vPrev.onended = () => { duck(false); vPrev = null; }; }); },
    get muted() { return vMuted; }, toggle() { vMuted = !vMuted; localStorage.setItem('rouletteVoiceMute', vMuted ? '1' : '0'); if (vMuted) vQ = []; return vMuted; } };

  // ---- the ball: a filtered-noise roll whose pitch and level follow the ball speed, plus fret / deflector clicks
  let roll = null;
  function ballRoll(v) { if (!ctx || muted) { if (roll) { try { roll.s.stop(); } catch (e) {} roll = null; } return; }
    if (v > .02 && !roll) { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 1.6; f2.type = 'lowpass'; f2.frequency.value = 3200; g.gain.value = .0001; s.connect(f); f.connect(f2); f2.connect(g); g.connect(bus); s.start(); roll = { s, f, g }; }
    if (!roll) return; const t = ctx.currentTime; roll.f.frequency.setTargetAtTime(380 + v * 1700, t, .08); roll.g.gain.setTargetAtTime(v > .02 ? .05 + v * .16 : .0001, t, .1);
    if (v <= .02) { const r0 = roll; roll = null; setTimeout(() => { try { r0.s.stop(); } catch (e) {} }, 500); } }
  function tick(kind, v = 1) { if (!ctx || muted) return; const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf;
    const P = kind === 'diamond' ? [2600, 4, .5, .05] : kind === 'land' ? [1500, 2.5, .45, .09] : [3600 + Math.random() * 900, 7, .22 + .2 * v, .03]; f.type = 'bandpass'; f.frequency.value = P[0]; f.Q.value = P[1];
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(P[2], t + .002); g.gain.exponentialRampToValueAtTime(.0001, t + P[3]); s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * .5); s.stop(t + P[3] + .02);
    if (kind !== 'fret') { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(kind === 'land' ? 900 : 1400, t); o.frequency.exponentialRampToValueAtTime(400, t + .06); og.gain.setValueAtTime(.0001, t); og.gain.exponentialRampToValueAtTime(.12, t + .003); og.gain.exponentialRampToValueAtTime(.0001, t + .08); o.connect(og); og.connect(bus); o.start(t); o.stop(t + .1); } }
  const ball = { roll: ballRoll, tick, stop() { ballRoll(0); } };
  window.RouletteAudio = { play, hit, ball, ambience, unlock, diag, voice, get muted() { return muted; }, toggle() { muted = !muted; localStorage.setItem('rouletteMute', muted ? '1' : '0'); init(); if (master) master.gain.value = muted ? 0 : .9; if (muted && amb) ambience(false); if (muted) ballRoll(0); return muted; } };
})();
