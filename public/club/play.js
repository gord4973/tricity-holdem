'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sock = io('/club');
const pathPin = (location.pathname.match(/\/k\/(\d{4})/) || [])[1] || new URLSearchParams(location.search).get('pin') || '';
if (pathPin) $('pin').value = pathPin;
let token = localStorage.getItem('karaokeeToken') || '';
let st = null, me = null, catalog = [], lrc = [], offset = 0;
let micStream = null, micStatus = 'off', micCtx = null, micAnalyser = null, micLevel = 0, lastMicReport = 0;
let guestBrowser = null, guestYt = null, guestYtId = '';
let live = null;
let guestTrack = { ctx: null, buf: null, src: null, gain: null, startedAt: 0, offset: 0, playing: false, songKey: '', loading: null };

function clampSingerLeadMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-5000, Math.min(5000, n));
}
function clampLyricOffsetMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-10000, Math.min(10000, n));
}
function lyricOffsetMs() {
  const s = st && st.settings || {};
  if (s.lyricOffsetMs != null) return clampLyricOffsetMs(s.lyricOffsetMs);
  return clampLyricOffsetMs(s.lyricsOffset || 0);
}
function singerLeadMs() { return clampSingerLeadMs(st && st.settings && st.settings.singerLeadMs); }
function isActiveSinger() { return !!(st && st.now && st.now.guestId === me); }
function tempoFactor() {
  const t = Math.max(-25, Math.min(25, Math.round(+((st && st.mixer && st.mixer.tempo) || 0))));
  return 1 + t / 100;
}
function elapsedSec() {
  if (!st || !st.playing) return 0;
  return (Date.now() - (st._rx || Date.now())) / 1000 * tempoFactor();
}
function hostPaPlayhead() {
  if (!st) return 0;
  if (st._perf != null || st.performancePlayhead != null) {
    const perf = (st._perf != null ? st._perf : st.performancePlayhead || 0) + elapsedSec();
    return Math.max(0, perf - Math.max(0, singerLeadMs()) / 1000 * tempoFactor());
  }
  return (st._base || st.playhead || 0) + elapsedSec();
}
function hostPerformancePlayhead() {
  if (!st) return 0;
  if (st._perf != null || st.performancePlayhead != null) return Math.max(0, (st._perf != null ? st._perf : st.performancePlayhead || 0) + elapsedSec());
  return hostPaPlayhead() + Math.max(0, singerLeadMs()) / 1000 * tempoFactor();
}
function guestLeadSec() { return isActiveSinger() ? singerLeadMs() / 1000 : 0; }
function guestClock() { return isActiveSinger() ? hostPerformancePlayhead() : hostPaPlayhead(); }
function guestLyricTime() { return guestClock() + offset / 1000 + lyricOffsetMs() / 1000; }
function guestTrackTime() { return Math.max(0, guestClock()); }
function earbudOn() { return !!($('earbud') && $('earbud').checked); }
function paintSyncBadge() {
  const el = $('syncBadge');
  if (!el) return;
  const lead = singerLeadMs();
  if (isActiveSinger() && lead !== 0) {
    el.classList.remove('hidden');
    const sign = lead > 0 ? '+' : '-';
    el.textContent = 'Sync: ' + sign + Math.abs(lead) + ' ms';
  } else el.classList.add('hidden');
}

function emit(ev, o) { return new Promise(res => sock.emit(ev, o || {}, r => res(r || {}))); }
function unlockGuestAudio() {
  try {
    if (!micCtx) micCtx = (window.KaraokeeCreateInteractiveContext && window.KaraokeeCreateInteractiveContext()) || new (window.AudioContext || window.webkitAudioContext)();
    if (micCtx.state === 'suspended') micCtx.resume();
  } catch (e) {}
  ensureGuestTrackCtx();
  if (live) live.unlock();
}
function ensureLive() {
  if (live) return live;
  live = new KaraokeeLive({
    sock, role: 'guest',
    getId: () => me,
    getState: () => st,
    listenRemote: !$('listen') || $('listen').checked,
    onStatus: s => { if ($('liveBadge')) $('liveBadge').textContent = s === 'webrtc' ? 'Singer audio: live WebRTC' : s === 'relay' ? 'Singer audio: live relay' : s === 'connecting' ? 'Singer audio: connecting' : 'Singer audio: waiting'; },
  });
  return live;
}
function paintLiveBadge() {
  if (!$('rtc')) return;
  const s = (live && live.status) || 'idle';
  $('rtc').textContent = s === 'webrtc' ? 'Live singer audio is connected over WebRTC.' : s === 'relay' ? 'Live singer audio is using the in-room WebSocket relay.' : s === 'connecting' ? 'Connecting live singer audio…' : 'Live singer audio uses WebRTC, with a WebSocket relay if the phone and host cannot pair directly.';
}

async function join() {
  unlockGuestAudio();
  const pin = $('pin').value.replace(/\D/g, '').slice(0, 4);
  const name = $('name').value.trim();
  const r = await emit('guest:join', { pin, name, token });
  if (r.error) {
    $('joinErr').textContent = r.error;
    if (r.code === 'readmit') $('joinErr').textContent = r.error;
    return;
  }
  token = r.token; me = r.id; localStorage.setItem('karaokeeToken', token); localStorage.setItem('karaokeePin', pin); localStorage.setItem('karaokeeName', r.name);
  st = r.state; $('join').classList.add('hidden'); $('room').classList.remove('hidden');
  $('status').textContent = 'PIN ' + pin;
  ensureLive(); live.hello();
  paintMic();
  if (st.song) await loadLyrics(st.song);
  render();
}
async function rejoin() {
  const pin = localStorage.getItem('karaokeePin') || $('pin').value;
  if (!token || !pin) return;
  const r = await emit('guest:join', { pin, token, name: localStorage.getItem('karaokeeName') || '' });
  if (!r.error) { st = r.state; me = r.id; $('join').classList.add('hidden'); $('room').classList.remove('hidden'); ensureLive(); live.hello(); paintMic(); render(); }
}

function render() {
  if (!st) return;
  const song = st.song;
  $('now').textContent = st.now ? (st.now.name + ' · ' + st.now.song.title) : (song ? song.title : 'Waiting for the host');
  paintLiveBadge();
  if (live) { live.setListenRemote(!$('listen') || $('listen').checked); live.syncFromState(st); }
  const mine = (st.queue || []).filter(q => q.guestId === me && !['done', 'skipped'].includes(q.status));
  $('mine').innerHTML = mine.length ? mine.map(q => {
    const title = esc(q.song && q.song.title || 'song');
    if (q.status === 'pending') return '<div class=banner>Waiting for host approval: <b>' + title + '</b></div>';
    if (q.status === 'rejected') return '<div class=banner>The host declined <b>' + title + '</b>.</div>';
    if (q.status === 'playing') return '<div class=banner>Now singing: <b>' + title + '</b></div>';
    return '<div class=banner>Approved · in the singing queue: <b>' + title + '</b></div>';
  }).join('') : 'No songs requested yet.';
  paintMic();
  paintSyncBadge();
  paintHearSong();
  loadGuestTrack(st.song);
  syncGuestPlayback();
  const scoring = !!st.scoring;
  $('scoreCard').classList.toggle('hidden', !scoring);
  if (scoring) {
    const row = (st.leaderboard || []).find(p => p.id === me);
    $('myScore').textContent = row ? ((row.badge || '') + ' You are #' + row.rank + ' · ' + Number(row.score).toLocaleString() + ' pts') : 'Scoring is on';
    $('guestBoard').innerHTML = (st.leaderboard || []).map(p => '<div class="row' + (p.id === me ? ' me' : '') + '"><span>' + (p.badge || '') + ' ' + p.rank + '. ' + esc(p.name) + '</span><span>' + Number(p.score || 0).toLocaleString() + '</span></div>').join('') || '<div class=row>No scores yet</div>';
    const singing = st.now && st.now.guestId === me;
    $('guestStars').classList.toggle('hidden', singing || !(st.perf && st.perf.open) || !!st.ended);
    if (st.lastAward) $('guestAward').textContent = st.lastAward.name + ' earned +' + st.lastAward.gained + ' pts · now #' + st.lastAward.rank;
    if (st.ended && st.final) {
      $('guestFinal').classList.remove('hidden');
      $('guestFinal').innerHTML = '<h3>Final standings</h3>' + st.final.map(p => '<div class="row' + (p.id === me ? ' me' : '') + '"><span>' + (p.badge || '') + ' ' + p.rank + '. ' + esc(p.name) + '</span><span>' + Number(p.score || 0).toLocaleString() + ' pts</span></div>').join('');
    } else $('guestFinal').classList.add('hidden');
  }
  paint();
  syncGuestYouTube();
}
function paint() {
  if (!st) return;
  const t = guestLyricTime();
  const L = lineAt(lrc, t);
  $('lyrics').innerHTML = '<div class=cur>' + esc(L.cur ? L.cur.text : '') + '</div><div class=next>' + esc(L.next ? L.next.text : '') + '</div>';
  paintSyncBadge();
}
async function loadLyrics(song) {
  lrc = [];
  if (song && song.lrc && String(song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(song.lrc)).text()); } catch (e) {} }
  else if (song && (song.youtubeId || song.title)) {
    try {
      const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent((song.title || '') + ' ' + (song.artist || '')))).json();
      if (ly.synced) lrc = parseLrc(ly.synced);
    } catch (e) {}
  }
}
async function syncGuestYouTube() {
  const box = $('guestYt');
  if (!box) return;
  const id = st && st.song && st.song.youtubeId;
  if (!id) { box.classList.add('hidden'); box.innerHTML = ''; guestYt = null; guestYtId = ''; return; }
  box.classList.remove('hidden');
  if (guestYtId !== id) {
    guestYtId = id;
    guestYt = await KaraokeeYT.mount(box, id, { height: 200, muted: true });
  }
  try {
    if (guestYt) {
      if (earbudOn()) { if (guestYt.unMute) guestYt.unMute(); if (guestYt.setVolume) guestYt.setVolume(100); }
      else if (guestYt.mute) guestYt.mute();
      if (guestYt.playVideo) {
        if (st.playing) guestYt.playVideo();
        else guestYt.pauseVideo();
      }
    }
  } catch (e) {}
  syncGuestYouTubeClock();
}
let lastGuestYtSeekAt = 0;
function syncGuestYouTubeClock() {
  if (!guestYt || !st || !st.playing) return;
  try {
    const cur = guestYt.getCurrentTime && guestYt.getCurrentTime();
    const target = guestTrackTime();
    const sync = window.KaraokeeYtSync;
    const shouldSeek = sync && sync.shouldSeekYouTube
      ? sync.shouldSeekYouTube({ playing: true, currentTime: cur, targetTime: target, lastSeekAt: lastGuestYtSeekAt, now: Date.now() })
      : (cur != null && Math.abs(cur - target) > 0.85);
    if (shouldSeek && guestYt.seekTo) {
      guestYt.seekTo(target, true);
      lastGuestYtSeekAt = Date.now();
    }
  } catch (e) {}
}
function ensureGuestTrackCtx() {
  try {
    if (!guestTrack.ctx) guestTrack.ctx = (window.KaraokeeCreateInteractiveContext && window.KaraokeeCreateInteractiveContext()) || new (window.AudioContext || window.webkitAudioContext)();
    if (guestTrack.ctx.state === 'suspended') guestTrack.ctx.resume();
    if (!guestTrack.gain && guestTrack.ctx) {
      guestTrack.gain = guestTrack.ctx.createGain();
      guestTrack.gain.gain.value = 0;
      guestTrack.gain.connect(guestTrack.ctx.destination);
    }
  } catch (e) {}
  return guestTrack.ctx;
}
function guestTrackPlayhead() {
  if (!guestTrack.playing || !guestTrack.ctx) return guestTrack.offset;
  return guestTrack.offset + (guestTrack.ctx.currentTime - guestTrack.startedAt);
}
function stopGuestTrack() {
  if (guestTrack.src) { try { guestTrack.src.stop(); } catch (e) {} }
  guestTrack.src = null;
  guestTrack.playing = false;
}
function startGuestTrack(at) {
  const ctx = ensureGuestTrackCtx();
  if (!ctx || !guestTrack.buf) return;
  stopGuestTrack();
  const src = ctx.createBufferSource();
  src.buffer = guestTrack.buf;
  src.connect(guestTrack.gain);
  const off = Math.min(Math.max(0, at || 0), Math.max(0, guestTrack.buf.duration - 0.05));
  src.start(0, off);
  guestTrack.src = src;
  guestTrack.offset = off;
  guestTrack.startedAt = ctx.currentTime;
  guestTrack.playing = true;
}
async function loadGuestTrack(song) {
  const key = song && (song.instrumental || song.id) || '';
  if (!song || song.youtubeId || !song.instrumental) {
    stopGuestTrack();
    guestTrack.buf = null;
    guestTrack.songKey = '';
    return;
  }
  if (guestTrack.songKey === key && guestTrack.buf) return;
  if (guestTrack.loading === key) return;
  guestTrack.loading = key;
  try {
    const ctx = ensureGuestTrackCtx();
    if (!ctx) return;
    const r = await fetch(song.instrumental);
    const b = await r.arrayBuffer();
    guestTrack.buf = await ctx.decodeAudioData(b.slice(0));
    guestTrack.songKey = key;
  } catch (e) {
    guestTrack.buf = null;
  } finally {
    if (guestTrack.loading === key) guestTrack.loading = null;
  }
}
function syncGuestPlayback() {
  if (!st) return;
  if (guestTrack.gain) guestTrack.gain.gain.value = earbudOn() && !st.song?.youtubeId ? 0.9 : 0;
  if (!guestTrack.buf) { syncGuestYouTubeClock(); return; }
  const target = guestTrackTime();
  if (!st.playing) {
    if (guestTrack.playing) { guestTrack.offset = guestTrackPlayhead(); stopGuestTrack(); }
    guestTrack.offset = target;
    return;
  }
  if (!guestTrack.playing) { startGuestTrack(target); return; }
  if (Math.abs(guestTrackPlayhead() - target) > 0.02) startGuestTrack(target);
  syncGuestYouTubeClock();
}
function paintHearSong() {
  const btn = $('hearSongBtn');
  if (!btn) return;
  const active = isActiveSinger();
  btn.classList.toggle('hidden', !active);
  btn.textContent = earbudOn() ? 'Phone song audio ON' : 'Hear song on this phone';
}
async function enablePhoneSongAudio() {
  unlockGuestAudio();
  if ($('earbud')) $('earbud').checked = true;
  paintHearSong();
  await syncGuestYouTube();
  syncGuestPlayback();
}

function myGuest() { return st && (st.guests || []).find(g => g.id === me); }
function paintMic() {
  const labels = { off: 'Mic Off', on: 'Listening / Mic On', muted: 'Muted', needed: 'Permission Needed', denied: 'Denied' };
  $('micStatus').textContent = labels[micStatus] || 'Mic Off';
  const btn = $('micBtn');
  btn.classList.toggle('on', micStatus === 'on');
  btn.classList.toggle('muted', micStatus === 'muted');
  btn.classList.toggle('denied', micStatus === 'denied');
  btn.setAttribute('aria-pressed', micStatus === 'on' ? 'true' : 'false');
  btn.textContent = micStatus === 'on' ? 'Mic OFF' : 'Mic ON';
  $('micMeterWrap').hidden = micStatus !== 'on';
  if (micStatus === 'on') $('micHint').textContent = 'Your microphone is live. Tap Mic OFF to mute this device.';
  else if (micStatus === 'muted') $('micHint').textContent = 'Microphone is muted. Tap Mic ON to unmute.';
  else if (micStatus === 'needed') $('micHint').textContent = 'Allow the microphone when the browser asks. Then you can sing along.';
  else if (micStatus === 'denied') $('micHint').textContent = 'Microphone access is blocked for this site.';
  else $('micHint').textContent = 'Tap Mic ON to allow the microphone on this iPad, iPhone, or computer.';
  const recover = $('micRecover');
  if (micStatus === 'denied') {
    recover.classList.remove('hidden');
    recover.textContent = 'To recover: open the browser site settings (Safari: aA or page settings → Microphone → Allow; Chrome: lock icon → Site settings → Microphone → Allow), then tap Mic ON again.';
  } else recover.classList.add('hidden');
  const g = myGuest();
  const slotOn = !!(g && g.singalong);
  $('slotStatus').textContent = slotOn
    ? 'Host singalong slot: enabled. The host opened your microphone slot.'
    : 'Host singalong slot: muted. The host can open your slot from Karaokee.';
}
async function reportMic() {
  if (!me) return;
  await emit('guest:mic', { status: micStatus, on: micStatus === 'on', level: micStatus === 'on' ? micLevel : 0 });
}
function stopMeter() {
  micLevel = 0;
  if ($('guestMicMeter')) $('guestMicMeter').style.width = '0%';
}
function startMeter() {
  if (!micStream) return;
  try {
    if (!micCtx) micCtx = (window.KaraokeeCreateInteractiveContext && window.KaraokeeCreateInteractiveContext()) || new (window.AudioContext || window.webkitAudioContext)();
    if (micCtx.state === 'suspended') micCtx.resume();
    if (micCtx._meterSrc) try { micCtx._meterSrc.disconnect(); } catch (e) {}
    const src = micCtx.createMediaStreamSource(micStream);
    micCtx._meterSrc = src;
    micAnalyser = micCtx.createAnalyser(); micAnalyser.fftSize = 512;
    src.connect(micAnalyser);
    // Keep a muted HTML audio sink so Safari/WebKit keeps the local MediaStream alive.
    if (!micCtx._sink) {
      const a = document.createElement('audio');
      a.muted = true; a.autoplay = true; a.setAttribute('playsinline', '');
      a.style.display = 'none'; document.body.appendChild(a); micCtx._sink = a;
    }
    micCtx._sink.srcObject = micStream;
    const p = micCtx._sink.play(); if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}
function readMicLevel() {
  if (!micAnalyser || micStatus !== 'on') { stopMeter(); return 0; }
  const a = new Uint8Array(micAnalyser.fftSize); micAnalyser.getByteTimeDomainData(a);
  let s = 0; for (let i = 0; i < a.length; i++) { const v = (a[i] - 128) / 128; s += v * v; }
  micLevel = Math.min(1, Math.sqrt(s / a.length) * 3);
  if ($('guestMicMeter')) $('guestMicMeter').style.width = Math.round(micLevel * 100) + '%';
  return micLevel;
}
async function requestMic() {
  micStatus = 'needed'; paintMic(); reportMic();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    micStatus = 'denied'; paintMic(); reportMic();
    $('micRecover').classList.remove('hidden');
    $('micRecover').textContent = 'This browser cannot open a microphone. Use Safari on iPad or iPhone, or Chrome on a computer, over HTTPS.';
    return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: window.KaraokeeMicConstraints || { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, latency: { ideal: 0.005 } }, video: false });
    micStream.getAudioTracks().forEach(t => { t.enabled = true; try { t.contentHint = 'music'; } catch (e) {} });
    micStatus = 'on'; startMeter(); paintMic(); await reportMic();
    ensureLive(); await live.setLocalStream(micStream);
  } catch (e) {
    micStatus = (e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError')) ? 'denied' : 'needed';
    paintMic(); reportMic();
  }
}
async function toggleMic() {
  if (micStatus === 'on') {
    if (micStream) micStream.getAudioTracks().forEach(t => { t.enabled = false; });
    micStatus = 'muted'; stopMeter(); paintMic(); reportMic();
    if (live) live.syncPublish();
    return;
  }
  if (micStream && micStatus === 'muted') {
    micStream.getAudioTracks().forEach(t => { t.enabled = true; });
    micStatus = 'on'; if (micCtx && micCtx.state === 'suspended') micCtx.resume(); paintMic(); reportMic();
    if (live) live.setLocalStream(micStream);
    return;
  }
  await requestMic();
}

$('joinGo').onclick = join;
$('micBtn').onclick = () => { unlockGuestAudio(); toggleMic(); };
['pointerdown', 'touchend', 'click'].forEach(ev => document.addEventListener(ev, unlockGuestAudio, { passive: true }));
$('pin').addEventListener('input', () => { $('pin').value = $('pin').value.replace(/\D/g, '').slice(0, 4); });
$('lat').oninput = () => { offset = +$('lat').value; $('latV').textContent = offset; };
$('earbud').onchange = () => { unlockGuestAudio(); paintHearSong(); syncGuestYouTube(); syncGuestPlayback(); };
if ($('hearSongBtn')) $('hearSongBtn').onclick = () => enablePhoneSongAudio();
$('listen').onchange = () => {
  unlockGuestAudio();
  if (live) live.setListenRemote($('listen').checked);
  paintLiveBadge();
  syncGuestYouTube();
};
$('guestStars').onclick = async e => {
  const b = e.target.closest('[data-star]'); if (!b) return;
  const r = await emit('guest:vote', { stars: +b.dataset.star });
  $('guestAward').textContent = r.error || ('Vote sent: ' + b.dataset.star + ' stars');
};
$('songs').onclick = async e => {
  const b = e.target.closest('[data-song]'); if (!b) return;
  const song = catalog.find(s => s.id === b.dataset.song); if (!song) return;
  const r = await emit('guest:request', { song });
  if (r.error) $('mine').textContent = r.error;
};

sock.on('state', async s => {
  const prevId = st && st.song && st.song.id;
  const prevYt = st && st.song && st.song.youtubeId;
  st = s; st._rx = Date.now(); st._base = s.playhead || 0; st._perf = s.performancePlayhead != null ? s.performancePlayhead : (s.playhead || 0);
  if (s.song && (s.song.id !== prevId || s.song.youtubeId !== prevYt)) await loadLyrics(s.song);
  if (!$('room').classList.contains('hidden')) render();
  if (live) live.syncFromState(st);
});
sock.on('karaoke:sync', m => {
  if (!st) st = { settings: {} };
  st.settings = { ...(st.settings || {}), ...(m || {}) };
  paint();
  paintHearSong();
  syncGuestYouTube();
  syncGuestPlayback();
});
sock.on('kicked', m => { $('join').classList.remove('hidden'); $('room').classList.add('hidden'); $('joinErr').textContent = (m && m.msg) || 'Removed'; });
sock.on('readmitted', () => rejoin());
sock.on('connect', () => rejoin());

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rejoin(); });
addEventListener('pageshow', () => rejoin());
addEventListener('online', () => rejoin());
setInterval(() => { if (token) rejoin(); paint(); }, 8000);
setInterval(paint, 150);
setInterval(syncGuestPlayback, 80);
setInterval(() => {
  if (micStatus !== 'on') return;
  readMicLevel();
  if (Date.now() - lastMicReport > 400) { lastMicReport = Date.now(); sock.emit('guest:level', { level: micLevel }); }
}, 120);

fetch('/api/club/catalog').then(r => r.json()).then(j => {
  catalog = j.songs || [];
  guestBrowser = KaraokeeBrowser.mount({ root: 'songs', actionAttr: 'data-song', searchId: 'guestSongSearch', chipsId: 'guestSongChips', listId: 'guestSongList', countId: 'guestSongCount' });
  guestBrowser.setSongs(catalog);
});
if (localStorage.getItem('karaokeeName')) $('name').value = localStorage.getItem('karaokeeName');
if (pathPin || token) rejoin();
window.KaraokeeGuest = {
  state: () => st,
  me: () => me,
  live: () => live,
  micStatus: () => micStatus,
  remoteLevel: () => live ? live.remoteLevel() : 0,
  unlock: unlockGuestAudio,
  singerLeadMs,
  lyricOffsetMs,
  lyricTime: guestLyricTime,
  trackTime: guestTrackTime,
  trackPlayhead: guestTrackPlayhead,
  hostPaPlayhead,
  hostPerformancePlayhead,
  earbudOn,
  enablePhoneSongAudio,
};
})();
