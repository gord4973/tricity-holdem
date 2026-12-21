'use strict';
(() => {
const sock = io('/club');
let st = null, lrc = [], songId = '', stageYt = null, stageYtId = '';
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
  if (s.song && (s.song.id !== songId || (s.song.youtubeId || '') !== stageYtId)) {
    songId = s.song.id; lrc = [];
    if (s.song.lrc && String(s.song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(s.song.lrc)).text()); } catch (e) {} }
    else if (s.song.youtubeId) {
      try {
        const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent((s.song.title || '') + ' ' + (s.song.artist || '')))).json();
        if (ly.synced) lrc = parseLrc(ly.synced);
      } catch (e) {}
    }
    await syncStageYouTube(s);
  } else if (s.song && s.song.youtubeId) {
    try { if (stageYt) { if (stageYt.mute) stageYt.mute(); if (stageYt.playVideo) { if (s.playing) stageYt.playVideo(); else stageYt.pauseVideo(); } } } catch (e) {}
  }
});
async function syncStageYouTube(s) {
  const box = document.getElementById('stageYt');
  const id = s.song && s.song.youtubeId;
  if (!id) {
    box.classList.add('hidden'); box.innerHTML = ''; stageYt = null; stageYtId = '';
    document.body.classList.remove('ytOn');
    return;
  }
  document.body.classList.add('ytOn');
  box.classList.remove('hidden');
  if (stageYtId !== id) {
    stageYtId = id;
    stageYt = await KaraokeeYT.mount(box, id, { height: 360, muted: true });
  }
}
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
