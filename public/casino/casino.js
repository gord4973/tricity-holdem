'use strict';
// TRICITY CASINO lobby: shared by the entrance (/casino), player floor (/casino/play) and host floor (/host/casino).
// Play money only. Ambient hum starts only after a tap; mute is remembered. No cheering sounds.
(() => {
const V = (document.querySelector('meta[name=casino-v]') || {}).content || '1';
const PAGE = document.body.dataset.page; // entrance | play | host
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg, kind) { let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); } t.textContent = msg; t.className = 'toast show' + (kind ? ' ' + kind : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 2600); }

// ---------- games on the floor ----------
const GAMES = [
  { id: 'craps', name: 'Craps', tag: 'Roll real 3D dice. Pass line, odds, place bets and hardways, with tips for beginners.', players: '1–20 players · bots', host: '/host/craps', join: '/craps' },
  { id: 'roulette', name: 'Roulette', tag: 'Watch the ball drop on the big screen. Straight-ups to red or black, racetrack, hot and cold numbers.', players: '1–20 players · bots', host: '/host/roulette', join: '/roulette' },
  { id: 'holdem', name: "Texas Hold'em", tag: 'Tournament poker with rising blinds. The table on the big screen, your cards on your phone.', players: '2–20 players · bots', host: '/host/holdem', join: '/play' },
  { id: 'blackjack', name: 'Free Bet Blackjack', tag: 'Free doubles and free splits. Blackjack pays 3 to 2, dealer 22 pushes.', players: '1–7 seats · bots', host: '/host/blackjack', join: '/blackjack' },
  { id: 'madness', name: 'Mitsubishi Madness', tag: 'Five-reel video slot with bonus wheels, boosts and jackpots.', players: '1 player · slot', play: '/madness' },
  { id: 'gorilla', name: 'GORILLA', tag: 'Jungle video slot with free spins and a jackpot wheel.', players: '1 player · slot', play: '/gorilla' },
  { id: 'teamquiz', name: 'Team Quiz', tag: 'Live quiz night on the big screen. Everyone answers on their phone, fastest right answers win, leaderboard after every question.', players: 'Up to 150 players · phones', host: '/host/quiz', join: '/quiz/join', badge: 'TEAM GAME', hostLabel: 'Host a quiz', unit: ['quiz live', 'quizzes live'] },
  { id: 'teamtraining', name: 'Team Training', tag: 'All of our Mitsubishi trim sales guides in one place: 2026 and 2027 Outlander, RVR, Eclipse Cross, Outlander PHEV and Eclipse Sportback.', players: 'Sales team · guides', training: { play: '/casino/training', host: '/host/training' }, badge: 'TRAINING' },
  { id: 'showdown', name: 'Sales Floor Showdown', tag: 'Team sales game show. Lightning and Walk-In rounds, Objection Arena and team scores.', players: 'Sales team · teams', show: 'https://sales-floor-showdown.onrender.com', tv: 'https://sales-floor-showdown.onrender.com/tv' },
];
function renderFloor() {
  const g = $('grid'); if (!g) return;
  g.innerHTML = GAMES.map((x, i) => {
    const slot = !!x.play; let acts;
    if (slot) acts = '<a class="btn red" href="' + x.play + '">🎰 Play now</a>';
    else if (x.training) acts = '<a class="btn gold" href="' + (PAGE === 'host' ? x.training.host : x.training.play) + '">📚 Open guides</a>';
    else if (x.show) acts = '<a class="btn gold" href="' + x.show + '" data-ext="' + x.id + '">🏆 ' + (PAGE === 'host' ? 'Open the game' : 'Play Showdown') + '</a>' + (PAGE === 'host' ? '<a class="btn ghost" href="' + x.tv + '" data-ext="tv">📺 TV board</a>' : '');
    else if (PAGE === 'host') acts = '<a class="btn gold" href="' + x.host + '">👑 ' + (x.hostLabel || 'Open a table') + '</a>';
    else acts = '<button class="btn gold" data-join="' + x.id + '">🔢 Join with PIN</button>';
    return '<article class="station' + (slot ? ' slot' : '') + (x.show ? ' show' : '') + '" data-game="' + x.id + '" style="animation-delay:' + (i * 0.08) + 's"><div class=in>' +
      '<div class=art><img src="/casino/art/' + x.id + '.jpg?v=' + V + '" alt="' + esc(x.name) + '" loading=lazy decoding=async><span class=badge>' + (x.badge || (x.show ? 'TRAINING GAME' : slot ? 'SLOT' : 'TABLE')) + '</span><span class="badge live hidden"></span></div>' +
      '<div class=meta><h3>' + esc(x.name) + '</h3><p>' + esc(x.tag) + '</p><div class=pl>👥 ' + esc(x.players) + '</div></div><div class=acts>' + acts + '</div></div></article>';
  }).join('');
  g.addEventListener('click', e => { const b = e.target.closest('[data-join]'); if (!b) return; const inp = $('pin'); want = b.dataset.join; inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); const gm = GAMES.find(x => x.id === want); $('pinOut').innerHTML = 'Enter the 4-digit PIN from the ' + esc(gm.name) + ' host screen. <a href="' + gm.join + '">Open the ' + esc(gm.name) + ' join screen</a>'; });
}

// ---------- player-floor extras: Mitsubishi vehicle selection tools + sales quizzes and challenges ----------
// Add a tile later by adding one line to the right list below. Player floor only (not the host floor).
const VEHICLE_TOOLS = [
  { id: 'finder', name: 'Find Your Perfect Mitsubishi', tag: 'Answer a few quick questions and find the best new Mitsubishi for your family, then narrow it to the right trim.', meta: 'Customer tool · about 2 minutes', href: '/finder', icon: '🔎', img: '/finder/img/outlander.png', cta: 'Start the finder ▸' },
  { id: 'trim', name: 'Mitsubishi Trim Level Selection Tool', tag: '“Choose your Model, get help with your trim.” Pick a model, answer a few questions and get a recommended trim.', meta: 'Customer tool · all 2026/2027 models', href: '/trim', icon: '🚙', img: '/finder/img/outlander-phev.png', cta: 'Choose a model ▸' },
];
const SALES_QUIZZES = [
  { id: 'mitsubishi-2027', name: 'Mitsubishi 2027 Lineup Challenge', tag: '30 questions on the 2027 Mitsubishi lineup.', href: '/quiz/mitsubishi-2027', icon: '🏁' },
  { id: 'outlander-2026-training', name: '2026 Outlander Sales Guide Quiz', tag: '30 questions from the 2026 Outlander sales guide.', href: '/quiz/outlander-2026-training', icon: '📘' },
  { id: 'outlander-phev-training', name: '2026 Outlander PHEV Sales Guide Quiz', tag: '30 questions from the 2026 Outlander PHEV sales guide.', href: '/quiz/outlander-phev-training', icon: '🔌' },
  { id: 'outlander-2027-training', name: '2027 Outlander Sales Guide Quiz', tag: '30 questions from the 2027 Outlander sales guide.', href: '/quiz/outlander-2027-training', icon: '🚙' },
  { id: 'rvr-2026-training', name: '2026 RVR Sales Guide Quiz', tag: '30 questions from the 2026 RVR sales guide.', href: '/quiz/rvr-2026-training', icon: '🚗' },
  { id: 'rvr-2027-training', name: '2027 RVR Sales Guide Quiz', tag: '30 questions from the 2027 RVR sales guide.', href: '/quiz/rvr-2027-training', icon: '🚗' },
  { id: 'eclipse-sportback-2027-training', name: '2027 Eclipse Sportback Sales Guide Quiz', tag: '30 questions from the 2027 Eclipse Sportback sales guide.', href: '/quiz/eclipse-sportback-2027-training', icon: '⚡' },
  { id: 'eclipse-cross-2026-training', name: '2026 Eclipse Cross Sales Guide Quiz', tag: '30 questions from the 2026 Eclipse Cross sales guide.', href: '/quiz/eclipse-cross-2026-training', icon: '🚙' },
  { id: 'zelda-ultimate-fan', name: 'Legend of Zelda Ultimate Fan Quiz', tag: '30 questions for true Zelda fans.', href: '/quiz/zelda-ultimate-fan', icon: '🗡️' },
];
function renderExtraSections() {
  const box = $('extraSections'); if (!box || PAGE !== 'play') return;
  const tool = t => '<a class="xtile tool" data-tile="' + t.id + '" href="' + esc(t.href) + '"><div class=ximg>' + (t.img ? '<img src="' + t.img + '?v=' + V + '" alt="" loading=lazy>' : '') + '<span class=xicon>' + t.icon + '</span></div>' +
    '<div class=xbody><h3>' + esc(t.name) + '</h3><p>' + esc(t.tag) + '</p><div class=pl>' + esc(t.meta) + '</div><span class="btn red">' + esc(t.cta) + '</span></div></a>';
  const quiz = t => '<a class="xtile quiz" data-tile="' + t.id + '" href="' + esc(t.href) + '"><span class=xicon>' + t.icon + '</span><div class=xbody><h3>' + esc(t.name) + '</h3><p>' + esc(t.tag) + '</p><div class=pl>Solo practice · no host needed</div></div><span class=go>▸</span></a>';
  box.innerHTML = '<section class="xsec tools" id=vehicleTools aria-labelledby=vtTitle><div class=xhead><h2 id=vtTitle>🚘 Mitsubishi Vehicle Selection Tools</h2><p>Help customers find the right Mitsubishi and the right trim.</p></div><div class=xgrid two>' + VEHICLE_TOOLS.map(tool).join('') + '</div></section>' +
    '<section class="xsec quizzes" id=quizzes aria-labelledby=sqTitle><div class=xhead><h2 id=sqTitle>🧠 Sales Quizzes and Challenges</h2><p>Practise on your own. No host or PIN needed.</p></div><div class=xgrid>' + SALES_QUIZZES.map(quiz).join('') + '</div></section>';
  if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el && box.contains(el)) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300); }
}
renderExtraSections();
let want = null;
async function live() {
  try { const r = await fetch('/api/casino/live', { cache: 'no-store' }); const j = await r.json();
    document.querySelectorAll('.station').forEach(el => { const n = j[el.dataset.game], b = el.querySelector('.badge.live'); if (!b) return; if (n > 0) { const u = (GAMES.find(x => x.id === el.dataset.game) || {}).unit || ['table live', 'tables live']; b.textContent = n + ' ' + (n === 1 ? u[0] : u[1]); b.classList.remove('hidden'); } else b.classList.add('hidden'); });
  } catch (e) {}
}

// ---------- PIN join (player floor) ----------
async function lookup(pin) {
  const out = $('pinOut'); pin = String(pin || '').replace(/\D/g, '').slice(0, 4);
  if (pin.length !== 4) { out.innerHTML = '<span class=bad>Table PINs are 4 digits. Find it on the host screen.</span>'; return; }
  out.textContent = 'Finding your table…';
  try {
    const r = await fetch('/api/casino/pin/' + pin, { cache: 'no-store' }), j = await r.json();
    if (!r.ok || !j.ok) { out.innerHTML = '<span class=bad>' + esc(j.error || 'Could not check that PIN') + '</span>'; return; }
    let games = j.games || []; if (want && games.length > 1 && games.some(x => x.game === want)) games = games.filter(x => x.game === want);
    if (!games.length) { out.innerHTML = '<span class=bad>No open table with PIN ' + pin + '. Check the host screen, or pick a game below.</span>'; return; }
    if (games.length === 1) { out.textContent = 'Taking you to ' + games[0].name + '…'; sfx('door'); setTimeout(() => location.href = games[0].url, 250); return; }
    out.innerHTML = 'That PIN is open at more than one table. Which game?<div class=choices>' + games.map(x => '<a class="btn gold" href="' + esc(x.url) + '">' + esc(x.name) + '</a>').join('') + '</div>';
  } catch (e) { out.innerHTML = '<span class=bad>No connection. Try again.</span>'; }
}
function initPin() {
  const inp = $('pin'); if (!inp) return;
  const go = () => lookup(inp.value);
  $('pinGo').onclick = go; inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); if (inp.value.length === 4) go(); });
  const m = location.pathname.match(/\/casino\/j\/(\d{4})/); if (m) { inp.value = m[1]; go(); }
}

// ---------- ambient sound: soft room hum + faint chimes. Starts after a tap. ----------
const MKEY = 'casino-muted';
let ctx = null, master = null, chimeT = 0;
const muted = () => { try { return localStorage.getItem(MKEY) === '1'; } catch (e) { return false; } };
function syncMute() { document.querySelectorAll('.muteBtn').forEach(b => { b.textContent = muted() ? '🔇' : '🔊'; b.setAttribute('aria-label', muted() ? 'Sound off' : 'Sound on'); }); }
function startAudio() {
  if (muted()) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      const len = ctx.sampleRate * 6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; } }
      const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; const ng = ctx.createGain(); ng.gain.value = 0.55; n.connect(lp).connect(ng).connect(master); n.start();
      for (const [f, g] of [[55, 0.05], [82.4, 0.03], [110.3, 0.015]]) { const o = ctx.createOscillator(); o.frequency.value = f; const og = ctx.createGain(); og.gain.value = g; const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.05; const lg = ctx.createGain(); lg.gain.value = g * 0.5; lfo.connect(lg).connect(og.gain); o.connect(og).connect(master); o.start(); lfo.start(); }
    }
    if (ctx.state === 'suspended') ctx.resume();
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.22, ctx.currentTime, 1.2);
    scheduleChime();
  } catch (e) {}
}
function stopAudio() { if (ctx && master) master.gain.setTargetAtTime(0, ctx.currentTime, 0.15); clearTimeout(chimeT); }
function scheduleChime() { clearTimeout(chimeT); chimeT = setTimeout(() => { if (!muted() && ctx && document.visibilityState === 'visible') chime(); scheduleChime(); }, 3500 + Math.random() * 6000); }
function chime() { const t = ctx.currentTime, base = [1046.5, 1174.7, 1318.5, 1568, 1760][Math.floor(Math.random() * 5)];
  for (let k = 0; k < 3; k++) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = base * [1, 1.5, 2][k]; const s = t + k * 0.09; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.022 / (k + 1), s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 1.4); o.connect(g).connect(master); o.start(s); o.stop(s + 1.5); } }
function sfx(kind) { if (!ctx || muted()) return; try { const t = ctx.currentTime;
  if (kind === 'door') { const len = ctx.sampleRate * 0.9, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const s = ctx.createBufferSource(); s.buffer = b; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2400, t + 0.7); f.Q.value = 0.8; const g = ctx.createGain(); g.gain.value = 0.5; s.connect(f).connect(g).connect(master); s.start(); chime(); }
} catch (e) {} }
function toggleMute() { try { localStorage.setItem(MKEY, muted() ? '0' : '1'); } catch (e) {} syncMute(); if (muted()) stopAudio(); else startAudio(); }
addEventListener('pointerdown', function first() { startAudio(); }, { once: true });
document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.visibilityState === 'hidden') ctx.suspend && ctx.suspend(); else if (!muted()) ctx.resume && ctx.resume(); });

// ---------- gold sparkle particles ----------
function sparkles() {
  const c = $('sparkle'); if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = c.getContext('2d'); let W, H, dpr, P = [];
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr; c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px'; };
  size(); addEventListener('resize', size);
  const N = Math.round(Math.min(70, innerWidth * innerHeight / 14000));
  const spawn = (y) => ({ x: Math.random() * W, y: y != null ? y : Math.random() * H, r: (0.6 + Math.random() * 1.8) * dpr, vy: -(0.08 + Math.random() * 0.35) * dpr, vx: (Math.random() - 0.5) * 0.15 * dpr, ph: Math.random() * 6.28, sp: 0.02 + Math.random() * 0.05, hue: Math.random() < 0.8 ? 45 : 350 });
  for (let i = 0; i < N; i++) P.push(spawn());
  (function frame() {
    g.clearRect(0, 0, W, H);
    for (const p of P) { p.x += p.vx; p.y += p.vy; p.ph += p.sp; if (p.y < -10) Object.assign(p, spawn(H + 10)); const a = 0.25 + 0.75 * Math.max(0, Math.sin(p.ph));
      g.globalAlpha = a; g.fillStyle = p.hue === 45 ? '#ffe7a0' : '#ff9fb0'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
      if (a > 0.92 && p.r > 1.6 * dpr) { g.globalAlpha = (a - 0.92) * 8; g.strokeStyle = '#fff6d6'; g.lineWidth = 0.8 * dpr; g.beginPath(); g.moveTo(p.x - p.r * 4, p.y); g.lineTo(p.x + p.r * 4, p.y); g.moveTo(p.x, p.y - p.r * 4); g.lineTo(p.x, p.y + p.r * 4); g.stroke(); } }
    g.globalAlpha = 1; requestAnimationFrame(frame);
  })();
}

// ---------- entrance: cover-fit stage + door transition ----------
function entrance() {
  const st = $('stage'); if (!st) return;
  const fit = () => { const tall = matchMedia('(max-aspect-ratio: 9/10)').matches, ar = tall ? 9 / 16 : 16 / 9, w = Math.max(innerWidth, innerHeight * ar); st.style.width = w + 'px'; st.style.height = (w / ar) + 'px'; };
  fit(); addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 200));
  document.querySelectorAll('.door').forEach(d => d.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey) return; e.preventDefault(); const href = d.getAttribute('href');
    const r = d.getBoundingClientRect(), sr = st.getBoundingClientRect();
    st.style.setProperty('--ox', ((r.left + r.width / 2 - sr.left) / sr.width * 100) + '%'); st.style.setProperty('--oy', ((r.top + r.height / 2 - sr.top) / sr.height * 100) + '%');
    document.body.style.setProperty('--fx', (r.left + r.width / 2) + 'px'); document.body.style.setProperty('--fy', (r.top + r.height / 2) + 'px');
    startAudio(); sfx('door'); document.body.classList.add('entering'); setTimeout(() => location.href = href, 780);
  }));
  addEventListener('pageshow', e => { if (e.persisted) document.body.classList.remove('entering'); });
}

// ---------- Add to Home Screen (Casino Player / Casino Host). Hidden in standalone. ----------
const isHost = PAGE === 'host';
const APP = isHost
  ? { title: 'Casino Host', icon: '/icon-casino-host-512.png?v=' + V, file: 'casino-host-icon.png', href: location.origin + '/host/casino', key: 'casino-a2hs-dismissed-host', blurb: 'Opens straight onto the host game floor.' }
  : { title: 'Casino Player', icon: '/icon-casino-player-512.png?v=' + V, file: 'casino-player-icon.png', href: location.origin + '/casino/play', key: 'casino-a2hs-dismissed-player', blurb: 'Opens straight onto the player game floor.' };
let deferred = null, autoTimer = 0;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; const b = $('a2hsGo'); if (b) b.hidden = false; });
addEventListener('appinstalled', () => { deferred = null; remember(); close(false); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const iOS = () => /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const chromeIOS = () => iOS() && /CriOS/.test(navigator.userAgent);
function dismissed() { try { return !!localStorage.getItem(APP.key); } catch (e) { return false; } }
function remember() { try { localStorage.setItem(APP.key, String(Date.now())); } catch (e) {} }
function steps() {
  if (iOS()) return chromeIOS()
    ? '<ol><li>Tap the <b>Share</b> button ⬆︎ in the address bar (or <b>⋯</b> then <b>Share</b>).</li><li>Tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>'
    : '<ol><li>Tap the <b>Share</b> button ⬆︎.</li><li>Scroll and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>';
  return '<ol><li>Tap the <b>⋮</b> menu in Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Add</b> or <b>Install</b>.</li></ol>';
}
function close(persist) { const m = $('a2hsModal'); if (m) m.remove(); if (persist !== false) remember(); }
async function install() { if (!deferred) return; const ev = deferred; deferred = null; ev.prompt(); try { await ev.userChoice; } catch (e) {} remember(); close(false); }
function copyLink() { const note = $('a2hsNote'), done = () => { if (note) note.textContent = 'Link copied'; toast('Link copied', 'ok'); };
  const fb = () => { try { const t = document.createElement('textarea'); t.value = APP.href; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch (e) { if (note) note.textContent = APP.href; } };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(APP.href).then(done).catch(fb); else fb(); }
async function downloadIcon() { try { const r = await fetch(APP.icon); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = APP.file; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { open(APP.icon, '_blank'); } }
function openModal(opts) {
  if (standalone()) return; const auto = !!(opts && opts.auto); if (auto && dismissed()) return;
  close(false);
  const m = document.createElement('div'); m.id = 'a2hsModal'; m.className = 'modal'; m.onclick = e => { if (e.target === m) close(); };
  const other = PAGE === 'entrance' ? '<p style="margin:10px 0 0;font-size:14px;opacity:.85">Hosting games? Open the <a href="/host/casino">host floor</a> to get the <b>Casino Host</b> app.</p>' : '';
  m.innerHTML = '<div class="card a2hsCard" style="text-align:center"><div style="font-size:22px;font-weight:700">📲 Get the ' + esc(APP.title) + ' app</div>' +
    '<p style="opacity:.8;margin:8px 0 12px;font:15px/1.4 system-ui,sans-serif">' + esc(APP.blurb) + ' Play money only.</p>' +
    '<img class=a2hsPreview src="' + esc(APP.icon) + '" alt="' + esc(APP.title) + ' icon" width=128 height=128>' +
    '<button id=a2hsGo class=gold style="width:100%;margin-top:14px;font-size:18px" ' + (deferred ? '' : 'hidden') + '>📲 Add to Home Screen</button>' +
    '<div class=a2hsSteps>' + steps() + (iOS() ? '<p style="opacity:.8;font-size:14px;margin:6px 0 0">Or tap and hold the icon above and choose <b>Save Image</b>.</p>' : '') + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class=dark style="flex:1" id=a2hsDl>⬇️ Download icon</button><button id=a2hsCopy class=dark style="flex:1">📋 Copy link</button></div>' +
    '<div id=a2hsNote style="min-height:1.2em;margin-top:8px;color:#7dffa6;font-size:14px"></div>' + other +
    '<button class=dark id=a2hsClose style="width:100%;margin-top:10px">Close</button></div>';
  document.body.appendChild(m);
  $('a2hsGo').onclick = install; $('a2hsDl').onclick = downloadIcon; $('a2hsCopy').onclick = copyLink; $('a2hsClose').onclick = () => close();
}
function maybeAuto() { if (standalone() || dismissed()) return; clearTimeout(autoTimer); autoTimer = setTimeout(() => { if (standalone() || dismissed() || $('a2hsModal') || document.body.classList.contains('entering')) return; openModal({ auto: true }); }, PAGE === 'entrance' ? 1600 : 900); }
function syncInstall() { document.querySelectorAll('.a2hsBtn').forEach(el => el.classList.toggle('hidden', standalone())); }

window.Casino = { GAMES, lookup, toggleMute, startAudio, open: openModal, close, install, copyLink, downloadIcon, standalone, dismissed, remember, maybeAuto, KEY: APP.key, APP, PAGE };
function boot() {
  syncMute(); syncInstall(); renderFloor(); initPin(); sparkles(); entrance();
  document.querySelectorAll('.muteBtn').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); toggleMute(); }));
  document.querySelectorAll('.a2hsBtn').forEach(b => b.addEventListener('click', () => openModal()));
  if (PAGE !== 'entrance') { live(); setInterval(live, 15000); }
  maybeAuto();
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
