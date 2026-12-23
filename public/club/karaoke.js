'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const engine = new KaraokeEngine();
const sock = io('/club');
let pw = sessionStorage.getItem('clubPw') || '';
let st = null, catalog = [], lrc = [], mode = 'easy', wiz = 0, localSongs = [];
let ytPlayer = null, ytMountedId = '', browser = null, libraryMeta = null, lastYtResults = [];
let live = null, loadedSongId = '', loadWait = Promise.resolve();
let measuredLatency = { ms: 0, path: 'idle' };
let ytClock = { playing: false, startedAt: 0, offset: 0 };
let ytPaStarted = false;
let ytForceSeek = false;
let lastYtSeekAt = 0;
let lastAppliedLead = null;
let hostResumeBusy = false;
const ytPrefetch = new Map();
const SINGER_LEAD_MIN_MS = -5000, SINGER_LEAD_MAX_MS = 5000;
const LYRIC_OFFSET_MIN_MS = -10000, LYRIC_OFFSET_MAX_MS = 10000;
function clampSingerLeadMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(SINGER_LEAD_MIN_MS, Math.min(SINGER_LEAD_MAX_MS, n));
}
function clampLyricOffsetMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(LYRIC_OFFSET_MIN_MS, Math.min(LYRIC_OFFSET_MAX_MS, n));
}
function lyricOffsetMs() {
  const s = st && st.settings || {};
  if (s.lyricOffsetMs != null) return clampLyricOffsetMs(s.lyricOffsetMs);
  return clampLyricOffsetMs(s.lyricsOffset || 0);
}
function singerLeadMs() { return clampSingerLeadMs(st && st.settings && st.settings.singerLeadMs); }
function tempoPct() { return (st && st.mixer && st.mixer.tempo) || engine.tempo || 0; }
function tempoFactor() { return 1 + Math.max(-25, Math.min(25, Math.round(+tempoPct() || 0))) / 100; }
function paDelaySongSec() { return Math.max(0, singerLeadMs()) / 1000 * tempoFactor(); }
function ytPerfPlayhead() {
  if (!ytClock.playing) return ytClock.offset;
  return ytClock.offset + (performance.now() - ytClock.startedAt) / 1000 * tempoFactor();
}
function ytPaPlayhead() { return Math.max(0, ytPerfPlayhead() - paDelaySongSec()); }
function hostPerformancePlayhead() {
  if (ytMountedId) return ytPerfPlayhead();
  return engine.playhead();
}
function hostPaPlayhead() {
  if (ytMountedId) return ytPaPlayhead();
  return engine.audiblePlayhead ? engine.audiblePlayhead() : engine.playhead();
}
function applyHostSingerLead() {
  const lead = singerLeadMs();
  if (engine.setSingerLeadMs) engine.setSingerLeadMs(lead);
  if (lastAppliedLead !== lead) {
    ytForceSeek = true;
    lastAppliedLead = lead;
  }
  applyYtPaClock();
}
function previewSingerLead(v) {
  if (!st) st = { settings: {} };
  st.settings = { ...(st.settings || {}), singerLeadMs: clampSingerLeadMs(v) };
  paintSyncPanel();
  applyHostSingerLead();
  paintLyrics();
}
function startYtClock(at) {
  ytClock.offset = Math.max(0, +at || 0);
  ytClock.startedAt = performance.now();
  ytClock.playing = true;
  ytPaStarted = false;
  applyYtPaClock();
}
function pauseYtClock() {
  if (ytClock.playing) ytClock.offset = ytPerfPlayhead();
  ytClock.playing = false;
  ytPaStarted = false;
  try { if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo(); } catch (e) {}
}
function seekYtClock(at) {
  const was = ytClock.playing;
  ytClock.offset = Math.max(0, +at || 0);
  ytClock.startedAt = performance.now();
  ytClock.playing = was;
  ytPaStarted = false;
  applyYtPaClock();
}
function applyYtPaClock() {
  if (!ytMountedId || !ytPlayer) return;
  const pa = ytPaPlayhead();
  const perf = ytPerfPlayhead();
  const delay = paDelaySongSec();
  try {
    if (!ytClock.playing) {
      if (ytPlayer.pauseVideo) ytPlayer.pauseVideo();
      const pausedAt = ytPlayer.getCurrentTime && ytPlayer.getCurrentTime();
      if (ytPlayer.seekTo && (pausedAt == null || Math.abs(pausedAt - pa) > 0.2)) ytPlayer.seekTo(pa, true);
      return;
    }
    if (perf + 0.001 < delay) {
      ytPaStarted = false;
      // Keep the player primed from the Play gesture, but silent until Host PA should start.
      try { if (ytPlayer.mute) ytPlayer.mute(); } catch (e) {}
      if (ytPlayer.pauseVideo) ytPlayer.pauseVideo();
      if (ytPlayer.seekTo) ytPlayer.seekTo(0, true);
      return;
    }
    const state = ytPlayer.getPlayerState && ytPlayer.getPlayerState();
    // 1 = playing, 3 = buffering. Do not restart play/unmute on every 120 ms tick.
    if (state !== 1 && state !== 3) {
      if (ytPlayer.startSound) ytPlayer.startSound();
      else {
        if (ytPlayer.unMute) ytPlayer.unMute();
        if (ytPlayer.setVolume) ytPlayer.setVolume(100);
        if (ytPlayer.playVideo) ytPlayer.playVideo();
      }
    }
    const cur = ytPlayer.getCurrentTime && ytPlayer.getCurrentTime();
    const sync = window.KaraokeeYtSync;
    const shouldSeek = sync && sync.shouldSeekYouTube
      ? sync.shouldSeekYouTube({ playing: true, force: ytForceSeek || !ytPaStarted, currentTime: cur, targetTime: pa, lastSeekAt: lastYtSeekAt, now: Date.now() })
      : (ytForceSeek || !ytPaStarted || (cur != null && Math.abs(cur - pa) > 0.85));
    if (shouldSeek && ytPlayer.seekTo) {
      ytPlayer.seekTo(pa, true);
      lastYtSeekAt = Date.now();
    }
    ytForceSeek = false;
    ytPaStarted = true;
  } catch (e) {}
}
function formatSyncMs(ms) {
  ms = Math.round(+ms || 0);
  if (!ms) return '0 ms';
  const sign = ms > 0 ? '+' : '-';
  return sign + Math.abs(ms) + ' ms';
}
function formatLead(ms) {
  ms = Math.round(+ms || 0);
  if (ms > 0) return formatSyncMs(ms) + ' (singer earlier)';
  if (ms < 0) return formatSyncMs(ms) + ' (singer later)';
  return '0 ms';
}
function formatLyric(ms) {
  return formatSyncMs(ms);
}

function toast(m) { const t = $('toast'); t.textContent = m; t.className = 'toast show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 2400); }
function emit(ev, o) { return new Promise(res => sock.emit(ev, o || {}, r => res(r || {}))); }
function unlockHostAudio() {
  engine.unlock();
  if (live) live.unlock();
  paintAudioBanner();
}
function paintAudioBanner() {
  const banner = $('audioUnlock');
  if (!banner) return;
  const running = engine.audioState() === 'running';
  banner.classList.toggle('hidden', running);
}
function paintHostMic() {
  const on = !!(engine && engine.hostMicOn);
  const label = on ? 'Host Mic: ON' : 'Host Mic: OFF';
  ['hostMicBtn', 'hostMicBtnMixer'].forEach(id => {
    const b = $(id); if (!b) return;
    b.textContent = label;
    b.classList.toggle('on', on);
    b.classList.toggle('off', !on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const status = on ? 'Host Mic ON' : 'Host Mic OFF';
  if ($('hostMicStatus')) { $('hostMicStatus').textContent = status; $('hostMicStatus').classList.toggle('on', on); }
  if ($('hostMicPill')) $('hostMicPill').textContent = status;
  const level = on ? engine.hostMicLevel() : 0;
  if ($('hostMicMeter')) $('hostMicMeter').style.width = Math.round(level * 100) + '%';
  if ($('hostMicMeterBar')) $('hostMicMeterBar').style.width = Math.round(level * 100) + '%';
}
async function toggleHostMic() {
  unlockHostAudio();
  if (engine.hostMicOn) {
    engine.setHostMic(false);
    paintHostMic();
    return;
  }
  try {
    if (!engine.micStream || engine.micStream.getAudioTracks().every(t => t.readyState !== 'live')) {
      const info = await engine.enableMic();
      if (info.bluetooth || info.latency > 0.04) $('btBanner').classList.remove('hidden');
    }
    engine.setHostMic(true);
  } catch (e) {
    engine.setHostMic(false);
    toast('Mic permission is needed to turn Host Mic ON');
  }
  paintHostMic();
}
function paintLiveBadge() {
  const el = $('liveBadge');
  if (!el) return;
  const s = (live && live.status) || 'idle';
  el.textContent = s === 'webrtc' ? 'Singer audio: live WebRTC' : s === 'relay' ? 'Singer audio: live relay' : s === 'connecting' ? 'Singer audio: connecting' : 'Singer audio: waiting';
  if ($('rtcBadge') && st) $('rtcBadge').textContent = s === 'relay' ? 'Audio: WebSocket relay' : s === 'webrtc' ? 'Audio: WebRTC live' : (st.cloudflare ? 'Audio: Cloudflare ready' : 'Audio: WebRTC + relay');
}

async function login() {
  unlockHostAudio();
  pw = $('pw').value || pw;
  const r = await emit('host:auth', { pw });
  if (r.error) { $('loginErr').textContent = r.error; return; }
  sessionStorage.setItem('clubPw', pw);
  catalog = r.catalog || [];
  st = r.state;
  try {
    const cat = await (await fetch('/api/club/catalog')).json();
    if (cat.songs && cat.songs.length) catalog = cat.songs;
    libraryMeta = cat.library || null;
    if (libraryMeta && libraryMeta.driveFolderUrl) $('driveLink').href = libraryMeta.driveFolderUrl;
    if (libraryMeta && libraryMeta.sheetUrl) $('sheetLink').href = libraryMeta.sheetUrl;
  } catch (e) {}
  $('login').classList.add('hidden'); $('app').classList.remove('hidden');
  $('pinPill').textContent = 'PIN ' + st.pin;
  const join = location.origin + '/k/' + st.pin;
  $('joinUrl').textContent = join;
  $('qr').src = '/api/qr?u=' + encodeURIComponent(join);
  paintStageLink();
  if (!live) {
    live = new KaraokeeLive({
      sock, role: 'host', engine,
      getId: () => 'host',
      getState: () => st,
      onStatus: paintLiveBadge,
    });
  }
  live.hello();
  paintLiveBadge();
  paintHostMic();
  renderCatalog(); render();
  prefetchQueueYouTube();
  if (mode === 'easy' && !sessionStorage.getItem('karaokeeEasyDone')) showWizard();
}

function setMode(m) {
  mode = m;
  document.body.classList.toggle('easy', m === 'easy');
  document.body.classList.toggle('pro', m === 'pro');
  $('easyBtn').classList.toggle('on', m === 'easy');
  $('proBtn').classList.toggle('on', m === 'pro');
  document.querySelectorAll('.proOnly').forEach(el => el.classList.toggle('hidden', m !== 'pro'));
  emit('host:settings', { mode: m });
}

function renderCatalog() {
  if (!browser) browser = KaraokeeBrowser.mount({ root: 'demoList', actionAttr: 'data-demo', searchId: 'hostSongSearch', chipsId: 'hostSongChips', listId: 'hostSongList', countId: 'hostSongCount' });
  browser.setSongs(catalog);
}

function paintStageLink() {
  const a = $('stageLink');
  if (!a) return;
  a.href = (st && st.pin) ? ('/stage?pin=' + encodeURIComponent(st.pin)) : '/stage';
}

function render() {
  if (!st) return;
  paintStageLink();
  const q = st.queue || [];
  const pending = q.filter(x => x.status === 'pending');
  $('pendingBadge').textContent = String(pending.length);
  $('pendingRequests').innerHTML = pending.map(x =>
    '<div class=pendingItem><span class=sp>' + esc(x.name) + ' · ' + esc(x.song.title) + '<br><small>Waiting for approval</small></span>' +
    '<button class=gold data-ok="' + x.id + '">Approve</button><button class=danger data-no="' + x.id + '">Decline</button></div>'
  ).join('') || '<div style="opacity:.6">No pending song requests.</div>';
  $('queue').innerHTML = q.filter(x => x.status !== 'done' && x.status !== 'rejected' && x.status !== 'skipped' && x.status !== 'pending').map(x =>
    '<div class=queueItem><span class=sp>' + esc(x.name) + ' · ' + esc(x.song.title) + '<br><small>' + esc(x.status) + '</small></span>' +
    '<button class="queuePlay gold" data-cue="' + x.id + '">▶ Play</button>' +
    '<button data-up="' + x.id + '">↑</button>' +
    '<button data-remove="' + x.id + '">✕</button></div>'
  ).join('') || '<div style="opacity:.6">No approved singers yet. Approve a song request to fill the rotation.</div>';
  const micLabel = { off: 'guest mic off', on: 'guest mic on', muted: 'guest muted', needed: 'mic permission needed', denied: 'mic denied' };
  $('roster').innerHTML = (st.guests || []).map(g =>
    '<div class=guestRow><span>' + esc(g.name) + (g.connected ? '' : ' · away') + (g.admitted ? '' : ' · held') +
    '<br><small class=guestMic>' + esc(micLabel[g.micStatus] || 'guest mic off') + (g.singalong ? ' · slot open' : ' · slot muted') + '</small></span>' +
    '<span class=meter style="width:46px"><i style="width:' + Math.round((g.level || 0) * 100) + '%"></i></span>' +
    '<button data-sing="' + g.id + '" data-on="' + (g.singalong ? '0' : '1') + '">' + (g.singalong ? 'Mic ON' : 'Mic OFF') + '</button>' +
    (g.admitted ? '<button data-kick="' + g.id + '">Hold</button>' : '<button data-admit="' + g.id + '">Re-admit</button>') +
    '</div>'
  ).join('') || '<div style="opacity:.6">Waiting for guests</div>';
  if (st.pin && $('pinPill')) $('pinPill').textContent = 'PIN ' + st.pin;
  if (st.song) $('nowTitle').textContent = (st.now ? st.now.name + ' · ' : '') + st.song.title;
  else if (!loadedSongId) $('nowTitle').textContent = 'Pick a song';
  if (live) live.syncFromState(st);
  paintSyncPanel();
  applyHostSingerLead();
  prefetchQueueYouTube();
  maybeMountQueuedYouTube();
  renderScore();
  const stems = !st.song || st.song.stems !== false;
  $('stemBadge').textContent = stems ? 'STEMS · KEY CONTROL' : 'NO STEM / KEY CONTROL';
  $('noStem').classList.toggle('hidden', stems);
  $('sepBtn').classList.toggle('hidden', stems);
  paintLyrics();
}

function boardHtml(rows, me) {
  return (rows || []).map(p => '<div class="row' + (p.id === me ? ' me' : '') + '"><span>' + (p.badge || '') + ' ' + p.rank + '. ' + esc(p.name) + '</span><span>' + Number(p.score || 0).toLocaleString() + '</span></div>').join('') || '<div class=row>No scores yet</div>';
}
function renderScore() {
  const on = !!(st && st.scoring);
  $('scorePane').classList.toggle('hidden', !on);
  $('scoringToggle').checked = on;
  if (!on) return;
  $('hostBoard').innerHTML = boardHtml(st.leaderboard);
  const live = st.perf && st.perf.livePitch != null ? st.perf.livePitch : null;
  $('liveScore').textContent = live == null ? 'Live pitch —' : ('Live pitch ' + live);
  if (st.lastAward) $('lastAward').textContent = st.lastAward.name + ' +' + st.lastAward.gained + ' pts · ' + Number(st.lastAward.score).toLocaleString() + ' total · #' + st.lastAward.rank;
  if (st.ended && st.final) {
    const t = st.final, ord = [1, 0, 2];
    $('finalStand').classList.remove('hidden');
    $('finalStand').innerHTML = '<div class=podium>' + ord.filter(i => t[i]).map(i => '<div class="pod p' + (i + 1) + '"><div class=nm>' + esc(t[i].name) + '</div><div class=blk>' + (i + 1) + '<small>' + Number(t[i].score).toLocaleString() + ' pts</small></div></div>').join('') + '</div>' + boardHtml(t.slice(3));
  } else $('finalStand').classList.add('hidden');
}
function paintLyrics() {
  const t = hostPaPlayhead() + lyricOffsetMs() / 1000;
  const L = lineAt(lrc, t);
  $('lyrics').innerHTML = '<div class=cur>' + esc(L.cur ? L.cur.text : (st && st.song ? st.song.title : 'Lyrics appear here')) + '</div><div class=next>' + esc(L.next ? L.next.text : '') + '</div>';
  if (window.cdgPlayer) window.cdgPlayer.sync(hostPaPlayhead() + lyricOffsetMs() / 1000);
}
function paintSyncPanel() {
  if (!$('syncPanel') || !st) return;
  const lead = singerLeadMs();
  const lyric = lyricOffsetMs();
  if (document.activeElement !== $('singerLead')) $('singerLead').value = String(lead);
  if (document.activeElement !== $('lyricOff')) $('lyricOff').value = String(lyric);
  $('singerLeadV').textContent = formatLead(lead);
  $('lyricOffV').textContent = formatLyric(lyric);
  const badge = $('latBadge');
  if (badge) {
    if (measuredLatency && measuredLatency.ms) badge.textContent = 'Singer delay: ~' + measuredLatency.ms + ' ms (' + measuredLatency.path + ')';
    else badge.textContent = 'Singer delay: —';
  }
}
function sendSync(patch) {
  emit('host:sync', patch).then(r => { if (r && r.state) { st = r.state; paintSyncPanel(); applyHostSingerLead(); paintLyrics(); } });
}
async function refreshLatency() {
  if (!live || !st) return;
  const singerId = st.now && st.now.guestId;
  try { measuredLatency = await live.measureSingerLatency(singerId); } catch (e) {}
  paintSyncPanel();
}

async function resolveCatalogYouTube(song) {
  if (song.youtubeId) return song;
  if (song.source !== 'drive-catalog' && song.source !== 'billboard' && !song.youtubeQuery) return song;
  const q = song.youtubeQuery || ((song.title || '') + ' ' + (song.artist || '') + ' karaoke lyrics');
  if (ytPrefetch.has(q)) return Object.assign(song, await ytPrefetch.get(q));
  toast('Finding a YouTube karaoke track…');
  const pending = (async () => {
    const j = await (await fetch('/api/club/youtube-search?q=' + encodeURIComponent(q))).json();
    song._ytResults = j.results || [];
    lastYtResults = song._ytResults;
    if (j.best) { song.youtubeId = j.best; song.youtubeTitle = j.bestTitle; song.stems = false; }
    else if (j.results && j.results[0]) { song.youtubeId = j.results[0].id; song.youtubeTitle = j.results[0].title; song.stems = false; }
    else toast(j.error || 'No YouTube karaoke track found. Paste a link below.');
    return { youtubeId: song.youtubeId, youtubeTitle: song.youtubeTitle, stems: false, _ytResults: song._ytResults };
  })();
  ytPrefetch.set(q, pending);
  return Object.assign(song, await pending);
}
function prefetchQueueYouTube() {
  const songs = [];
  if (st && st.song) songs.push(st.song);
  for (const item of (st && st.queue) || []) if (item.song) songs.push(item.song);
  for (const song of songs) {
    if (!song || song.youtubeId || (song.source !== 'drive-catalog' && song.source !== 'billboard' && !song.youtubeQuery)) continue;
    resolveCatalogYouTube({ ...song }).catch(() => {});
  }
}
async function maybeMountQueuedYouTube() {
  const song = st && st.song;
  if (!song || !song.youtubeId) return;
  if (ytMountedId === song.youtubeId && ytPlayer) return;
  try { await loadYouTube(song.youtubeId); paintYtPicker(song); loadedSongId = song.id || song.youtubeId; } catch (e) {}
}

function paintYtPicker(song) {
  const box = $('ytPick');
  if (!song || !song.youtubeId) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('ytNow').textContent = 'YouTube karaoke · ' + (song.youtubeTitle || song.title || song.youtubeId);
  const alts = (song._ytResults || lastYtResults || []).filter(v => v.embeddable !== false);
  const list = alts.length ? alts : (song._ytResults || lastYtResults || []);
  const options = list.length ? list : [{ id: song.youtubeId, title: song.youtubeTitle || song.title || song.youtubeId }];
  if ($('ytSelect')) {
    $('ytSelect').innerHTML = options.map(v => '<option value="' + esc(v.id) + '"' + (v.id === song.youtubeId ? ' selected' : '') + '>' + esc(v.title) + '</option>').join('');
    const sw = $('ytSelect').closest('.ytSwitch');
    if (sw) sw.childNodes[0].textContent = 'Switch Video (' + options.length + ' option' + (options.length === 1 ? '' : 's') + ') ';
  }
  if ($('ytAlts')) $('ytAlts').innerHTML = '';
}

async function loadSong(song) {
  const run = loadSongNow(song);
  loadWait = run.catch(() => {});
  return run;
}
async function loadSongNow(song) {
  unlockHostAudio();
  await engine.ensure();
  lrc = [];
  loadedSongId = song.id || song.youtubeId || '';
  $('cdgCanvas').classList.add('hidden'); $('lyrics').classList.remove('hidden');
  $('ytPick').classList.add('hidden');
  if ($('ytTapHint')) $('ytTapHint').classList.add('hidden');
  if (song.source === 'drive-catalog' || song.source === 'billboard' || (!song.instrumental && song.youtubeQuery) || song.youtubeId) song = await resolveCatalogYouTube(song);
  if (song.youtubeId) {
    pauseYtClock();
    ytClock.offset = 0;
    await loadYouTube(song.youtubeId);
    paintYtPicker(song);
    try {
      const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent((song.title || '') + ' ' + (song.artist || '')))).json();
      if (ly.synced) { lrc = parseLrc(ly.synced); $('lyrics').classList.remove('hidden'); }
    } catch (e) {}
  } else {
    pauseYtClock();
    ytClock.offset = 0;
    ytPlayer = null; ytMountedId = '';
    $('yt').classList.add('hidden');
    if (song.instrumental) {
      if (song.guide) await engine.loadStems(song);
      else await engine.loadSingle(song.instrumental);
      if (song.lrc && String(song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(song.lrc)).text()); } catch (e) {} }
      else if (song.lrcText) lrc = parseLrc(song.lrcText);
    }
  }
  if (song.bpm) engine.setBpmDelay(song.bpm);
  const singer = st && st.now && st.guests.find(g => g.id === st.now.guestId);
  if (singer) { engine.setKey(singer.keyShift || 0); $('key').value = singer.keyShift || 0; $('keyV').textContent = singer.keyShift || 0; }
  try { sessionStorage.setItem('karaokeeHostSong', JSON.stringify(song)); } catch (e) {}
  await emit('host:load', { song });
  if (mode === 'easy' && st && st.settings && st.settings.filler) { /* filler handled between singers by host tap or auto */ }
}

async function loadYouTube(id) {
  $('yt').classList.remove('hidden');
  if (ytMountedId === id && ytPlayer) return ytPlayer;
  ytMountedId = id;
  ytPlayer = await KaraokeeYT.mount($('yt'), id, {
    height: 220,
    onAutoplayBlocked: () => { if ($('ytTapHint')) $('ytTapHint').classList.remove('hidden'); },
  });
  return ytPlayer;
}

function play() {
  unlockHostAudio();
  applyHostSingerLead();
  const startYt = () => {
    if (!ytPlayer) return false;
    try {
      if (ytPlayer.startSound) ytPlayer.startSound();
      else {
        if (ytPlayer.unMute) ytPlayer.unMute();
        if (ytPlayer.playVideo) ytPlayer.playVideo();
      }
    } catch (e) {}
    startYtClock(ytClock.offset || 0);
    setTimeout(() => {
      try {
        const state = ytPlayer.getPlayerState && ytPlayer.getPlayerState();
        if (ytPaPlayhead() > 0.05 && state !== 1 && $('ytTapHint')) $('ytTapHint').classList.remove('hidden');
      } catch (e) { if ($('ytTapHint')) $('ytTapHint').classList.remove('hidden'); }
    }, 700);
    return true;
  };
  if (ytPlayer && ytMountedId) startYt();
  else if (st && st.song && st.song.youtubeId) {
    loadYouTube(st.song.youtubeId).then(() => startYt());
  } else {
    if (!(engine.buffers && (engine.buffers.instrumental || engine.buffers.guide))) {
      Promise.resolve(loadWait).then(() => {
        if (!(engine.buffers && (engine.buffers.instrumental || engine.buffers.guide)) && st && st.song) return loadSong({ ...st.song });
      }).then(() => { unlockHostAudio(); applyHostSingerLead(); engine.play(); });
    } else engine.play();
  }
  emit('host:play', { on: true, playhead: hostPerformancePlayhead() });
}
function pause() {
  pauseYtClock();
  engine.pause();
  emit('host:play', { on: false, playhead: hostPerformancePlayhead() });
}

async function cueSong(id, autoplay) {
  unlockHostAudio();
  pause();
  const r = await emit('host:queue:cue', { id });
  if (r.error) { toast(r.error); return; }
  const song = (r.state && r.state.song) || (st && st.song);
  if (song) await loadSong(song);
  if (autoplay) play();
}
async function nextSinger() {
  unlockHostAudio();
  pause();
  const skipFiller = new URLSearchParams(location.search).get('test') === '1';
  if (!skipFiller && (mode === 'easy' || (st && st.settings && st.settings.filler))) await playFiller();
  const r = await emit('host:next', {});
  const song = (r && r.state && r.state.song) || (st && st.song);
  if (song) await loadSong(song);
}
function restartSong() {
  unlockHostAudio();
  seekYtClock(0);
  if (ytPlayer && ytPlayer.seekTo) { try { ytPlayer.seekTo(0, true); } catch (e) {} }
  engine.seek(0);
  play();
}
async function playFiller() {
  try { await engine.loadSingle('/club/demo/filler/filler.wav'); await engine.play(); await new Promise(r => setTimeout(r, 2500)); engine.pause(); } catch (e) {}
}

function showWizard() { wiz = 1; $('wizard').classList.remove('hidden'); paintWiz(); }
function paintWiz() {
  $('wizStep').textContent = 'STEP ' + wiz + ' OF 3';
  if (wiz === 1) { $('wizTitle').textContent = 'Choose a microphone'; $('wizBody').textContent = 'Tap Continue and allow the microphone. Host Mic stays OFF until you turn it on. Wired USB-C is best on iPad Pro.'; }
  if (wiz === 2) { $('wizTitle').textContent = 'Host Mic stays OFF'; $('wizBody').textContent = 'Permission is saved, but the host mic is muted. Use Host Mic: OFF in the top bar when you want to announce or sing.'; }
  if (wiz === 3) { $('wizTitle').textContent = 'Show the QR code'; $('wizBody').textContent = 'Guests scan the code at the bottom, enter a nickname, and request songs. Then tap Play.'; }
}
$('wizNext').onclick = async () => {
  unlockHostAudio();
  if (wiz === 1) { try { const info = await engine.enableMic(); engine.setHostMic(false); paintHostMic(); if (info.bluetooth || info.latency > 0.04) $('btBanner').classList.remove('hidden'); } catch (e) { toast('Mic permission is needed later when you turn Host Mic ON'); } }
  wiz++;
  if (wiz > 3) { $('wizard').classList.add('hidden'); sessionStorage.setItem('karaokeeEasyDone', '1'); return; }
  paintWiz();
};

// SFX
async function sfx(kind) {
  await engine.ensure();
  const c = engine.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.connect(g).connect(engine.master);
  if (kind === 'airhorn') { o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t); o.frequency.linearRampToValueAtTime(380, t + 0.5); g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55); o.start(t); o.stop(t + 0.56); }
  else if (kind === 'rimshot') { o.type = 'triangle'; o.frequency.setValueAtTime(180, t); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.start(t); o.stop(t + 0.2); }
  else {
    const n = c.createBuffer(1, c.sampleRate * (kind === 'drumroll' ? 1.2 : 1.6), c.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (kind === 'drumroll' ? Math.abs(Math.sin(i / 400)) : 1) * Math.pow(1 - i / d.length, 1.2);
    const src = c.createBufferSource(); src.buffer = n; const gg = c.createGain(); gg.gain.value = 0.25; src.connect(gg).connect(engine.master); src.start();
  }
}

// ZIP (store + deflate) for karaoke packs
async function unzip(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf), files = [];
  let i = 0;
  while (i < u.length - 30) {
    if (dv.getUint32(i, true) !== 0x04034b50) { i++; continue; }
    const method = dv.getUint16(i + 8, true), comp = dv.getUint32(i + 18, true), nameLen = dv.getUint16(i + 26, true), extra = dv.getUint16(i + 28, true);
    const name = new TextDecoder().decode(u.subarray(i + 30, i + 30 + nameLen));
    const start = i + 30 + nameLen + extra, data = u.subarray(start, start + comp);
    let out = data;
    if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const ab = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
      out = new Uint8Array(ab);
    }
    files.push({ name, data: out });
    i = start + comp;
  }
  return files;
}
function mapStems(files) {
  const find = re => files.find(f => re.test(f.name));
  const inst = find(/instrumental|karaoke|music|accomp|no.?vocal/i);
  const guide = find(/guide|lead.?voc|vocal(?!.*back)/i);
  const back = find(/back(ing)?|harmon|choir/i);
  return { inst, guide, back };
}
function blobUrl(u8, type) { return URL.createObjectURL(new Blob([u8], { type })); }

async function importFiles(fileList) {
  const files = [...fileList];
  $('importOut').textContent = 'Reading ' + files.length + ' file(s)…';
  let lrcText = '';
  const expanded = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const inner = await unzip(await f.arrayBuffer());
      for (const z of inner) expanded.push({ name: z.name, blob: new Blob([z.data]), data: z.data });
    } else expanded.push({ name: f.name, blob: f, data: new Uint8Array(await f.arrayBuffer()) });
  }
  const lrcF = expanded.find(f => /\.lrc$/i.test(f.name));
  if (lrcF) lrcText = new TextDecoder().decode(lrcF.data);
  const cdg = expanded.find(f => /\.cdg$/i.test(f.name));
  const audio = expanded.find(f => /\.(mp3|wav|m4a|mp4)$/i.test(f.name));
  const stems = mapStems(expanded);
  let song;
  if (stems.inst && stems.guide) {
    song = { id: 'local-' + Date.now(), title: (audio && audio.name) || 'Imported stems', artist: 'Import', source: 'import', stems: true,
      instrumental: blobUrl(stems.inst.data, 'audio/mpeg'), guide: blobUrl(stems.guide.data, 'audio/mpeg'), backing: stems.back ? blobUrl(stems.back.data, 'audio/mpeg') : null, lrcText };
  } else if (audio) {
    song = { id: 'local-' + Date.now(), title: audio.name.replace(/\.[^.]+$/, ''), artist: 'Import', source: 'import', stems: false, instrumental: URL.createObjectURL(audio.blob), lrcText };
    if (cdg) { window.cdgPlayer = new CdgPlayer($('cdgCanvas')); window.cdgPlayer.load(cdg.data.buffer); $('cdgCanvas').classList.remove('hidden'); }
  } else { $('importOut').textContent = 'No playable audio found.'; return; }
  if (!lrcText) {
    try { const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent(song.title))).json(); if (ly.synced) { song.lrcText = ly.synced; lrcText = ly.synced; } } catch (e) {}
  }
  localSongs.push(song);
  await loadSong(song);
  if (lrcText) lrc = parseLrc(lrcText);
  $('importOut').textContent = song.stems ? 'Loaded stem pack.' : 'Loaded track. Guide stem control is off until you separate it.';
  window._lastImport = expanded.find(f => /\.(mp3|wav|m4a)$/i.test(f.name));
}

$('loginGo').onclick = login;
$('pw').addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
$('audioUnlock').onclick = () => { unlockHostAudio(); if (ytPlayer && ytPlayer.startSound) ytPlayer.startSound(); };
['pointerdown', 'touchend', 'click'].forEach(ev => document.addEventListener(ev, () => { unlockHostAudio(); }, { passive: true }));
if (pw) { $('pw').value = pw; }
$('scoringToggle').onchange = () => emit('host:settings', { scoring: $('scoringToggle').checked });
$('pitchScore').oninput = () => { $('pitchV').textContent = $('pitchScore').value; };
$('hostStars').onclick = e => { const b = e.target.closest('[data-star]'); if (b) emit('host:vote', { stars: +b.dataset.star }); };
$('awardBtn').onclick = async () => { await emit('host:pitch', { score: +$('pitchScore').value }); const r = await emit('host:award', {}); if (r.error) toast(r.error); };
$('endNight').onclick = () => emit('host:finish', {});
$('easyBtn').onclick = () => setMode('easy');
$('proBtn').onclick = () => setMode('pro');
$('playBtn').onclick = play;
$('pauseBtn').onclick = pause;
$('restartBtn').onclick = restartSong;
$('nextBtn').onclick = nextSinger;
$('skipBtn').onclick = async () => { pause(); await emit('host:skip', {}); };
$('guideLatch').onclick = () => {
  const on = !engine.guideState().guideLatched;
  engine.setGuideLatched(on);
  $('guideLatch').textContent = on ? 'Guide ON' : 'Guide OFF';
  $('guideLatch').classList.toggle('on', on);
  emit('host:mixer', { guideLatched: on });
};
const rescueOn = e => { e.preventDefault(); engine.setRescue(true); emit('host:mixer', { rescue: true }); };
const rescueOff = () => { engine.setRescue(false); emit('host:mixer', { rescue: false }); };
$('rescue').addEventListener('pointerdown', rescueOn);
$('rescue').addEventListener('pointerup', rescueOff);
$('rescue').addEventListener('pointerleave', rescueOff);
$('rescue').addEventListener('pointercancel', rescueOff);
document.querySelectorAll('[data-fader]').forEach(inp => inp.addEventListener('input', () => {
  const name = inp.dataset.fader, v = inp.value / 100;
  engine.setFader(name, v);
  ({ instrumental: 'vInst', guide: 'vGuide', backing: 'vBack' })[name] && ($( { instrumental: 'vInst', guide: 'vGuide', backing: 'vBack' }[name]).textContent = inp.value);
  const patch = {}; patch[name] = v; emit('host:mixer', patch);
}));
$('key').oninput = () => { $('keyV').textContent = $('key').value; engine.setKey(+$('key').value); emit('host:mixer', { key: +$('key').value }); if (st && st.now && st.now.guestId) emit('host:guest:key', { id: st.now.guestId, key: +$('key').value, guideLevel: engine.guideState().guide }); };
$('tempo').oninput = () => { $('tempoV').textContent = $('tempo').value + '%'; engine.setTempo(+$('tempo').value); emit('host:mixer', { tempo: +$('tempo').value }); applyHostSingerLead(); };
$('loud').oninput = () => { $('loudV').textContent = $('loud').value; if (engine.musicBus) engine.musicBus.gain.value = $('loud').value / 100; };
$('songLimit').onchange = () => emit('host:settings', { songLimit: +$('songLimit').value });
$('singerLead').oninput = () => { const v = clampSingerLeadMs(+$('singerLead').value); $('singerLead').value = String(v); $('singerLeadV').textContent = formatLead(v); previewSingerLead(v); sendSync({ singerLeadMs: v }); };
$('lyricOff').oninput = () => { const v = clampLyricOffsetMs(+$('lyricOff').value); $('lyricOff').value = String(v); $('lyricOffV').textContent = formatLyric(v); sendSync({ lyricOffsetMs: v }); };
$('singerNudges').onclick = e => {
  const b = e.target.closest('[data-lead]'); if (!b) return;
  const next = b.dataset.lead === '0' ? 0 : clampSingerLeadMs(singerLeadMs() + (+b.dataset.lead));
  previewSingerLead(next);
  sendSync({ singerLeadMs: next });
};
$('lyricNudges').onclick = e => {
  const b = e.target.closest('[data-lyric]'); if (!b) return;
  const next = b.dataset.lyric === '0' ? 0 : clampLyricOffsetMs(lyricOffsetMs() + (+b.dataset.lyric));
  sendSync({ lyricOffsetMs: next });
};
$('autoSyncBtn').onclick = async () => {
  await refreshLatency();
  const ms = measuredLatency && measuredLatency.ms || 0;
  const r = await emit('host:sync', { autoSync: true, measuredMs: ms });
  if (r && r.state) { st = r.state; paintSyncPanel(); applyHostSingerLead(); paintLyrics(); toast('Auto-Sync set singer lead to ' + formatLead(singerLeadMs())); }
};
$('tickerGo').onclick = () => emit('host:ticker', { text: $('ticker').value });
$('room').onchange = () => engine.setReverb($('room').value);
['hpf', 'eqLow', 'eqMid', 'eqHigh', 'tune', 'echo', 'rev'].forEach(id => $(id) && $(id).addEventListener('input', () => engine.setDsp({ hpf: +$('hpf').value, low: +$('eqLow').value, mid: +$('eqMid').value, high: +$('eqHigh').value, tune: $('tune').value / 100, delay: $('echo').value / 100, reverb: $('rev').value / 100 })));
$('saveScene').onclick = () => { localStorage.setItem('karaokeeScene', JSON.stringify({ hpf: $('hpf').value, low: $('eqLow').value, mid: $('eqMid').value, high: $('eqHigh').value, tune: $('tune').value, echo: $('echo').value, rev: $('rev').value, room: $('room').value })); toast('Scene saved'); };
$('loadScene').onclick = () => { try { const s = JSON.parse(localStorage.getItem('karaokeeScene') || '{}'); for (const k of ['hpf', 'tune', 'echo', 'rev']) if (s[k] != null && $(k)) $(k).value = s[k]; if (s.room) $('room').value = s.room; engine.setReverb(s.room); toast('Scene recalled'); } catch (e) {} };
$('announce').addEventListener('pointerdown', async () => {
  unlockHostAudio();
  if (!engine.hostMicOn) { toast('Turn Host Mic ON to announce'); return; }
  engine.duckMusic(true);
});
$('announce').addEventListener('pointerup', () => engine.duckMusic(false));
$('hostMicBtn').onclick = () => toggleHostMic();
$('hostMicBtnMixer').onclick = () => toggleHostMic();
$('hostMicSlider').oninput = () => { $('hostMicSliderV').textContent = $('hostMicSlider').value; engine.setHostMicGain(+$('hostMicSlider').value / 100); };
$('demoList').onclick = async e => { unlockHostAudio(); const b = e.target.closest('[data-demo]'); if (!b) return; const song = catalog.find(s => s.id === b.dataset.demo); if (song) await loadSong({ ...song }); };
$('ytGo').onclick = async () => {
  const j = await (await fetch('/api/club/youtube-search?q=' + encodeURIComponent($('ytq').value))).json();
  if (j.hint) $('ytOut').innerHTML = '<div class=banner>' + esc(j.hint) + '</div>';
  else $('ytOut').innerHTML = '';
  $('ytOut').innerHTML += (j.results || []).map(v => '<button type=button class=ghost data-yt="' + esc(v.id) + '" data-title="' + esc(v.title) + '" style="width:100%;margin:4px 0">' + esc(v.title) + '</button>').join('');
};
$('ytOut').onclick = async e => { const b = e.target.closest('[data-yt]'); if (!b) return; await loadSong({ id: b.dataset.yt, title: b.dataset.title, source: 'youtube', stems: false, youtubeId: b.dataset.yt, youtubeTitle: b.dataset.title }); };
$('ytSelect').onchange = async () => {
  const id = $('ytSelect').value; if (!id) return;
  const title = $('ytSelect').selectedOptions[0] ? $('ytSelect').selectedOptions[0].textContent : id;
  const song = { ...(st && st.song || {}), youtubeId: id, youtubeTitle: title, stems: false, source: (st && st.song && st.song.source) || 'youtube' };
  await loadSong(song);
};
$('ytPasteGo').onclick = async () => {
  const id = KaraokeeYT.idFrom($('ytPaste').value);
  if (!id) return toast('Paste a full YouTube link');
  const song = { ...(st && st.song || {}), id: (st && st.song && st.song.id) || id, title: (st && st.song && st.song.title) || 'YouTube karaoke', youtubeId: id, youtubeTitle: 'Pasted YouTube link', stems: false };
  await loadSong(song);
};
$('driveSync').onclick = async () => {
  $('driveNote').textContent = 'Checking the Karaokee songs Drive folder…';
  const r = await fetch('/api/club/drive-sync', { method: 'POST', headers: { 'x-host-pin': pw, 'Content-Type': 'application/json' }, body: '{}' });
  const j = await r.json();
  $('driveNote').textContent = j.note || j.error || 'Drive sync finished.';
  if (j.ok) {
    const cat = await (await fetch('/api/club/catalog')).json();
    catalog = cat.songs || catalog;
    renderCatalog();
    toast(j.private ? 'Drive folder is still private' : ('Drive sync · ' + ((j.songs && j.songs.length) || 0) + ' files'));
  } else toast(j.error || 'Drive sync failed');
};
$('files').onchange = () => importFiles($('files').files);
$('sepBtn').onclick = async () => {
  const f = window._lastImport; if (!f) return toast('Import an audio file first');
  toast('Separating stems…');
  const r = await fetch('/api/club/separate', { method: 'POST', headers: { 'x-host-pin': pw, 'x-filename': f.name, 'Content-Type': 'application/octet-stream' }, body: f.blob });
  const j = await r.json();
  if (!j.ok) return toast(j.error || 'Separation failed');
  const song = { id: j.hash, title: f.name, source: 'separated', stems: true, instrumental: j.stems.instrumental, guide: j.stems.guide, backing: j.stems.backing };
  await loadSong(song); toast('Stems ready');
};
$('pendingRequests').onclick = e => {
  const t = e.target;
  if (t.dataset.ok) emit('host:queue:approve', { id: t.dataset.ok });
  if (t.dataset.no) emit('host:queue:reject', { id: t.dataset.no });
};
$('queue').onclick = e => {
  const t = e.target.closest('[data-cue],[data-up],[data-remove]') || e.target;
  if (t.dataset.cue) cueSong(t.dataset.cue, true);
  if (t.dataset.up) {
    const ids = (st.queue || []).map(q => q.id); const i = ids.indexOf(t.dataset.up); if (i > 0) { ids.splice(i - 1, 0, ids.splice(i, 1)[0]); emit('host:queue:reorder', { ids }); }
  }
  if (t.dataset.remove) emit('host:queue:remove', { id: t.dataset.remove });
};
$('roster').onclick = e => {
  const t = e.target;
  if (t.dataset.sing) emit('host:guest:singalong', { id: t.dataset.sing, on: t.dataset.on === '1' });
  if (t.dataset.admit) emit('host:guest:readmit', { id: t.dataset.admit });
  if (t.dataset.kick) emit('host:guest:kick', { id: t.dataset.kick });
};
$('singPresets').onclick = e => { const b = e.target.closest('[data-preset]'); if (b) emit('host:preset', { preset: b.dataset.preset }); };
$('sfx').onclick = e => { const b = e.target.closest('[data-sfx]'); if (b) sfx(b.dataset.sfx); };
$('voxPresets').innerHTML = ['Natural', 'Pop Star', 'Rock', 'Ballad', 'Choir', 'Robot'].map(n => '<button type=button data-vox="' + n + '">' + n + '</button>').join('');
$('voxPresets').onclick = e => { const b = e.target.closest('[data-vox]'); if (!b) return; engine.applyPreset(b.dataset.vox); toast(b.dataset.vox); };

async function reloadHostLyrics(song) {
  if (!song) { lrc = []; paintLyrics(); return; }
  if (song.lrc && String(song.lrc).startsWith('/')) {
    try { lrc = parseLrc(await (await fetch(song.lrc)).text()); } catch (e) { lrc = []; }
    paintLyrics();
    return;
  }
  if (song.lrcText) { lrc = parseLrc(song.lrcText); paintLyrics(); return; }
  try {
    const ly = await (await fetch('/api/club/lyrics?q=' + encodeURIComponent((song.title || '') + ' ' + (song.artist || '')))).json();
    lrc = ly.synced ? parseLrc(ly.synced) : [];
  } catch (e) { lrc = []; }
  paintLyrics();
}
function savedHostSong() {
  try { return JSON.parse(sessionStorage.getItem('karaokeeHostSong') || 'null'); } catch (e) { return null; }
}
async function rehydrateHostAfterResume(next) {
  st = next || st;
  if (st && st.pin && $('pinPill')) $('pinPill').textContent = 'PIN ' + st.pin;
  if (st && st.song) {
    const songId = st.song.id || st.song.youtubeId || '';
    if (loadedSongId !== songId) await loadSong({ ...st.song });
    else if (!lrc.length) await reloadHostLyrics(st.song);
    render();
    return;
  }
  const saved = savedHostSong();
  if (saved && (saved.id || saved.youtubeId || saved.title)) {
    await loadSong({ ...saved });
    render();
    return;
  }
  loadedSongId = '';
  lrc = [];
  pauseYtClock();
  ytPlayer = null; ytMountedId = '';
  if ($('yt')) { $('yt').classList.add('hidden'); $('yt').innerHTML = ''; }
  if ($('nowTitle')) $('nowTitle').textContent = 'Pick a song';
  paintLyrics();
  render();
}
sock.on('state', s => { st = s; if (!$('app').classList.contains('hidden')) render(); });
sock.on('karaoke:sync', m => {
  if (!st) st = { settings: {} };
  st.settings = { ...(st.settings || {}), ...(m || {}) };
  paintSyncPanel();
  applyHostSingerLead();
  paintLyrics();
});
sock.on('connect', async () => {
  if (!(pw && sessionStorage.getItem('clubPw') && $('app').classList.contains('hidden') === false)) return;
  if (hostResumeBusy) return;
  hostResumeBusy = true;
  try {
    const r = await emit('host:resume', { pw });
    if (r && r.state) await rehydrateHostAfterResume(r.state);
  } catch (e) {}
  hostResumeBusy = false;
});

setInterval(() => {
  applyYtPaClock();
  paintLyrics();
  paintAudioBanner();
  const singer = engine.singerLevel();
  const hostMic = engine.hostMicLevel();
  paintHostMic();
  if ($('micMeter')) $('micMeter').style.width = Math.round(singer * 100) + '%';
  if (st && st.now && st.now.guestId && singer > 0 && Date.now() - (paintLyrics.levelAt || 0) > 400) { paintLyrics.levelAt = Date.now(); emit('host:level', { id: st.now.guestId, level: singer }); }
  if (st && st.scoring && st.playing && Math.max(singer, hostMic) > 0.02 && Date.now() - (renderScore.liveAt || 0) > 800) { renderScore.liveAt = Date.now(); emit('host:live', { score: Math.round(Math.min(100, Math.max(singer, hostMic) * 140)) }); }
  if (engine.playing && engine.duration && hostPaPlayhead() >= engine.duration - 0.05) { pause(); if (mode === 'easy') nextSinger(); }
  if (ytMountedId && ytClock.playing && ytPlayer && ytPlayer.getDuration) {
    try {
      const dur = ytPlayer.getDuration();
      if (dur && hostPaPlayhead() >= dur - 0.12) { pause(); if (mode === 'easy') nextSinger(); }
    } catch (e) {}
  }
}, 120);
setInterval(() => { if (!$('app').classList.contains('hidden')) refreshLatency(); }, 1500);

// expose for verification
window.KaraokeeHost = {
  engine, login, loadSong, play, pause, nextSinger, cueSong, catalog: () => catalog,
  guide: () => engine.guideState(),
  setGuideFader: v => { $('fGuide').value = Math.round(v * 100); engine.setFader('guide', v); $('vGuide').textContent = $('fGuide').value; },
  latch: on => { engine.setGuideLatched(on); $('guideLatch').textContent = on ? 'Guide ON' : 'Guide OFF'; },
  state: () => st,
  live: () => live,
  unlock: unlockHostAudio,
  songLevel: () => engine.songLevel(),
  singerLevel: () => engine.singerLevel(),
  audioState: () => engine.audioState(),
  ytPlayer: () => ytPlayer,
  ytMountedId: () => ytMountedId,
  loaded: () => !!(engine.buffers && (engine.buffers.instrumental || engine.buffers.guide) || ytMountedId),
  hostMicOn: () => !!engine.hostMicOn,
  hostMicLevel: () => engine.hostMicLevel(),
  hostMicTrackLive: () => engine.hostMicTrackLive(),
  setHostMic: on => { engine.setHostMic(on); paintHostMic(); },
  toggleHostMic,
  singerLeadMs,
  lyricOffsetMs,
  clampSingerLeadMs,
  clampLyricOffsetMs,
  formatLead,
  formatLyric,
  hostPerformancePlayhead,
  hostPaPlayhead,
  applyHostSingerLead,
  measuredLatency: () => measuredLatency,
  refreshLatency,
};

setMode('easy');
paintHostMic();
if (pw) login();
})();
