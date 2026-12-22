'use strict';
(() => {
const $ = id => document.getElementById(id);
const ROLE = document.body.dataset.role || 'player';
const PAGE_SIZE = () => (innerWidth <= 640 ? 8 : innerWidth <= 980 ? 12 : 12);
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const sock = io('/jukebox');

const ui = {
  view: 'albums',
  letter: '',
  page: 0,
  sort: 'title',
  group: '',
  artist: '',
  q: '',
  browse: 'grid',
  items: [],
  library: null,
  state: null,
  hostPw: sessionStorage.getItem('jukeboxPw') || '',
  pending: null,
  activeAudio: 'A',
};

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._tm); toast._tm = setTimeout(() => t.classList.remove('show'), 1800);
}
function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function letterOf(name) {
  const ch = String(name || '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

async function loadLibrary() {
  ui.library = await (await fetch('/api/jukebox/library')).json();
  $('modePill').textContent = ui.library.demo ? 'DEMO' : 'DRIVE';
  const banner = $('setupBanner');
  if (ui.library.demo) {
    banner.classList.remove('hidden');
    banner.innerHTML = '<b>Demo mode.</b> Share Jukebox Music as Anyone with the link, set GOOGLE_DRIVE_API_KEY, then Settings → Rescan. Details are in Settings.';
  } else banner.classList.add('hidden');
  await refreshBrowse();
}

async function refreshBrowse() {
  if (ui.view === 'playlist') {
    renderPlaylist();
    return;
  }
  if (ui.view === 'search') {
    openSearch();
    return;
  }
  const params = new URLSearchParams({ view: ui.view, sort: ui.sort, letter: ui.letter, q: ui.q, group: ui.group, artist: ui.artist });
  const data = await (await fetch('/api/jukebox/browse?' + params)).json();
  ui.items = data.items || [];
  ui.page = Math.min(ui.page, Math.max(0, Math.ceil(ui.items.length / PAGE_SIZE()) - 1));
  renderStage();
}

function viewTitle() {
  return ({ albums: 'Albums', artists: 'Artists', songs: 'Songs', genres: 'Genres', years: 'Years', search: 'Search', playlist: 'Playlist' })[ui.view] || 'Albums';
}

function renderStage() {
  $('viewLabel').textContent = viewTitle();
  document.querySelectorAll('#dock [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === ui.view));
  const size = PAGE_SIZE();
  const start = ui.page * size;
  const slice = ui.items.slice(start, start + size);
  const noun = ui.view === 'songs' ? 'songs' : ui.view === 'artists' ? 'artists' : ui.view === 'genres' ? 'genres' : ui.view === 'years' ? 'years' : 'albums';
  const from = ui.items.length ? start + 1 : 0;
  const to = Math.min(ui.items.length, start + slice.length);
  $('rangeLabel').textContent = from + '–' + to + ' of ' + ui.items.length + ' ' + noun;

  const grid = $('grid'), list = $('listView'), flow = $('flowView');
  grid.classList.toggle('hidden', ui.browse !== 'grid' && ui.browse !== 'carousel');
  list.classList.toggle('hidden', ui.browse !== 'list');
  flow.classList.toggle('hidden', ui.browse !== 'coverflow');
  grid.classList.toggle('carousel', ui.browse === 'carousel');

  if (ui.browse === 'list') {
    list.innerHTML = slice.map(itemCardList).join('') || '<p>No matches.</p>';
    list.querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
    return;
  }
  if (ui.browse === 'coverflow') {
    flow.innerHTML = slice.map((it, i) => {
      const mid = Math.floor(slice.length / 2);
      const off = i - mid;
      return '<div class="flowItem" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '" style="transform:translateX(' + (off * 46) + '%) rotateY(' + (off * -28) + 'deg) scale(' + (1 - Math.abs(off) * 0.12) + ');opacity:' + (1 - Math.abs(off) * 0.18) + ';z-index:' + (20 - Math.abs(off)) + '"><img src="' + (it.cover || '') + '" alt=""><div class="meta"><b>' + esc(it.artist || it.title) + '</b><span>' + esc(it.title) + '</span></div></div>';
    }).join('');
    flow.querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
    return;
  }
  grid.innerHTML = slice.map((it, i) => {
    const ry = ui.browse === 'carousel' ? ((i - 2.5) * 8) : 0;
    return '<article class="card" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '" style="--ry:' + ry + 'deg"><div class="meta"><b>' + esc(it.artist || it.title) + '</b><span>' + esc(it.type === 'track' ? it.title : (it.title || '')) + '</span></div><img src="' + (it.cover || '') + '" alt=""></article>';
  }).join('') || '<p>No matches.</p>';
  grid.querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
}

function itemCardList(it) {
  return '<div class="listRow" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '"><img src="' + (it.cover || '') + '" alt=""><div><b>' + esc(it.title) + '</b><div>' + esc(it.artist || '') + '</div></div><span>' + esc(it.year || it.albums || '') + '</span></div>';
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function openItem(ds) {
  const type = ds.type || 'album';
  if (type === 'album') return openAlbum(ds.id);
  if (type === 'track') return queueTrack(ds.id);
  if (type === 'artist') { ui.artist = ui.items.find(i => i.id === ds.id)?.artist || ''; ui.view = 'albums'; ui.page = 0; ui.group = ''; return refreshBrowse(); }
  if (type === 'genre' || type === 'year') {
    ui.group = ui.items.find(i => i.id === ds.id)?.title || '';
    ui.view = type === 'genre' ? 'genres' : 'years';
    ui.page = 0;
    return refreshBrowse();
  }
}

async function openAlbum(id) {
  const data = await (await fetch('/api/jukebox/album/' + encodeURIComponent(id))).json();
  if (!data.ok) return toast('Album not found');
  const a = data.album;
  $('albumCover').src = a.cover;
  $('albumTitle').textContent = a.title;
  $('albumMeta').textContent = a.artist + (a.year ? ' · ' + a.year : '') + (a.genre ? ' · ' + a.genre : '');
  $('albumTracks').innerHTML = (a.trackList || []).map(t =>
    '<div class="trackRow"><span>' + (t.track || '') + '</span><div><b>' + esc(t.title) + '</b><div>' + esc(t.artist) + '</div></div><div class="acts"><button data-q="' + t.id + '">Queue</button><button data-n="' + t.id + '">Play Next</button><button data-p="' + t.id + '">Play Now</button></div></div>'
  ).join('');
  $('albumSheet').classList.remove('hidden');
  $('albumQueueAll').onclick = () => sock.emit('queueAlbum', { id: a.id }, () => toast('Album queued'));
  $('albumPlayNow').onclick = () => { const first = a.trackList[0]; if (first) sock.emit('queue', { id: first.id, now: 1 }); };
  $('albumTracks').querySelectorAll('[data-q]').forEach(b => b.onclick = () => queueTrack(b.dataset.q));
  $('albumTracks').querySelectorAll('[data-n]').forEach(b => b.onclick = () => queueTrack(b.dataset.n, { next: 1 }));
  $('albumTracks').querySelectorAll('[data-p]').forEach(b => b.onclick = () => queueTrack(b.dataset.p, { now: 1 }));
}

function queueTrack(id, extra) {
  sock.emit('queue', { id, ...(extra || {}) }, r => toast(r && r.ok ? (extra && extra.now ? 'Playing now' : extra && extra.next ? 'Playing next' : 'Queued') : (r && r.error) || 'Could not queue'));
}

function renderLetters() {
  $('letters').innerHTML = LETTERS.map(L => '<button type="button" data-letter="' + L + '"' + (ui.letter === L ? ' class="on"' : '') + '>' + L + '</button>').join('');
  $('letters').querySelectorAll('button').forEach(b => b.onclick = () => {
    ui.letter = ui.letter === b.dataset.letter ? '' : b.dataset.letter;
    ui.page = 0; renderLetters(); refreshBrowse();
  });
}

function renderQueue() {
  const st = ui.state || { queue: [], now: null };
  const slots = [];
  if (st.now) slots.push({ ...st.now, now: true, eta: liveRemain(st) });
  for (const q of st.queue || []) slots.push(q);
  while (slots.length < 5) slots.push(null);
  $('queueStrip').innerHTML = slots.slice(0, 5).map(s => {
    if (!s) return '<div class="slot empty"><div></div><div><b>Empty</b><span>Waiting for a song</span><em>--:--</em></div></div>';
    return '<div class="slot' + (s.now ? ' now' : '') + '"><img src="' + (s.cover || '') + '" alt=""><div><b>' + esc(s.title) + '</b><span>' + esc(s.artist) + '</span><em>' + fmt(s.now ? liveRemain(st) : s.eta) + '</em></div></div>';
  }).join('');
  $('playBtn').querySelector('span').textContent = st.playing ? 'Pause' : 'Play';
  $('playBtn').querySelector('i').textContent = st.playing ? '❚❚' : '▶';
}

function liveRemain(st) {
  if (!st.now) return 0;
  const dur = Number(st.now.duration) || 0;
  let head = Number(st.playhead) || 0;
  if (st.playing) head += (Date.now() - (st.playheadAt || Date.now())) / 1000;
  return Math.max(0, dur - head);
}

function renderPlaylist() {
  ui.items = ((ui.state && ui.state.queue) || []).map(q => ({ ...q, type: 'track' }));
  if (ui.state && ui.state.now) ui.items.unshift({ ...ui.state.now, type: 'track' });
  $('viewLabel').textContent = 'Playlist';
  renderStage();
}

function openSearch() {
  $('searchSheet').classList.remove('hidden');
  $('searchInput').focus();
}

async function runSearch(q) {
  ui.q = q;
  const data = await (await fetch('/api/jukebox/search?q=' + encodeURIComponent(q))).json();
  $('searchHits').innerHTML = (data.hits || []).map(h =>
    '<div class="hit" data-id="' + (h.type === 'album' ? h.albumId : h.id) + '" data-type="' + h.type + '"><img src="' + (h.cover || '') + '" alt=""><div><b>' + esc(h.title) + '</b><div>' + esc(h.artist) + ' · ' + esc(h.album || '') + '</div></div></div>'
  ).join('') || (q ? '<p>No matches.</p>' : '');
  $('searchHits').querySelectorAll('.hit').forEach(el => el.onclick = () => {
    $('searchSheet').classList.add('hidden');
    openItem(el.dataset);
  });
}

function buildKeys() {
  const keys = '1234567890QWERTYUIOPASDFGHJKLZXCVBNM ⌫'.split('');
  $('touchKeys').innerHTML = keys.map(k => '<button type="button" data-k="' + k + '">' + (k === ' ' ? '␣' : k) + '</button>').join('');
  $('touchKeys').onclick = e => {
    const k = e.target.dataset.k; if (!k) return;
    const inp = $('searchInput');
    if (k === '⌫') inp.value = inp.value.slice(0, -1);
    else inp.value += k === ' ' ? ' ' : k.toLowerCase();
    runSearch(inp.value);
  };
}

function needPin(action) {
  if (!ui.state || !ui.state.partyMode || ui.hostPw) return Promise.resolve(true);
  ui.pending = action;
  $('pinSheet').classList.remove('hidden');
  $('pinPrompt').value = '';
  $('pinErr').textContent = '';
  return Promise.resolve(false);
}

function control(action, extra) {
  sock.emit('control', { action, pw: ui.hostPw, ...(extra || {}) }, r => {
    if (r && r.locked) { ui.hostPw = ''; sessionStorage.removeItem('jukeboxPw'); needPin(() => control(action, extra)); }
    else if (r && !r.ok) toast(r.error || 'Locked');
  });
}

function applySkin(name) {
  document.body.className = 'skin-' + name + (ROLE === 'remote' ? ' remote' : '');
  localStorage.setItem('jukeboxSkin', name);
}

// Audio engine: two elements for crossfade, host kiosk is the player.
const audio = { A: $('audioA'), B: $('audioB') };
let fading = false;
function currentEl() { return audio[ui.activeAudio]; }
function otherEl() { return audio[ui.activeAudio === 'A' ? 'B' : 'A']; }

function setVol() {
  const st = ui.state || {};
  const v = st.muted ? 0 : (st.volume == null ? 0.85 : st.volume);
  currentEl().volume = v;
  otherEl().volume = fading ? otherEl().volume : 0;
  $('volSlider').value = st.volume == null ? 0.85 : st.volume;
}

async function playNow(track) {
  if (!track) { currentEl().pause(); otherEl().pause(); return; }
  const el = currentEl();
  if (el.dataset.qid === track.qid && !el.paused) return;
  const fade = (ui.state && ui.state.crossfade) || 0;
  if (fade > 0 && !el.paused && el.src) {
    const nxt = otherEl();
    nxt.src = track.url;
    nxt.dataset.qid = track.qid;
    nxt.volume = 0;
    try { await nxt.play(); } catch (e) {}
    fading = true;
    const start = performance.now();
    const from = el;
    (function step(now) {
      const t = Math.min(1, (now - start) / (fade * 1000));
      from.volume = (ui.state.muted ? 0 : ui.state.volume) * (1 - t);
      nxt.volume = (ui.state.muted ? 0 : ui.state.volume) * t;
      if (t < 1) requestAnimationFrame(step);
      else { from.pause(); fading = false; ui.activeAudio = ui.activeAudio === 'A' ? 'B' : 'A'; }
    })(start);
  } else {
    el.src = track.url;
    el.dataset.qid = track.qid;
    el.volume = ui.state && ui.state.muted ? 0 : (ui.state && ui.state.volume) || 0.85;
    try { await el.play(); } catch (e) { toast('Tap Play to start audio'); }
  }
}

function bindAudio(el) {
  el.addEventListener('ended', () => { if (el === currentEl() || !fading) sock.emit('ended'); });
  el.addEventListener('timeupdate', () => {
    if (el !== currentEl()) return;
    sock.emit('progress', { playhead: el.currentTime, duration: el.duration || 0 });
    if (ui.state && ui.state.now && (!ui.state.now.duration || ui.state.now.duration < 1) && el.duration) ui.state.now.duration = el.duration;
  });
}
bindAudio(audio.A); bindAudio(audio.B);

sock.on('connect', () => sock.emit('hello', { role: ROLE, name: ROLE === 'player' ? 'Jukebox' : 'Guest' }));
sock.on('state', st => {
  ui.state = st;
  renderQueue();
  setVol();
  if (ROLE === 'player') {
    if (st.now && st.playing) playNow(st.now);
    else if (!st.playing) { currentEl().pause(); otherEl().pause(); }
    if (!st.now) { currentEl().removeAttribute('src'); }
  }
  if (ui.view === 'playlist') renderPlaylist();
  $('libNote').textContent = (st.library && st.library.note) || '';
  $('statsBox').textContent = 'History: ' + ((st.history || []).map(h => h.title).slice(-5).join(' · ') || 'none yet');
  $('partyToggle').checked = !!st.partyMode;
  $('shuffleToggle').checked = !!st.shuffle;
  $('autoRandom').checked = !!st.autoRandom;
  $('repeatSelect').value = st.repeat || 'off';
  $('crossfade').value = st.crossfade || 0;
  $('crossfadeV').textContent = (st.crossfade || 0) + 's';
});
sock.on('tick', t => {
  if (!ui.state) return;
  ui.state.playhead = t.playhead; ui.state.playheadAt = t.playheadAt; ui.state.playing = t.playing;
  if (ui.state.now && t.duration) ui.state.now.duration = t.duration;
  renderQueue();
});
sock.on('library', () => loadLibrary());

document.querySelectorAll('#dock [data-view]').forEach(b => b.onclick = () => {
  ui.view = b.dataset.view; ui.page = 0; ui.group = ''; ui.artist = '';
  if (ui.view === 'search') openSearch();
  else refreshBrowse();
});
$('prevPage').onclick = () => { ui.page = Math.max(0, ui.page - 1); renderStage(); };
$('nextPage').onclick = () => { ui.page = Math.min(Math.max(0, Math.ceil(ui.items.length / PAGE_SIZE()) - 1), ui.page + 1); renderStage(); };
$('sortBtn').onclick = () => { ui.sort = ui.sort === 'title' ? 'artist' : ui.sort === 'artist' ? 'year' : 'title'; toast('Sorted by ' + ui.sort); refreshBrowse(); };
$('backBtn').onclick = () => {
  if (!$('albumSheet').classList.contains('hidden')) return $('albumSheet').classList.add('hidden');
  if (ui.group || ui.artist) { ui.group = ''; ui.artist = ''; return refreshBrowse(); }
  ui.view = 'albums'; ui.letter = ''; ui.page = 0; renderLetters(); refreshBrowse();
};
$('homeBtn').onclick = () => { location.href = '/club'; };
$('playBtn').onclick = async () => {
  if (ui.state && ui.state.playing) {
    if (!await needPin(() => $('playBtn').click())) return;
    control('pause');
  } else control('play');
  currentEl().play().catch(() => {});
};
$('nextBtn').onclick = async () => { if (!await needPin(() => $('nextBtn').click())) return; control('skip'); };
$('volBtn').onclick = async () => { if (!await needPin(() => $('volBtn').click())) return; $('volSheet').classList.toggle('hidden'); };
$('volSlider').oninput = () => control('volume', { volume: Number($('volSlider').value) });
$('muteBtn').onclick = () => control('mute', { muted: !(ui.state && ui.state.muted) });
$('settingsBtn').onclick = () => $('settingsSheet').classList.remove('hidden');
$('qrBtn').onclick = () => {
  const url = location.origin + '/jukebox/remote';
  $('qrUrl').textContent = url;
  $('qrImg').src = '/api/qr?u=' + encodeURIComponent(url);
  $('qrSheet').classList.remove('hidden');
};
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => {
  $(b.dataset.close).classList.add('hidden');
  if (b.dataset.close === 'searchSheet' && ui.view === 'search') { ui.view = 'albums'; refreshBrowse(); }
});
$('searchInput').oninput = () => runSearch($('searchInput').value);
$('unlockBtn').onclick = () => {
  const pw = $('pinInput').value;
  sock.emit('control', { action: 'unlock', pw }, r => {
    if (r && r.ok) { ui.hostPw = pw; sessionStorage.setItem('jukeboxPw', pw); $('lockNote').textContent = 'Admin unlocked.'; toast('Unlocked'); }
    else toast('Wrong host PIN');
  });
};
$('pinOk').onclick = () => {
  const pw = $('pinPrompt').value;
  sock.emit('control', { action: 'unlock', pw }, r => {
    if (r && r.ok) {
      ui.hostPw = pw; sessionStorage.setItem('jukeboxPw', pw);
      $('pinSheet').classList.add('hidden');
      if (typeof ui.pending === 'function') ui.pending();
      ui.pending = null;
    } else $('pinErr').textContent = 'Wrong host PIN';
  });
};
$('skinSelect').onchange = () => applySkin($('skinSelect').value);
$('browseMode').onchange = () => { ui.browse = $('browseMode').value; localStorage.setItem('jukeboxBrowse', ui.browse); renderStage(); };
$('crossfade').onchange = async () => { if (!await needPin()) return; control('crossfade', { crossfade: Number($('crossfade').value) }); };
$('shuffleToggle').onchange = async () => { if (!await needPin()) return; control('shuffle', { shuffle: $('shuffleToggle').checked }); };
$('repeatSelect').onchange = async () => { if (!await needPin()) return; control('repeat', { repeat: $('repeatSelect').value }); };
$('autoRandom').onchange = async () => { if (!await needPin()) return; control('autoRandom', { autoRandom: $('autoRandom').checked }); };
$('partyToggle').onchange = () => control('party', { partyMode: $('partyToggle').checked, pw: ui.hostPw });
$('volumeCap').onchange = async () => { if (!await needPin()) return; control('cap', { volumeCap: Number($('volumeCap').value) }); };
$('rescanBtn').onclick = async () => {
  if (!ui.hostPw && !await needPin(() => $('rescanBtn').click())) return;
  toast('Scanning Google Drive…');
  const r = await fetch('/api/jukebox/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': ui.hostPw }, body: JSON.stringify({ pw: ui.hostPw }) });
  const j = await r.json();
  toast(j.ok ? (j.note || 'Scan complete') : (j.error || 'Scan failed'));
  loadLibrary();
};
$('clearQueueBtn').onclick = async () => { if (!await needPin()) return; control('clear'); };

applySkin(localStorage.getItem('jukeboxSkin') || 'classic');
$('skinSelect').value = localStorage.getItem('jukeboxSkin') || 'classic';
ui.browse = localStorage.getItem('jukeboxBrowse') || 'grid';
$('browseMode').value = ui.browse;
renderLetters();
buildKeys();
loadLibrary();
setInterval(() => { if (ui.state) renderQueue(); }, 500);
addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement !== $('searchInput')) { e.preventDefault(); openSearch(); }
});
})();
