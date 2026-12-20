'use strict';
// Host-only dual-deck Web Audio DJ mixer. Swap-in point: window.DeckCraftPro boot, or /club/deckcraft/.
(() => {
if (window.DeckCraftPro && typeof window.DeckCraftPro.mount === 'function') { window.DeckCraftPro.mount(document.body); return; }

const $ = id => document.getElementById(id);
let ctx, master, xf;
const decks = {};

function Deck(id) {
  this.id = id; this.buffer = null; this.src = null; this.started = 0; this.offset = 0; this.playing = false;
  this.cue = 0; this.loop = null; this.hots = [0, 0, 0, 0]; this.pitch = 0;
  this.gain = null;
}
Deck.prototype.ensure = function () {
  if (this.gain) return;
  const c = ctx;
  this.low = c.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 200;
  this.mid = c.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 1000; this.mid.Q.value = 0.9;
  this.high = c.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 4000;
  this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 18000;
  this.gain = c.createGain(); this.gain.gain.value = 1;
  this.low.connect(this.mid).connect(this.high).connect(this.filter).connect(this.gain).connect(xf);
};
Deck.prototype.pos = function () { return this.playing ? this.offset + (ctx.currentTime - this.started) * (1 + this.pitch / 100) : this.offset; };
Deck.prototype.stop = function () { if (this.src) { try { this.src.stop(); } catch (e) {} this.src = null; } this.playing = false; };
Deck.prototype.play = function (from) {
  if (!this.buffer) return;
  this.ensure(); this.stop();
  if (from != null) this.offset = from;
  const src = ctx.createBufferSource(); src.buffer = this.buffer; src.playbackRate.value = 1 + this.pitch / 100;
  src.connect(this.low);
  if (this.loop) { src.loop = true; src.loopStart = this.loop[0]; src.loopEnd = this.loop[1]; }
  src.start(0, Math.min(this.offset, this.buffer.duration - 0.02));
  this.src = src; this.started = ctx.currentTime; this.playing = true;
};
Deck.prototype.pause = function () { this.offset = this.pos(); this.stop(); };
Deck.prototype.draw = function (canvas) {
  const g = canvas.getContext('2d'), w = canvas.width = canvas.clientWidth * 2, h = canvas.height = 184;
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  if (!this.buffer) return;
  const data = this.buffer.getChannelData(0), step = Math.max(1, Math.floor(data.length / w));
  g.strokeStyle = this.id === 'A' ? '#ffcf4a' : '#3de0ff'; g.beginPath();
  for (let x = 0; x < w; x++) {
    let min = 1, max = -1; const s = x * step;
    for (let i = 0; i < step; i++) { const v = data[s + i] || 0; if (v < min) min = v; if (v > max) max = v; }
    g.moveTo(x, (1 + min) * h / 2); g.lineTo(x, (1 + max) * h / 2);
  }
  g.stroke();
  const x = (this.pos() / this.buffer.duration) * w;
  g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
};

async function bootAudio() {
  if (ctx) { if (ctx.state === 'suspended') await ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.85; master.connect(ctx.destination);
  xf = ctx.createGain(); // replaced below with proper crossfade via deck gains
  // rebuild: each deck connects to its own xfade gain into master
  const xfade = ctx.createGain(); // dummy replaced
  decks.A = new Deck('A'); decks.B = new Deck('B');
  decks.A.ensure(); decks.B.ensure();
  // reconnect gains to crossfader nodes
  decks.A.gain.disconnect(); decks.B.gain.disconnect();
  decks.A.xf = ctx.createGain(); decks.B.xf = ctx.createGain();
  decks.A.gain.connect(decks.A.xf).connect(master);
  decks.B.gain.connect(decks.B.xf).connect(master);
  setXf(50);
}
function setXf(v) {
  const x = v / 100; // 0 = A, 1 = B
  if (!decks.A || !decks.A.xf) return;
  decks.A.xf.gain.value = Math.cos(x * Math.PI / 2);
  decks.B.xf.gain.value = Math.sin(x * Math.PI / 2);
}

async function loadFile(deck, file) {
  await bootAudio();
  const buf = await file.arrayBuffer();
  deck.buffer = await ctx.decodeAudioData(buf.slice(0));
  deck.offset = 0; deck.cue = 0; deck.draw($(deck.id === 'A' ? 'waveA' : 'waveB'));
}
async function loadUrl(deck, url) {
  await bootAudio();
  const r = await fetch(url); deck.buffer = await ctx.decodeAudioData(await r.arrayBuffer());
  deck.offset = 0; deck.draw($(deck.id === 'A' ? 'waveA' : 'waveB'));
}

let auto = false, autoTimer = 0;
async function autoTick() {
  if (!auto) return;
  const a = decks.A, b = decks.B;
  if (!a.buffer) await loadUrl(a, '/club/demo/filler/filler.wav');
  if (!a.playing) a.play(0);
  if (a.buffer && a.pos() > a.buffer.duration - 1.2) {
    if (!b.buffer) await loadUrl(b, '/club/demo/neon-nights/instrumental.wav');
    if (!b.playing) b.play(0);
    setXf(100); $('xf').value = 100;
    // swap
    const tmp = decks.A.buffer; // keep simple: restart A with next filler after B ends
  }
  if (b.playing && b.buffer && b.pos() > b.buffer.duration - 0.15) { b.pause(); setXf(0); $('xf').value = 0; a.play(0); }
  autoTimer = setTimeout(autoTick, 200);
}

async function login() {
  const pw = $('pw').value;
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw }) });
  const j = await r.json();
  if (!j.ok) { $('err').textContent = 'Wrong host PIN'; return; }
  sessionStorage.setItem('clubPw', pw);
  $('login').classList.add('hidden'); $('app').classList.remove('hidden');
  await bootAudio();
  decks.A.draw($('waveA')); decks.B.draw($('waveB'));
}
$('loginGo').onclick = login;
if (sessionStorage.getItem('clubPw')) { $('pw').value = sessionStorage.getItem('clubPw'); login(); }
$('fileA').onchange = () => $('fileA').files[0] && loadFile(decks.A, $('fileA').files[0]);
$('fileB').onchange = () => $('fileB').files[0] && loadFile(decks.B, $('fileB').files[0]);
$('xf').oninput = () => setXf(+$('xf').value);
$('master').oninput = () => { if (master) master.gain.value = $('master').value / 100; };
$('autoBtn').onclick = () => { auto = !auto; $('autoBtn').textContent = auto ? 'Auto-DJ on' : 'Auto-DJ off'; if (auto) autoTick(); else clearTimeout(autoTimer); };
$('fillerBtn').onclick = async () => { await bootAudio(); await loadUrl(decks.A, '/club/demo/filler/filler.wav'); decks.A.play(0); };
document.body.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !b.dataset.deck) return;
  const d = decks[b.dataset.deck]; if (!d) return;
  if (b.dataset.act === 'play') { d.playing ? d.pause() : d.play(); b.textContent = d.playing ? 'Pause' : 'Play'; }
  if (b.dataset.act === 'cue') { if (d.playing) { d.pause(); d.offset = d.cue; } else d.cue = d.pos(); }
  if (b.dataset.act === 'loop') { if (d.loop) d.loop = null; else d.loop = [d.pos(), Math.min((d.buffer && d.buffer.duration) || 0, d.pos() + 4)]; if (d.playing) d.play(); }
  if (b.dataset.hot != null) { const i = +b.dataset.hot; if (e.shiftKey) d.hots[i] = d.pos(); else d.play(d.hots[i] || 0); }
});
document.body.addEventListener('input', e => {
  const t = e.target; if (!t.dataset.deck) return;
  const d = decks[t.dataset.deck]; if (!d || !d.gain) return;
  if (t.dataset.eq === 'high') d.high.gain.value = +t.value;
  if (t.dataset.eq === 'mid') d.mid.gain.value = +t.value;
  if (t.dataset.eq === 'low') d.low.gain.value = +t.value;
  if (t.dataset.eq === 'filter') d.filter.frequency.value = 200 + (+t.value / 100) * 17800;
  if (t.dataset.eq === 'pitch') { const pos = d.pos(); d.pitch = +t.value; if (d.playing) d.play(pos); }
});
setInterval(() => { if (decks.A) { decks.A.draw($('waveA')); decks.B.draw($('waveB')); } }, 80);

// Swap-in: publish a DeckCraft Pro bundle at /club/deckcraft/ and open that URL, or set window.DeckCraftPro before this script.
window.ClubDJ = { decks: () => decks, setXf };
})();
