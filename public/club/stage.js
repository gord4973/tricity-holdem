'use strict';
(() => {
const sock = io('/club');
let st = null, lrc = [], songId = '';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function watch() { sock.emit('stage:watch', {}); }
watch();
sock.on('connect', watch);
sock.on('state', async s => {
  s._rx = Date.now(); s._base = s.playhead || 0;
  st = s;
  document.getElementById('who').textContent = s.now ? s.now.name : 'TRICITY CLUB';
  document.getElementById('nextBanner').textContent = s.nextUp ? ('Next up · ' + s.nextUp) : 'Next up';
  document.getElementById('tick').textContent = s.ticker || 'Karaokee';
  paintScore(s);
  if (s.song && s.song.id !== songId) {
    songId = s.song.id; lrc = [];
    if (s.song.lrc && String(s.song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(s.song.lrc)).text()); } catch (e) {} }
  }
});
function paintScore(s) {
  const board = document.getElementById('stageBoard');
  const score = document.getElementById('stageScore');
  const fin = document.getElementById('stageFinal');
  if (!s.scoring) { board.innerHTML = ''; score.textContent = ''; fin.classList.add('hidden'); return; }
  const live = s.perf && s.perf.livePitch != null ? ('Live ' + s.perf.livePitch) : '';
  const last = s.lastAward ? (s.lastAward.name + ' +' + s.lastAward.gained + ' · #' + s.lastAward.rank) : '';
  score.textContent = [live, last].filter(Boolean).join(' · ');
  board.innerHTML = (s.top || []).map(p => '<div class=row><span>' + (p.badge || '') + ' ' + p.rank + '. ' + esc(p.name) + '</span><span>' + Number(p.score || 0).toLocaleString() + '</span></div>').join('');
  if (s.ended && s.final) {
    const t = s.final, ord = [1, 0, 2];
    fin.classList.remove('hidden');
    fin.innerHTML = '<h1 style="text-align:center;font-family:Playfair Display,serif">Champions</h1><div class=podium>' +
      ord.filter(i => t[i]).map(i => '<div class="pod p' + (i + 1) + '"><div class=nm>' + esc(t[i].name) + '</div><div class=blk>' + (i + 1) + '<small>' + Number(t[i].score).toLocaleString() + ' pts</small></div></div>').join('') +
      '</div>' + t.slice(3).map(p => '<div class=row><span>' + p.rank + '. ' + esc(p.name) + '</span><span>' + Number(p.score).toLocaleString() + '</span></div>').join('');
  } else fin.classList.add('hidden');
}
setInterval(() => {
  if (!st) return;
  const t = (st._base || 0) + (st.playing ? (Date.now() - st._rx) / 1000 : 0) + ((st.settings && st.settings.lyricsOffset) || 0) / 1000;
  const L = lineAt(lrc, t);
  document.getElementById('cur').textContent = L.cur ? L.cur.text : (st.song ? st.song.title : 'Welcome to the stage');
  document.getElementById('nxt').textContent = L.next ? L.next.text : '';
}, 100);
})();
