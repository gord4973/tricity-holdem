'use strict';
const $ = id => document.getElementById(id), s = io('/teamquiz'), SH = ['▲', '◆', '●', '■'];
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let PIN = localStorage.getItem('teamQuizHostPin'), gameId = null, N = 0, lastQ = null, ticker = null, offset = 0, lastTop = [];
const pwv = () => $('pw').value || sessionStorage.getItem('holdemPw') || '';
function show(id) { for (const x of ['login', 'lobby', 'qs', 'rv', 'lbs', 'fin']) $(x).classList.toggle('hidden', x !== id); }
if (sessionStorage.getItem('holdemPw')) $('pw').value = sessionStorage.getItem('holdemPw');
if (PIN) { $('resumeBox').classList.remove('hidden'); $('resumePin').textContent = PIN; }
$('pw').addEventListener('keydown', e => { if (e.key === 'Enter') $('unlock').click(); });
$('unlock').onclick = () => s.emit('host:games', { pw: pwv() }, r => {
  if (r.error) return $('lerr').textContent = r.error; $('lerr').textContent = ''; sessionStorage.setItem('holdemPw', pwv());
  $('unlock').classList.add('hidden'); $('pick').classList.remove('hidden');
  $('quizList').innerHTML = r.games.map(g => '<button class=qpick data-id="' + esc(g.id) + '"><span>' + esc(g.title) + '</span><small>' + g.n + ' questions</small></button>').join('');
  $('quizList').querySelectorAll('.qpick').forEach(b => b.onclick = () => { gameId = b.dataset.id; $('quizList').querySelectorAll('.qpick').forEach(x => x.classList.toggle('sel', x === b)); $('create').disabled = false; });
});
$('create').onclick = () => s.emit('host:create', { pw: pwv(), gameId }, r => { if (r.error) return $('lerr').textContent = r.error; PIN = r.pin; localStorage.setItem('teamQuizHostPin', PIN); lobby(r); });
$('resumeBtn').onclick = () => resume(true);
function resume(manual) { if (!PIN) return; s.emit('host:resume', { pw: pwv(), pin: PIN }, r => {
  if (r.error) { if (manual) $('lerr').textContent = 'That quiz has closed (server restarted). Open a new one.'; localStorage.removeItem('teamQuizHostPin'); PIN = null; $('resumeBox').classList.add('hidden'); return; }
  N = r.n; if (r.state === 'lobby') lobby(r); else { $('lt').textContent = r.title; document.querySelectorAll('.pinS').forEach(e => e.textContent = PIN); } }); }
s.on('connect', () => { if (PIN && $('login').classList.contains('hidden')) resume(false); });
function lobby(r) { N = r.n; $('ltitle').textContent = r.title; $('lt').textContent = r.title; document.querySelectorAll('.pinS').forEach(e => e.textContent = PIN);
  const u = location.host + '/quiz/j/' + PIN; $('url').textContent = location.host + '/quiz/join'; $('pin').textContent = PIN; $('qr').src = '/api/qr?u=' + encodeURIComponent(location.protocol + '//' + u); show('lobby'); }
s.on('players', l => { $('pc').textContent = l.length; $('startBtn').disabled = !l.length;
  $('plist').innerHTML = l.length ? l.map(p => '<span class="' + (p.on ? '' : 'off') + '">' + esc(p.name) + '</span>').join('') : '<span style="opacity:.6;cursor:default">Waiting for players…</span>';
  $('plist').querySelectorAll('span').forEach(x => { if (l.length) x.onclick = () => { if (confirm('Remove ' + x.textContent + '?')) s.emit('host:kick', { name: x.textContent }); }; }); });
$('startBtn').onclick = () => s.emit('host:next');
$('nextBtn').onclick = () => s.emit('host:next');
$('skipBtn').onclick = () => s.emit('host:skip');
$('lbBtn').onclick = () => { if (lastQ && lastQ.i + 1 >= lastQ.n) return s.emit('host:next'); leaderboard(); };
$('endBtn').onclick = () => { if (confirm('Close this quiz?')) { s.emit('host:end'); localStorage.removeItem('teamQuizHostPin'); location.reload(); } };
$('newBtn').onclick = () => { s.emit('host:end'); localStorage.removeItem('teamQuizHostPin'); location.reload(); };
s.on('answered', c => $('acnt').textContent = c);
s.on('question', q => { lastQ = q; offset = q.serverNow - Date.now(); $('qn').textContent = (q.i + 1) + ' of ' + q.n; $('qtext').textContent = q.text; $('acnt').textContent = 0;
  $('qimg').style.display = q.image ? '' : 'none'; if (q.image) $('qimg').src = q.image;
  $('agrid').innerHTML = q.answers.map((a, j) => '<div class="tile a' + j + '"><span class=sh>' + SH[j] + '</span>' + esc(a) + '</div>').join(''); show('qs');
  clearInterval(ticker); const tick = () => { const left = Math.max(0, q.dur - (Date.now() + offset - q.serverStart)); $('tnum').textContent = Math.ceil(left / 1000); $('tarc').style.strokeDashoffset = 276.5 * (1 - left / q.dur); $('tarc').style.stroke = left < 5000 ? '#ff5a5a' : '#ffd75a'; if (!left) clearInterval(ticker); };
  tick(); ticker = setInterval(tick, 200); });
s.on('reveal', v => { clearInterval(ticker); lastTop = v.top; const q = lastQ || {}; $('rqn').textContent = (v.i + 1) + ' of ' + v.n; $('rtext').textContent = q.text || '';
  const mx = Math.max(1, ...v.dist); $('dist').innerHTML = v.dist.map((d, j) => '<div class="a' + j + (j === v.correct ? '' : ' no') + '" style="height:' + Math.max(22, d / mx * 100) + '%">' + d + '<span class=sh>' + SH[j] + (j === v.correct ? ' ✔' : '') + '</span></div>').join('');
  $('ragrid').innerHTML = (q.answers || []).map((a, j) => '<div class="tile a' + j + (j === v.correct ? ' ok' : ' dim') + '"><span class=sh>' + SH[j] + '</span>' + esc(a) + '</div>').join('');
  $('lbBtn').textContent = v.i + 1 >= v.n ? 'Final results' : 'Leaderboard'; show('rv'); });
function leaderboard() { $('lbq').textContent = lastQ ? 'After question ' + (lastQ.i + 1) + ' of ' + lastQ.n : '';
  $('lb').innerHTML = lastTop.map(p => '<div class=row><span>' + p.rank + '. ' + esc(p.name) + '</span><span>' + p.score.toLocaleString() + '</span></div>').join('') || '<div class=row>No scores yet</div>'; show('lbs'); }
s.on('end', e => { clearInterval(ticker); localStorage.removeItem('teamQuizHostPin'); $('ftitle').textContent = $('lt').textContent; const t = e.top, ord = [1, 0, 2];
  $('podium').innerHTML = ord.filter(i => t[i]).map(i => '<div class="pod p' + (i + 1) + '"><div class=nm>' + esc(t[i].name) + '</div><div class=blk>' + (i + 1) + '<small>' + t[i].score.toLocaleString() + ' pts</small></div></div>').join('');
  $('rest').innerHTML = t.slice(3).map(p => '<div class=row><span>' + p.rank + '. ' + esc(p.name) + '</span><span>' + p.score.toLocaleString() + '</span></div>').join(''); show('fin'); });
s.on('hostgone', () => { localStorage.removeItem('teamQuizHostPin'); });

// End quiz while in progress (question, reveal, leaderboard): confirm, then finish with standings so far.
document.querySelectorAll('.endQ').forEach(b => b.onclick = () => { $('endModal').classList.remove('hidden'); $('keepBtn').focus(); });
$('keepBtn').onclick = () => $('endModal').classList.add('hidden');
$('endModal').onclick = e => { if (e.target === $('endModal')) $('endModal').classList.add('hidden'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('endModal').classList.add('hidden'); });
$('endNowBtn').onclick = () => { $('endNowBtn').disabled = true; s.emit('host:finish', {}, r => { $('endNowBtn').disabled = false; $('endModal').classList.add('hidden'); if (r && r.error) alert('Could not end the quiz: ' + r.error); }); };
