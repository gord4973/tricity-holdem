// Tricity Craps - host screen (TV / iPad): lobby, 3D table, plates for up to 20 players, banners, stats, tips.
const V = document.querySelector('meta[name=craps-v]').content;
const s = io('/craps'); let st = null, PIN = localStorage.getItem('crapsHostPin'), offset = 0, scene = null, sceneP = null, animSeq = 0, shownSeq = null, lobbyVoice = localStorage.getItem('crapsVoiceSel') || 'm1', lastPoint;
const pwv = () => sessionStorage.getItem('holdemPw') || $('pw').value;
function show(id) { ['login', 'lobby', 'tbl', 'over'].forEach(x => $(x).classList.toggle('hidden', x !== id)); if (window.CrapsInstall) CrapsInstall.onScreen(id); }
if (PIN) { $('resumeBox').classList.remove('hidden'); $('rpin').textContent = '#' + PIN; }
function create() { s.emit('host:create', { pw: $('pw').value, min: $('mn').value, odds: $('od').value, startChips: $('sc').value, betSec: $('bt').value, winSec: $('wt').value, stats: $('ston').checked, tips: $('tipon').checked, voice: lobbyVoice, buyIn: { on: $('bion').checked, amount: $('biamt').value, email: $('biemail').value } }, r => {
  if (r.error) return $('lerr').textContent = r.error; sessionStorage.setItem('holdemPw', $('pw').value); PIN = r.pin; localStorage.setItem('crapsHostPin', PIN); }); }
function resume() { s.emit('host:resume', { pw: pwv(), pin: PIN }, r => { if (r.error) { $('lerr').textContent = r.error === 'Game not found' ? 'That table has closed (server restarted). Open a new one.' : r.error; $('resumeBox').classList.add('hidden'); localStorage.removeItem('crapsHostPin'); } else sessionStorage.setItem('holdemPw', pwv()); }); }
s.on('connect', () => { if (PIN && sessionStorage.getItem('holdemPw')) resume(); });
function cmd(ev, o = {}) { s.emit(ev, o, r => { if (r && r.error) toast(r.error); }); }
function addBot(level) { cmd('host:addBot', { level }); }
// dealer voice picker (lobby + mid-game modal): Off + 4 female + 4 male, each with a preview
function voiceList() { return (window.CRAPS_VOICE && CRAPS_VOICE.voices) || []; }
function voiceName(id) { const v = voiceList().find(v => v.id === id); return v ? v.name : 'Off'; }
function voicePicker(sel) { const b = (id, nm, sub) => `<div class="vopt${id === sel ? ' on' : ''}" onclick="pickVoice('${id}')"><div><b>${nm}</b><small>${sub}</small></div>${id === 'off' ? '' : `<button class=vprev onclick="event.stopPropagation();CrapsAudio.voice.preview('${id}')">▶</button>`}</div>`;
  const V = voiceList(); return `<div class=vgrid>${['female', 'male'].map(g => `<div class=vcol><div class=vhd>${g === 'female' ? '♀ Female' : '♂ Male'}</div>${V.filter(v => v.gender === g).map(v => b(v.id, v.name, v.desc)).join('')}</div>`).join('')}</div>${b('off', '🔇 Off', 'No dealer calls')}`; }
function pickVoice(id) { if (st && st.stage) { cmd('host:voice', { voice: id }); } lobbyVoice = id; localStorage.setItem('crapsVoiceSel', id); if (id !== 'off') CrapsAudio.voice.preview(id); renderVoicePickers(); }
function renderVoicePickers() { const sel = st && st.settings ? st.settings.voice : lobbyVoice; for (const k of ['vpLobby', 'vpModal']) { const e = $(k); if (e && e._sel !== sel) { e.innerHTML = voicePicker(sel); e._sel = sel; } } }
function openVoice() { $('voiceModal').classList.remove('hidden'); renderVoicePickers(); }
function toggleSound() { const m = CrapsAudio.toggle(); if (!m && st && st.stage !== 'lobby') CrapsAudio.ambience(true); render(); }
setInterval(() => fetch('/healthz').catch(() => {}), 240000);
s.on('state', x => { st = x; offset = Date.now() - x.serverNow; render(); });
s.on('disconnect', () => toast('Reconnecting…'));
const fontsReady = Promise.all(['900 20px "Playfair Display"', '700 20px Oswald', '600 20px Oswald'].map(f => document.fonts.load(f).catch(() => {})));
function ensureScene() { if (sceneP) return sceneP; sceneP = fontsReady.then(() => import('/craps/dice3d.js?v=' + V)).then(M => { scene = new M.CrapsScene($('stage'), { mode: 'host', layoutCanvas: true, onEvent: onSceneEvent }); window.__scene = scene; render(); return scene; })
  .catch(e => { console.error(e); toast('3D table could not start on this screen'); }); return sceneP; }
function onSceneEvent(k, d) {
  if (k === 'throw') { CrapsAudio.play('shake', { vol: .8 }); setTimeout(() => CrapsAudio.play('whoosh'), 380); }
  else if (k === 'hit') CrapsAudio.hit(d.kind, d.v);
  else if (k === 'slowmo') CrapsAudio.play('ooh', { vol: .35 });
  else if (k === 'settle') { const r = $('reveal'); r.textContent = d.d[0] + d.d[1]; r.className = ''; void r.offsetWidth; r.className = 'go'; CrapsAudio.play('land', { vol: .6 }); dvSettle(animSeq, d.d, !(st && st.point)); }
}
// ---- player plates around the rail (bottom row of up to 10, then right and left sides) ----
function platePos(n, W, H) { const pos = [], bottom = Math.min(n, 10), side = Math.max(0, n - 10), right = Math.ceil(side / 2), left = side - right, pw = Math.min(150, Math.max(92, W / Math.max(6.5, bottom + .6))), ph = pw * .5;
  for (let i = 0; i < bottom; i++) pos.push({ x: W * (bottom === 1 ? .5 : .06 + .88 * i / (bottom - 1)), y: H - ph - 10 });
  for (let i = 0; i < right; i++) pos.push({ x: W - pw / 2 - 8, y: H - ph * 2.6 - (i * (H * .55) / Math.max(1, right)) });
  for (let i = 0; i < left; i++) pos.push({ x: pw / 2 + 8, y: H * .22 + (i * (H * .55) / Math.max(1, left)) });
  return { pos, pw, ph }; }
function renderPlates(x) { const W = innerWidth, H = innerHeight, { pos, pw } = platePos(x.players.length, W, H), el = $('plates'); el.style.setProperty('--pw', pw + 'px'); el.style.setProperty('--pf', Math.max(11, pw / 9.5) + 'px'); document.body.style.setProperty('--rowh', pw * .55 + 'px');
  const keep = {}; el.querySelectorAll('.plate').forEach(d => keep[d.dataset.id] = d);
  x.players.forEach((p, i) => { let d = keep[p.id]; if (!d) { d = document.createElement('div'); d.className = 'plate'; d.dataset.id = p.id; el.appendChild(d); } delete keep[p.id];
    const sh = x.shooterId === p.id, tag = sh ? '<span class=tag>🎲 SHOOTER</span>' : !p.connected || p.sittingOut ? '<span class="tag away">AWAY</span>' : p.ready && x.stage === 'betting' ? '<span class="tag rdy">✓</span>' : '';
    const bi = x.buyIn && x.buyIn.on && !p.bot ? `<span class="pay ${p.paid >= p.buyins ? 'ok' : p.sent ? 'pending' : 'none'}">${p.paid >= p.buyins ? '✓' : '$'}${p.buyins > 1 ? '×' + p.buyins : ''}</span>` : '';
    const html = `${tag}<div class=nm>${p.bot ? '🤖 ' : ''}${esc(p.name)}${bi}</div><div class=ch>${money(p.chips)}${p.onTable ? ` <span style="color:#ffe6a8;font-weight:600">+${money(p.onTable)} bet</span>` : ''}</div><div class="nt ${p.net > 0 ? 'up' : p.net < 0 ? 'dn' : ''}">${p.bot ? LVL[p.bot] + ' · ' : ''}net ${netTxt(p.net)}${p.buyins > 1 ? ` · ${p.buyins} buy-ins` : ''}</div>`;
    if (d._h !== html) { const fl = d.querySelector('.float'); d.innerHTML = html; if (fl) d.appendChild(fl); d._h = html; }
    d.className = 'plate' + (sh ? ' shooter' : '') + (p.broke ? ' broke' : ''); d.style.left = pos[i].x + 'px'; d.style.top = pos[i].y + 'px'; d.onclick = () => { if (confirm(`Remove ${p.name} from the table?`)) cmd('host:kick', { id: p.id }); }; });
  for (const id in keep) keep[id].remove(); }
function floatOn(id, net) { const d = document.querySelector(`.plate[data-id="${id}"]`); if (!d) return; const f = document.createElement('div'); f.className = 'float' + (net < 0 ? ' neg' : ''); f.textContent = netTxt(net); d.appendChild(f); setTimeout(() => f.remove(), 7700); }
window.BURST_BOTTOM = 120; // keep burst labels above the player plates
function flyChips(id, net, src) { const d = document.querySelector(`.plate[data-id="${id}"]`); if (!d || !scene) return; const from = src || scene.worldToScreen(0, .3, -5), r = d.getBoundingClientRect(), n = Math.min(9, 3 + Math.floor(Math.log10(Math.max(1, net / 100)) * 2)), pl = st.players.find(q => q.id === id);
  const tag = document.createElement('div'); tag.className = 'flytag'; tag.innerHTML = `${esc(pl ? pl.name : '')} <b>+${money(net)}</b>`; tag.style.left = from.x + 'px'; tag.style.top = from.y + 'px'; document.body.appendChild(tag);
  requestAnimationFrame(() => requestAnimationFrame(() => { tag.style.transform = `translate(calc(-50% + ${r.left + r.width / 2 - from.x}px),${r.top - 34 - from.y}px)`; })); setTimeout(() => { d.classList.remove('won'); void d.offsetWidth; d.classList.add('won'); CrapsAudio.play('chipStack', { vol: .45 }); }, 950); LINGER.push(tag);
  for (let i = 0; i < n; i++) setTimeout(() => { const c = document.createElement('div'); c.className = 'flychip'; c.innerHTML = chipHTML(CHIPS[Math.min(4, Math.floor(Math.log10(Math.max(1, net / 100)) + (i % 2)))]); c.style.left = from.x - 17 + 'px'; c.style.top = from.y - 17 + 'px'; document.body.appendChild(c);
    requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transform = `translate(${r.left + r.width / 2 - from.x + (Math.random() - .5) * 30}px,${r.top + 8 - from.y}px) rotate(${Math.random() * 360}deg)`; })); setTimeout(() => { c.style.opacity = 0; if (i === 0) CrapsAudio.play("chips", { vol: .5, rate: .9 + Math.random() * .2 }); }, 1150); setTimeout(() => c.remove(), 1500); }, i * 90); }
function banners(list) { const b = $('banners'); b.innerHTML = ''; list.forEach((x, i) => { const d = document.createElement('div'); d.className = 'bnr hold ' + x.c; d.innerHTML = `${esc(x.t)}${x.sub ? `<small>${x.sub}</small>` : ''}`; d.style.animationDelay = i * .45 + 's'; b.appendChild(d); }); clearTimeout(b._t); }
function endCelebration() { clearLinger(); const b = $('banners'); [...b.children].forEach(c => c.classList.add('out')); clearTimeout(b._t); b._t = setTimeout(() => { b.innerHTML = ''; }, 460); if (scene) scene.clearFlash && scene.clearFlash(); document.querySelectorAll('.plate.won').forEach(p => p.classList.remove('won')); }
function onResult(x) { const r = x.lastRoll; if (!r) return; clearLinger(); banners(rollBanners(r)); dvResult(x); const ev = k => r.events.some(e => e.k === k);
  if (ev('sevenOut')) { CrapsAudio.play('aww', { vol: .8 }); CrapsAudio.play('sevenOut'); } else if (ev('pointMade') || (r.comeOut && (r.t === 7 || r.t === 11))) { CrapsAudio.play('fanfare'); } else if (ev('pointSet')) CrapsAudio.play('point'); else if (ev('craps')) CrapsAudio.play('groan', { vol: .6 });
  // 1) dice close-up + banner, 2) camera back home: every winning bet explodes (staggered) with its total, losers dim, 3) chips fly from each winning spot to the player's plate
  const winL = {}, loseL = {}, spotKey = s => /^(c|co)(\d+)$/.test(s) ? 'c' + s.replace(/^\D+/, '') : /^(d|do)(\d+)$/.test(s) ? 'd' + s.replace(/^\D+/, '') : s, winT = {}, lose = new Set(); let wn = 0;
  for (const [id, res] of Object.entries(r.results || {})) { if (res.net) setTimeout(() => floatOn(id, res.net), res.net > 0 ? 4300 : 2400); for (const l of res.lines) { const k = spotKey(l.s); if (l.out === 'win') { winT[k] = (winT[k] || 0) + l.net; winL[k] = winL[k] || l; } else if (l.out === 'lose') { lose.add(k); loseL[k] = loseL[k] || l; } }
    if (res.net > 0) { const k = wn++, w = res.lines.filter(l => l.out === 'win').sort((a, b) => b.net - a.net)[0]; setTimeout(() => flyChips(id, res.net, w && scene ? scene.spotToScreen(spotKey(w.s)) : null), 3400 + k * 220); } }
  for (const k of Object.keys(winT)) lose.delete(k);
  setTimeout(() => { if (!scene) return; scene.flash([...lose].map(k => [k, 'lose'])); if (st.settings.tips) [...lose].slice(0, 6).forEach(k => { const p = scene.spotToScreen(k); if (p) lossLabel(p.x, p.y + 26, whyText(loseL[k], r)); }); Object.entries(winT).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([k, v], i) => setTimeout(() => { const p = scene.spotToScreen(k); scene.flash([[k, 'win']], 'hold'); if (p) winBurst(p.x, p.y, '+' + money(v), v >= 10000, whyText(winL[k], r)); CrapsAudio.play(i % 2 ? 'coin' : 'coins', { vol: .55 }); }, i * 240)); }, 2300); if (r.paid > 0) setTimeout(() => CrapsAudio.play('chipStack', { vol: .5 }), 500); }
function hostTip(x) { if (!x.settings.tips || x.stage === 'lobby' || x.stage === 'gameover') return ''; const sh = x.players.find(p => p.id === x.shooterId);
  if (x.stage === 'rolling') return `<b>${esc(x.rolling.shooterName)}</b> is throwing. All bets are locked until the dice stop.`;
  if (!x.point) return `<b>Come-out roll.</b> Pass Line: 7 or 11 wins, 2, 3 or 12 loses. Any other number becomes the Point. ${sh ? `${esc(sh.name)} is the shooter.` : ''}`;
  return `<b>The point is ${x.point}.</b> ${esc(sh ? sh.name : 'The shooter')} keeps rolling: a ${x.point} wins the Pass Line (${POINT_ODDS[x.point]}% chance), a 7 is "seven out". Place bets and Come bets are working.`; }
function openBots() { $('botsModal').classList.remove('hidden'); render(); }
function openBuyins() { const b = st.buyIn; $('ebion').checked = b.on; $('ebiamt').value = b.on ? b.cents / 100 : 5; $('ebiemail').value = b.on ? b.email : ''; $('bierr').textContent = ''; $('biModal').classList.remove('hidden'); render(); }
function saveBi() { const S = st.settings; s.emit('host:settings', { min: S.min / 100, odds: S.odds, startChips: S.startChips / 100, betSec: S.betSec, winSec: S.winSec, voice: S.voice, buyIn: { on: $('ebion').checked, amount: $('ebiamt').value, email: $('ebiemail').value } }, r => { if (r && r.error) return $('bierr').textContent = r.error; $('biModal').classList.add('hidden'); }); }
function openTimers() { const S = st.settings; $('btLive').value = String(S.betSec); $('wtLive').value = String(S.winSec || 7); $('timerModal').classList.remove('hidden'); }
function saveTimers() { const S = st.settings, bi = st.buyIn || {}; s.emit('host:settings', { min: S.min / 100, odds: S.odds, startChips: S.startChips / 100, betSec: $('btLive').value, winSec: $('wtLive').value, voice: S.voice, stats: S.stats, tips: S.tips, buyIn: { on: !!bi.on, amount: (bi.cents || 500) / 100, email: bi.email || '' } }, r => { if (r && r.error) return; $('timerModal').classList.add('hidden'); }); }
function playerRows(x, withBuy) { return x.players.map(p => `<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;background:#ffffff12;margin:4px 0;font-size:16px"><span style="flex:1">${esc(p.name)}${botTag(p)} <small style="color:#fffa">${money(p.chips + p.onTable)}</small></span>
  ${withBuy && !p.bot ? `<span class="pay ${p.paid >= p.buyins ? 'ok' : p.sent ? 'pending' : 'none'}">${p.paid}/${p.buyins} paid${p.sent && p.paid < p.buyins ? ' · sent' : ''}</span>${p.paid < p.buyins ? `<button class=green onclick="cmd('host:confirm',{id:'${p.id}',on:true})">Confirm</button>` : `<button class=dark onclick="cmd('host:confirm',{id:'${p.id}',on:false})">Undo</button>`}` : ''}
  <button class=red onclick="if(confirm('Remove ${esc(p.name).replace(/'/g, '')}?'))cmd('host:kick',{id:'${p.id}'})">✕</button></div>`).join(''); }
function render() { const x = st; if (!x) return; $('rulesBody').innerHTML = rulesHTML(x);
  for (const [b, on, l] of [['statsBtn', x.settings.stats, '📊 Stats'], ['tipsBtn', x.settings.tips, '💡 Tips']]) { $(b).innerHTML = l.slice(0, 2) + `<span class=lb>${l.slice(2)}</span>` + (on ? ' ON' : ' off'); $(b).className = on ? 'green' : 'dark'; }
  $('sndBtn').textContent = CrapsAudio.muted ? '🔇' : '🔊'; if ($('winBtn')) $('winBtn').innerHTML = '⏱<span class=lb> Win ' + (x.settings.winSec || 7) + 's</span>'; $('voiceBtn').textContent = '🗣 ' + voiceName(x.settings.voice); CrapsAudio.voice.set(x.settings.voice); renderVoicePickers();
  $('botList').innerHTML = playerRows(x, false); const bi = x.buyIn;
  $('biBody').innerHTML = bi.on ? `<p>Buy-in <b>${money(bi.cents)}</b> per buy-in · e-Transfer to <b>${esc(bi.email)}</b> · ${bi.confirmed}/${bi.buyins} confirmed · Pot <b>${money(bi.pot)}</b></p>${playerRows({ players: x.players.filter(p => !p.bot) }, true)}` : '<p>Buy-in tracking is off.</p>';
  const join = location.host + '/craps', jurl = location.origin + '/craps/j/' + x.pin;
  if (x.stage === 'lobby') { show('lobby'); $('url').textContent = join; $('pin').textContent = x.pin; if ($('qr')._u !== jurl) { $('qr').src = '/api/qr?u=' + encodeURIComponent(jurl); $('qr')._u = jurl; } $('pcount').textContent = x.players.length;
    $('plist').innerHTML = x.players.map(p => `<span class="${p.connected ? '' : 'off'}">${esc(p.name)}${botTag(p)}${bi.on && !p.bot ? `<span class="pay ${p.paid >= p.buyins ? 'ok' : p.sent ? 'pending' : 'none'}">${p.paid >= p.buyins ? 'Paid' : p.sent ? 'Sent' : 'Not paid'}</span>${p.paid >= p.buyins ? `<button class=dark onclick="cmd('host:confirm',{id:'${p.id}',on:false})">Undo</button>` : `<button class=green onclick="cmd('host:confirm',{id:'${p.id}',on:true})">Confirm</button>`}` : ''}<button class=red onclick="cmd('host:kick',{id:'${p.id}'})">✕</button></span>`).join('') || '<span style="opacity:.6">Waiting for players…</span>';
    $('bistat').innerHTML = bi.on ? `💵 Buy-in ${money(bi.cents)} · e-Transfer to <b>${esc(bi.email)}</b> · ${bi.confirmed}/${bi.buyins} confirmed · Pot <b>${money(bi.pot)}</b>${bi.unpaid ? ' <span style="color:#ffd23c">- Start unlocks when everyone is confirmed (or removed)</span>' : ''} <button class=ghost style="font-size:13px;padding:4px 10px" onclick=openBuyins()>Edit</button>` : `<button class=ghost style="font-size:13px;padding:4px 10px" onclick=openBuyins()>💵 Buy-in tracking: off - set up</button>`;
    const S = x.settings; $('lset').innerHTML = `Table ${money(S.min)} min · odds ${({ '2': '2x', '345': '3-4-5x', '5': '5x', '10': '10x' })[S.odds]} · ${money(S.startChips)} in chips each · shooter timer ${S.betSec ? S.betSec + ' s' : 'off'} · win display ${S.winSec || 7} s · stats ${S.stats ? 'on' : 'off'} · tips ${S.tips ? 'on' : 'off'}`;
    $('startBtn').disabled = !x.players.length || (bi.on && bi.unpaid > 0); return; }
  if (x.stage === 'gameover') { show('over'); const top = x.standings[0]; $('wname').textContent = top ? `${top.name} ${x.standings.filter(r => r.rank === 1).length > 1 ? 'tie for the lead' : 'wins the table!'}` : 'Game over';
    $('bipot').innerHTML = bi.on && bi.pot ? `<div class=potline>💵 Buy-in pot ${money(bi.pot)}${bi.payTo ? ` - pay to <b>${esc(bi.payTo)}</b>` : ''}${bi.botWinner ? `<br><small>🤖 ${esc(bi.botWinner)} (computer) finished on top, so the pot goes to the best human.</small>` : ''}</div>` : '';
    $('stand').innerHTML = x.standings.map(r => `<div class="${r.rank === 1 ? 'top1' : ''}"><span>${['🥇', '🥈', '🥉'][r.rank - 1] || r.rank + '.'} ${esc(r.name)}</span><span>${money(r.chips)} · <b style="color:${r.net >= 0 ? '#7dffa6' : '#ff8a8a'}">${netTxt(r.net)}</b>${r.buyins > 1 ? ` · ${r.buyins} buy-ins` : ''}</span></div>`).join(''); CrapsAudio.ambience(false); return; }
  show('tbl'); ensureScene(); CrapsAudio.ambience(true);
  $('pin2').textContent = x.pin; $('pin3').textContent = x.pin; $('url2').textContent = join; if ($('qr2')._u !== jurl) { $('qr2').src = '/api/qr?u=' + encodeURIComponent(jurl); $('qr2')._u = jurl; }
  $('potPill').classList.toggle('hidden', !bi.on); $('pot2').textContent = bi.on ? money(bi.pot) : '';
  $('pointTxt').innerHTML = x.point ? `<span class="puckmini on">ON</span><b>${x.point}</b>` : `<span class="puckmini off">OFF</span><b style="font-size:16px">COME-OUT</b>`;
  const sh = x.players.find(p => p.id === x.shooterId); $('shooterTxt').innerHTML = sh ? `${esc(sh.name)}${x.shooterRolls ? ` <small style="display:inline;color:#fffa">· ${x.shooterRolls} rolls</small>` : ''}` : '-';
  $('pauseBtn').innerHTML = x.paused ? '▶<span class=lb> Resume</span>' : '⏸<span class=lb> Pause</span>'; $('pauseBtn').className = x.paused ? 'green' : 'gold'; $('biBtn').classList.toggle('green', bi.on);
  $('side').innerHTML = x.settings.stats ? statsHTML(x, innerHeight < 700) : ''; if (scene) scene.setInset(x.settings.stats && innerWidth > innerHeight ? $('side').offsetWidth + 10 : 0); const tip = hostTip(x); $('hostTip').innerHTML = tip ? `<div class=tip>${tip}</div>` : ''; $('ticker').innerHTML = x.log.slice(-3).map(esc).join('<br>');
  renderPlates(x); tick();
  if (scene) { // dice + puck + chips
    if (x.stage === 'rolling' && x.rolling && animSeq !== x.rolling.seq) { animSeq = x.rolling.seq; dvRollStart(animSeq); const el = Math.max(0, (Date.now() - offset - x.rolling.at) / 1000); scene.roll(x.rolling.d, { seed: x.rolling.seed, power: x.rolling.power, angle: x.rolling.angle, budget: x.rolling.ms / 1000 - .7, elapsed: el }); }
    if (x.stage !== 'rolling') { scene.setPuck(x.point); if (lastPoint !== x.point && lastPoint !== undefined) CrapsAudio.play('chips2', { vol: .4 }); lastPoint = x.point; }
    if (x.stage !== 'rolling' || !scene.play) scene.setBets(x.players);
    if (shownSeq === null) { shownSeq = x.lastRoll ? x.lastRoll.seq : 0; if (x.lastRoll && x.stage !== 'rolling') scene.showDice(x.lastRoll.d, x.lastRoll.seq); }
    if (x.lastRoll && x.lastRoll.seq !== shownSeq && x.stage !== 'rolling') { shownSeq = x.lastRoll.seq; scene.endRoll(1.0); onResult(x); } }
}
function tick() { const x = st; if (!x || x.stage === 'lobby' || x.stage === 'gameover') return; const now = Date.now() - offset; dvTick(x, now); { const paying = x.stage === 'betting' && !x.paused && now < x.throwReadyAt - 100, bar = $('payingBar'); if (bar) { bar.classList.toggle('on', paying); if (paying) $('payTxt').textContent = `💰 Paying winners · bets open in ${Math.ceil((x.throwReadyAt - now) / 1000)}s`; } if (!paying && (LINGER.length || [...$('banners').children].some(c => !c.classList.contains('out')))) endCelebration(); } let l = 'THROW', v = '–';
  if (x.paused) { l = 'PAUSED'; v = '⏸'; } else if (x.stage === 'rolling') { l = 'DICE'; v = '🎲'; } else if (now < x.throwReadyAt) { l = 'PAYING'; v = '💰'; } else if (x.throwDeadline) { v = Math.max(0, Math.ceil((x.throwDeadline - now) / 1000)) + 's'; } else v = 'ready';
  $('clkl').textContent = l; $('clk').textContent = v; }
setInterval(tick, 250); addEventListener('resize', () => st && render());
renderVoicePickers();
