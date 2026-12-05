// Tricity Craps - player phone: join, bet on the felt, shoot the dice, tips, stats, buy-ins.
const V = document.querySelector('meta[name=craps-v]').content;
const s = io('/craps', { transports: ['websocket', 'polling'] });
let st = null, me = null, offset = 0, seat = JSON.parse(localStorage.getItem('crapsSeat') || 'null'), chip = +(localStorage.getItem('crapsChip') || 500), removeMode = false, undoStack = [], board = null, scene = null, sceneP = null, animSeq = 0, shownSeq = null, tipHold = 0, tipHoldTxt = '', seenTips = new Set(), rollTimer = null, dismissedTip = '';
const urlPin = (location.pathname.match(/\/craps\/j\/(\d+)/) || [])[1];
let tipsOn = localStorage.getItem('crapsTips'); // null = follow the host's setting
const tipsEnabled = () => tipsOn == null ? !!(st && st.settings.tips) : tipsOn === '1';
function sec(id) { ['joinS', 'waitS', 'game', 'overS'].forEach(x => $(x).classList.toggle('hidden', x !== id)); if (window.CrapsInstall) CrapsInstall.onScreen(id); }
$('jpin').value = urlPin || (seat && seat.pin) || ''; $('jname').value = (seat && seat.name) || localStorage.getItem('crapsName') || '';
function join(retry) { const pin = $('jpin').value.trim(), name = $('jname').value.trim(); if (!pin) return $('jerr').textContent = 'Enter the game PIN'; if (!name && !(seat && seat.pin === pin)) return $('jerr').textContent = 'Enter a nickname';
  s.emit('join', { pin, name, token: seat && seat.pin === pin ? seat.token : undefined }, r => { if (r.error) { if (r.code === 'expired') { seat = null; localStorage.removeItem('crapsSeat'); if (!retry) return join(true); } return $('jerr').textContent = r.error; }
    seat = { pin: r.pin, token: r.token, name: r.name, id: r.id }; localStorage.setItem('crapsSeat', JSON.stringify(seat)); localStorage.setItem('crapsName', r.name); $('jerr').textContent = ''; CrapsAudio.unlock(); }); }
function rebind(cb) { if (!seat) return cb && cb(false); s.emit('join', { pin: seat.pin, token: seat.token }, r => { if (r.error) { if (r.code === 'noGame' || r.code === 'expired') { localStorage.removeItem('crapsSeat'); seat = null; sec('joinS'); $('jerr').textContent = 'That game has ended - join a new one'; } return cb && cb(false); } cb && cb(true); }); }
s.on('connect', () => { if (seat && (!urlPin || urlPin === seat.pin)) rebind(); });
setInterval(() => { if (seat && s.connected) s.emit('seat:check', {}, r => { if (r && r.ok && !r.bound) rebind(); }); }, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && seat) { if (!s.connected) s.connect(); else s.emit('seat:check', {}, r => { if (r && r.ok && !r.bound) rebind(); }); } });
s.on('kicked', o => { if (o && o.soft) { toast(o.msg || 'Seat opened elsewhere'); return; } localStorage.removeItem('crapsSeat'); seat = null; st = null; sec('joinS'); $('jerr').textContent = 'The host removed you from the table'; });
function act(ev, o = {}, cb, again) { s.emit(ev, o, r => { if (r && r.code === 'rebind' && !again) return rebind(okk => okk ? act(ev, o, cb, true) : toast('Lost your seat - rejoin')); if (r && r.error) { toast(r.error); CrapsAudio.play('click'); } cb && cb(r || {}); }); }
s.on('state', x => { st = x; me = x.me; offset = Date.now() - x.serverNow; render(); });
s.on('disconnect', () => { if (st) toast('Reconnecting…'); });
// ---- board ----
const fontsReady = Promise.all(['900 20px "Playfair Display"', '700 20px Oswald', '600 20px Oswald'].map(f => document.fonts.load(f).catch(() => {})));
function layoutBoard() { const W = $('boardWrap'), aw = W.clientWidth - 20, ah = W.clientHeight - 20; if (aw < 50 || ah < 50) return; const portrait = ah > aw * .9, L = CrapsLayout.get(portrait), k = Math.min(aw / L.W, ah / L.H), bw = Math.floor(L.W * k), bh = Math.floor(L.H * k);
  const key = `${portrait}:${bw}x${bh}`; if (board && board.key === key) return; const b = $('board'); b.style.width = bw + 'px'; b.style.height = bh + 'px'; board = { key, L, k, bw, bh, portrait };
  fontsReady.then(() => { if (board.key !== key) return; CrapsLayout.draw($('bcv'), portrait, Math.min(2.5, (devicePixelRatio || 1) * k)); });
  b.querySelectorAll('.tap,.mybet,.puck2d').forEach(e => e.remove());
  for (const id of L.taps) { const r = L.s[id], d = document.createElement('div'); d.className = 'tap'; d.dataset.spot = id; Object.assign(d.style, { left: r.x * k + 'px', top: r.y * k + 'px', width: r.w * k + 'px', height: r.h * k + 'px' }); d.addEventListener('click', () => spotTap(id)); b.appendChild(d); }
  const pk = document.createElement('div'); pk.className = 'puck2d off'; pk.id = 'puck2d'; pk.style.setProperty('--p', Math.max(26, 60 * k) + 'px'); b.appendChild(pk); renderBets(); }
function renderBets() { if (!board || !st || !me) return; const b = $('board'), L = board.L, k = board.k, p = st.players.find(q => q.id === me.id); b.querySelectorAll('.mybet').forEach(e => e.remove()); if (!p) return;
  for (const [spot, amt] of Object.entries(p.bets)) { const a = CrapsLayout.chipAnchor(L, spot); if (!a) continue; const odds = /^(co|do)\d/.test(spot), d = document.createElement('div'); d.className = 'mybet';
    d.style.left = (a.x + a.w * (odds ? .78 : /^[cd]\d/.test(spot) ? .3 : .5)) * k + 'px'; d.style.top = (a.y + a.h * .62) * k + 'px'; d.style.setProperty('--sz', Math.max(22, Math.min(40, 64 * k)) + 'px'); d.innerHTML = `${stackHTML(amt, 5)}<span class=amt>${money(amt)}</span>`; b.appendChild(d); }
  const pk = $('puck2d'); if (pk) { const r = st.point ? L.s['p' + st.point] : L.s.puckOff; pk.className = 'puck2d ' + (st.point ? 'on' : 'off'); pk.textContent = st.point ? 'ON' : 'OFF'; pk.style.left = (r.x + r.w / 2) * k + 'px'; pk.style.top = (st.point ? r.y + 28 : r.y + r.h / 2) * k + 'px'; }
  b.querySelectorAll('.tap').forEach(t => { const id = t.dataset.spot === 'passL' ? 'pass' : t.dataset.spot; t.classList.toggle('off', !!(st.stage === 'betting' && !removeMode && blockedFor(id))); }); }
function blockedFor(id) { const opts = optionsFor(id); return !opts.length; }
// which bets a tap on this part of the felt can mean right now
function optionsFor(id) { if (!me || !st) return []; const can = me.can || {}, p = st.players.find(q => q.id === me.id) || { bets: {} }, b = p.bets; if (id === 'passL') id = 'pass';
  if (removeMode) { const rem = me.removable || {}; const cand = id === 'pass' ? ['po', 'pass'] : id === 'dp' ? ['dpo', 'dp'] : /^p\d+$/.test(id) ? [id, 'co' + id.slice(1), 'do' + id.slice(1)] : [id]; return cand.filter(c => b[c] && rem[c]); }
  if (id === 'pass') return st.point ? (b.pass && !can.po ? ['po'] : []) : (can.pass ? [] : []).concat(can.pass ? [] : ['pass']);
  if (id === 'dp') return st.point ? (b.dp && !can.dpo ? ['dpo'] : []) : (can.dp ? [] : ['dp']);
  if (/^p\d+$/.test(id)) { const n = id.slice(1), o = []; if (!can[id]) o.push(id); if (b['c' + n] && !can['co' + n]) o.push('co' + n); if (b['d' + n] && !can['do' + n]) o.push('do' + n); return o; }
  return can[id] ? [] : [id]; }
function amountFor(spot, cur) { let a = chip; const m = /^p(\d+)$/.exec(spot); if (m && (m[1] === '6' || m[1] === '8') && a % 600 && a === 500) a = 600; if (m && ['4', '5', '9', '10'].includes(m[1]) && a === 100) a = 500;
  if (spot === 'horn' && a < 400) a = 400; return a; }
function spotTap(id) { if (!st || !me) return; if (st.stage !== 'betting') return toast(st.stage === 'rolling' ? 'Dice are rolling - bets are locked' : 'Betting is closed');
  const opts = optionsFor(id); const base = id === 'passL' ? 'pass' : id;
  if (!opts.length) { if (removeMode) return toast('Nothing you can take down there'); const reason = (me.can || {})[base] || (base === 'pass' && st.point ? (me.can.po || 'Pass Line bets go down on the come-out roll') : base === 'dp' && st.point ? (me.can.dpo || "Don't Pass goes down on the come-out roll") : 'Not available right now'); return toast(reason); }
  if (opts.length === 1) return doSpot(opts[0]);
  sheet(`<h3>${removeMode ? 'Take down which bet?' : 'Which bet?'}</h3>${opts.map(o => `<button class="${removeMode ? 'red' : 'green'}" onclick="closeSheet();doSpot('${o}')">${betName(o)}${BET[o] ? ` · pays ${BET[o].pays}` : /^co/.test(o) ? ' · true odds' : ' · true odds'}</button>`).join('')}<button class=dark onclick=closeSheet()>Cancel</button>`); }
function doSpot(spot) { if (removeMode) { act('bet:remove', { spot }, r => { if (r.ok) { CrapsAudio.play('chips2', { vol: .5 }); vib(8); } }); return; }
  const amount = amountFor(spot); act('bet', { spot, amount }, r => { if (r.ok) { undoStack.push({ spot, amount: r.placed }); CrapsAudio.play('chip'); vib(10); flashTap(spot);
    if (tipsEnabled()) { const key = spot.replace(/\d+$/, ''); if (!seenTips.has(key)) { seenTips.add(key); const info = BET[spot] || (/^co/.test(spot) ? BET.po : /^do/.test(spot) ? BET.dpo : null); if (info) holdTip(`<b>${info.n}</b> (pays ${info.pays}${st.settings.stats ? ` · house edge ${info.e}%` : ''}): ${info.d}`, 7000); } } } }); }
function flashTap(spot) { const id = /^(co|do)(\d+)$/.test(spot) ? 'p' + spot.replace(/^(co|do)/, '') : spot === 'po' ? 'po' : spot; const t = document.querySelector(`.tap[data-spot="${id}"]`); if (t) { t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 200); } }
function undo() { const u = undoStack.pop(); if (!u) return toast('Nothing to undo'); act('bet:remove', { spot: u.spot, amount: u.amount }, r => { if (r.ok) CrapsAudio.play('chips2', { vol: .4 }); }); }
function toggleRemove() { removeMode = !removeMode; $('rmBtn').classList.toggle('on', removeMode); $('rmBtn').textContent = removeMode ? '✖ Tap a bet' : '✖ Remove'; if (removeMode) toast('Tap a bet on the felt to take it down', 'ok'); renderBets(); }
function ready() { const p = st && st.players.find(q => q.id === me.id); act('ready', { on: !(p && p.ready) }); }
function rebuy() { act('rebuy', {}, r => { if (r.ok) { toast(`+${money(st.settings.startChips)} in chips`, 'ok'); CrapsAudio.play('chipStack'); } }); }
const vib = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
// ---- chips tray ----
function renderChips(p) { const row = $('chipsRow'); if (!row.children.length) { row.innerHTML = CHIPS.map(d => `<span class="chip ${d.c}" data-v=${d.v}><b>${d.l}</b></span>`).join(''); row.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { chip = +c.dataset.v; localStorage.setItem('crapsChip', chip); CrapsAudio.play('chip'); renderChips(st && st.players.find(q => q.id === me.id)); })); }
  row.querySelectorAll('.chip').forEach(c => { const v = +c.dataset.v; c.classList.toggle('sel', v === chip); c.classList.toggle('dis', !!p && v > p.chips); }); }
// ---- throwing (shooter) ----
let drag = null; const pad = $('throwPad'), diceHit = pad.querySelector('.dz');
// swipe (or a tap) must start on one of the two dice; the rest of the felt stays open for bets
diceHit.addEventListener('pointerdown', e => { if (!canThrow()) return; e.preventDefault(); e.stopPropagation(); drag = { x: e.clientX, y: e.clientY, t: performance.now(), pts: [] }; pad.classList.add('hold'); diceHit.setPointerCapture(e.pointerId); CrapsAudio.play('shake', { vol: .9 }); vib(15); });
diceHit.addEventListener('pointermove', e => { if (!drag) return; drag.pts.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (drag.pts.length > 8) drag.pts.shift(); });
diceHit.addEventListener('pointerup', e => { if (!drag) return; const d = drag; drag = null; pad.classList.remove('hold'); const dy = d.y - e.clientY, dx = e.clientX - d.x, last = d.pts[0] || d, dt = Math.max(16, performance.now() - last.t), sp = (last.y - e.clientY) / dt;
  if (dy > 40 || Math.abs(dy) < 12 && Math.abs(dx) < 12) throwNow(dy > 40 ? Math.max(.25, Math.min(1, sp / 2.2)) : .6, Math.max(-1, Math.min(1, dx / 160))); });
diceHit.addEventListener('pointercancel', () => { drag = null; pad.classList.remove('hold'); });
function canThrow() { return st && me && me.shooter && st.stage === 'betting' && !st.paused && Date.now() - offset >= st.throwReadyAt - 100; }
function throwNow(power, angle) { if (!canThrow()) return toast('Hold on - the dealer is paying'); act('throw', { power, angle }, r => { if (r.ok) vib([20, 30, 20]); }); }
// ---- roll view (3D) ----
function ensureScene() { if (sceneP) return sceneP; sceneP = fontsReady.then(() => import('/craps/dice3d.js?v=' + V)).then(M => { scene = new M.CrapsScene($('rollView'), { mode: 'phone', layoutCanvas: true, onEvent: onSceneEvent }); window.__scene = scene; return scene; })
  .catch(e => { console.warn('3D unavailable', e); scene = null; return null; }); return sceneP; }
function onSceneEvent(k, d) { if (k === 'throw') setTimeout(() => CrapsAudio.play('whoosh'), 380); else if (k === 'hit') CrapsAudio.hit(d.kind, d.v); else if (k === 'settle') { const r = $('reveal'); r.textContent = d.d[0] + d.d[1]; r.className = ''; void r.offsetWidth; r.className = 'go'; CrapsAudio.play('land', { vol: .6 }); vib(25); dvSettle(animSeq, d.d, !(st && st.point)); } }
function showRoll(x) { const ro = x.rolling; $('rollWho').textContent = ro.shooterId === me.id ? '🎲 Your throw!' : `🎲 ${ro.shooterName} is throwing…`; $('rollView').classList.add('show'); dvRollStart(ro.seq); if (ro.shooterId !== me.id) CrapsAudio.play('shake', { vol: .5 });
  ensureScene().then(sc => { const el = Math.max(0, (Date.now() - offset - ro.at) / 1000); if (sc) { sc.resize(); sc.setBets([]); sc.setPuck(x.point, true); sc.roll(ro.d, { seed: ro.seed, power: ro.power, angle: ro.angle, budget: ro.ms / 1000 - .7, elapsed: el }); }
    else { const r = $('reveal'); setTimeout(() => { r.textContent = ro.d[0] + ro.d[1]; r.className = 'go'; }, Math.max(200, ro.ms - 1800 - el * 1000)); } }); }
function hideRoll(now) { clearTimeout(rollTimer); rollTimer = setTimeout(() => { rollTimer = null; $('rollView').classList.remove('show'); if (scene) scene.endRoll(0); }, now ? 0 : 2400); }
// ---- results ----

// ---- personal win celebration + payout chips (fits in the results window: takeover 0-2.8s, chips from the dealer 2.9s, into your stack ~4.6s, balance counts up to ~6.2s)
let balAnim = null;
function balShown(v) { return balAnim ? balAnim.cur : v; }
function spotEl(s) { const id = /^(c|d|co|do)(\d+)$/.test(s) ? 'p' + s.replace(/^\D+/, '') : s; return document.querySelector(`.tap[data-spot="${id}"]`); }
function celebrate(mine, r) { const win = mine.lines.filter(l => l.out === 'win'), gain = mine.lines.reduce((a, l) => a + (l.out === 'win' ? l.net + (l.keep ? 0 : l.bet) : l.out === 'push' && !l.keep ? l.bet : 0), 0);
  const p = st.players.find(q => q.id === me.id); if (!p) return; const to = p.chips, from = to - gain; balAnim = { cur: from, from, to }; renderBal();
  const big = mine.net >= Math.max(5000, st.settings.min * 10), W = $('winTake');
  $('wt1').textContent = big ? 'BIG WIN!' : 'YOU WIN!'; $('wt2').textContent = '+' + money(mine.net); $('wt3').textContent = win.map(l => `${betName(l.s)} +${money(l.net)}`).slice(0, 3).join(' · ');
  W.querySelectorAll('.cf,.burst').forEach(e => e.remove()); const cols = ['#ffd23c', '#ff4d6d', '#4dd2ff', '#7dffa6', '#ffffff', '#c77dff'];
  for (let i = 0; i < (big ? 70 : 44); i++) { const c = document.createElement('div'); c.className = 'cf'; c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % cols.length]; c.style.setProperty('--dx', (Math.random() - .5) * 40 + 'vw'); c.style.setProperty('--r', (Math.random() * 1440 - 720) + 'deg'); c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's'; c.style.animationDelay = Math.random() * .7 + 's'; W.appendChild(c); }
  const vals = breakChips(Math.max(100, mine.net)).slice(0, 4); for (let i = 0; i < 14; i++) { const b = document.createElement('div'); b.className = 'burst'; b.innerHTML = chipHTML(vals[i % vals.length] || CHIPS[1]); const a = i / 14 * Math.PI * 2; b.style.setProperty('--dx', Math.cos(a) * (120 + Math.random() * 90) + 'px'); b.style.setProperty('--dy', Math.sin(a) * (120 + Math.random() * 90) + 'px'); b.style.setProperty('--r', Math.random() * 720 + 'deg'); b.style.animationDelay = .1 + Math.random() * .15 + 's'; W.appendChild(b); }
  W.classList.toggle('big', big); W.classList.remove('show'); void W.offsetWidth; W.classList.add('show'); clearTimeout(W._t); W._t = setTimeout(() => { W.classList.remove('show'); const m = $('myres'); m.innerHTML = `<div class="n up">${netTxt(mine.net)}</div><div class=l>${win.map(l => `${betName(l.s)} +${money(l.net)}`).slice(0, 3).join(' · ')}</div>`; m.className = ''; void m.offsetWidth; m.className = 'go'; }, window.__winHold || 2400);
  CrapsAudio.play(big ? 'chaching' : 'coins', { vol: .8 }); vib(big ? [80, 50, 80, 50, 80, 50, 200] : [60, 40, 60, 40, 120]);
  setTimeout(() => burstSpots(mine), 2500); setTimeout(() => payoutChips(mine, gain), 3400); }
// boom on every winning bet (staggered), losing bets dim
function burstSpots(mine) { const r = st.lastRoll; mine.lines.forEach(l => { if (l.out === 'lose') { const el = spotEl(l.s); if (el) { el.classList.remove('lose'); void el.offsetWidth; el.classList.add('lose'); if (tipsEnabled()) { const q = el.getBoundingClientRect(); lossLabel(q.left + q.width / 2, q.top + q.height / 2, whyText(l, r)); } } } });
  mine.lines.filter(l => l.out === 'win').forEach((l, i) => setTimeout(() => { const el = spotEl(l.s); if (!el) return; const r = el.getBoundingClientRect(); winBurst(r.left + r.width / 2, r.top + r.height / 2, '+' + money(l.net), l.net >= 5000, whyText(l, st.lastRoll)); el.classList.remove('winpulse'); void el.offsetWidth; el.classList.add('winpulse'); CrapsAudio.play(i % 2 ? 'coin' : 'coins', { vol: .6 }); vib(40); }, i * 260)); }
function flyEl(html, x0, y0, x1, y1, ms, rot) { const c = document.createElement('div'); c.className = 'payChip'; c.innerHTML = html; c.style.left = x0 - 17 + 'px'; c.style.top = y0 - 17 + 'px'; c.style.transitionDuration = ms + 'ms,.35s'; document.body.appendChild(c);
  requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transform = `translate(${x1 - x0}px,${y1 - y0}px) rotate(${rot || 0}deg)`; })); return c; }
function payoutChips(mine, gain) { const bw = $('boardWrap').getBoundingClientRect(), bank = { x: bw.left + bw.width / 2, y: bw.top + 14 }, tray = $('bankTray'); tray.style.left = bank.x + 'px'; tray.style.top = bank.y + 'px'; tray.classList.add('on'); setTimeout(() => tray.classList.remove('on'), 2200);
  const wins = mine.lines.filter(l => l.out === 'win'), landed = []; let k = 0;
  wins.forEach((l, wi) => { const el = spotEl(l.s); if (!el) return; const r = el.getBoundingClientRect(), tx = r.left + r.width / 2, ty = r.top + r.height / 2; const chips = breakChips(l.net).slice(0, 5);
    if (0) setTimeout(() => { const t = document.createElement('div'); t.className = 'payTag'; t.textContent = '+' + money(l.net); t.style.left = tx + 'px'; t.style.top = r.top + 'px'; document.body.appendChild(t); setTimeout(() => t.remove(), 2500); el.classList.remove('win'); void el.offsetWidth; el.classList.add('win'); }, wi * 160 + 700);
    chips.forEach((c, i) => { const delay = wi * 160 + i * 70; setTimeout(() => { const f = flyEl(chipHTML(c), bank.x, bank.y, tx + (i % 3 - 1) * 7, ty - i * 4, 800, Math.random() * 360); landed.push([f, tx, ty - i * 4]); if (k++ % 2 === 0) CrapsAudio.play('chips', { vol: .45, rate: .9 + Math.random() * .25 }); }, delay); }); });
  // then everything slides into your chip stack and the balance counts up
  setTimeout(() => { const dst = $('myChips').getBoundingClientRect(), dx = dst.left + 40, dy = dst.top + dst.height / 2; landed.forEach(([f, x, y], i) => setTimeout(() => { const cur = f.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/); f.style.transitionDuration = '650ms,.35s'; f.style.transform = `translate(${dx - parseFloat(f.style.left) - 17}px,${dy - parseFloat(f.style.top) - 17}px) scale(.6)`; setTimeout(() => { f.style.opacity = 0; }, 600); setTimeout(() => f.remove(), 1000); }, i * 45));
    setTimeout(() => { CrapsAudio.play('chipStack', { vol: .7 }); countBal(1300); }, 550); }, 1250); }
function renderBal() { const e = $('myBal'); if (e && balAnim) e.textContent = money(Math.round(balAnim.cur)); }
function countBal(ms) { if (!balAnim) return; const A = balAnim, t0 = performance.now(), m = $('myChips'); m.classList.add('counting'); let lastTick = 0;
  const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); A.cur = A.from + (A.to - A.from) * e; renderBal(); if (t - lastTick > 110 && k < 1) { lastTick = t; CrapsAudio.play('click', { vol: .25 }); }
    if (k < 1) requestAnimationFrame(step); else { balAnim = null; m.classList.remove('counting'); CrapsAudio.play('chaching', { vol: .5 }); render(st); } }; requestAnimationFrame(step); }
function onResult(x) { const r = x.lastRoll; dvResult(x); clearLinger(); const b = $('banners'); b.innerHTML = ''; rollBanners(r).forEach((y, i) => { const d = document.createElement('div'); d.className = 'bnr hold ' + y.c; d.innerHTML = `${esc(y.t)}${y.sub ? `<small>${y.sub}</small>` : ''}`; d.style.animationDelay = i * .45 + 's'; b.appendChild(d); }); clearTimeout(b._t);
  const ev = k => r.events.some(e => e.k === k), mine = r.results && r.results[me.id];
  if (ev('sevenOut')) CrapsAudio.play('aww', { vol: .7 }); else if (ev('pointSet')) CrapsAudio.play('point');
  if (mine) { const m = $('myres'), up = mine.net > 0, wins = mine.lines.filter(l => l.out === 'win'); m.innerHTML = mine.net ? `<div class="n ${up ? 'up' : 'dn'}">${netTxt(mine.net)}</div><div class=l>${mine.lines.filter(l => l.out !== 'move').map(l => `${betName(l.s)} ${l.out === 'win' ? '+' + money(l.net) : l.out === 'lose' ? '−' + money(-l.net) : 'push'}`).slice(0, 4).join(' · ')}</div>` : mine.lines.some(l => l.out === 'move') ? `<div class=l>${mine.lines.filter(l => l.out === 'move').map(l => `${betName(l.s)} → ${l.to.slice(1)}`).join(' · ')}</div>` : '';
    m.className = ''; void m.offsetWidth; if (up) { m.innerHTML = ''; celebrate(mine, r); } else if (m.innerHTML) m.className = 'go'; if (mine.net < 0) vib(60);
    for (const l of mine.lines) { if (up || (l.out !== 'win' && l.out !== 'lose')) continue; const id = /^(c|d|co|do)(\d+)$/.test(l.s) ? 'p' + l.s.replace(/^\D+/, '') : l.s === 'po' ? 'po' : l.s === 'dpo' ? 'dpo' : l.s; const t = document.querySelector(`.tap[data-spot="${id}"]`); if (t) { t.classList.remove('win', 'lose'); void t.offsetWidth; t.classList.add(l.out); } } }
  if (tipsEnabled()) holdTip(explainRoll(r, me.id), 12000); undoStack = []; }
function holdTip(t, ms) { tipHoldTxt = t; tipHold = Date.now() + ms; dismissedTip = ''; renderTip(); setTimeout(renderTip, ms + 50); }
function renderTip() { const box = $('tipBox'); if (!tipsEnabled() || !st || st.stage === 'lobby') { box.innerHTML = ''; return; } const t = Date.now() < tipHold ? tipHoldTxt : tipFor(st, me); if (!t || t === dismissedTip) { box.innerHTML = ''; return; }
  if (box._t !== t) { box.innerHTML = `<div class=tip>${t}<button class=x onclick="dismissedTip=${JSON.stringify(t).replace(/"/g, '&quot;')};tipHold=0;renderTip()">×</button></div>`; box._t = t; requestAnimationFrame(layoutBoard); } }
function toggleTips() { tipsOn = tipsEnabled() ? '0' : '1'; localStorage.setItem('crapsTips', tipsOn); toast(tipsOn === '1' ? '💡 Tips on' : 'Tips off', 'ok'); $('tipBox')._t = null; render(); }
// sound button cycles: all on -> dealer voice off -> all sound off -> all on
function toggleSound() { const V = CrapsAudio.voice; if (CrapsAudio.muted) { CrapsAudio.toggle(); if (V.muted) V.toggle(); toast('Sound + dealer voice on', 'ok'); } else if (!V.muted && st && st.settings.voice !== 'off') { V.toggle(); toast('Dealer voice off · tap again for all sound off', 'ok'); } else { CrapsAudio.toggle(); toast('Sound off', 'ok'); } render(); }
// ---- sheets & menus ----
function sheet(html) { $('sheetHost').innerHTML = `<div class=scrim onclick=closeSheet()></div><div class=sheet>${html}</div>`; }
function closeSheet() { $('sheetHost').innerHTML = ''; }
function openStats() { if (!st || !st.stats) return; const p = st.players.find(q => q.id === me.id); const mine = Object.entries(p ? p.bets : {}).map(([sp, a]) => `<div style="display:flex;justify-content:space-between"><span>${betName(sp)} ${money(a)}</span><span style="color:#ffe6a8">${BET[sp] ? 'edge ' + BET[sp].e + '%' : /^(co|do)/.test(sp) ? 'edge 0%' : 'edge ' + (sp[0] === 'c' ? 1.41 : 1.36) + '%'}</span></div>`).join('');
  sheet(`${statsHTML(st)}${mine ? `<div class=bicard style="font-family:Oswald"><b style="color:#ffd23c">YOUR BETS</b>${mine}</div>` : ''}<button class=dark onclick=closeSheet()>Close</button>`); }
function openMenu() { const p = me && st.players.find(q => q.id === me.id); sheet(`<h3>☰ Menu</h3><button class=dark onclick="closeSheet();$('rules').classList.remove('hidden')">📜 How to play craps</button>
  <button class=dark onclick="closeSheet();toggleTips()">💡 Tips: ${tipsEnabled() ? 'ON - turn off' : 'off - turn on'}</button><button class=dark onclick="closeSheet();toggleSound()">${CrapsAudio.muted ? '🔇 Sound off - turn on' : '🔊 Sound on - turn off'}</button>
  ${st.buyIn.on ? `<button class=gold onclick="closeSheet();openBuyin()">💵 Buy-in details</button>` : ''}<button class=dark onclick="closeSheet();act('sitout',{on:${!me.sittingOut}})">${me.sittingOut ? '▶ I\'m back' : '⏸ Sit out (skip my turn to shoot)'}</button>
  <button class="dark a2hsBtn" onclick="closeSheet();CrapsInstall.open()">📲 Add to Home Screen</button>
  <button class=red onclick="if(confirm('Leave the table? Your chips go with you.')){closeSheet();act('leave',{},r=>{if(r.ok){localStorage.removeItem('crapsSeat');location.href='/craps'}})}">🚪 Leave table</button><button class=dark onclick=closeSheet()>Close</button>`); }
function buyinCard(x, p) { const b = x.buyIn; if (!b.on || !p) return ''; const owe = Math.max(0, p.buyins - p.paid);
  return `<div class=bicard>💵 <b>Buy-in ${money(b.cents)}</b>${p.buyins > 1 ? ` × ${p.buyins} buy-ins` : ''} · ${owe ? `<span class="pay ${p.sent ? 'pending' : 'none'}">${p.sent ? 'Sent - waiting for host' : 'Not paid'}</span>` : '<span class="pay ok">Paid ✓</span>'}
   ${owe ? `<div style="margin-top:8px">Send an Interac e-Transfer of <b>${money(b.cents * owe)}</b> to</div><div class=em>${esc(b.email)}</div><div style="display:flex;gap:8px;margin-top:8px"><button class=dark onclick="navigator.clipboard&&navigator.clipboard.writeText(${JSON.stringify(b.email).replace(/"/g, '&quot;')}).then(()=>toast('Email copied','ok'))">📋 Copy email</button><button class="${p.sent ? 'dark' : 'green'}" onclick="act('buyin:sent',{on:${!p.sent}})">${p.sent ? 'Undo' : "I've sent it"}</button></div>` : ''}
   <div style="font-size:13px;color:#fffa;margin-top:6px">Pot so far: ${money(b.pot)} · play money chips only - the app never moves money.</div></div>`; }
function openBuyin() { const p = st.players.find(q => q.id === me.id); sheet(buyinCard(st, p) + '<button class=dark onclick=closeSheet()>Close</button>'); }
// ---- render ----
function render() { const x = st; if (!x || !me) return; const p = x.players.find(q => q.id === me.id); if (!p) return; $('rulesBody').innerHTML = rulesHTML(x);
  if (x.stage === 'lobby') { sec('waitS'); $('plistW').innerHTML = x.players.map(q => `<span>${esc(q.name)}${botTag(q)}${q.id === me.id ? ' (you)' : ''}</span>`).join(''); $('biW').innerHTML = buyinCard(x, p); $('tipW').innerHTML = tipsEnabled() ? `<div class=tip>${tipFor(x, me)}</div>` : ''; return; }
  if (x.stage === 'gameover') { sec('overS'); hideRoll(true); const r = x.standings.find(q => q.id === me.id); $('overMe').innerHTML = r ? `You finished <b>#${r.rank}</b> · ${money(r.chips)} · <b style="color:${r.net >= 0 ? '#7dffa6' : '#ff8a8a'}">${netTxt(r.net)}</b>` : '';
    $('overPot').innerHTML = x.buyIn.on && x.buyIn.pot ? `<div class=bicard>💵 Buy-in pot ${money(x.buyIn.pot)}${x.buyIn.payTo ? ` - pay to <b>${esc(x.buyIn.payTo)}</b>` : ''}</div>` : '';
    $('overStand').innerHTML = x.standings.map(q => `<div class="${q.id === me.id ? 'me' : ''}"><span>${['🥇', '🥈', '🥉'][q.rank - 1] || q.rank + '.'} ${esc(q.name)}</span><span>${netTxt(q.net)}</span></div>`).join(''); return; }
  sec('game'); layoutBoard(); ensureScene();
  $('myName').innerHTML = `${esc(p.name)}${me.shooter ? ' · 🎲 SHOOTER' : ''} · net <span style="color:${p.net >= 0 ? '#7dffa6' : '#ff8a8a'}">${netTxt(p.net)}</span>`; $('myChips').innerHTML = `<span id=myBal>${money(balShown(p.chips))}</span>${p.onTable ? ` <small>+ ${money(p.onTable)} on the table</small>` : ''}`;
  $('tipBtn').classList.toggle('on', tipsEnabled()); $('statBtn').classList.toggle('hidden', !x.settings.stats); $('sndBtn').textContent = CrapsAudio.muted ? '🔇' : CrapsAudio.voice.muted && x.settings.voice !== 'off' ? '🔈' : '🔊'; CrapsAudio.voice.set(x.settings.voice);
  const owe = x.buyIn.on && p.buyins > p.paid; $('biPill').classList.toggle('hidden', !owe); $('biPill').textContent = p.sent ? '💵 ⏳' : '💵 Pay';
  $('pk').className = 'pk ' + (x.point ? 'on' : 'off'); $('pk').textContent = x.point ? 'ON' : 'OFF'; $('ptTxt').textContent = x.point ? `POINT ${x.point}` : 'COME-OUT';
  const sh = x.players.find(q => q.id === x.shooterId); $('shTxt').textContent = sh ? (sh.id === me.id ? '🎲 You are shooting' : `Shooter: ${sh.name}`) : '';
  $('lrTxt').innerHTML = x.lastRoll ? `${dieHTML(x.lastRoll.d[0])}${dieHTML(x.lastRoll.d[1])}<b>${x.lastRoll.t}</b>` : '';
  renderChips(p); renderBets();
  const shooterNow = me.shooter && x.stage === 'betting' && !x.paused; $('throwPad').classList.toggle('hidden', !shooterNow); if (shooterNow) { const dd = x.lastRoll ? x.lastRoll.d : [5, 6]; $('td1').innerHTML = dieHTML(dd[0]); $('td2').innerHTML = dieHTML(dd[1]); }
  $('readyBtn').classList.toggle('hidden', me.shooter || p.broke && !Object.keys(p.bets).length); $('readyBtn').textContent = p.ready ? '✓ Ready!' : '✓ Done'; $('readyBtn').className = p.ready ? 'gold' : 'green';
  $('rebuyBtn').classList.toggle('hidden', !p.broke || p.chips >= x.settings.min); $('undoBtn').disabled = !undoStack.length || x.stage !== 'betting';
  // dice
  if (x.stage === 'rolling' && x.rolling && animSeq !== x.rolling.seq) { animSeq = x.rolling.seq; showRoll(x); }
  if (shownSeq === null) shownSeq = x.lastRoll ? x.lastRoll.seq : 0;
  if (x.lastRoll && x.lastRoll.seq !== shownSeq && x.stage !== 'rolling') { shownSeq = x.lastRoll.seq; onResult(x); hideRoll(); }
  else if (x.stage !== 'rolling' && $('rollView').classList.contains('show') && !rollTimer) hideRoll();
  if (x.paused) $('shTxt').textContent = '⏸ Paused by the host';
  renderTip(); tick(); }
function payTick() { const x = st; if (!x) return; const now = Date.now() - offset, paying = x.stage === 'betting' && !x.paused && now < x.throwReadyAt - 100, bar = $('payingBar'); if (!bar) return; document.body.classList.toggle('paying', paying);
  if (paying) { bar.classList.add('on'); $('payTxt').textContent = `💰 Paying winners · bets open in ${Math.ceil((x.throwReadyAt - now) / 1000)}s`; $('paySkip').classList.toggle('hidden', !(me && me.shooter)); }
  else { bar.classList.remove('on'); if (LINGER.length || [...$('banners').children].some(c => !c.classList.contains('out'))) endCelebration(); } }
function endCelebration() { clearLinger(); const b = $('banners'); [...b.children].forEach(c => c.classList.add('out')); clearTimeout(b._t); b._t = setTimeout(() => { b.innerHTML = ''; }, 460); }
function tick() { payTick(); const x = st; if (x) dvTick(x, Date.now() - offset); if (!x || x.stage !== 'betting') { $('tbar').style.width = 0; return; } const now = Date.now() - offset; if (x.throwDeadline && !x.paused) { const tot = x.throwDeadline - x.throwReadyAt, left = Math.max(0, x.throwDeadline - now); $('tbar').style.width = Math.min(100, left / tot * 100) + '%'; } else $('tbar').style.width = 0;
  if (me && me.shooter) { const w = x.throwReadyAt - now; $('throwSub').textContent = w > 0 ? 'Dealer is paying…' : x.throwDeadline ? `You're the shooter · ${Math.ceil((x.throwDeadline - now) / 1000)}s` : "You're the shooter · or tap the dice"; } }
setInterval(tick, 250); addEventListener('resize', () => { board = null; layoutBoard(); }); addEventListener('orientationchange', () => setTimeout(() => { board = null; layoutBoard(); }, 300));
if (seat && (!urlPin || urlPin === seat.pin)) { $('jerr').textContent = 'Reconnecting to your seat…'; }
