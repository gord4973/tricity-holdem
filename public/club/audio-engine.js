'use strict';
// Karaokee Web Audio engine: stem mixer, guide latch/rescue, pitch/tempo, vocal DSP.
(() => {
const RAMP = 0.05; // 50 ms guide fade

function midiRatio(semi) { return Math.pow(2, semi / 12); }

class GuideMixer {
  constructor() {
    this.faders = { instrumental: 0.9, guide: 0.7, backing: 0.45 };
    this.latched = true;
    this.rescue = false;
  }
  effectiveGuide() {
    if (this.rescue) return this.faders.guide;
    return this.latched ? this.faders.guide : 0;
  }
  snapshot() {
    return { instrumental: this.faders.instrumental, guide: this.faders.guide, backing: this.faders.backing, guideLatched: this.latched, rescue: this.rescue, effectiveGuide: this.effectiveGuide() };
  }
}

class KaraokeEngine {
  constructor() {
    this.ctx = null;
    this.mixer = new GuideMixer();
    this.buffers = {};
    this.sources = [];
    this.gains = {};
    this.startedAt = 0;
    this.offset = 0;
    this.playing = false;
    this.key = 0;
    this.tempo = 0; // percent
    this.duration = 0;
    this.nodesReady = false;
    this.youtube = null;
    this.mode = 'stems';
  }
  async ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.duck = this.ctx.createGain(); this.duck.gain.value = 1;
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5; this.limiter.knee.value = 0; this.limiter.ratio.value = 20; this.limiter.attack.value = 0.003; this.limiter.release.value = 0.12;
    this.musicBus.connect(this.duck).connect(this.master).connect(this.limiter).connect(this.ctx.destination);
    for (const k of ['instrumental', 'guide', 'backing']) {
      const g = this.ctx.createGain(); g.gain.value = k === 'guide' ? this.mixer.effectiveGuide() : this.mixer.faders[k];
      g.connect(this.musicBus); this.gains[k] = g;
    }
    this.guideGate = this.gains.guide; // guide gain node holds fader * latch
    await this.buildVocalRack();
    this.nodesReady = true;
  }
  async buildVocalRack() {
    const c = this.ctx;
    this.micIn = c.createGain();
    this.gate = c.createDynamicsCompressor(); // gentle gate-like compression; threshold raised when quiet via worklet fallback
    this.gate.threshold.value = -48; this.gate.ratio.value = 8; this.gate.attack.value = 0.003; this.gate.release.value = 0.08;
    this.hpf = c.createBiquadFilter(); this.hpf.type = 'highpass'; this.hpf.frequency.value = 90;
    this.eqLow = c.createBiquadFilter(); this.eqLow.type = 'lowshelf'; this.eqLow.frequency.value = 180; this.eqLow.gain.value = 0;
    this.eqMid = c.createBiquadFilter(); this.eqMid.type = 'peaking'; this.eqMid.frequency.value = 1200; this.eqMid.Q.value = 1; this.eqMid.gain.value = 0;
    this.eqHigh = c.createBiquadFilter(); this.eqHigh.type = 'highshelf'; this.eqHigh.frequency.value = 4500; this.eqHigh.gain.value = 1.5;
    this.deess = c.createBiquadFilter(); this.deess.type = 'peaking'; this.deess.frequency.value = 6500; this.deess.Q.value = 2.2; this.deess.gain.value = -3;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -18; this.comp.ratio.value = 3.5; this.comp.attack.value = 0.008; this.comp.release.value = 0.16;
    this.tune = c.createGain(); this.tuneAmt = 0.25;
    this.doubler = c.createDelay(0.05); this.doubler.delayTime.value = 0.018;
    this.doubleGain = c.createGain(); this.doubleGain.gain.value = 0.0;
    this.delay = c.createDelay(1.5); this.delay.delayTime.value = 0.28;
    this.delayFb = c.createGain(); this.delayFb.gain.value = 0.22;
    this.delayWet = c.createGain(); this.delayWet.gain.value = 0.12;
    this.reverb = c.createConvolver(); this.reverb.buffer = this.impulse('club');
    this.revWet = c.createGain(); this.revWet.gain.value = 0.18;
    this.notch = c.createBiquadFilter(); this.notch.type = 'peaking'; this.notch.frequency.value = 1000; this.notch.Q.value = 8; this.notch.gain.value = 0;
    this.voxOut = c.createGain(); this.voxOut.gain.value = 0.9;
    this.micIn.connect(this.gate).connect(this.hpf).connect(this.eqLow).connect(this.eqMid).connect(this.eqHigh).connect(this.deess).connect(this.comp).connect(this.tune);
    this.tune.connect(this.voxOut);
    this.tune.connect(this.doubler).connect(this.doubleGain).connect(this.voxOut);
    this.tune.connect(this.delay); this.delay.connect(this.delayFb).connect(this.delay); this.delay.connect(this.delayWet).connect(this.voxOut);
    this.tune.connect(this.reverb).connect(this.revWet).connect(this.voxOut);
    this.voxOut.connect(this.notch).connect(this.master);
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 512; this.voxOut.connect(this.analyser);
  }
  impulse(kind) {
    const c = this.ctx, secs = kind === 'arena' ? 2.8 : kind === 'hall' ? 2.2 : kind === 'studio' ? 0.6 : 1.4;
    const n = Math.floor(c.sampleRate * secs), buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, kind === 'studio' ? 3.2 : 2.1); }
    return buf;
  }
  setReverb(kind) { if (this.reverb) this.reverb.buffer = this.impulse(kind || 'club'); }
  applyPreset(name) {
    const P = {
      Natural: { low: 0, mid: 0, high: 1, rev: 0.12, delay: 0.06, dbl: 0, tune: 0.08, room: 'studio' },
      'Pop Star': { low: -1, mid: 2, high: 3.5, rev: 0.22, delay: 0.16, dbl: 0.18, tune: 0.45, room: 'club' },
      Rock: { low: 1.5, mid: 1, high: 2, rev: 0.16, delay: 0.2, dbl: 0.08, tune: 0.2, room: 'club' },
      Ballad: { low: 0.5, mid: 0.5, high: 1.5, rev: 0.34, delay: 0.1, dbl: 0.12, tune: 0.28, room: 'hall' },
      Choir: { low: 0, mid: -1, high: 2, rev: 0.4, delay: 0.08, dbl: 0.45, tune: 0.22, room: 'hall' },
      Robot: { low: -2, mid: 3, high: 1, rev: 0.1, delay: 0.04, dbl: 0.05, tune: 1, room: 'studio' },
    }[name] || null;
    if (!P || !this.ctx) return;
    this.eqLow.gain.value = P.low; this.eqMid.gain.value = P.mid; this.eqHigh.gain.value = P.high;
    this.revWet.gain.value = P.rev; this.delayWet.gain.value = P.delay; this.doubleGain.gain.value = P.dbl;
    this.tuneAmt = P.tune; this.setReverb(P.room);
  }
  setDsp(p) {
    if (!this.ctx) return;
    if (p.hpf != null) this.hpf.frequency.value = p.hpf;
    if (p.low != null) this.eqLow.gain.value = p.low;
    if (p.mid != null) this.eqMid.gain.value = p.mid;
    if (p.high != null) this.eqHigh.gain.value = p.high;
    if (p.deess != null) this.deess.gain.value = p.deess;
    if (p.reverb != null) this.revWet.gain.value = p.reverb;
    if (p.delay != null) this.delayWet.gain.value = p.delay;
    if (p.double != null) this.doubleGain.gain.value = p.double;
    if (p.tune != null) this.tuneAmt = p.tune;
    if (p.mic != null) this.voxOut.gain.value = p.mic;
    if (p.notchHz != null) { this.notch.frequency.value = p.notchHz; this.notch.gain.value = p.notchDb == null ? -12 : p.notchDb; }
  }
  async enableMic(deviceId) {
    await this.ensure();
    if (this.micStream) this.micStream.getTracks().forEach(t => t.stop());
    const audio = deviceId ? { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : { echoCancellation: true, noiseSuppression: true, autoGainControl: false };
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    if (this.micNode) try { this.micNode.disconnect(); } catch (e) {}
    this.micNode = this.ctx.createMediaStreamSource(this.micStream);
    this.micNode.connect(this.micIn);
    const track = this.micStream.getAudioTracks()[0];
    const label = (track && track.label) || '';
    const settings = track && track.getSettings ? track.getSettings() : {};
    const bt = /blue|airpod|headset|bluetooth/i.test(label);
    const latency = this.ctx.baseLatency || 0;
    return { label, bluetooth: bt, latency, sampleRate: settings.sampleRate || this.ctx.sampleRate };
  }
  micLevel() {
    if (!this.analyser) return 0;
    const a = new Uint8Array(this.analyser.fftSize); this.analyser.getByteTimeDomainData(a);
    let s = 0; for (let i = 0; i < a.length; i++) { const v = (a[i] - 128) / 128; s += v * v; }
    return Math.min(1, Math.sqrt(s / a.length) * 3);
  }
  duckMusic(on) { if (this.duck) this.duck.gain.setTargetAtTime(on ? 0.22 : 1, this.ctx.currentTime, 0.05); }
  setFader(name, v) {
    v = Math.max(0, Math.min(1, +v || 0));
    this.mixer.faders[name] = v;
    this.applyGains(false);
  }
  setGuideLatched(on) {
    this.mixer.latched = !!on;
    this.applyGains(true);
  }
  setRescue(on) {
    this.mixer.rescue = !!on;
    this.applyGains(true);
  }
  applyGains(smooth) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (node, val) => { node.gain.cancelScheduledValues(t); node.gain.setValueAtTime(node.gain.value, t); if (smooth) node.gain.linearRampToValueAtTime(val, t + RAMP); else node.gain.setValueAtTime(val, t); };
    set(this.gains.instrumental, this.mixer.faders.instrumental);
    set(this.gains.backing, this.mixer.faders.backing);
    // Guide node carries the audible level. The fader value itself is unchanged when latched off.
    set(this.gains.guide, this.mixer.effectiveGuide());
  }
  guideState() { return this.mixer.snapshot(); }
  tempoFactor() { return 1 + (this.tempo || 0) / 100; }
  async loadStems(urls) {
    await this.ensure();
    this.stopSources();
    this.mode = 'stems';
    const load = async url => { const r = await fetch(url); const b = await r.arrayBuffer(); return this.ctx.decodeAudioData(b.slice(0)); };
    this.buffers.instrumental = urls.instrumental ? await load(urls.instrumental) : null;
    this.buffers.guide = urls.guide ? await load(urls.guide) : null;
    this.buffers.backing = urls.backing ? await load(urls.backing) : null;
    const d = this.buffers.instrumental || this.buffers.guide || this.buffers.backing;
    this.duration = d ? d.duration : 0;
    this.offset = 0; this.playing = false;
    return this.duration;
  }
  async loadSingle(url) {
    await this.ensure();
    this.stopSources();
    this.mode = 'single';
    const r = await fetch(url); const b = await r.arrayBuffer();
    this.buffers = { instrumental: await this.ctx.decodeAudioData(b.slice(0)), guide: null, backing: null };
    this.duration = this.buffers.instrumental.duration;
    this.offset = 0; this.playing = false;
    return this.duration;
  }
  playhead() {
    if (!this.playing) return this.offset;
    return this.offset + (this.ctx.currentTime - this.startedAt) * this.tempoFactor();
  }
  stopSources() { for (const s of this.sources) { try { s.stop(); } catch (e) {} } this.sources = []; }
  startSources() {
    this.stopSources();
    const rate = this.tempoFactor();
    const when = this.ctx.currentTime + 0.02;
    for (const k of ['instrumental', 'guide', 'backing']) {
      const buf = this.buffers[k]; if (!buf) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate * midiRatio(this.key); // pitch+tempo together; tempo compensation below
      // Keep tempo independent: playbackRate = tempo * pitchRatio, then we want pitch shift only.
      // Using playbackRate for both changes duration. Split: playbackRate = tempo, pitch via detune.
      src.playbackRate.value = rate;
      src.detune.value = this.key * 100; // cents; formant is not preserved, acceptable fallback with tempo independence
      src.connect(this.gains[k] || this.gains.instrumental);
      const off = Math.min(this.offset, Math.max(0, buf.duration - 0.05));
      src.start(when, off);
      this.sources.push(src);
    }
    this.startedAt = when;
    this.playing = true;
  }
  async play() { await this.ensure(); if (!this.buffers.instrumental && !this.buffers.guide) return; this.startSources(); }
  pause() { if (!this.playing) return; this.offset = this.playhead(); this.playing = false; this.stopSources(); }
  seek(t) { const was = this.playing; this.offset = Math.max(0, t || 0); if (was) this.startSources(); }
  setKey(semi) { this.key = Math.max(-12, Math.min(12, Math.round(semi || 0))); if (this.playing) { this.offset = this.playhead(); this.startSources(); } }
  setTempo(pct) { const pos = this.playhead(); this.tempo = Math.max(-25, Math.min(25, Math.round(pct || 0))); this.offset = pos; if (this.playing) this.startSources(); }
  setBpmDelay(bpm) { if (this.delay && bpm) this.delay.delayTime.value = Math.min(1.2, 60 / bpm); }
}

window.KaraokeEngine = KaraokeEngine;
window.GuideMixer = GuideMixer;
})();
