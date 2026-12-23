'use strict';
(() => {
const sock = io('/club');
let st = null, lrc = [], songId = '', stageYt = null, stageYtId = '', roomPin = '';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qPin = String(new URLSearchParams(location.search).get('pin') || '').replace(/\D/g, '').slice(0, 4);
if (/^\d{4}$/.test(qPin)) roomPin = qPin;

function joinUrl(pin) { return location.origin + '/k/' + pin; }
function shortJoin(pin) { return location.host + '/k/' + pin; }
function paintJoin(pin) {
  const badge = document.getElementById('stageJoin');
  const img = document.getElementById('stageQr');
  if (!/^\d{4}$/.test(pin || '')) {
    badge.classList.add('hidden');
    document.body.classList.remove('joinOn');
    return;
  }
  roomPin = pin;
  badge.classList.remove('hidden');
  document.body.classList.add('joinOn');
  document.getElementById('stagePin').textContent = 'PIN ' + pin;
  document.getElementById('stageJoinUrl').textContent = shortJoin(pin);
  if (img.dataset.pin !== pin) {
    img.src = '/api/qr?u=' + encodeURIComponent(joinUrl(pin));
    img.dataset.pin = pin;
    img.alt = 'Join QR code for PIN ' + pin;
  }
  if (new URLSearchParams(location.search).get('pin') !== pin) {
    try { history.replaceState(null, '', '/stage?pin=' + encodeURIComponent(pin)); } catch (e) {}
  }
}
function paintNow(s) {
  const box = document.getElementById('stageNow');
  if (!s || !s.song) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  document.getElementById('stageSong').textContent = s.song.title || '';
  document.getElementById('stageSinger').textContent = s.now ? s.now.name : '';
}
function watch() { sock.emit('stage:watch', roomPin ? { pin: roomPin } : {}); }
if (roomPin) paintJoin(roomPin);
watch();
sock.on('connect', watch);
sock.on('karaoke:sync', m => {
  if (!st) st = { settings: {} };
  st.settings = { ...(st.settings || {}), ...(m || {}) };
});
sock.on('state', async s => {
  s._rx = Date.now(); s._base = s.playhead || 0; s._perf = s.performancePlayhead != null ? s.performancePlayhead : (s.playhead || 0);
  st = s;
  if (s.pin && /^\d{4}$/.test(String(s.pin))) paintJoin(String(s.pin));
  document.getElementById('who').textContent = s.now ? s.now.name : 'TRICITY CLUB';
  document.getElementById('nextBanner').textContent = s.nextUp ? ('Next up · ' + s.nextUp) : 'Next up';
  document.getElementById('tick').textContent = s.ticker || 'Karaokee';
  paintNow(s);
  paintScore(s);
  if (!s.song) {
    songId = ''; lrc = [];
    await syncStageYouTube(s);
    return;
  }
  if (s.song.id !== songId || (s.song.youtubeId || '') !== stageYtId) {
    songId = s.song.id; lrc = [];
    if (s.song.lrc && String(s.song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(s.song.lrc)).text()); } catch (e) {} }
    else if (s.song.lrcText) lrc = parseLrc(s.song.lrcText);
    else if (s.song.youtubeId) {
      try {
        const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent((s.song.title || '') + ' ' + (s.song.artist || '')))).json();
        if (ly.synced) lrc = parseLrc(ly.synced);
      } catch (e) {}
    }
    await syncStageYouTube(s);
  } else if (s.song.youtubeId) {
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
function stageTempoFactor() {
  const t = Math.max(-25, Math.min(25, Math.round(+((st && st.mixer && st.mixer.tempo) || 0))));
  return 1 + t / 100;
}
function stagePaPlayhead() {
  if (!st) return 0;
  const factor = stageTempoFactor();
  const elapsed = st.playing ? (Date.now() - (st._rx || Date.now())) / 1000 * factor : 0;
  const lead = (st.settings && st.settings.singerLeadMs) || 0;
  if (st._perf != null || st.performancePlayhead != null) {
    const perf = (st._perf != null ? st._perf : st.performancePlayhead || 0) + elapsed;
    return Math.max(0, perf - Math.max(0, lead) / 1000 * factor);
  }
  return (st._base || 0) + elapsed;
}
setInterval(() => {
  if (!st) return;
  const lyricMs = (st.settings && (st.settings.lyricOffsetMs != null ? st.settings.lyricOffsetMs : st.settings.lyricsOffset)) || 0;
  const t = stagePaPlayhead() + lyricMs / 1000;
  const L = lineAt(lrc, t);
  document.getElementById('cur').textContent = L.cur ? L.cur.text : (st.song ? st.song.title : 'Welcome to the stage');
  document.getElementById('nxt').textContent = L.next ? L.next.text : '';
}, 100);
})();
