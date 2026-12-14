// Tricity Roulette - player phone: join, bet on the layout or the racetrack, watch the spin, see what you won.
const s = io('/roulette', { transports: ['websocket', 'polling'] });
let st = null, me = null, offset = 0, seat = JSON.parse(localStorage.getItem('rouletteSeat') || 'null'), chip = +(localStorage.getItem('rouletteChip') || 500), removeMode = false, undoStack = [], L = null, Lkey = '', wheel = null, spinShown = null, spinHidden = null, resShown = null, nbK = +(localStorage.getItem('rouletteNbK') || 2), seenTips = new Set();
const urlPin = (location.pathname.match(/\/roulette\/j\/(\d+)/) || [])[1];
let tipsOn = localStorage.getItem('rouletteTips');
const tipsEnabled = () => tipsOn == null ? !!(st && st.settings.tips) : tipsOn === '1';
const now = () => Date.now() - offset;
function sec(id) { ['joinS', 'waitS', 'game', 'overS'].forEach(x => $(x).classList.toggle('hidden', x !== id)); if (window.RouletteInstall) RouletteInstall.onScreen(id); if (id === 'game') requestAnimationFrame(layout); }
$('jpin').value = urlPin || (seat && seat.pin) || ''; $('jname').value = (seat && seat.name) || localStorage.getItem('rouletteName') || '';
function join(retry) { const pin = $('jpin').value.trim(), name = $('jname').value.trim(); if (!pin) return $('jerr').textContent = 'Enter the game PIN'; if (!name && !(seat && seat.pin === pin)) return $('jerr').textContent = 'Enter a nickname';
  s.emit('join', { pin, name, token: seat && seat.pin === pin ? seat.token : undefined }, r => { if (r.error) { if (r.code === 'expired') { seat = null; localStorage.removeItem('rouletteSeat'); if (!retry) return join(true); } return $('jerr').textContent = r.error; }
    seat = { pin: r.pin, token: r.token, name: r.name, id: r.id }; localStorage.setItem('rouletteSeat', JSON.stringify(seat)); localStorage.setItem('rouletteName', r.name); $('jerr').textContent = ''; RouletteAudio.unlock(); }); }
$('jpin').addEventListener('keydown', e => { if (e.key === 'Enter') $('jname').focus(); }); $('jname').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
function rebind(cb) { if (!seat) return cb && cb(false); s.emit('join', { pin: seat.pin, token: seat.token }, r => { if (r.error) { if (r.code === 'noGame' || r.code === 'expired') { localStorage.removeItem('rouletteSeat'); seat = null; sec('joinS'); $('jerr').textContent = 'That game has ended - join a new one'; } return cb && cb(false); } cb && cb(true); }); }
s.on('connect', () => { if (seat && (!urlPin || urlPin === seat.pin)) rebind(); });
setInterval(() => { if (seat && s.connected) s.emit('seat:check', {}, r => { if (r && r.ok && !r.bound) rebind(); }); }, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && seat) { if (!s.connected) s.connect(); else s.emit('seat:check', {}, r => { if (r && r.ok && !r.bound) rebind(); }); } });
s.on('kicked', o => { if (o && o.soft) { toast(o.msg || 'Seat opened elsewhere'); return; } localStorage.removeItem('rouletteSeat'); seat = null; st = null; sec('joinS'); $('jerr').textContent = 'The host removed you from the table'; });
s.on('note', o => o && o.msg && toast(o.msg));
function act(ev, o = {}, cb, again) { s.emit(ev, o, r => { if (r && r.code === 'rebind' && !again) return rebind(okk => okk ? act(ev, o, cb, true) : toast('Lost your seat - rejoin')); if (r && r.error) { toast(r.error); RouletteAudio.play('click'); } cb && cb(r || {}); }); }
s.on('state', x => { const prev = st; st = x; me = x.me; offset = Date.now() - x.serverNow; render(prev); });
s.on('disconnect', () => { if (st) toast('Reconnecting…'); });
const myP = () => st && me ? st.players.find(p => p.id === me.id) : null;
const bettingOpen = () => st && st.stage === 'betting' && !st.paused && now() >= st.betReadyAt - 150;

// ---- layout ----
function layout() { const el = $('boardWrap'); if (!st || $('game').classList.contains('hidden') || !el.clientWidth) return; const key = el.clientWidth + 'x' + el.clientHeight + ':' + st.settings.wheel; if (key === Lkey && L) return renderBets();
  Lkey = key; L = RLayout.build(el, st.settings.wheel); L.el.addEventListener('click', boardTap); renderBets(); }
addEventListener('resize', () => setTimeout(layout, 60)); addEventListener('orientationchange', () => setTimeout(layout, 300));
function boardTap(e) { if (!L || !st || !me) return; const r = L.el.getBoundingClientRect(), x = (e.clientX - r.left) / L.k, y = (e.clientY - r.top) / L.k; const key = RLayout.hit(L.vert, x, y, st.settings.wheel); if (!key) return; placeKey(key); }
function placeKey(key) {
  if (st.paused) return toast('Paused by the host'); if (st.stage === 'spinning') return toast('No more bets - the ball is spinning'); if (st.stage !== 'betting') return toast('Betting is closed'); if (!bettingOpen()) return toast('Paying the winners - one moment');
  const p = myP(); if (!p) return;
  if (removeMode) { if (!p.bets[key]) return toast('No chips on ' + rBetName(key)); act('bet:remove', { key }, r => { if (r.ok) { RouletteAudio.play('chips2', { vol: .5 }); vib(8); undoStack = undoStack.filter(u => u.key !== key); } }); return; }
  if (chip > p.chips) return toast(p.chips < 100 ? 'Out of chips' : 'Not enough chips for a ' + money(chip) + ' chip');
  act('bet', { key, amount: chip }, r => { if (r.ok) { undoStack.push({ key, amount: r.placed }); RouletteAudio.play('chip'); vib(10); RLayout.flash(L, key); maybeTip(key); } });
}
function maybeTip(key) { if (!tipsEnabled()) return; const kind = R_OUT.has(key) ? 'out' : key.split(':')[0]; if (seenTips.has(kind)) return; seenTips.add(kind); showTip(`<b>${esc(rBetName(key))}</b> - ${rTip(key)}` + (st.settings.stats ? ` <span style="opacity:.75">House edge ${st.settings.wheel === 'us' ? (key === 'tl' ? '7.89' : '5.26') : '2.7'}%.</span>` : '')); }
let tipT = 0; function showTip(h, ms = 6500) { const b = $('tipBox'); b.innerHTML = h; b.classList.add('on'); clearTimeout(tipT); tipT = setTimeout(() => b.classList.remove('on'), ms); }
function renderBets() { if (!L || !st) return; const p = myP(); const reveal = st.last && st.stage === 'betting' && now() < st.betReadyAt;
  let bets = p ? { ...p.bets } : {}, win = null, lose = null;
  if (reveal && p && st.last.res && st.last.res[p.id] && !Object.keys(p.bets).length) { const res = st.last.res[p.id]; bets = {}; win = {}; lose = {}; for (const l of res.lines) { bets[l.k] = l.amt; if (l.out === 'win') win[l.k] = 1; else if (l.out === 'lose') lose[l.k] = 1; } }
  RLayout.chips(L, bets, { win, lose, max: 34 }); RLayout.highlight(L, reveal ? [st.last.n] : [], 'win'); }
// ---- chips + buttons ----
function renderChips() { const p = myP(), bank = p ? p.chips : 0; $('chipsRow').innerHTML = CHIPS.map(d => `<span class="chip ${d.c} ${d.v === chip ? 'sel' : ''} ${d.v > bank ? 'off' : ''}" data-v="${d.v}"><b>${d.l}</b></span>`).join(''); }
$('chipsRow').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; chip = +c.dataset.v; localStorage.setItem('rouletteChip', chip); RouletteAudio.play('click'); renderChips(); });
function undo() { const u = undoStack.pop(); if (!u) return toast('Nothing to undo'); act('bet:remove', { key: u.key, amount: u.amount }, r => { if (r.ok) RouletteAudio.play('chips2', { vol: .5 }); }); }
function clearBets() { if (removeMode) { removeMode = false; return renderButtons(); } act('bet:clear', {}, r => { if (r.ok) { undoStack = []; RouletteAudio.play('chips2', { vol: .5 }); } }); }
function rebet(double) { act('bet:rebet', { double }, r => { if (r.ok) { RouletteAudio.play('chipStack'); vib(12); undoStack = []; } }); }
function ready() { const p = myP(); if (!p) return; if (p.chips + p.onTable < st.settings.min && !p.onTable) return act('rebuy', {}, r => r.ok && toast('Fresh play chips added', 'ok')); const on = !(st.players.find(q => q.id === me.id) || {}).ready; act('ready', { on }); }
function renderButtons() { const p = myP(); if (!p) return; const open = bettingOpen(), has = Object.keys(p.bets).length > 0, broke = p.chips + p.onTable < st.settings.min;
  $('undoBtn').disabled = !open || !undoStack.length; $('clrBtn').disabled = !open || !has; $('rebetBtn').disabled = !open || has || !(me.lastBets && Object.keys(me.lastBets).length); $('dblBtn').disabled = !open || !(has || (me.lastBets && Object.keys(me.lastBets).length)); $('rtBtn').disabled = !open;
  const rb = $('readyBtn'); if (broke && !has) { rb.className = 'gold'; rb.textContent = '🪙 Chips'; rb.disabled = st.stage !== 'betting'; } else { rb.className = p.ready ? 'dark on' : 'green'; rb.textContent = p.ready ? '✓ Ready' : (st.settings.betSec ? '✓ Done' : '▶ Spin'); rb.disabled = !open || !has; } }
// ---- racetrack ----
function sheet(h) { $('sheetHost').innerHTML = `<div class=sheetBg onclick=closeSheet()></div><div class=sheet>${h}</div>`; }
function closeSheet() { $('sheetHost').innerHTML = ''; }
function openTrack() { if (!st) return; const us = st.settings.wheel === 'us';
  sheet(`<h3>🏁 Racetrack · ${money(chip)} chips</h3><div style="font-size:14px;color:#fffc;margin-bottom:4px">Tap a number to bet it <b>plus its neighbours</b> on the wheel (one chip each).</div>
  <div class=nbk>Neighbours each side: ${[1, 2, 3, 4].map(k => `<button class="${k === nbK ? 'on' : 'dark'}" onclick="setNb(${k})">${k}</button>`).join('')}</div>${racetrackSVG(st.settings.wheel, 380, 150)}
  ${us ? '<p style="font-size:13px;color:#fffa">Section bets (Voisins, Tiers, Orphelins) are for the single-zero wheel.</p>' : `<div class=callRow><button class=dark onclick="callBet('voisins')">Voisins<br><small>9 chips</small></button><button class=dark onclick="callBet('tiers')">Tiers<br><small>6 chips</small></button><button class=dark onclick="callBet('orphelins')">Orphelins<br><small>5 chips</small></button><button class=dark onclick="callBet('zero')">Jeu Zéro<br><small>4 chips</small></button></div>`}
  <button class=dark style="width:100%;margin-top:10px" onclick=closeSheet()>Close</button>`);
  document.querySelectorAll('.rtrack .rtn').forEach(g => g.addEventListener('click', () => callBet('nb', +g.dataset.n))); }
function setNb(k) { nbK = k; localStorage.setItem('rouletteNbK', k); openTrack(); }
const CALLN = { voisins: 'Voisins du Zéro', tiers: 'Tiers du Cylindre', orphelins: 'Orphelins', zero: 'Jeu Zéro' };
function callBet(call, n) { if (!bettingOpen()) return toast(st.stage === 'spinning' ? 'No more bets' : 'Betting opens in a moment');
  act('bet:call', { call, chip, n, k: nbK }, r => { if (r.ok) { for (const [key, amount] of r.keys) undoStack.push({ key, amount }); RouletteAudio.play('chipStack'); vib(14); toast((call === 'nb' ? rLabel(n) + ' + ' + nbK + ' neighbours' : CALLN[call]) + ' · ' + money(r.placed), 'ok'); closeSheet(); } }); }
// ---- menu, stats, rules ----
function openMenu() { const p = myP(), out = me && me.sittingOut; sheet(`<h3>Menu</h3><div style="display:grid;gap:8px">
  <button class=dark onclick="closeSheet();openRules()">📜 How to play</button>
  <button class=dark onclick="removeMode=!removeMode;closeSheet();renderButtons();toast(removeMode?'Tap a bet to take it down':'Remove mode off','ok')">✋ ${removeMode ? 'Stop removing bets' : 'Take down a single bet'}</button>
  <button class=dark onclick="toggleVoice()">🗣 Dealer voice on this phone: ${RouletteAudio.voice.muted ? 'off' : 'on'}</button>
  <button class=dark onclick="act('sitout',{on:${!out}});closeSheet()">${out ? '▶ I\'m back' : '☕ Sit out'}</button>
  <button class="dark a2hsBtn" onclick="closeSheet();RouletteInstall.open()">📲 Add to Home Screen</button>
  <button class=red onclick="if(confirm('Leave the table? Your chips are not saved.'))act('leave',{},r=>{if(r.ok){localStorage.removeItem('rouletteSeat');seat=null;st=null;closeSheet();sec('joinS')}})">🚪 Leave table</button>
  <button class=dark onclick=closeSheet()>Close</button></div>`); }
function toggleVoice() { RouletteAudio.voice.toggle(); openMenu(); }
function openRules() { $('rulesBody').innerHTML = rulesHTML(st ? st.settings.wheel : 'eu'); $('rules').classList.remove('hidden'); }
function statsBody(x) { const S = x.stats; if (!S || !S.spins) return '<p>No spins yet.</p>';
  return `<div style="margin-bottom:8px">Last results</div><div class=hc>${S.recent.slice(0, 16).map(n => numBadge(n)).join('')}</div>
  <div style="margin:10px 0 4px">🔥 Hot (last ${S.sample})</div><div class=hc>${S.hot.map(([n, c]) => numBadge(n) + `<small>×${c}</small>`).join('') || '-'}</div>
  <div style="margin:10px 0 4px">❄️ Cold (spins since seen)</div><div class=hc>${S.cold.map(([n, c]) => numBadge(n) + `<small>${c}</small>`).join('')}</div>
  <div style="margin:10px 0 4px">Red / Zero / Black</div><div class=pctbar><div style="width:${S.red}%;background:#c0141e">${S.red}%</div><div style="width:${S.green}%;background:#0e8a3e">${S.green || ''}</div><div style="width:${S.black}%;background:#222">${S.black}%</div></div>
  <div style="margin:10px 0 4px">Odd / Even · Low / High</div><div style="display:flex;gap:8px"><div class=pctbar style="flex:1"><div style="width:${S.odd}%;background:#1f56c1">${S.odd}%</div><div style="width:${S.even}%;background:#6a2c91">${S.even}%</div></div><div class=pctbar style="flex:1"><div style="width:${S.low}%;background:#b26a00">${S.low}%</div><div style="width:${S.high}%;background:#117a7a">${S.high}%</div></div></div>
  <p style="font-size:13px;opacity:.7">Every spin is independent - hot and cold numbers are just for fun.</p>`; }
function openStats() { sheet(`<h3>📊 Table stats</h3>${statsBody(st)}<button class=dark style="width:100%;margin-top:10px" onclick=closeSheet()>Close</button>`); }
function toggleTips() { tipsOn = tipsEnabled() ? '0' : '1'; localStorage.setItem('rouletteTips', tipsOn); toast(tipsOn === '1' ? 'Tips on' : 'Tips off', 'ok'); if (tipsOn === '1') showTip('Tap a number to bet it straight up. Tap a <b>line</b> between numbers for a split, a <b>corner</b> for four numbers, or the outer edge of a row for a street.'); renderHdr(); }
function toggleSound() { const m = RouletteAudio.toggle(); $('sndBtn').textContent = m ? '🔇' : '🔊'; }
$('sndBtn').textContent = RouletteAudio.muted ? '🔇' : '🔊';
// ---- spin overlay ----
function ensureWheel() { if (wheel) return wheel; wheel = new RouletteWheel($('svCv'), { tilt: .78, onEvent: (k, v) => { if (k === 'roll') RouletteAudio.ball.roll(v); else if (k === 'fret') RouletteAudio.ball.tick('fret', v); else if (k === 'diamond') RouletteAudio.ball.tick('diamond'); else if (k === 'land') { RouletteAudio.ball.tick('land'); RouletteAudio.ball.stop(); } } }); return wheel; }
function showSpin(force) { $('spinView').classList.add('on'); $('peekBtn').classList.remove('on'); if (force) spinHidden = null; ensureWheel().resize(); }
function hideSpin() { $('spinView').classList.remove('on'); spinHidden = st && (st.spin ? st.spin.seq : st.last ? st.last.spin : 0); if (st && (st.stage === 'spinning' || now() < st.betReadyAt)) $('peekBtn').classList.add('on'); }
function spinView() {
  const sp = st.spin, p = myP(); if (!p) return;
  if (st.stage === 'spinning' && sp) { const w = ensureWheel(); w.setType(st.settings.wheel); w.start(sp, offset);
    if (spinShown !== sp.seq) { spinShown = sp.seq; resShown = null; if (spinHidden !== sp.seq) showSpin(); RouletteAudio.play('whoosh'); vib(20); closeSheet(); }
    $('svLbl').textContent = 'NO MORE BETS'; $('svSub').innerHTML = p.onTable ? 'Your bets: <b>' + money(p.onTable) + '</b>' : 'No bets this spin - watch the wheel'; $('svRes').innerHTML = ''; $('svSkip').classList.add('hidden'); return; }
  const L0 = st.last; if (!L0) return;
  const inReveal = st.stage === 'betting' && now() < st.betReadyAt;
  if (inReveal && resShown !== L0.spin) { resShown = L0.spin; const w = ensureWheel(); w.setType(st.settings.wheel); if (!w.spin) w.settle(L0.n, true);
    const res = L0.res && L0.res[p.id]; $('svLbl').textContent = rLabel(L0.n) + ' ' + (L0.color === 'green' ? 'GREEN' : L0.color.toUpperCase());
    $('svSub').innerHTML = ''; let h = numBadge(L0.n, 'bigN');
    if (res && res.net > 0) { h += `<div class=wonTxt>WIN +${money(res.net)}</div><div class=lines>${res.lines.filter(l => l.out === 'win').slice(0, 4).map(l => esc(rBetName(l.k)) + ' pays ' + money(l.win)).join('<br>')}</div>`; RouletteAudio.play(res.net >= res.staked * 5 ? 'chaching' : 'coins'); vib([30, 40, 30]); }
    else if (res && res.back > 0) h += `<div class=lostTxt>${money(res.back)} back · net ${netTxt(res.net)}</div>`;
    else if (res) h += `<div class=lostTxt>No win this spin · ${money(res.staked)} lost</div>`; else h += `<div class=lostTxt>You sat this one out</div>`;
    $('svRes').innerHTML = h; $('svSkip').classList.remove('hidden'); if (spinHidden !== L0.spin && res) showSpin(); }
  if (!inReveal && $('spinView').classList.contains('on') && resShown === L0.spin) { $('spinView').classList.remove('on'); }
  if (!inReveal) $('peekBtn').classList.remove('on');
}
// ---- render ----
function renderHdr() { const p = myP(); if (!p) return; $('myName').textContent = p.name + (me.sittingOut ? ' · sitting out' : ''); $('myChips').innerHTML = money(p.chips) + (p.onTable ? `<small>${money(p.onTable)} on the table</small>` : '') + (p.net ? `<small style="color:${p.net > 0 ? '#7dffa6' : '#ff9a9a'}">${netTxt(p.net)}</small>` : '');
  $('tipBtn').style.opacity = tipsEnabled() ? 1 : .45; $('statBtn').classList.toggle('hidden', !st.settings.stats); }
function renderStatus() { const t = now(); let txt = '', tl = '', pct = 0;
  if (st.paused) txt = '⏸ PAUSED'; else if (st.stage === 'spinning') txt = 'NO MORE BETS'; else if (t < st.betReadyAt) txt = 'PAYING WINNERS…';
  else { txt = 'PLACE YOUR BETS'; if (st.betDeadline) { const left = Math.max(0, st.betDeadline - t); tl = Math.ceil(left / 1000) + 's'; pct = 100 * left / (st.settings.betSec * 1000); } else tl = 'tap Spin when ready'; }
  $('stg').textContent = txt; $('tleft').textContent = tl; $('tbar').style.width = pct + '%'; $('tbar').style.background = pct < 25 ? '#ff5a5a' : '#ffd75a';
  $('histP').innerHTML = (st.stats && st.stats.recent || []).slice(0, 9).map(n => numBadge(n)).join(''); }
let lastOpen = false;
function render(prev) {
  if (!st || !me) return;
  if (st.stage === 'lobby') { sec('waitS'); $('plistW').innerHTML = `<p>${st.players.length} at the table: ${st.players.map(p => esc(p.name) + botTag(p)).join(', ')}</p>`; $('tipW').innerHTML = st.settings.tips ? `<div class=card style="padding:12px;font-size:15px">💡 ${st.settings.wheel === 'us' ? 'Double-zero wheel (0 and 00).' : 'Single-zero European wheel - the best odds in roulette.'} Starting chips <b>${money(st.settings.startChips)}</b>, table minimum <b>${money(st.settings.min)}</b>. Tap numbers, lines and corners to bet; the racetrack covers sections of the wheel.</div>` : ''; return; }
  if (st.stage === 'gameover') { sec('overS'); const S = st.standings || [], mine = S.find(r => r.id === me.id); $('overMe').innerHTML = mine ? `You finished <b>#${mine.rank}</b> with ${money(mine.chips)} (${netTxt(mine.net)})` : '';
    $('overStand').innerHTML = S.map(r => `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #ffffff22;${r.id === me.id ? 'color:#ffd75a' : ''}"><span>#${r.rank} ${esc(r.name)}${botTag(r)}</span><b>${netTxt(r.net)}</b></div>`).join(''); $('spinView').classList.remove('on'); return; }
  RouletteAudio.voice.set(st.settings.voice); DV.offset = offset; dvTick(st, RouletteAudio);
  sec('game'); layout(); renderHdr(); renderStatus(); renderChips(); renderButtons(); renderBets(); spinView();
  const open = bettingOpen(); if (open && !lastOpen) { undoStack = []; if (tipsEnabled() && !seenTips.has('intro')) { seenTips.add('intro'); showTip('Pick a chip, then tap the layout: a <b>number</b> pays 35:1, a <b>line</b> between two numbers 17:1, a <b>corner</b> 8:1, the outer <b>edge of a row</b> 11:1. Outside boxes pay 2:1 or 1:1.', 9000); } }
  lastOpen = open;
}
setInterval(() => { if (!st || !me || st.stage === 'lobby' || st.stage === 'gameover') return; renderStatus(); renderButtons(); dvTick(st, RouletteAudio); const was = renderBets.k, k = st.stage + ':' + (now() < st.betReadyAt); if (was !== k) { renderBets.k = k; renderBets(); spinView(); } }, 250);
