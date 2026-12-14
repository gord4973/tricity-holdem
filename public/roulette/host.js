// Tricity Roulette - host big screen: lobby + QR, the wheel, the layout with everyone's chips, history board, payouts.
const s = io('/roulette'); let st = null, PIN = localStorage.getItem('rouletteHostPin'), offset = 0, wheel = null, L = null, Lkey = '', lobbyVoice = localStorage.getItem('rouletteVoiceSel') || 'm1', shownRes = null, rtKey = '';
const pwv = () => sessionStorage.getItem('holdemPw') || $('pw').value;
const now = () => Date.now() - offset;
function show(id) { ['login', 'lobby', 'tbl', 'over'].forEach(x => $(x).classList.toggle('hidden', x !== id)); if (window.RouletteInstall) RouletteInstall.onScreen(id); }
if (PIN) { $('resumeBox').classList.remove('hidden'); $('rpin').textContent = PIN; }
function create() { s.emit('host:create', { pw: $('pw').value, min: $('mn').value, startChips: $('sc').value, betSec: $('bt').value, winSec: $('wt').value, wheel: $('wh').value, partage: $('parton').checked, stats: $('ston').checked, tips: $('tipon').checked, voice: lobbyVoice }, r => {
  if (r.error) return $('lerr').textContent = r.error; sessionStorage.setItem('holdemPw', $('pw').value); PIN = r.pin; localStorage.setItem('rouletteHostPin', PIN); RouletteAudio.unlock(); }); }
function resume() { s.emit('host:resume', { pw: pwv(), pin: PIN }, r => { if (r.error) { $('lerr').textContent = r.error === 'Game not found' ? 'That table has closed (server restarted). Open a new one.' : r.error; $('resumeBox').classList.add('hidden'); localStorage.removeItem('rouletteHostPin'); } else sessionStorage.setItem('holdemPw', pwv()); }); }
s.on('connect', () => { if (PIN && sessionStorage.getItem('holdemPw')) resume(); });
$('pw').addEventListener('keydown', e => { if (e.key === 'Enter') create(); });
function cmd(ev, o = {}) { s.emit(ev, o, r => { if (r && r.error) toast(r.error); }); }
function addBot(level) { cmd('host:addBot', { level }); RouletteAudio.play('chip'); }
s.on('state', x => { st = x; offset = Date.now() - x.serverNow; DV.offset = offset; render(); });
s.on('disconnect', () => toast('Reconnecting…'));
setInterval(() => fetch('/healthz').catch(() => {}), 240000);
// ---- voice picker ----
const voiceList = () => (window.ROULETTE_VOICE && ROULETTE_VOICE.voices) || [];
function voicePicker(sel) { const b = (id, nm, sub) => `<div class="vopt${id === sel ? ' on' : ''}" onclick="pickVoice('${id}')"><div><b>${nm}</b><small>${sub}</small></div>${id === 'off' ? '' : `<button class=vprev onclick="event.stopPropagation();RouletteAudio.voice.preview('${id}')">▶</button>`}</div>`;
  const V = voiceList(); return `<div class=vgrid>${['female', 'male'].map(g => `<div class=vcol><div class=vhd>${g === 'female' ? '♀ Female' : '♂ Male'}</div>${V.filter(v => v.gender === g).map(v => b(v.id, v.name, v.desc)).join('')}</div>`).join('')}</div>${b('off', '🔇 Off', 'No dealer calls')}`; }
function pickVoice(id) { if (st && st.stage) cmd('host:voice', { voice: id }); lobbyVoice = id; localStorage.setItem('rouletteVoiceSel', id); if (id !== 'off') RouletteAudio.voice.preview(id); renderVoicePickers(); }
function renderVoicePickers() { const sel = st && st.settings ? st.settings.voice : lobbyVoice; for (const k of ['vpLobby', 'vpModal']) { const e = $(k); if (e && e._sel !== sel) { e.innerHTML = voicePicker(sel); e._sel = sel; } } }
function openVoice() { $('voiceModal').classList.remove('hidden'); renderVoicePickers(); }
renderVoicePickers();
function toggleSound() { const m = RouletteAudio.toggle(); if (!m && st && st.stage !== 'lobby') RouletteAudio.ambience(true); render(); }
function openTimers() { if (st) { $('btLive').value = st.settings.betSec; $('wtLive').value = st.settings.winSec; } $('timerModal').classList.remove('hidden'); }
function saveTimers() { cmd('host:settings', { betSec: $('btLive').value, winSec: $('wtLive').value }); $('timerModal').classList.add('hidden'); toast('Timers saved', 'ok'); }
function openTable() { if (st) { $('mnLive').value = st.settings.min / 100; $('scLive').value = st.settings.startChips / 100; $('whLive').value = st.settings.wheel; $('partLive').checked = st.settings.partage; } $('tableModal').classList.remove('hidden'); }
function saveTable() { cmd('host:settings', { min: $('mnLive').value, startChips: $('scLive').value, wheel: $('whLive').value, partage: $('partLive').checked }); $('tableModal').classList.add('hidden'); }
function openRules() { $('rulesBody').innerHTML = rulesHTML(st ? st.settings.wheel : $('wh').value); $('rules').classList.remove('hidden'); }
function openBots() { $('botsModal').classList.remove('hidden'); renderBots(); }
function renderBots() { if (!st || $('botsModal').classList.contains('hidden')) return; $('botList').innerHTML = st.players.map(p => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #ffffff1a"><span>${esc(p.name)}${botTag(p)} <small style="opacity:.7">${money(p.chips + p.onTable)}${p.connected ? '' : ' · away'}</small></span><button class=red style="padding:5px 10px" onclick="cmd('host:kick',{id:'${p.id}'})">Remove</button></div>`).join('') || '<p>No one yet.</p>'; }
addEventListener('keydown', e => { if (!st || st.stage === 'lobby' || /INPUT|SELECT/.test(document.activeElement.tagName)) return; if (e.key === ' ') { e.preventDefault(); cmd('host:spin'); } else if (e.key === 'p') cmd('host:pause'); else if (e.key === 'Enter') cmd('host:skip'); });
// ---- wheel + layout ----
function ensureWheel() { if (wheel) return wheel; wheel = new RouletteWheel($('wcv'), { tilt: .6, onEvent: (k, v) => { if (k === 'roll') RouletteAudio.ball.roll(v); else if (k === 'fret') RouletteAudio.ball.tick('fret', v); else if (k === 'diamond') RouletteAudio.ball.tick('diamond'); else if (k === 'land') { RouletteAudio.ball.tick('land'); RouletteAudio.ball.stop(); } } }); return wheel; }
function layout() { const el = $('hlayout'); if (!st || !el.clientWidth) return; const key = el.clientWidth + 'x' + el.clientHeight + ':' + st.settings.wheel; if (key !== Lkey || !L) { Lkey = key; L = RLayout.build(el, st.settings.wheel, { vert: false }); } }
addEventListener('resize', () => { Lkey = ''; rtKey = ''; setTimeout(render, 80); });
const inReveal = () => st && st.stage === 'betting' && st.last && now() < st.betReadyAt;
function renderBoard() { if (!L) return; const agg = {}; let win = null, lose = null;
  if (inReveal() && HFX.spin == null) { win = {}; lose = {}; for (const id in st.last.res || {}) for (const l of st.last.res[id].lines) { const a = agg[l.k] || (agg[l.k] = { amt: 0, n: 0 }); a.amt += l.amt; a.n++; if (l.out === 'win') win[l.k] = 1; else if (l.out === 'lose') lose[l.k] = 1; } }
  if (HFX.keep) { for (const [k, a] of Object.entries(HFX.keep.agg)) { const b = agg[k] || (agg[k] = { amt: 0, n: 0 }); b.amt += a.amt; b.n += a.n; } win = { ...(win || {}), ...HFX.keep.win }; lose = { ...(lose || {}), ...HFX.keep.lose }; }
  for (const p of st.players) for (const [k, v] of Object.entries(p.bets)) { const a = agg[k] || (agg[k] = { amt: 0, n: 0 }); a.amt += v; a.n++; }
  RLayout.chips(L, agg, { win, lose, max: 30 }); RLayout.highlight(L, inReveal() ? [st.last.n] : [], 'win'); RLayout.highlight(L, st.settings.stats && st.stats ? st.stats.hot.slice(0, 3).map(h => h[0]) : [], 'hot'); }
function renderTrack() { const el = $('hrt'), w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; const key = w + 'x' + h + st.settings.wheel; if (key !== rtKey) { rtKey = key; el.innerHTML = racetrackSVG(st.settings.wheel, Math.round(Math.min(w, h * 2.4)), Math.round(Math.min(h, w / 2.4))); }
  el.querySelectorAll('.rtn circle').forEach(c => c.setAttribute('stroke', '#e9c770')); if (inReveal()) { const g = el.querySelector(`.rtn[data-n="${st.last.n}"] circle`); if (g) { g.setAttribute('stroke', '#fff'); g.setAttribute('stroke-width', '4'); } } }
function renderSide() { const S = st.stats || { recent: [] }; $('marq').innerHTML = S.recent.slice(0, 16).map(n => `<div class=row><span class=${rColor(n)}>${rLabel(n)}</span></div>`).join('') || '<div style="opacity:.6">No spins yet</div>';
  $('sstats').innerHTML = st.settings.stats && S.spins ? `<h4>🔥 HOT</h4><div class=hc>${S.hot.map(([n, c]) => numBadge(n) + `<small>×${c}</small>`).join('') || '-'}</div><h4 style="margin-top:6px">❄️ COLD</h4><div class=hc>${S.cold.map(([n, c]) => numBadge(n) + `<small>${c}</small>`).join('')}</div>
    <div class=pctbar style="margin-top:8px"><div style="width:${S.red}%;background:#c0141e">${S.red}%</div><div style="width:${S.green}%;background:#0e8a3e">${S.green || ''}</div><div style="width:${S.black}%;background:#222">${S.black}%</div></div>
    <div class=pctbar style="margin-top:4px"><div style="width:${S.odd}%;background:#1f56c1">ODD ${S.odd}%</div><div style="width:${S.even}%;background:#6a2c91">EVEN ${S.even}%</div></div>
    <div style="font-size:12px;color:#fffa;margin-top:4px">${S.spins} spins${S.biggest && S.biggest.amt ? ` · biggest win ${esc(S.biggest.name)} +${money(S.biggest.amt)}` : ''}</div>` : ''; }
function renderPlates() { const rev = inReveal(); $('plates').innerHTML = st.players.map(p => { const res = rev && st.last.res ? st.last.res[p.id] : null;
  return `<div data-id="${p.id}" class="plate${p.ready ? ' ready' : ''}${!p.connected || p.sittingOut ? ' away' : ''}${res && res.net > 0 ? ' win' : ''}">${res ? `<div class="wt${res.net > 0 ? '' : ' l'}">${netTxt(res.net)}</div>` : ''}<div class=n>${esc(p.name)}${botTag(p)}</div><div class=c>${money(HFX.hold[p.id] != null ? HFX.hold[p.id] : p.chips)}</div><div class=b>${p.onTable ? money(p.onTable) + ' bet' : p.broke ? 'needs chips' : p.sittingOut ? 'sitting out' : !p.connected ? 'away' : 'no bet'}${p.net ? ` · <span style="color:${p.net > 0 ? '#7dffa6' : '#ff9a9a'}">${netTxt(p.net)}</span>` : ''}</div></div>`; }).join(''); }
function renderInfo() { const tot = st.players.reduce((a, p) => a + p.onTable, 0), betting = st.players.filter(p => p.onTable > 0).length, act = st.players.filter(p => p.connected && !p.sittingOut).length;
  $('hinfo').innerHTML = `<div><small>SPIN</small><b>${st.spinNo + (st.stage === 'spinning' ? 0 : 1)}</b></div><div><small>ON THE LAYOUT</small><b>${money(tot)}</b></div><div><small>PLAYERS BETTING</small><b>${betting}/${act}</b></div><div><small>WHEEL</small><b>${st.settings.wheel === 'us' ? '0 · 00' : 'SINGLE 0'}</b></div>`; }
function renderStage() { const t = now(); let txt, pct = 0;
  if (st.paused) txt = '⏸ PAUSED'; else if (st.stage === 'spinning') txt = 'NO MORE BETS'; else if (t < st.betReadyAt) txt = 'PAYING WINNERS';
  else if (st.betDeadline) { const left = Math.max(0, st.betDeadline - t); txt = 'PLACE YOUR BETS · ' + Math.ceil(left / 1000) + 's'; pct = 100 * left / (st.settings.betSec * 1000); } else txt = 'PLACE YOUR BETS';
  $('stTxt').textContent = txt; $('stBar').style.width = pct + '%'; $('stBar').style.background = pct && pct < 25 ? '#ff5a5a' : '#ffd75a';
  $('spinBtn').disabled = st.stage !== 'betting' || t < st.betReadyAt || st.paused; $('pauseBtn').textContent = st.paused ? '▶ Resume' : '⏸ Pause'; }
function renderWinners() { const rev = inReveal(), box = $('winners');
  if (!rev) { box.classList.remove('on'); $('resBadge').classList.remove('on'); shownRes = null; return; }
  const Ls = st.last; if (shownRes !== Ls.spin) { shownRes = Ls.spin; const res = Ls.res || {}, rows = st.players.map(p => ({ p, r: res[p.id] })).filter(x => x.r).sort((a, b) => b.r.net - a.r.net);
    const colorWord = Ls.color === 'green' ? 'GREEN' : Ls.color.toUpperCase(), n = Ls.n, tags = n === 0 || n === 37 ? 'ZERO' : [colorWord, n % 2 ? 'ODD' : 'EVEN', n <= 18 ? 'LOW' : 'HIGH'].join(' · ');
    $('resBadge').innerHTML = numBadge(n) + `<div class=t>${colorWord}</div>`; $('resBadge').classList.add('on');
    $('wnum').innerHTML = numBadge(n); $('wtitle').textContent = tags; const winners = rows.filter(x => x.r.net > 0);
    $('wlist').innerHTML = winners.length ? winners.slice(0, 8).map(x => `<div class=w><span>${esc(x.p.name)}${botTag(x.p)}</span><b>+${money(x.r.net)}</b></div>`).join('') + (winners.length > 8 ? `<div class=none>+ ${winners.length - 8} more winners</div>` : '') : `<div class=none>${rows.length ? 'No winners this spin' : 'No bets this spin'}</div>`;
    box.classList.add('on'); if (winners.length) RouletteAudio.play(winners.some(x => x.r.straight) ? 'chaching' : 'coins'); }
  const tot = st.betReadyAt - Ls.at; $('wcnt').style.width = Math.max(0, 100 * (st.betReadyAt - now()) / Math.max(1, tot)) + '%'; }
function render() {
  if (!st) return; hTrack(); renderVoicePickers(); RouletteAudio.voice.set(st.settings.voice); renderBots();
  const url = location.host + '/roulette';
  if (st.stage === 'lobby') { show('lobby'); $('url').textContent = url; $('pin').textContent = st.pin; if ($('qr').dataset.pin !== st.pin) { $('qr').src = '/api/qr?u=' + encodeURIComponent(location.origin + '/roulette/j/' + st.pin); $('qr').dataset.pin = st.pin; }
    $('pcount').textContent = st.players.length; $('plist').innerHTML = st.players.map(p => `<span class="${p.connected ? '' : 'off'}">${esc(p.name)}${botTag(p)}<button class=dark onclick="cmd('host:kick',{id:'${p.id}'})">✕</button></span>`).join('');
    const S = st.settings; $('lset').innerHTML = `${S.wheel === 'us' ? 'Double-zero wheel' : 'Single-zero wheel'}${S.partage && S.wheel === 'eu' ? ' · La Partage' : ''} · Min ${money(S.min)} · Max ${money(S.max)} · Starting chips ${money(S.startChips)} · Betting ${S.betSec ? S.betSec + ' s' : 'off'} · Win display ${S.winSec} s · Stats ${S.stats ? 'on' : 'off'} · Tips ${S.tips ? 'on' : 'off'}`; return; }
  if (st.stage === 'gameover') { show('over'); RouletteAudio.ambience(false); const S = st.standings || []; $('wname').textContent = S.length ? S.filter(r => r.rank === 1).map(r => r.name).join(' & ') + ' wins!' : 'Game over';
    $('overInfo').textContent = st.spinNo + ' spins'; $('stand').innerHTML = `<div class=hd><span>PLAYER</span><span>CHIPS · NET</span></div>` + S.map(r => `<div class="${r.rank === 1 ? 'top1' : ''}"><span>#${r.rank} ${esc(r.name)}${botTag(r)}</span><span>${money(r.chips)} · <b class="netcol ${r.net > 0 ? 'netpos' : r.net < 0 ? 'netneg' : 'netzero'}">NET ${netTxt(r.net)}</b></span></div>`).join(''); $('winners').classList.remove('on'); return; }
  show('tbl'); if (!RouletteAudio.muted) RouletteAudio.ambience(true);
  $('pin2').textContent = st.pin; $('url2').textContent = url; if ($('qr2').dataset.pin !== st.pin) { $('qr2').src = '/api/qr?u=' + encodeURIComponent(location.origin + '/roulette/j/' + st.pin); $('qr2').dataset.pin = st.pin; }
  $('statsBtn').classList.toggle('on2', !!st.settings.stats); $('tipsBtn').classList.toggle('on2', !!st.settings.tips); $('sndBtn').textContent = RouletteAudio.muted ? '🔇' : '🔊';
  const w = ensureWheel(); w.offset = offset; w.setType(st.settings.wheel);
  if (st.stage === 'spinning' && st.spin) w.start(st.spin, offset); else if (!w.spin) w.settle(st.last ? st.last.n : null, inReveal());
  layout(); renderBoard(); renderTrack(); renderSide(); renderPlates(); renderInfo(); renderStage(); renderWinners();
  $('hlog').textContent = (st.log || []).slice(-3).reverse().join('   ·   ');
  dvTick(st, RouletteAudio);
}
let lastK = ''; setInterval(() => { if (!st || st.stage === 'lobby' || st.stage === 'gameover') return; renderStage(); dvTick(st, RouletteAudio); if (inReveal() && st.last && HFX.spin !== st.last.spin) hStart(st.last); else if (!inReveal() && HFX.spin != null) { HFX.spin = null; hReset(); renderBoard(); renderPlates(); } const k = st.stage + ':' + !!inReveal(); if (k !== lastK) { lastK = k; render(); } else if (inReveal()) renderWinners(); }, 250);

// ---- round 2: payout animation on the host screen, timed to the win-display window ----
const HFX = { spin: null, keep: null, hold: {}, buy: {}, timers: [] };
const hLater = (fn, ms) => HFX.timers.push(setTimeout(fn, ms));
function hReset() { HFX.timers.forEach(clearTimeout); HFX.timers = []; $('winners').classList.remove('fxhide'); RFx.clearAll(); HFX.keep = null; HFX.hold = {}; document.querySelectorAll('.rbet.sweep').forEach(e => e.classList.remove('sweep')); document.querySelectorAll('.plate.fxwin').forEach(e => e.classList.remove('fxwin')); }
const hPlate = id => [...document.querySelectorAll('#plates .plate')].find(d => d.dataset.id === id);
function hSpot(key) { if (!L) return null; const e = L.chips.querySelector('.rbet[data-key="' + key + '"]'); if (e) return RFx.center(e); const a = RLayout.anchor(L.vert, key, L.wheel); if (!a) return null; const r = L.el.getBoundingClientRect(); return { x: r.left + a.x * L.k, y: r.top + a.y * L.k }; }
function hDealer() { const w = $('wcv'); const r = w.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
function hTrack() { if (!st) return; const game = st.stage !== 'lobby' && st.stage !== 'gameover';
  for (const p of st.players) { const b = HFX.buy[p.id]; if (game && b && p.buyins > b.n && p.chips > b.c && L) setTimeout(() => hTopUp(p.id, p.chips - b.c), 0); HFX.buy[p.id] = { n: p.buyins, c: p.chips }; } }
function hTopUp(id, amount) { const p = st.players.find(x => x.id === id), d = hPlate(id); if (!p || !d) return; const to = p.chips, from = to - amount; HFX.hold[id] = from; renderPlates(); window.__hTop = (window.__hTop || 0) + 1;
  const b = RFx.center(hPlate(id)); RFx.stream(hDealer(), b, amount, { delay: 100, max: 7, onFirstLand: () => { const dd = hPlate(id), cc = dd && dd.querySelector('.c'); RFx.count(cc, from, to, 900, () => { delete HFX.hold[id]; renderPlates(); }); if (dd) { RFx.pop(dd, '+' + money(amount), 'top'); dd.classList.add('fxwin'); hLater(() => { const x = hPlate(id); if (x) x.classList.remove('fxwin'); }, 2000); } } }); RouletteAudio.play('chipStack', { vol: .5 });
  setTimeout(() => { if (HFX.hold[id] != null) { delete HFX.hold[id]; renderPlates(); } }, 3500); }
function hStart(L0) { HFX.spin = L0.spin; hReset(); const left = st.betReadyAt - now(); if (left < 900) return;
  const keep = { agg: {}, win: {}, lose: {} }; for (const id in L0.res || {}) for (const l of L0.res[id].lines) { const a = keep.agg[l.k] || (keep.agg[l.k] = { amt: 0, n: 0 }); a.amt += l.amt; a.n++; if (l.out === 'win') keep.win[l.k] = 1; else if (l.out === 'lose') keep.lose[l.k] = 1; }
  HFX.keep = keep; window.__hfxRuns = (window.__hfxRuns || 0) + 1;
  for (const p of st.players) { const r = L0.res && L0.res[p.id]; if (!r) continue; let gain = 0; for (const l of r.lines) gain += l.out === 'lose' ? 0 : Math.max(0, l.amt + l.win); if (gain > 0) HFX.hold[p.id] = Math.max(0, p.chips - gain); }
  renderBoard(); renderPlates();
  hLater(() => { $('winners').classList.add('fxhide'); hPayout(L0); }, Math.min(2400, left * .38));
}
function hPayout(L0) { if (!L || !st.last || st.last.spin !== L0.spin || !HFX.keep) return; renderBoard();
  const dealer = hDealer(), res = L0.res || {}, loserKeys = new Set(), winners = [];
  for (const id in res) { const r = res[id]; if (r.lines.some(l => l.out === 'win')) winners.push(id); for (const l of r.lines) if (l.out === 'lose') loserKeys.add(l.k); }
  for (const k of Object.keys(HFX.keep.win)) loserKeys.delete(k);
  let i = 0; if (loserKeys.size) RFx.dealerTag(dealer.x, dealer.y);
  for (const k of loserKeys) { const a = hSpot(k); if (!a) continue; RFx.stream(a, dealer, HFX.keep.agg[k].amt, { delay: i * 90, max: 3, ms: 800, cls: 'lost', sound: i === 0 }); const el = L.chips.querySelector('.rbet[data-key="' + k + '"]'); if (el) hLater(() => el.classList.add('sweep'), i * 90 + 300); i++; }
  if (loserKeys.size) RouletteAudio.play('chips2', { vol: .45 });
  const t1 = loserKeys.size ? 750 : 200, winKeys = Object.keys(HFX.keep.win);
  winKeys.forEach((k, j) => hLater(() => { const a = hSpot(k); if (!a) return; let tot = 0; for (const id in res) for (const l of res[id].lines) if (l.k === k && l.out === 'win') tot += l.win; RFx.burst(a.x, a.y, '+' + money(tot), tot >= 10000); RFx.stream(dealer, a, tot, { max: 4, ms: 700 }); }, t1 + j * 200));
  if (winKeys.length) RouletteAudio.play('coins', { vol: .55 });
  const t2 = t1 + winKeys.length * 200 + 850;
  winners.forEach((id, j) => hLater(() => { const d = hPlate(id), r = res[id]; if (!d) return; const b = RFx.center(d); let end = 0;
    r.lines.filter(l => l.out === 'win').forEach((l, q) => { const a = hSpot(l.k); if (!a) return; end = Math.max(end, RFx.stream(a, b, l.amt + l.win, { delay: q * 80, max: 5, ms: 850 })); });
    const p = st.players.find(x => x.id === id), to = p ? p.chips : 0, from = HFX.hold[id] != null ? HFX.hold[id] : to;
    hLater(() => { const dd = hPlate(id); if (!dd) return; const cc = dd.querySelector('.c'); RFx.count(cc, from, to, 800, () => { delete HFX.hold[id]; renderPlates(); }); RFx.pop(dd, '+' + money(r.net > 0 ? r.net : to - from), r.net > 0 ? '' : 'top'); dd.classList.add('fxwin'); RouletteAudio.play('chipStack', { vol: .6 }); hLater(() => { const x = hPlate(id); if (x) x.classList.remove('fxwin'); }, 2200); }, Math.max(400, end - 250)); }, t2 + j * 160));
  if (winners.length) hLater(() => { winKeys.forEach(k => { const el = L.chips.querySelector('.rbet[data-key="' + k + '"]'); if (el) el.classList.add('sweep'); }); }, t2 + 250);
  hLater(() => { HFX.keep = null; HFX.hold = {}; document.querySelectorAll('.rbet.sweep').forEach(e => e.classList.remove('sweep')); renderBoard(); renderPlates(); }, Math.max(1500, st.betReadyAt - now() - 150));
}
