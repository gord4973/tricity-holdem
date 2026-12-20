'use strict';
(() => {
const sock = io('/club');
let st = null, lrc = [], songId = '';
sock.emit('stage:watch', {});
sock.on('state', async s => {
  s._rx = Date.now(); s._base = s.playhead || 0;
  st = s;
  document.getElementById('who').textContent = s.now ? s.now.name : 'TRICITY CLUB';
  document.getElementById('nextBanner').textContent = s.nextUp ? ('Next up · ' + s.nextUp) : 'Next up';
  document.getElementById('tick').textContent = s.ticker || 'Karaokee';
  if (s.song && s.song.id !== songId) {
    songId = s.song.id; lrc = [];
    if (s.song.lrc && String(s.song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(s.song.lrc)).text()); } catch (e) {} }
  }
});
setInterval(() => {
  if (!st) return;
  const t = (st._base || 0) + (st.playing ? (Date.now() - st._rx) / 1000 : 0) + ((st.settings && st.settings.lyricsOffset) || 0) / 1000;
  const L = lineAt(lrc, t);
  document.getElementById('cur').textContent = L.cur ? L.cur.text : (st.song ? st.song.title : 'Welcome to the stage');
  document.getElementById('nxt').textContent = L.next ? L.next.text : '';
}, 100);
})();
