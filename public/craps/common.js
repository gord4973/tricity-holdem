// Tricity Craps - shared client helpers (host + phones). Play money only.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = c => { const neg = c < 0; c = Math.abs(Math.round(c)); const s = '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return neg ? '−' + s : s; };
const netTxt = n => n > 0 ? '+' + money(n) : n < 0 ? money(n) : '$0';
function toast(m, cls = '') { let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); } t.className = 'toast show ' + cls; t.textContent = m; clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', 2600); }
const LVL = { beginner: 'Beginner', regular: 'Regular', pro: 'Pro', highroller: 'High Roller' };
const botTag = p => p && p.bot ? `<span class="botb ${p.bot}">🤖 ${LVL[p.bot]}</span>` : '';
const CHIPS = [{ v: 100, l: '1', c: 'c1' }, { v: 500, l: '5', c: 'c5' }, { v: 2500, l: '25', c: 'c25' }, { v: 10000, l: '100', c: 'c100' }, { v: 50000, l: '500', c: 'c500' }];
function breakChips(c) { const out = []; for (const d of [...CHIPS].reverse()) { const n = Math.floor(c / d.v); for (let i = 0; i < n; i++) out.push(d); c -= n * d.v; } return out; }
const chipHTML = (d, cls = '') => `<span class="chip ${d.c} ${cls}"><b>${d.l}</b></span>`;
function stackHTML(c, max = 6) { const ch = breakChips(c).slice(0, max).reverse(); return `<span class=stack>${ch.map((d, i) => `<span class="chip ${d.c}" style="--i:${i}"><b>${d.l}</b></span>`).join('')}</span>`; }
const DIEPIP = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieHTML = (v, cls = '') => `<span class="die2d ${cls}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<i${DIEPIP[v].includes(k) ? ' class=on' : ''}></i>`).join('')}</span>`;
// what every bet is, in plain words (used by the tips and the bet sheet)
const BET = {
  pass: { n: 'Pass Line', pays: '1 to 1', e: 1.41, d: 'The classic bet. On the come-out roll 7 or 11 wins and 2, 3 or 12 loses. Any other number becomes the Point - then you win if the Point rolls again before a 7.' },
  dp: { n: "Don't Pass", pays: '1 to 1', e: 1.36, d: "The opposite of Pass: 2 or 3 wins, 7 or 11 loses, 12 is a tie. After a Point is set you win if a 7 comes before the Point." },
  po: { n: 'Pass Line Odds', pays: 'True odds', e: 0, d: 'Extra bet behind your Pass Line once a Point is set. Pays true odds (2:1 on 4/10, 3:2 on 5/9, 6:5 on 6/8) - the only bet with no house edge!' },
  dpo: { n: 'Lay Odds', pays: 'True odds', e: 0, d: "Extra bet behind Don't Pass. You win it if a 7 comes before the Point. No house edge." },
  come: { n: 'Come', pays: '1 to 1', e: 1.41, d: 'Like a fresh Pass Line bet in the middle of a roll: 7 or 11 wins now, 2/3/12 loses, anything else moves your chips to that number, which must roll again before a 7.' },
  dc: { n: "Don't Come", pays: '1 to 1', e: 1.36, d: "Like Don't Pass in the middle of a roll: 2 or 3 wins, 7 or 11 loses, 12 ties, other numbers move your chips behind that number - then a 7 wins." },
  field: { n: 'Field', pays: '1:1 (2 pays 2:1, 12 pays 3:1)', e: 2.78, d: 'One-roll bet: wins if the next roll is 2, 3, 4, 9, 10, 11 or 12. Loses on 5, 6, 7 or 8.' },
  p4: { n: 'Place 4', pays: '9 to 5', e: 6.67, d: 'Wins every time a 4 rolls before a 7. Stays up after a win. Off on the come-out roll.' }, p10: { n: 'Place 10', pays: '9 to 5', e: 6.67, d: 'Wins every time a 10 rolls before a 7. Stays up after a win. Off on the come-out roll.' },
  p5: { n: 'Place 5', pays: '7 to 5', e: 4.0, d: 'Wins every time a 5 rolls before a 7. Off on the come-out roll.' }, p9: { n: 'Place 9', pays: '7 to 5', e: 4.0, d: 'Wins every time a 9 rolls before a 7. Off on the come-out roll.' },
  p6: { n: 'Place 6', pays: '7 to 6', e: 1.52, d: 'Wins every time a 6 rolls before a 7 - bet in $6 chunks so it pays $7. One of the best bets on the table.' }, p8: { n: 'Place 8', pays: '7 to 6', e: 1.52, d: 'Wins every time an 8 rolls before a 7 - bet in $6 chunks so it pays $7. One of the best bets on the table.' },
  h4: { n: 'Hard 4', pays: '7 to 1', e: 11.1, d: 'Wins if 2+2 rolls before a 7 or an "easy" 4 (1+3).' }, h10: { n: 'Hard 10', pays: '7 to 1', e: 11.1, d: 'Wins if 5+5 rolls before a 7 or an easy 10.' },
  h6: { n: 'Hard 6', pays: '9 to 1', e: 9.09, d: 'Wins if 3+3 rolls before a 7 or an easy 6.' }, h8: { n: 'Hard 8', pays: '9 to 1', e: 9.09, d: 'Wins if 4+4 rolls before a 7 or an easy 8.' },
  any7: { n: 'Any Seven', pays: '4 to 1', e: 16.7, d: 'One-roll bet that the next roll is a 7. Fun, but the worst bet on the table.' }, craps: { n: 'Any Craps', pays: '7 to 1', e: 11.1, d: 'One-roll bet on 2, 3 or 12. Often used to protect a Pass bet on the come-out.' },
  y2: { n: 'Aces (2)', pays: '30 to 1', e: 13.9, d: 'One-roll bet on snake eyes (1+1).' }, y3: { n: 'Ace-Deuce (3)', pays: '15 to 1', e: 11.1, d: 'One-roll bet on a 3.' }, y11: { n: 'Yo-Leven (11)', pays: '15 to 1', e: 11.1, d: 'One-roll bet on an 11 - "Yo!"' }, y12: { n: 'Boxcars (12)', pays: '30 to 1', e: 13.9, d: 'One-roll bet on 6+6.' },
  horn: { n: 'Horn', pays: '2/12 = 27:4 · 3/11 = 3:1', e: 12.5, d: 'One-roll bet split four ways on 2, 3, 11 and 12 (bet in $4 chunks).' },
};
const betName = s => BET[s] ? BET[s].n : /^co(\d+)/.test(s) ? 'Come ' + s.slice(2) + ' Odds' : /^c(\d+)/.test(s) ? 'Come ' + s.slice(1) : /^do(\d+)/.test(s) ? "Don't Come " + s.slice(2) + ' Odds' : /^d(\d+)/.test(s) ? "Don't Come " + s.slice(1) : s;
const NUMWORD = { 2: 'TWO', 3: 'THREE', 4: 'FOUR', 5: 'FIVE', 6: 'SIX', 7: 'SEVEN', 8: 'EIGHT', 9: 'NINE', 10: 'TEN', 11: 'ELEVEN', 12: 'TWELVE' };
const POINT_ODDS = { 4: 33.3, 5: 40, 6: 45.5, 8: 45.5, 9: 40, 10: 33.3 };
// big on-screen callouts for a roll result
function rollBanners(r) { if (!r) return []; const ev = k => r.events.find(e => e.k === k), out = [];
  if (ev('sevenOut')) out.push({ t: 'SEVEN OUT', sub: r.shooterRolls > 1 ? `${esc(r.shooterName)} rolled ${r.shooterRolls} times` : 'Line away - pay the Don\'ts', c: 'bad' });
  else if (ev('pointMade')) out.push({ t: r.hard ? `HARD ${NUMWORD[r.t]}!` : 'WINNER!', sub: `${NUMWORD[r.t]} - the point is made · Pass Line wins`, c: 'win' });
  else if (ev('pointSet')) out.push({ t: `POINT IS ${r.t}`, sub: `Shooter needs a ${r.t} before a 7 · ${POINT_ODDS[r.t]}% chance`, c: 'point' });
  else if (r.t === 11) out.push({ t: 'YO-LEVEN!', sub: r.comeOut ? 'Front-line winner · Pass Line wins' : 'Eleven · Field and Yo bets win', c: 'win' });
  else if (r.t === 7 && r.comeOut) out.push({ t: 'WINNER 7!', sub: 'Front-line winner · Pass Line wins', c: 'win' });
  else if (ev('craps')) out.push({ t: r.t === 2 ? 'ACES - CRAPS' : r.t === 3 ? 'ACE-DEUCE - CRAPS' : 'BOXCARS - CRAPS', sub: "Craps on the come-out · Pass loses, Don't Pass " + (r.t === 12 ? 'ties' : 'wins'), c: 'bad' });
  else if (r.hard && [4, 6, 8, 10].includes(r.t)) out.push({ t: `HARD ${NUMWORD[r.t]}`, sub: `${r.d[0]} and ${r.d[0]} · Hard ${r.t} pays ${r.t === 4 || r.t === 10 ? '7' : '9'} to 1`, c: 'win' });
  else out.push({ t: `${NUMWORD[r.t]}`, sub: r.pointBefore ? `Point is ${r.pointBefore}` : '', c: 'num' });
  const h = ev('hot'); if (h) out.push({ t: h.points >= 3 ? '🔥 ON FIRE!' : '🔥 HOT SHOOTER', sub: `${esc(r.shooterName)}: ${h.rolls} rolls · ${h.points} point${h.points === 1 ? '' : 's'} made`, c: 'hot' });
  return out; }
function dealerCall(r) { if (!r) return ''; const e = k => r.events.some(x => x.k === k);
  if (e('sevenOut')) return 'Seven out! Line away. Pay the don\'ts.'; if (e('pointMade')) return `Winner winner! ${r.hard ? NUMWORD[r.t].toLowerCase() + ' the hard way' : NUMWORD[r.t].toLowerCase()}. Pay the line!`;
  if (e('pointSet')) return `${NUMWORD[r.t].toLowerCase()}. The point is ${r.t}. Mark it.`; if (r.t === 11) return 'Yo eleven! Yo!'; if (r.t === 7) return 'Seven, front line winner!';
  if (r.t === 2) return 'Aces! Craps!'; if (r.t === 3) return 'Ace deuce, craps three!'; if (r.t === 12) return 'Twelve, boxcars!';
  return `${NUMWORD[r.t].toLowerCase()}${r.hard && [4, 6, 8, 10].includes(r.t) ? ' the hard way' : ''}${[5, 9].includes(r.t) ? ', no field ' + r.t : ''}`; }
// plain-language explanation of what just happened (tips)
function explainRoll(r, me) { if (!r) return ''; const e = k => r.events.some(x => x.k === k); let s = `${r.d[0]} + ${r.d[1]} = ${r.t}. `;
  if (e('sevenOut')) s += 'A 7 before the point is a "seven out": Pass, Come and Place bets lose, Don\'t bets win, and the dice go to the next shooter.';
  else if (e('pointMade')) s += `The point (${r.t}) rolled again before a 7, so Pass Line wins even money and its Odds pay true odds. Next roll is a new come-out.`;
  else if (e('pointSet')) s += `${r.t} is now the Point (the puck flips ON). The shooter keeps rolling - Pass wins if another ${r.t} shows before a 7.`;
  else if (r.comeOut && (r.t === 7 || r.t === 11)) s += 'A 7 or 11 on the come-out is a natural - Pass Line wins right away and the shooter rolls another come-out.';
  else if (e('craps')) s += `${r.t} on the come-out is "craps" - Pass Line loses${r.t === 12 ? " (Don't Pass ties)" : ", Don't Pass wins"}. Same shooter rolls again.`;
  else s += r.pointBefore ? `Not the point (${r.pointBefore}) and not 7, so line bets wait. Place bets on ${r.t} win; one-roll bets settle.` : '';
  const my = me && r.results && r.results[me]; if (my) { const w = my.lines.filter(l => l.out === 'win'), lo = my.lines.filter(l => l.out === 'lose'), mv = my.lines.filter(l => l.out === 'move');
    if (w.length) s += ` You won on ${w.map(l => betName(l.s)).join(', ')}.`; if (lo.length) s += ` You lost ${lo.map(l => betName(l.s)).join(', ')}.`; if (mv.length) s += ` Your ${mv.map(l => betName(l.s)).join(', ')} moved to the ${mv.map(l => l.to.slice(1)).join(', ')}.`;
    if (w.some(l => l.keep)) s += ' Winning bets stay up for the next roll - tap REMOVE to take them down.'; }
  return s; }
function tipFor(x, me) { if (!x || !me) return ''; const p = x.players.find(q => q.id === me.id); if (!p) return ''; const b = p.bets || {}, pt = x.point;
  if (x.stage === 'lobby') return "Welcome to craps! One shooter throws two dice and everyone bets on what comes up. Look for 💡 tips like this one - tap the 💡 at the top to turn them off.";
  if (x.stage === 'gameover') return '';
  if (x.stage === 'rolling') return x.rolling && x.rolling.shooterId === me.id ? 'Your dice are flying! 🎲' : `${esc(x.rolling ? x.rolling.shooterName : 'The shooter')} is rolling - bets are locked until the dice stop.`;
  if (p.broke && !Object.keys(b).length) return `Out of chips? Tap <b>REBUY</b> for another ${money(x.settings.startChips)} in chips.`;
  if (me.shooter) { if (!pt && !b.pass && !b.dp) return "🎲 You're the shooter! Put a chip on the <b>PASS LINE</b> (we'll add the table minimum if you forget), then swipe the dice up to throw."; return "🎲 You're the shooter! Swipe up on the dice to throw - a big swipe throws harder."; }
  if (!pt) { if (!b.pass && !b.dp) return `Come-out roll! The easy bet: tap the <b>PASS LINE</b> to bet ${money(x.settings.min)}. 7 or 11 wins, 2, 3 or 12 loses, anything else becomes the Point.`;
    return "You're on the line ✓. On this come-out roll 7 or 11 wins, 2, 3 or 12 loses. Any other number becomes the Point."; }
  if (b.pass && !b.po) return `The point is ${pt}. You win if a ${pt} rolls before a 7 (${POINT_ODDS[pt]}% chance). Smart move: tap <b>ODDS</b> to back your bet - odds pay true odds with zero house edge.`;
  if (b.dp && !b.dpo) return `The point is ${pt}. Your Don't Pass wins if a 7 shows first (${(100 - POINT_ODDS[pt]).toFixed(1)}% chance). You can add <b>LAY ODDS</b> - no house edge.`;
  if (!b.p6 && !b.p8 && pt !== 6 && pt !== 8 && (b.pass || b.dp)) return `Point is ${pt}. Want more action? <b>Place the 6 or 8</b> in $6 chunks - pays 7 to 6 with a low 1.5% edge.`;
  if (!b.pass && !b.dp && !b.come) return `The point is ${pt}. You missed the come-out, but a <b>COME</b> bet works just like a fresh Pass Line bet. Or tap a number box to Place it.`;
  return `Point is ${pt}: Pass wants a ${pt} before a 7. Tap any bet with tips on to learn what it does. Tap 💡 to hide tips.`; }
// odds-stats panel (shared)
function statsHTML(x, compact) { const S = x.stats; if (!S) return ''; const max = Math.max(1, ...S.counts.slice(2), ...S.expected.slice(2));
  const bars = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(k => `<div class="sb${S.hot.includes(k) ? ' hot' : S.cold.includes(k) ? ' cold' : ''}${x.point === k ? ' pt' : ''}"><i style="height:${Math.round(S.counts[k] / max * 100)}%"><em>${S.counts[k]}</em></i><u style="bottom:${Math.round(S.expected[k] / max * 100)}%"></u><span>${k}</span></div>`).join('');
  const hist = S.history.slice(compact ? -14 : -24).reverse().map(([a, b], i) => `<span class="hr${a + b === 7 ? ' s' : ''}${i === 0 ? ' last' : ''}">${a + b}</span>`).join('');
  const edges = [['Pass / Come', 1.41], ["Don't Pass", 1.36], ['Odds', 0], ['Place 6/8', 1.52], ['Place 5/9', 4], ['Place 4/10', 6.67], ['Field', 2.78], ['Hard 6/8', 9.09], ['Hard 4/10', 11.1], ['Any 7', 16.7], ['Horn', 12.5]];
  return `<div class=stats><div class=sth>📊 ODDS STATS <small>${S.rolls} roll${S.rolls === 1 ? '' : 's'}</small></div>
   ${x.point ? `<div class=stpt>Point <b>${x.point}</b> before a 7: <b>${S.pointChance}%</b></div>` : `<div class=stpt>Come-out: 7/11 win <b>22.2%</b> · craps <b>11.1%</b> · point <b>66.7%</b></div>`}
   <div class=chart>${bars}</div><div class=leg><span class=lo>■ rolled</span> <span class=le>— expected</span>${S.hot.length ? ` · 🔥 hot ${S.hot.join(', ')}` : ''}${S.cold.length ? ` · 🧊 cold ${S.cold.join(', ')}` : ''}</div>
   <div class=hist>${hist || '<small>No rolls yet</small>'}</div>
   <div class=sts>Shooter: <b>${S.shooterRolls}</b> rolls · <b>${S.shooterPoints}</b> points${S.best && S.best.rolls ? ` · Best: ${esc(S.best.name)} ${S.best.rolls} rolls` : ''}</div>
   ${compact ? '' : `<table class=edge>${edges.map(([n, e]) => `<tr><td>${n}</td><td><i style="width:${Math.min(100, e * 6)}%"></i></td><td>${e ? e.toFixed(e < 10 ? 2 : 1) + '%' : '0% ✨'}</td></tr>`).join('')}</table>`}</div>`; }
function rulesHTML(x) { const S = x.settings, om = { '2': '2x', '345': '3-4-5x', '5': '5x', '10': '10x' }[S.odds];
  return `<ul class=rules><li><b>Come-out roll:</b> 7 or 11 wins the Pass Line, 2, 3 or 12 ("craps") loses. Any other number (4, 5, 6, 8, 9, 10) becomes the <b>Point</b> and the puck flips ON.</li>
  <li><b>Point on:</b> the shooter keeps rolling. The Point again = Pass wins. A 7 = "seven out" - Pass loses, Don't Pass wins, and the dice pass to the next player.</li>
  <li><b>Odds</b> behind Pass/Come pay true odds (2:1, 3:2, 6:5), up to ${om}. Lay odds behind Don't bets too. No house edge.</li>
  <li><b>Come / Don't Come</b> work like Pass / Don't Pass, started in the middle of a roll.</li>
  <li><b>Place</b> 4/10 pay 9:5, 5/9 pay 7:5, 6/8 pay 7:6. <b>Hardways</b>: hard 4/10 pay 7:1, hard 6/8 pay 9:1. Place, Hardways and Come Odds are off on the come-out.</li>
  <li><b>Field</b> (one roll): 3, 4, 9, 10, 11 pay 1:1, 2 pays 2:1, 12 pays 3:1. <b>Props</b> (one roll): Any 7 4:1, Any Craps 7:1, 2 or 12 30:1, 3 or 11 15:1, Horn.</li>
  <li>Winning Line, Place, Hardway, Field and prop bets stay up - tap REMOVE to take them down. Table min ${money(S.min)}, max ${money(S.max)} per bet. Play money only.</li></ul>`; }

// explosive celebration centred on a winning bet (screen coords). amt = '+$35'. Removes itself.
// keep a burst's +$X / why label fully on screen and off the other labels (its resting box is translate(-50%,-115%) from the spot)
function placeAmt(a, x, y) { if (!a) return; const w = a.offsetWidth, h = a.offsetHeight, W = innerWidth, H = innerHeight - (window.BURST_BOTTOM || 0), L0 = x - w / 2, T0 = y - 1.15 * h;
  let L = Math.max(6, Math.min(W - w - 6, L0)), T = Math.max(6, Math.min(H - h - 6, T0));
  const others = LINGER.map(e => e.querySelector && e.querySelector('.amt')).filter(o => o && o._rc && o !== a), hit = () => others.find(o => L < o._rc.r + 4 && L + w > o._rc.l - 4 && T < o._rc.b + 4 && T + h > o._rc.t - 4);
  for (let i = 0, o; i < 6 && (o = hit()); i++) { const up = o._rc.t - h - 6; T = up >= 6 ? up : o._rc.b + 6; T = Math.min(H - h - 6, T); }
  a.style.marginLeft = (L - L0) + 'px'; a.style.marginTop = (T - T0) + 'px'; a._rc = { l: L, t: T, r: L + w, b: T + h }; }
function winBurst(x, y, amt, big, why) { const b = document.createElement('div'); b.className = 'wburst'; b.style.left = x + 'px'; b.style.top = y + 'px'; let h = '<div class=fl></div><div class=ring></div><div class="ring r2"></div>';
  const n = big ? 22 : 16, cols = ['#ffd23c', '#ff4d6d', '#4dd2ff', '#7dffa6', '#ffffff', '#c77dff'];
  for (let i = 0; i < n; i++) h += `<div class=sp style="--a:${i / n * 360 + Math.random() * 8}deg;--d:${50 + Math.random() * (big ? 70 : 45)}px;animation-delay:${Math.random() * .08}s"></div>`;
  for (let i = 0; i < (big ? 26 : 16); i++) { const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 90; h += `<div class=cb style="background:${cols[i % cols.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d + 40}px;--r:${Math.random() * 900}deg;animation-delay:${.05 + Math.random() * .15}s"></div>`; }
  if (amt) h += `<div class=amt>${esc(amt)}${why ? `<small>${esc(why)}</small>` : ''}</div>`; b.innerHTML = h; document.body.appendChild(b); placeAmt(b.querySelector('.amt'), x, y); LINGER.push(b); setTimeout(() => { if (b.isConnected && !LINGER.includes(b)) b.remove(); }, 60000); return b; }

// ---- "why it won / why it lost" for learners (short, one line)
const TRUE_ODDS = { 4: '2:1', 10: '2:1', 5: '3:2', 9: '3:2', 6: '6:5', 8: '6:5' }, LAY_ODDS = { 4: '1:2', 10: '1:2', 5: '2:3', 9: '2:3', 6: '5:6', 8: '5:6' }, PLACE_PAY = { 4: '9:5', 10: '9:5', 5: '7:5', 9: '7:5', 6: '7:6', 8: '7:6' };
function whyText(l, r) { const t = r.t, d = r.d || [], pt = r.pointBefore, s = l.s, W = l.out === 'win', n = (s.match(/\d+/) || [])[0], dd = `${d[0]}+${d[1]}`;
  if (l.out === 'push') return `${betName(s).toUpperCase()} PUSH: 12 is a tie for Don't bets - you get it back`;
  if (l.out === 'move') return `${betName(s).toUpperCase()} MOVES to the ${t}: it now wins if ${t} rolls before 7`;
  const one = /^(field|any7|craps|y2|y3|y11|y12|horn)$/.test(s);
  if (W) switch (true) {
    case s === 'pass': return r.comeOut ? `PASS LINE WINS: ${t} on the come-out, pays 1:1` : `PASS LINE WINS: point ${t} hit before 7, pays 1:1`;
    case s === 'po': return `ODDS WIN: point ${t} hit, pays true odds ${TRUE_ODDS[t]}`;
    case s === 'dp': return r.comeOut ? `DON'T PASS WINS: ${t} on the come-out, pays 1:1` : `DON'T PASS WINS: 7 came before point ${pt}, pays 1:1`;
    case s === 'dpo': return `LAY ODDS WIN: 7 before ${pt}, pays ${LAY_ODDS[pt]}`;
    case s === 'come': return `COME WINS: ${t} on its first roll, pays 1:1`;
    case s === 'dc': return `DON'T COME WINS: ${t} on its first roll, pays 1:1`;
    case /^c\d/.test(s): return `COME ${n} WINS: ${n} hit again before 7, pays 1:1`;
    case /^co\d/.test(s): return `COME ${n} ODDS WIN: pays true odds ${TRUE_ODDS[n]}`;
    case /^d\d/.test(s): return `DON'T COME ${n} WINS: 7 came before ${n}, pays 1:1`;
    case /^do\d/.test(s): return `DON'T COME ${n} ODDS WIN: pays ${LAY_ODDS[n]}`;
    case s === 'field': return `FIELD WINS: ${t} pays ${t === 2 ? '2:1' : t === 12 ? '3:1' : '1:1'}`;
    case /^p\d/.test(s): return `PLACE ${n} WINS: ${n} rolled, pays ${PLACE_PAY[n]}`;
    case /^h\d/.test(s): return `HARD ${n}: ${dd} pays ${n == 4 || n == 10 ? '7:1' : '9:1'}`;
    case s === 'any7': return `ANY 7 WINS: ${dd} = 7, pays 4:1`;
    case s === 'craps': return `ANY CRAPS WINS: ${t} pays 7:1`;
    case s === 'horn': return `HORN WINS: ${t} hit, pays ${t === 2 || t === 12 ? '27:4' : '3:1'}`;
    case /^y\d/.test(s): return `${betName(s).toUpperCase()} WINS: ${t} pays ${BET[s] ? BET[s].pays.replace(' to ', ':') : ''}`; }
  switch (true) {
    case s === 'pass' || s === 'come': return t === 7 ? `${betName(s).toUpperCase()} LOSES: 7 came before the point` : `${betName(s).toUpperCase()} LOSES: ${t} is craps on the first roll`;
    case s === 'po' || /^co\d/.test(s): return `ODDS LOSE: 7 came first`;
    case s === 'dp' || s === 'dc': return t === pt ? `${betName(s).toUpperCase()} LOSES: the point ${t} hit` : `${betName(s).toUpperCase()} LOSES: ${t} on the first roll`;
    case s === 'dpo' || /^do\d/.test(s): return `LAY ODDS LOSE: the number hit before 7`;
    case /^c\d/.test(s): return `COME ${n} LOSES: 7 came before ${n}`;
    case /^d\d/.test(s): return `DON'T COME ${n} LOSES: ${n} hit before 7`;
    case /^p\d/.test(s): return `PLACE ${n} LOSES: 7 rolled first`;
    case /^h\d/.test(s): return t === 7 ? `HARD ${n} LOSES: 7 rolled` : `HARD ${n} LOSES: ${t} came the easy way (${dd})`;
    case one: return `${betName(s).toUpperCase()} LOSES: one-roll bet, ${t} didn't win it`; }
  return `${betName(s)} ${W ? 'wins' : 'loses'}`; }
// lingering celebration layer: bursts + amounts + why labels stay pulsing until betting opens
const LINGER = []; function clearLinger() { while (LINGER.length) { const e = LINGER.pop(); e.classList.add('gone'); setTimeout(() => e.remove(), 450); } document.querySelectorAll('.tap.winpulse,.tap.losehold').forEach(e => e.classList.remove('winpulse', 'losehold')); }
function lossLabel(x, y, txt) { const b = document.createElement('div'); b.className = 'lbl-lose'; b.style.left = x + 'px'; b.style.top = y + 'px'; b.textContent = txt; document.body.appendChild(b); LINGER.push(b); return b; }

// ---- dealer voice calls (stickman). Same logic on the host and the phones; clips come from CrapsAudio.voice.
// Number call as the dice settle, outcome call after it (queued, never overlapping), then at most one extra call.
const DV = { numSeq: -1, outSeq: -1, openKey: '', lastShooter: null };
function dvNumberKey(d, comeOut) { const t = d[0] + d[1]; if (t === 7 || (comeOut && (t === 2 || t === 3 || t === 12))) return null; return d[0] === d[1] && [4, 6, 8, 10].includes(t) ? 'h' + t : 'n' + t; }
function dvOutcome(r) { const e = k => r.events.some(x => x.k === k), t = r.t;
  if (e('sevenOut')) return 'sevenOut'; if (e('pointMade')) return 'pointMade'; if (e('pointSet')) return 'point' + t; if (e('natural')) return t === 7 ? 'natural7' : 'natural11'; if (e('craps')) return 'craps' + t; return null; }
function dvExtra(r, min) { const L = Object.values(r.results || {}).flatMap(p => p.lines || []), won = re => L.some(l => l.out === 'win' && re.test(l.s)), best = Math.max(0, ...Object.values(r.results || {}).map(p => p.net || 0));
  if (best >= Math.max(10000, 20 * (min || 500))) return 'bigWin'; if (r.events.some(x => x.k === 'hot')) return 'hotShooter'; if (won(/^h\d+$/)) return 'hardWin'; if (won(/^(y2|y3|y11|y12|horn)$/)) return 'hornWin'; if (won(/^field$/)) return 'fieldWin'; return null; }
function dvSettle(seq, d, comeOut) { if (!window.CrapsAudio || DV.numSeq === seq) return; DV.numSeq = seq; const k = dvNumberKey(d, comeOut); if (k) CrapsAudio.voice.say(k, { maxWait: 2500 }); }
function dvResult(x) { const r = x.lastRoll; if (!r || !window.CrapsAudio || DV.outSeq === r.seq) return; DV.outSeq = r.seq; dvSettle(r.seq, r.d, r.comeOut);
  const o = dvOutcome(r); if (o) CrapsAudio.voice.say(o, { maxWait: 4500 }); const ex = dvExtra(r, x.settings && x.settings.min); if (ex) CrapsAudio.voice.say(ex, { maxWait: 6000 }); }
function dvRollStart(seq) { if (window.CrapsAudio && Math.random() < .75) CrapsAudio.voice.say('diceOut', { maxWait: 1200 }); }
// betting opens (after the payout celebration): "coming out" / "new shooter" on a come-out, sometimes "place your bets" with a point on
function dvTick(x, now) { if (!window.CrapsAudio || !x || x.stage !== 'betting' || x.paused || now < x.throwReadyAt - 100) return; const key = (x.lastRoll ? x.lastRoll.seq : 0) + ':' + x.shooterId; if (key === DV.openKey) return;
  const first = !DV.openKey; DV.openKey = key; if (first && x.lastRoll) { DV.lastShooter = x.shooterId; return; }
  if (!x.point) { CrapsAudio.voice.say(DV.lastShooter && DV.lastShooter !== x.shooterId ? 'newShooter' : 'comingOut', { maxWait: 2500 }); } else if (Math.random() < .5) CrapsAudio.voice.say('placeBets', { maxWait: 2500 }); DV.lastShooter = x.shooterId; }

// ---- Add to Home Screen (player + host). Hides in standalone. Android uses beforeinstallprompt; iOS gets Share steps.
window.CrapsInstall = (() => {
  const V = (document.querySelector('meta[name=craps-v]') || {}).content || '1';
  const isHost = /^\/host\/craps\/?$/.test(location.pathname);
  const icon = (isHost ? '/icon-craps-host-512.png' : '/icon-craps-player-512.png') + '?v=' + V;
  const file = isHost ? 'craps-host-icon.png' : 'craps-player-icon.png';
  const href = location.origin + (isHost ? '/host/craps' : '/craps');
  const title = isHost ? 'Craps Host' : 'Craps';
  let deferred = null;
  const KEY = 'craps-a2hs-dismissed-' + (isHost ? 'host' : 'player');
  let autoTimer = 0, openedAuto = false;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; const b = document.getElementById('a2hsGo'); if (b) { b.hidden = false; b.textContent = '📲 Add to Home Screen'; } });
  addEventListener('appinstalled', () => { deferred = null; remember(); close(false); });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const iOS = () => /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const chromeIOS = () => iOS() && /CriOS/.test(navigator.userAgent);
  function sync() { document.querySelectorAll('.a2hsBtn').forEach(el => el.classList.toggle('hidden', standalone())); }
  function dismissed() { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } }
  function remember() { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} }
  function onStartScreen() {
    if (isHost) { const login = document.getElementById('login'), tbl = document.getElementById('tbl'); return !!(login && !login.classList.contains('hidden') && (!tbl || tbl.classList.contains('hidden'))); }
    const join = document.getElementById('joinS'), game = document.getElementById('game');
    return !!(join && !join.classList.contains('hidden') && (!game || game.classList.contains('hidden')));
  }
  function steps() {
    if (iOS()) return chromeIOS()
      ? `<ol><li>Tap the <b>⋮</b> menu in the top right.</li><li>Tap <b>Share</b> ⬆︎.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
      : `<ol><li>Tap the <b>Share</b> button ⬆︎ at the top or bottom of the screen.</li><li>Scroll and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>`;
    return `<ol><li>Tap the <b>⋮</b> menu in Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Add</b> or <b>Install</b>.</li></ol>`;
  }
  function close(persist) { const m = document.getElementById('a2hsModal'); if (m) m.remove(); openedAuto = false; if (persist !== false) remember(); }
  async function install() { if (!deferred) return; const ev = deferred; deferred = null; ev.prompt(); try { await ev.userChoice; } catch (e) {} remember(); close(false); }
  function copyLink() {
    const note = document.getElementById('a2hsNote');
    const done = () => { if (note) note.textContent = 'Link copied'; if (window.toast) toast('Link copied', 'ok'); };
    const fallback = () => { try { const t = document.createElement('textarea'); t.value = href; t.setAttribute('readonly',''); t.style.cssText='position:fixed;left:-9999px'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch (e) { if (note) note.textContent = href; } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(href).then(done).catch(fallback);
    else fallback(); }
  async function downloadIcon() {
    try { const r = await fetch(icon); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = file; document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { window.open(icon, '_blank'); } }
  function open(opts) {
    if (standalone()) return;
    const auto = !!(opts && opts.auto);
    if (auto && (dismissed() || !onStartScreen())) return;
    close(false);
    openedAuto = auto;
    const m = document.createElement('div'); m.id = 'a2hsModal'; m.className = 'modal'; m.onclick = e => { if (e.target === m) close(); };
    m.innerHTML = `<div class="card a2hsCard" style="width:min(420px,94vw);text-align:center">
      <div style="font-size:22px;font-weight:700">📲 Add ${esc(title)} to your Home Screen</div>
      <p style="opacity:.8;margin:8px 0 12px">Opens straight into the ${isHost ? 'host table' : 'player join screen'}.</p>
      <img class=a2hsPreview src="${esc(icon)}" alt="${esc(title)} icon" width=128 height=128>
      <button id=a2hsGo class=gold style="width:100%;margin-top:14px;font-size:18px" ${deferred ? '' : 'hidden'} onclick="CrapsInstall.install()">📲 Add to Home Screen</button>
      <div class=a2hsSteps>${steps()}${iOS() ? '<p style="opacity:.8;font-size:14px">Or tap and hold the icon above, then <b>Save Image</b>, and use <b>Download icon</b> below.</p>' : ''}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class=dark style="flex:1" onclick="CrapsInstall.downloadIcon()">⬇️ Download icon</button>
        <button id=a2hsCopy class=dark style="flex:1" onclick="CrapsInstall.copyLink()">📋 Copy link</button>
      </div>
      <div id=a2hsNote style="min-height:1.2em;margin-top:8px;color:#7dffa6;font-size:14px"></div>
      <p style="margin:8px 0 0;font-size:13px;opacity:.75"><a href="/craps/icons" target=_blank style="color:#ffe6a8">More help and both icons</a></p>
      <button class=dark style="width:100%;margin-top:8px" onclick="CrapsInstall.close()">Close</button>
    </div>`;
    document.body.appendChild(m);
  }
  function maybeAuto() {
    if (standalone() || dismissed() || !onStartScreen()) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (standalone() || dismissed() || !onStartScreen() || document.getElementById('a2hsModal')) return;
      open({ auto: true });
    }, 600);
  }
  function onScreen(id) {
    const start = isHost ? id === 'login' : id === 'joinS';
    if (!start) {
      clearTimeout(autoTimer);
      if (openedAuto && document.getElementById('a2hsModal')) close(false);
    } else maybeAuto();
  }
  const boot = () => { sync(); maybeAuto(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return { open, close, install, copyLink, downloadIcon, standalone, sync, maybeAuto, onScreen, dismissed, remember, KEY };
})();
