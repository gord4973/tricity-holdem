'use strict';
(() => {
const V = (document.querySelector('meta[name=club-v]') || {}).content || '1';
const PAGE = document.body.dataset.page;
const $ = id => document.getElementById(id);
const MKEY = 'club-muted';
let ctx = null, master = null;
const muted = () => { try { return localStorage.getItem(MKEY) === '1'; } catch (e) { return false; } };
function syncMute() { document.querySelectorAll('.muteBtn').forEach(b => { b.textContent = muted() ? '🔇' : '🔊'; }); }
function startAudio() {
  if (muted()) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      const len = ctx.sampleRate * 4, buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 2.4; } }
      const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 480;
      const ng = ctx.createGain(); ng.gain.value = 0.4; n.connect(lp).connect(ng).connect(master); n.start();
      for (const [f, g] of [[55, 0.04], [82.4, 0.025], [110, 0.012]]) { const o = ctx.createOscillator(); o.frequency.value = f; const og = ctx.createGain(); og.gain.value = g; o.connect(og).connect(master); o.start(); }
    }
    if (ctx.state === 'suspended') ctx.resume();
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.2, ctx.currentTime, 1.1);
  } catch (e) {}
}
function stopAudio() { if (ctx && master) master.gain.setTargetAtTime(0, ctx.currentTime, 0.12); }
function toggleMute() { try { localStorage.setItem(MKEY, muted() ? '0' : '1'); } catch (e) {} syncMute(); if (muted()) stopAudio(); else startAudio(); }
addEventListener('pointerdown', function first() { startAudio(); }, { once: true });

function sparkles() {
  const c = $('sparkle'); if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = c.getContext('2d'); let W, H, dpr, P = [], t0 = performance.now();
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr; c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px'; };
  size(); addEventListener('resize', size);
  const N = Math.round(Math.min(80, innerWidth * innerHeight / 12000));
  const spawn = y => ({ x: Math.random() * W, y: y != null ? y : Math.random() * H, r: (0.6 + Math.random() * 1.8) * dpr, vy: -(0.08 + Math.random() * 0.32) * dpr, vx: (Math.random() - 0.5) * 0.16 * dpr, ph: Math.random() * 6.28, sp: 0.02 + Math.random() * 0.05, hue: Math.random() < 0.5 ? 46 : (Math.random() < 0.5 ? 190 : 310) });
  for (let i = 0; i < N; i++) P.push(spawn());
  (function frame(now) {
    g.clearRect(0, 0, W, H);
    // sweeping spotlights
    const t = (now - t0) / 1000;
    const beam = (x, hue) => {
      const grd = g.createLinearGradient(x, 0, x + Math.sin(t * 0.4) * W * 0.08, H);
      grd.addColorStop(0, `hsla(${hue},90%,70%,0.16)`); grd.addColorStop(1, 'transparent');
      g.fillStyle = grd; g.beginPath(); g.moveTo(x - 20 * dpr, 0); g.lineTo(x + 20 * dpr, 0); g.lineTo(x + 90 * dpr, H); g.lineTo(x - 90 * dpr, H); g.fill();
    };
    if (PAGE === 'entrance') { beam(W * 0.18, 48); beam(W * 0.82, 190); }
    for (const p of P) {
      p.x += p.vx; p.y += p.vy; p.ph += p.sp; if (p.y < -10) Object.assign(p, spawn(H + 10));
      const a = 0.25 + 0.75 * Math.max(0, Math.sin(p.ph));
      g.globalAlpha = a; g.fillStyle = p.hue === 46 ? '#ffe7a0' : p.hue === 190 ? '#9af6ff' : '#ff9ad8';
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1; requestAnimationFrame(frame);
  })(t0);
}

function entrance() {
  const st = $('stage'); if (!st) return;
  const fit = () => { const tall = matchMedia('(max-aspect-ratio: 9/10)').matches, ar = tall ? 9 / 16 : 16 / 9, w = Math.max(innerWidth, innerHeight * ar); st.style.width = w + 'px'; st.style.height = (w / ar) + 'px'; };
  fit(); addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 200));
  document.querySelectorAll('.door').forEach(d => d.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey) return; e.preventDefault(); const href = d.getAttribute('href');
    const r = d.getBoundingClientRect(), sr = st.getBoundingClientRect();
    st.style.setProperty('--ox', ((r.left + r.width / 2 - sr.left) / sr.width * 100) + '%');
    st.style.setProperty('--oy', ((r.top + r.height / 2 - sr.top) / sr.height * 100) + '%');
    document.body.style.setProperty('--fx', (r.left + r.width / 2) + 'px'); document.body.style.setProperty('--fy', (r.top + r.height / 2) + 'px');
    startAudio(); document.body.classList.add('entering'); setTimeout(() => location.href = href, 780);
  }));
  addEventListener('pageshow', e => { if (e.persisted) document.body.classList.remove('entering'); });
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function openInstall() {
  if (standalone()) return;
  const m = document.createElement('div'); m.className = 'modal'; m.onclick = e => { if (e.target === m) m.remove(); };
  const host = PAGE === 'host';
  m.innerHTML = '<div class=card style="max-width:420px;text-align:center"><div style="font-size:22px;font-weight:700">📲 Get the ' + (host ? 'Club Host' : 'TriCity Club') + ' app</div><p style="font:15px/1.4 system-ui;opacity:.85">On iPhone or iPad, tap Share, then Add to Home Screen. On Android Chrome, use the menu and Install app.</p><button class=gold style="width:100%" id=a2hsClose>Close</button></div>';
  document.body.appendChild(m); m.querySelector('#a2hsClose').onclick = () => m.remove();
}

function boot() {
  syncMute(); sparkles(); entrance();
  document.querySelectorAll('.muteBtn').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); toggleMute(); }));
  document.querySelectorAll('.a2hsBtn').forEach(b => b.addEventListener('click', openInstall));
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
window.ClubEntrance = { startAudio, toggleMute };
})();
