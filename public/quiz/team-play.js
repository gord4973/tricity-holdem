'use strict';
const $ = id => document.getElementById(id), s = io('/teamquiz'), SH = ['▲', '◆', '●', '■'];
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let me = JSON.parse(sessionStorage.getItem('teamQuizMe') || 'null'), q = null, ticker = null, offset = 0, AC = null;
function show(id) { for (const x of ['joinS', 'waitS', 'qS', 'lockS', 'resS', 'endS', 'msgS']) $(x).classList.toggle('hidden', x !== id); }
const m = location.pathname.match(/\/quiz\/j\/(\d{4})/); if (m) $('pin').value = m[1]; else { const u = new URLSearchParams(location.search).get('pin'); if (u) $('pin').value = u; }
$('nick').value = localStorage.getItem('teamQuizNick') || '';
if ($('pin').value) setTimeout(() => $('nick').focus(), 50);
$('nick').addEventListener('keydown', e => { if (e.key === 'Enter') join(); }); $('pin').addEventListener('keydown', e => { if (e.key === 'Enter') $('nick').focus(); });
$('joinBtn').onclick = join;
function beep(ok) { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); const o = AC.createOscillator(), g = AC.createGain(); o.type = 'sine'; o.frequency.value = ok ? 880 : 220; g.gain.setValueAtTime(.12, AC.currentTime); g.gain.exponentialRampToValueAtTime(.001, AC.currentTime + .25); o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + .26); } catch (e) {} }
function join() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); AC.resume(); } catch (e) {}
  const pin = $('pin').value.trim(), name = $('nick').value.trim(); if (!/^\d{4}$/.test(pin)) return $('jerr').textContent = 'Enter the 4-digit PIN from the big screen';
  s.emit('join', { pin, name }, r => { if (r.error) return $('jerr').textContent = r.error; localStorage.setItem('teamQuizNick', name); me = { pin, token: r.token, name: r.name, title: r.title }; sessionStorage.setItem('teamQuizMe', JSON.stringify(me)); waiting(); }); }
function waiting() { $('wTitle').textContent = me.title; $('wName').textContent = me.name; show('waitS'); }
s.on('connect', () => { if (me) s.emit('join', { pin: me.pin, token: me.token }, r => { if (r.error) { me = null; sessionStorage.removeItem('teamQuizMe'); return; } if (!r.rejoined) return; if ($('joinS').classList.contains('hidden') === false) waiting(); }); });
s.on('question', d => { q = d; offset = d.serverNow - Date.now(); $('qn').textContent = (d.i + 1) + '/' + d.n; $('pq').textContent = d.text;
  $('pgrid').innerHTML = d.answers.map((a, j) => '<button class=a' + j + ' data-c=' + j + '>' + SH[j] + '<span>' + esc(a) + '</span></button>').join('');
  $('pgrid').querySelectorAll('button').forEach(b => b.onclick = () => answer(+b.dataset.c)); show('qS');
  clearInterval(ticker); const tick = () => { const left = Math.max(0, d.dur - (Date.now() + offset - d.serverStart)); $('tleft').textContent = Math.ceil(left / 1000) + 's'; if (!left) { clearInterval(ticker); if (!$('qS').classList.contains('hidden')) { $('lockA').textContent = "Time's up"; show('lockS'); } } }; tick(); ticker = setInterval(tick, 250); });
function answer(c) { if (navigator.vibrate) navigator.vibrate(30); s.emit('answer', c, r => { $('lockA').innerHTML = '<span class=sh>' + SH[c] + '</span> ' + esc(q.answers[c]); show('lockS'); }); }
s.on('locked', () => { $('lockA').textContent = 'Answer in'; show('lockS'); });
s.on('result', r => { clearInterval(ticker); $('myScore').textContent = r.score.toLocaleString(); $('resS').className = 'res ' + (r.correct ? 'good' : 'bad'); $('rBig').textContent = r.correct ? 'Correct!' : 'Not this time';
  $('rGain').textContent = '+' + r.gained + ' pts · ' + r.score.toLocaleString() + ' total'; $('rAns').textContent = r.correct ? '' : 'Answer: ' + r.answer; $('rRank').textContent = 'You are #' + r.rank; show('resS'); beep(r.correct); });
s.on('end', e => { /* keep the rejoin token so a reload still shows the final results */ clearInterval(ticker); const mine = me && e.all.find(x => x.name === me.name);
  $('eRank').textContent = mine ? (mine.rank === 1 ? '1st place!' : '#' + mine.rank + ' of ' + e.all.length) : 'Quiz over'; $('eScore').textContent = mine ? mine.score.toLocaleString() + ' pts' : '';
  $('eTop').innerHTML = e.top.map(p => '<div class=row style="font-size:20px;padding:10px 14px"><span>' + p.rank + '. ' + esc(p.name) + '</span><span>' + p.score.toLocaleString() + '</span></div>').join(''); show('endS'); });
s.on('hostgone', () => { sessionStorage.removeItem('teamQuizMe'); if (!$('endS').classList.contains('hidden')) return; $('msgT').textContent = 'The host closed the quiz'; show('msgS'); });
s.on('kicked', () => { sessionStorage.removeItem('teamQuizMe'); me = null; $('msgT').textContent = 'The host removed you from this quiz'; show('msgS'); });
