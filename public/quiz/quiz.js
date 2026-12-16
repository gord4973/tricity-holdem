'use strict';
// Solo practice version of the Tricity Quiz games: same questions, same 20 s scoring (100 down to 10 points), no host and no PIN.
(() => {
const $ = id => document.getElementById(id);
const SH = ['▲', '◆', '●', '■'], QT = 20000;
const pts = ms => Math.max(10, Math.round(100 - 90 * Math.min(ms, QT) / QT));
const id = decodeURIComponent(location.pathname.split('/')[2] || '');
let G = null, i = 0, score = 0, timed = true, t0 = 0, raf = 0, answered = false, log = [];
function show(s) { ['start', 'play', 'done'].forEach(x => $(x).classList.toggle('hidden', x !== s)); scrollTo(0, 0); }
fetch('/quiz/games/' + encodeURIComponent(id) + '.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('missing'); return r.json(); }).then(g => {
  G = g; document.title = g.title + ' · Tricity Casino'; $('title').textContent = g.title;
  $('info').textContent = g.questions.length + ' questions · play on your own, no host needed.'; $('startBtn').disabled = false;
}).catch(() => { $('title').textContent = 'Quiz not found'; $('info').innerHTML = '<a href="/casino/play#quizzes" style="color:#ffe6a8">Back to Casino Player</a>'; });
$('startBtn').onclick = () => { timed = $('timed').checked; i = 0; score = 0; log = []; $('score').textContent = '0'; show('play'); question(); };
function question() {
  answered = false; const q = G.questions[i];
  $('qn').textContent = 'Q' + (i + 1) + '/' + G.questions.length; $('barFill').style.width = (i / G.questions.length * 100) + '%';
  $('qtext').textContent = q.text; const im = $('qimg'); if (q.image) { im.src = q.image; im.classList.remove('hidden'); } else im.classList.add('hidden');
  $('ans').innerHTML = q.answers.map((a, j) => '<button class="a' + j + '" data-j="' + j + '"><span class=sh>' + SH[j] + '</span><span></span></button>').join('');
  [...$('ans').children].forEach((b, j) => { b.lastElementChild.textContent = q.answers[j]; b.onclick = () => pick(j); });
  $('fb').className = 'fb hidden'; $('nextBtn').classList.add('hidden');
  $('timer').style.visibility = timed ? '' : 'hidden'; $('timer').innerHTML = '⏱ <b>20</b>s';
  t0 = performance.now(); cancelAnimationFrame(raf);
  const tick = () => { if (answered) return; const el = performance.now() - t0; if (timed) { $('timer').innerHTML = '⏱ <b>' + Math.max(0, Math.ceil((QT - el) / 1000)) + '</b>s'; if (el >= QT) return pick(-1); } raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
}
function pick(j) {
  if (answered) return; answered = true; cancelAnimationFrame(raf);
  const q = G.questions[i], el = performance.now() - t0, ok = j === q.correct, gained = ok ? (timed ? pts(el) : 100) : 0;
  score += gained; $('score').textContent = score; log.push({ q, j, ok });
  [...$('ans').children].forEach((b, k) => { b.disabled = true; if (k === q.correct) b.classList.add('right'); else if (k === j) b.classList.add('wrong'); });
  const fb = $('fb'); fb.className = 'fb ' + (ok ? 'ok' : 'no');
  fb.textContent = ok ? '✔ Correct! +' + gained + ' points' : (j < 0 ? '⏱ Time\'s up! ' : '✖ Not this time. ') + 'Answer: ' + q.answers[q.correct];
  if (navigator.vibrate) navigator.vibrate(ok ? 30 : [40, 40, 40]);
  const nb = $('nextBtn'); nb.textContent = i + 1 < G.questions.length ? 'Next ▸' : 'See results ▸'; nb.classList.remove('hidden');
}
$('nextBtn').onclick = () => { i++; if (i < G.questions.length) question(); else finish(); };
function finish() {
  $('barFill').style.width = '100%'; show('done'); const n = G.questions.length, c = log.filter(x => x.ok).length, pct = Math.round(c / n * 100);
  $('finalTitle').textContent = G.title; $('finalScore').textContent = c + ' / ' + n;
  $('finalMsg').textContent = score + ' points · ' + pct + '% · ' + (pct >= 90 ? 'Outstanding! 🏆' : pct >= 70 ? 'Great work! 👍' : pct >= 50 ? 'Good effort. Review the answers below.' : 'Keep practising. Review the answers below.');
  $('review').innerHTML = '<h3 style="color:#ffe6a8">Review</h3>' + log.map((x, k) => '<div class=r><b>' + (k + 1) + '. ' + esc(x.q.text) + '</b><br>' + (x.ok ? '<span class=ok>✔ ' : '<span class=no>✖ ') + (x.j >= 0 ? esc(x.q.answers[x.j]) : 'No answer') + '</span>' + (x.ok ? '' : ' · Correct: <span class=ok>' + esc(x.q.answers[x.q.correct]) + '</span>') + '</div>').join('');
}
$('againBtn').onclick = () => $('startBtn').onclick();
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
})();
