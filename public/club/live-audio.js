'use strict';
// Karaokee live singer audio: WebRTC mesh with Socket.IO PCM relay fallback.
(() => {
const ICE = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.stunprotocol.org:3478' },
  ],
};
const RELAY_WAIT_MS = 3000;
const MIC = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, latency: { ideal: 0.01 } };
const RELAY_CAPTURE_MS = 16;
const RELAY_TARGET_MS = 40;
const AC_OPTS = { latencyHint: 'interactive' };

function createInteractiveContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { return new AC(AC_OPTS); } catch (e) { return new AC(); }
}
function tuneLowLatencyReceivers(pc) {
  if (!pc || !pc.getReceivers) return;
  for (const receiver of pc.getReceivers()) {
    if (receiver.track && receiver.track.kind && receiver.track.kind !== 'audio') continue;
    try { if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = 0; } catch (e) {}
    try { if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 0; } catch (e) {}
  }
}
function markMusicTrack(track) {
  if (!track) return;
  try { track.contentHint = 'music'; } catch (e) {}
}

function floatTo16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
function int16ToFloat(buf) {
  let i16;
  if (buf instanceof Int16Array) i16 = buf;
  else if (buf instanceof ArrayBuffer) i16 = new Int16Array(buf);
  else if (buf && buf.buffer instanceof ArrayBuffer) i16 = new Int16Array(buf.buffer, buf.byteOffset || 0, Math.floor((buf.byteLength || 0) / 2));
  else if (Array.isArray(buf)) i16 = Int16Array.from(buf);
  else return new Float32Array(0);
  const out = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) out[i] = i16[i] / 32768;
  return out;
}
function forceRelay() {
  try { return new URLSearchParams(location.search).get('relay') === '1' || window.KARAOKEE_FORCE_RELAY === true; } catch (e) { return false; }
}

function attachPcHelpers(pc) {
  pc._q = [];
  pc._remoteReady = false;
  pc._makingOffer = false;
  pc._ignoreOffer = false;
}

async function addIce(pc, cand) {
  if (!pc || !cand) return;
  if (!pc._remoteReady) { pc._q.push(cand); return; }
  try { await pc.addIceCandidate(cand); } catch (e) {}
}

async function flushIce(pc) {
  pc._remoteReady = true;
  const q = pc._q || [];
  pc._q = [];
  for (const c of q) { try { await pc.addIceCandidate(c); } catch (e) {} }
}

class KaraokeeLive {
  constructor(opts) {
    this.sock = opts.sock;
    this.role = opts.role; // host | guest
    this.engine = opts.engine || null;
    this.getId = opts.getId || (() => (this.role === 'host' ? 'host' : null));
    this.getState = opts.getState || (() => null);
    this.onStatus = opts.onStatus || (() => {});
    this.listenRemote = opts.listenRemote !== false;
    this.pcs = {};
    this.streams = {};
    this.relayOn = {};
    this.localStream = null;
    this.publishing = false;
    this.captureNode = null;
    this.captureSrc = null;
    this.seq = 0;
    this.forceRelay = forceRelay();
    this.status = 'idle';
    this.sockRttMs = 0;
    this.latency = { ms: 0, path: 'idle', rttMs: 0, jitterMs: 0 };
    this._bind();
    this._pingTimer = setInterval(() => this.measureSockRtt(), 1600);
    this.measureSockRtt();
  }
  _bind() {
    this.sock.on('rtc', m => this.onSignal(m).catch(() => {}));
    this.sock.on('singer:pcm', m => this.onRelay(m));
    this.sock.on('rtc:hello', m => this.onHello(m));
  }
  setStatus(s) { this.status = s; this.onStatus(s); }
  myId() { return this.getId(); }
  sendRtc(to, kind, extra) { this.sock.emit('rtc', { to, kind, ...(extra || {}) }); }
  polite() { return this.role !== 'guest'; }
  async ensureCtx() {
    if (this.engine && this.engine.unlock) this.engine.unlock();
    if (!this.guestCtx) this.guestCtx = createInteractiveContext();
    const ctx = (this.engine && this.engine.ctx) || this.guestCtx;
    if (ctx && ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    return ctx;
  }
  unlock() {
    if (this.engine && this.engine.unlock) this.engine.unlock();
    if (this.guestCtx && this.guestCtx.state === 'suspended') this.guestCtx.resume();
    if (this.engine && this.engine.playRemoteHtmlAudio) this.engine.playRemoteHtmlAudio();
    for (const row of Object.values(this.guestSinks || {})) {
      if (row.audio) { const p = row.audio.play(); if (p && p.catch) p.catch(() => {}); }
    }
  }
  setListenRemote(on) { this.listenRemote = !!on; this.applyListenMute(); }
  applyListenMute() {
    const mute = this.role === 'guest' && !this.listenRemote;
    for (const row of Object.values(this.guestSinks || {})) {
      if (row.audio) row.audio.muted = mute;
      if (row.gain) row.gain.gain.value = mute ? 0 : 1;
    }
  }
  hello() { this.sock.emit('rtc:hello', { id: this.myId(), role: this.role }); }
  onHello() {
    if (this.publishing) this.publishToPeers();
  }
  shouldPublish() {
    const st = this.getState();
    if (this.role === 'host') return false; // host mic stays local to the PA unless a later mix bus is added
    if (this.role !== 'guest' || !this.localStream || !st) return false;
    const me = (st.guests || []).find(g => g.id === this.myId());
    return !!(me && me.singalong && me.admitted !== false && this.localStream.getAudioTracks().some(t => t.enabled));
  }
  async setLocalStream(stream) {
    this.localStream = stream || null;
    await this.syncPublish();
  }
  async syncPublish() {
    const want = this.shouldPublish();
    if (want && !this.publishing) await this.startPublish();
    else if (!want && this.publishing) this.stopPublish();
    else if (want) this.publishToPeers();
  }
  peerIds() {
    const st = this.getState() || {};
    const ids = ['host'];
    for (const g of st.guests || []) if (g.connected && g.id !== this.myId()) ids.push(g.id);
    return ids.filter(id => id !== this.myId());
  }
  async startPublish() {
    this.publishing = true;
    this.setStatus(this.forceRelay ? 'relay' : 'connecting');
    this.publishToPeers();
    clearTimeout(this.relayTimer);
    this.relayTimer = setTimeout(() => this.maybeStartRelay(), RELAY_WAIT_MS);
    if (this.forceRelay) this.maybeStartRelay();
  }
  stopPublish() {
    this.publishing = false;
    clearTimeout(this.relayTimer);
    this.stopRelayCapture();
    for (const id of Object.keys(this.pcs)) this.closePc(id);
    this.sock.emit('singer:transport', { transport: 'idle' });
    this.setStatus('idle');
  }
  publishToPeers() {
    if (!this.publishing || this.forceRelay) return;
    for (const id of this.peerIds()) this.callPeer(id);
  }
  async callPeer(id) {
    if (!this.localStream || this.pcs[id] || id === this.myId()) return;
    const pc = new RTCPeerConnection(ICE);
    this.pcs[id] = pc;
    attachPcHelpers(pc);
    pc._impolite = true;
    pc.ontrack = e => this.onRemoteTrack(id, e);
    for (const tr of this.localStream.getAudioTracks()) { markMusicTrack(tr); pc.addTrack(tr, this.localStream); }
    pc.onicecandidate = e => { if (e.candidate) this.sendRtc(id, 'ice', { cand: e.candidate }); };
    pc.onconnectionstatechange = () => this.onPcState(id, pc);
    try {
      pc._makingOffer = true;
      const offer = await pc.createOffer({ offerToReceiveAudio: false });
      await pc.setLocalDescription(offer);
      this.sendRtc(id, 'offer', { sdp: pc.localDescription });
    } catch (e) { this.closePc(id); }
    finally { pc._makingOffer = false; }
  }
  onPcState(id, pc) {
    const st = pc.connectionState || pc.iceConnectionState;
    if (st === 'connected' || st === 'completed') {
      this.relayOn[id] = false;
      tuneLowLatencyReceivers(pc);
      if (this.publishing) {
        this.setStatus('webrtc');
        this.sock.emit('singer:transport', { transport: 'webrtc' });
        this.stopRelayCapture();
      } else this.setStatus('webrtc');
    } else if (st === 'failed' || st === 'disconnected') {
      this.relayOn[id] = true;
      if (this.publishing) this.maybeStartRelay();
      this.setStatus('relay');
    } else if (st === 'connecting' || st === 'checking') {
      if (this.status !== 'webrtc' && this.status !== 'relay') this.setStatus('connecting');
    }
  }
  maybeStartRelay() {
    if (!this.publishing) return;
    const hostPc = this.pcs.host;
    const hostOk = hostPc && (hostPc.connectionState === 'connected' || hostPc.iceConnectionState === 'connected' || hostPc.iceConnectionState === 'completed');
    if (this.forceRelay || !hostOk) {
      this.startRelayCapture();
      this.setStatus('relay');
      this.sock.emit('singer:transport', { transport: 'relay' });
    }
  }
  async startRelayCapture() {
    if (this.captureNode || !this.localStream) return;
    const ctx = await this.ensureCtx();
    if (!ctx) return;
    try {
      if (ctx.audioWorklet && this.engine && this.engine.loadWorklets) await this.engine.loadWorklets();
      else if (ctx.audioWorklet) {
        try { await ctx.audioWorklet.addModule('/club/worklets/pcm-capture-processor.js'); } catch (e) {}
      }
      this.captureSrc = ctx.createMediaStreamSource(this.localStream);
      if (ctx.audioWorklet && window.AudioWorkletNode) {
        try {
          this.captureNode = new AudioWorkletNode(ctx, 'karaokee-pcm-capture');
          this.captureNode.port.onmessage = e => this.sendPcm(e.data);
        } catch (e) { this.captureNode = null; }
      }
      if (!this.captureNode) {
        const proc = ctx.createScriptProcessor(512, 1, 1);
        const ratio = ctx.sampleRate / 16000;
        let acc = 0, buf = [];
        proc.onaudioprocess = ev => {
          const input = ev.inputBuffer.getChannelData(0);
          for (let i = 0; i < input.length; i++) {
            acc += 1;
            if (acc >= ratio) { acc -= ratio; buf.push(input[i]); }
          }
          while (buf.length >= 256) { this.sendPcm(Float32Array.from(buf.slice(0, 256))); buf = buf.slice(256); }
        };
        this.captureNode = proc;
      }
      this.captureSrc.connect(this.captureNode);
      const mute = ctx.createGain(); mute.gain.value = 0;
      this.captureNode.connect(mute).connect(ctx.destination);
      this._captureMute = mute;
    } catch (e) {}
  }
  stopRelayCapture() {
    try { if (this.captureSrc) this.captureSrc.disconnect(); } catch (e) {}
    try { if (this.captureNode) this.captureNode.disconnect(); } catch (e) {}
    try { if (this._captureMute) this._captureMute.disconnect(); } catch (e) {}
    this.captureNode = null; this.captureSrc = null; this._captureMute = null;
  }
  sendPcm(f32) {
    if (!this.publishing || !f32 || !f32.length) return;
    const pcm = floatTo16(f32);
    this.sock.emit('singer:pcm', { seq: ++this.seq, pcm: pcm.buffer });
  }
  async onSignal(m) {
    if (!m || !m.from || m.from === this.myId()) return;
    if (m.kind === 'offer') await this.onOffer(m);
    else if (m.kind === 'answer') await this.onAnswer(m);
    else if (m.kind === 'ice') await addIce(this.pcs[m.from], m.cand);
    else if (m.kind === 'bye') this.closePc(m.from);
  }
  async onOffer(m) {
    const from = m.from;
    let pc = this.pcs[from];
    const offerCollision = pc && (pc._makingOffer || pc.signalingState !== 'stable');
    const polite = this.polite();
    if (offerCollision && !polite) return;
    if (!pc) {
      pc = new RTCPeerConnection(ICE);
      this.pcs[from] = pc;
      attachPcHelpers(pc);
      pc.onicecandidate = e => { if (e.candidate) this.sendRtc(from, 'ice', { cand: e.candidate }); };
      pc.onconnectionstatechange = () => this.onPcState(from, pc);
      pc.ontrack = e => this.onRemoteTrack(from, e);
      tuneLowLatencyReceivers(pc);
    }
    try {
      if (offerCollision && polite) {
        try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) {}
      }
      await pc.setRemoteDescription(m.sdp);
      await flushIce(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendRtc(from, 'answer', { sdp: pc.localDescription });
    } catch (e) { this.closePc(from); }
  }
  async onAnswer(m) {
    const pc = this.pcs[m.from];
    if (!pc) return;
    try {
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(m.sdp);
        await flushIce(pc);
      }
    } catch (e) {}
  }
  onRemoteTrack(from, e) {
    const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
    this.streams[from] = stream;
    if (from === this.myId()) return;
    if (this.role === 'host' && this.engine) {
      this.engine.attachRemoteSinger(from, stream);
      this.setStatus('webrtc');
    } else if (this.role === 'guest') {
      this.attachGuestRemote(from, stream);
    }
    tuneLowLatencyReceivers(this.pcs[from]);
  }
  async attachGuestRemote(from, stream) {
    if (from === this.myId()) return;
    this.guestSinks = this.guestSinks || {};
    this.dropGuestRemote(from);
    const ctx = await this.ensureCtx();
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.playsInline = true;
    audio.setAttribute('playsinline', '');
    audio.muted = !this.listenRemote;
    audio.srcObject = stream;
    audio.style.display = 'none';
    document.body.appendChild(audio);
    const p = audio.play(); if (p && p.catch) p.catch(() => {});
    let src = null, analyser = null, gain = null;
    try {
      src = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser(); analyser.fftSize = 512;
      gain = ctx.createGain(); gain.gain.value = this.listenRemote ? 1 : 0;
      src.connect(analyser);
      src.connect(gain).connect(ctx.destination);
    } catch (e) {}
    this.guestSinks[from] = { audio, src, analyser, gain, stream, relay: false };
  }
  dropGuestRemote(from) {
    const row = this.guestSinks && this.guestSinks[from];
    if (!row) return;
    try { if (row.src) row.src.disconnect(); } catch (e) {}
    try { if (row.node) row.node.disconnect(); } catch (e) {}
    if (row.audio) { row.audio.srcObject = null; row.audio.remove(); }
    delete this.guestSinks[from];
  }
  async onRelay(m) {
    if (!m || !m.from || m.from === this.myId()) return; // never echo a singer back to themselves
    const pcm = m.pcm;
    if (!pcm) return;
    const f32 = int16ToFloat(pcm);
    if (this.role === 'host' && this.engine) {
      this._relayWait = this._relayWait || {};
      this._relayBoot = this._relayBoot || {};
      if (!this.engine.relayPlayers[m.from]) {
        (this._relayWait[m.from] = this._relayWait[m.from] || []).push(f32);
        if (!this._relayBoot[m.from]) {
          this._relayBoot[m.from] = this.engine.ensureRelayPlayer(m.from).then(() => {
            const queued = this._relayWait[m.from] || [];
            this._relayWait[m.from] = [];
            for (const chunk of queued) this.engine.pushRelayPcm(m.from, chunk);
            this._relayBoot[m.from] = null;
          });
        }
        await this._relayBoot[m.from];
      } else this.engine.pushRelayPcm(m.from, f32);
      if (this.status !== 'webrtc') this.setStatus('relay');
    } else if (this.role === 'guest') {
      await this.ensureGuestRelay(m.from);
      const row = this.guestSinks[m.from];
      if (row && row.node) {
        if (row.node.port) row.node.port.postMessage({ pcm: f32 });
        else if (row.node._push) row.node._push(f32);
      }
    }
  }
  async ensureGuestRelay(from) {
    this.guestSinks = this.guestSinks || {};
    if (this.guestSinks[from] && this.guestSinks[from].relay) return;
    const ctx = await this.ensureCtx();
    if (ctx.audioWorklet) { try { await ctx.audioWorklet.addModule('/club/worklets/pcm-play-processor.js'); } catch (e) {} }
    let node;
    try { node = new AudioWorkletNode(ctx, 'karaokee-pcm-play'); }
    catch (e) {
      node = ctx.createScriptProcessor(1024, 1, 1);
      const queue = [];
      let primed = false, cur = 0, next = 0, frac = 0, qi = 0;
      const queuedSamples = () => {
        let n = 0;
        for (let i = 0; i < queue.length; i++) n += queue[i].length - (i === 0 ? qi : 0);
        return n;
      };
      const dropStale = () => { while (queuedSamples() > 2240 && queue.length > 1) { queue.shift(); qi = 0; } };
      const pull = () => {
        while (queue.length) {
          const frame = queue[0];
          if (qi < frame.length) return frame[qi++];
          queue.shift(); qi = 0;
        }
        return 0;
      };
      node.onaudioprocess = ev => {
        const out = ev.outputBuffer.getChannelData(0);
        dropStale();
        if (!primed) {
          if (queuedSamples() < 1120) { out.fill(0); return; }
          primed = true; cur = pull(); next = pull();
        }
        const step = 16000 / ctx.sampleRate;
        for (let i = 0; i < out.length; i++) {
          out[i] = cur + (next - cur) * frac;
          frac += step;
          while (frac >= 1) { frac -= 1; cur = next; next = pull(); }
        }
        if (!queue.length && next === 0 && cur === 0) primed = false;
      };
      node._push = pcm => { queue.push(pcm); dropStale(); };
    }
    const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
    const gain = ctx.createGain(); gain.gain.value = this.listenRemote ? 1 : 0;
    node.connect(analyser); node.connect(gain).connect(ctx.destination);
    this.guestSinks[from] = { node, analyser, gain, relay: true };
  }
  remoteLevel(from) {
    const rms = analyser => {
      if (!analyser) return 0;
      const a = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(a);
      let s = 0; for (let i = 0; i < a.length; i++) { const v = (a[i] - 128) / 128; s += v * v; }
      return Math.min(1, Math.sqrt(s / a.length) * 3);
    };
    if (this.role === 'host' && this.engine) return this.engine.singerLevel();
    let peak = 0;
    for (const [id, row] of Object.entries(this.guestSinks || {})) {
      if (from && id !== from) continue;
      peak = Math.max(peak, rms(row.analyser));
    }
    return peak;
  }
  closePc(id) {
    const pc = this.pcs[id];
    if (pc) { try { pc.close(); } catch (e) {} }
    delete this.pcs[id];
    if (this.role === 'host' && this.engine) this.engine.detachRemoteSinger(id);
    if (this.role === 'guest') this.dropGuestRemote(id);
  }
  measureSockRtt() {
    if (!this.sock || !this.sock.connected) return;
    const t0 = Date.now();
    this.sock.emit('karaoke:ping', { t: t0 }, () => {
      this.sockRttMs = Math.max(0, Date.now() - t0);
      if (this.role === 'guest') this.sock.emit('guest:latency', { rttMs: this.sockRttMs });
    });
  }
  async measureSingerLatency(singerId) {
    const st = this.getState() || {};
    const singer = (st.guests || []).find(g => g.id === singerId) || null;
    const transport = (singer && singer.transport) || this.status || 'idle';
    const hostRtt = this.sockRttMs || 0;
    const singerRtt = singer && singer.rttMs ? singer.rttMs : 0;
    let socketOneWay = singerRtt ? Math.round((hostRtt + singerRtt) / 2) : Math.round(hostRtt / 2);
    let rttMs = singerRtt ? hostRtt + singerRtt : hostRtt;
    let jitterMs = 0;
    const pc = (singerId && this.pcs[singerId]) || this.pcs.host || null;
    if (pc && pc.getStats && (transport === 'webrtc' || this.status === 'webrtc')) {
      try {
        const stats = await pc.getStats();
        stats.forEach(r => {
          if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && r.currentRoundTripTime != null) {
            rttMs = Math.round(r.currentRoundTripTime * 1000) || rttMs;
          }
          if ((r.type === 'inbound-rtp' || r.type === 'remote-inbound-rtp') && (r.kind === 'audio' || r.mediaType === 'audio')) {
            if (r.jitterBufferDelay != null && r.jitterBufferEmittedCount) {
              jitterMs = Math.round((r.jitterBufferDelay / r.jitterBufferEmittedCount) * 1000);
            } else if (r.jitterBufferDelay != null && r.packetsReceived) {
              jitterMs = Math.round((r.jitterBufferDelay / Math.max(1, r.packetsReceived)) * 1000);
            }
          }
        });
      } catch (e) {}
    }
    let path = 'idle';
    let ms = 0;
    if (transport === 'webrtc' || this.status === 'webrtc') {
      path = 'WebRTC';
      ms = Math.max(0, Math.round((rttMs || socketOneWay * 2) / 2 + jitterMs));
    } else if (transport === 'relay' || this.status === 'relay' || this.forceRelay) {
      path = 'Relay';
      ms = Math.max(0, Math.round(socketOneWay + RELAY_CAPTURE_MS + RELAY_TARGET_MS));
    } else if (socketOneWay) {
      path = transport === 'connecting' ? 'Connecting' : 'Socket';
      ms = Math.max(0, socketOneWay);
    }
    this.latency = { ms, path, rttMs, jitterMs };
    return this.latency;
  }
  syncFromState(st) {
    if (!st) return;
    if (this.role === 'guest') this.syncPublish();
    const live = new Set((st.guests || []).filter(g => g.singalong && g.connected).map(g => g.id));
    for (const id of Object.keys(this.pcs)) {
      if (id !== 'host' && !live.has(id) && this.role === 'host') this.closePc(id);
    }
    for (const id of Object.keys(this.relayOn)) {
      if (!live.has(id) && this.engine) this.engine.stopRelayPlayer(id);
    }
  }
}

window.KaraokeeLive = KaraokeeLive;
window.KaraokeeLiveICE = ICE;
window.KaraokeeMicConstraints = MIC;
window.KaraokeeCreateInteractiveContext = createInteractiveContext;
window.KaraokeeTuneLowLatencyReceivers = tuneLowLatencyReceivers;
})();
