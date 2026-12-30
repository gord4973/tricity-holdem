'use strict';
(() => {
const $ = id => document.getElementById(id);
const ROLE = document.body.dataset.role || 'player';
const LETTERS = ['⚡', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '~'];
const BAR_VIEWS = new Set(['artists', 'songs', 'genres', 'years']);
const GENRE_COLORS = ['#d84a1b', '#c47a12', '#2f8f4e', '#2a6fbf', '#8a3d9b', '#b8324a', '#1f8a8a', '#a15c12'];
const PLAYLIST_CACHE = 'jukeboxPlaylists';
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
  allItems: [],
  flipping: false,
  focus: 0,
  loadPct: 8,
  library: null,
  state: null,
  hostPw: sessionStorage.getItem('jukeboxPw') || '',
  pending: null,
  activeAudio: 'A',
  detail: null,
  playlists: [],
  playlistId: '',
  playlist: null,
  playlistPage: 0,
  playlistSel: 0,
  addingTo: '',
  sheetMode: '',
  libraryNeedsSync: false,
  librarySocketReady: false,
};

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._tm); toast._tm = setTimeout(() => t.classList.remove('show'), 1800);
}
function setScanBadge(msg, show) {
  const el = $('scanBadge');
  if (!el) return;
  if (!show) { el.classList.add('hidden'); return; }
  el.textContent = msg;
  el.classList.remove('hidden');
}
function scanIsActive(info) {
  return !!(info && (info.scanning || info.started));
}
function applyScanStatus(info) {
  if (!info) return;
  if (scanIsActive(info)) {
    const Sync = librarySync();
    const label = typeof Sync.scanBadgeLabel === 'function' ? Sync.scanBadgeLabel(info) : 'Checking Drive…';
    setScanBadge(label, true);
    startScanWatch();
    return;
  }
  stopScanWatch();
  if (info.skipped) { setScanBadge('', false); return; }
  if (info.addedTracks > 0) {
    const msg = '+' + info.addedTracks + ' new track' + (info.addedTracks === 1 ? '' : 's') + ' added';
    setScanBadge(msg, true);
    toast(msg);
    clearTimeout(setScanBadge._tm);
    setScanBadge._tm = setTimeout(() => setScanBadge('', false), 2400);
    return;
  }
  setScanBadge('', false);
}
function requestBackgroundScan() {
  fetch('/api/jukebox/refresh', { method: 'POST' }).then(r => r.json()).then(applyScanStatus).catch(() => {});
  if (sock.connected) sock.emit('refresh', { reason: 'open' }, applyScanStatus);
}
const LOAD_MSGS = ['Importing Music…', 'Collecting cover arts…', 'Sorting music…'];
function showLoad(on) {
  const card = $('loadCard');
  if (!card) return;
  if (!on) {
    card.classList.add('hidden');
    card.classList.remove('driveScan');
    clearInterval(showLoad._tm);
    $('loadFill').style.width = '100%';
    if ($('loadProgress')) { $('loadProgress').textContent = ''; $('loadProgress').classList.add('hidden'); }
    return;
  }
  card.classList.remove('hidden', 'driveScan');
  if ($('loadProgress')) { $('loadProgress').textContent = ''; $('loadProgress').classList.add('hidden'); }
  let i = 0;
  $('loadStatus').textContent = LOAD_MSGS[0];
  clearInterval(showLoad._tm);
  showLoad._tm = setInterval(() => {
    i = (i + 1) % LOAD_MSGS.length;
    $('loadStatus').textContent = LOAD_MSGS[i];
    ui.loadPct = Math.min(92, ui.loadPct + 11);
    $('loadFill').style.width = ui.loadPct + '%';
  }, 700);
}
function librarySync() {
  return window.JukeboxLibrarySync || {};
}
function currentScanProgress(info) {
  return (info && info.progress) || (ui.scanInfo && ui.scanInfo.progress) || (ui.library && ui.library.progress) || null;
}
function renderDriveSearchProgress(info) {
  const Sync = librarySync();
  const progress = currentScanProgress(info);
  const pct = typeof Sync.scanProgressPercent === 'function' ? Sync.scanProgressPercent(progress, true) : 4;
  $('loadFill').style.width = pct + '%';
  const line = $('loadProgress');
  if (line) {
    line.textContent = typeof Sync.formatScanProgress === 'function' ? Sync.formatScanProgress(progress) : 'Connecting to Google Drive…';
    line.classList.remove('hidden');
  }
}
function showDriveSearch(on, info) {
  const card = $('loadCard');
  if (!card) return;
  if (!on) {
    showLoad(false);
    return;
  }
  card.classList.remove('hidden');
  card.classList.add('driveScan');
  clearInterval(showLoad._tm);
  $('loadStatus').textContent = 'Searching for new music…';
  renderDriveSearchProgress(info);
  if (scanIsActive(info) || scanIsActive(ui.scanInfo) || (ui.library && ui.library.scanning)) {
    applyScanStatus({ scanning: true, progress: currentScanProgress(info) });
    startScanWatch();
  }
}
function stopScanWatch() {
  clearInterval(startScanWatch._tm);
  startScanWatch._tm = null;
}
function startScanWatch() {
  if (startScanWatch._tm) return;
  pollScanStatus();
  startScanWatch._tm = setInterval(pollScanStatus, 1500);
}
async function pollScanStatus() {
  if (pollScanStatus._busy) return;
  pollScanStatus._busy = true;
  try {
    const st = await (await fetch('/api/jukebox/status')).json();
    applyLiveScan(st, { fromPoll: true });
  } catch (e) {
  } finally {
    pollScanStatus._busy = false;
  }
}
function applyLiveScan(info, opts) {
  if (!info) return;
  ui.scanInfo = info;
  const scanning = scanIsActive(info);
  if (scanning) {
    applyScanStatus(info);
    const overlayVisible = $('loadCard') && !$('loadCard').classList.contains('hidden') && $('loadCard').classList.contains('driveScan');
    const Sync = librarySync();
    const showOverlay = overlayVisible || (typeof Sync.shouldShowDriveSearchOverlay === 'function' && Sync.shouldShowDriveSearchOverlay(ui.library, ui.library));
    if (showOverlay) showDriveSearch(true, info);
    return;
  }
  const wasWatching = !!startScanWatch._tm;
  applyScanStatus(info);
  if ((opts && opts.fromPoll) && wasWatching) maybeReloadLibrary(info, { fromPoll: true });
}
function applyLibraryChrome() {
  const lib = ui.library || {};
  const drive = !lib.demo;
  $('modePill').textContent = drive ? 'DRIVE' : 'DEMO';
  const banner = $('setupBanner');
  if (lib.demo) {
    banner.classList.remove('hidden');
    banner.innerHTML = '<b>Demo mode.</b> Share Jukebox Music as Anyone with the link and set GOOGLE_DRIVE_API_KEY. The jukebox checks Drive automatically when it opens. Details are in Settings.';
  } else banner.classList.add('hidden');
}
function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function fmtLong(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function letterOf(name) {
  const ch = String(name || '').trim().charAt(0).toUpperCase();
  if (/[A-Z]/.test(ch)) return ch;
  return '#';
}
function validMusicYear(year) {
  const y = Number(year) || 0;
  return y >= 1900 && y <= 2035 ? y : 0;
}
function decadeOf(year) {
  const y = validMusicYear(year);
  if (!y) return '';
  const start = Math.floor(y / 10) * 10;
  return start + '-' + (start + 9);
}
function isBarView() {
  return BAR_VIEWS.has(ui.view);
}
function isPillView() {
  return isBarView();
}
function PAGE_SIZE() {
  if (isBarView()) return innerWidth <= 640 ? 8 : 16;
  if (ui.browse === 'list' && ui.view === 'albums') return innerWidth <= 640 ? 8 : 16;
  return innerWidth <= 640 ? 8 : 12;
}
function PLAYLIST_PAGE() { return 8; }
function itemKey(it) {
  if (ui.view === 'artists') return it.artist || it.title;
  return it.title || it.artist;
}
function artistKey(name) {
  return String(name || '').trim().toLowerCase();
}
function sameArtist(a, b) {
  return artistKey(a) === artistKey(b);
}
function filterNoun() {
  return ui.view === 'songs' ? 'songs' : ui.view === 'artists' ? 'artists' : ui.view === 'genres' ? 'genres' : ui.view === 'years' ? 'years' : 'albums';
}
function applyLetterFilter() {
  const letter = ui.letter;
  if (!letter || letter === '⚡' || letter === '~') ui.items = (ui.allItems || []).slice();
  else ui.items = (ui.allItems || []).filter(it => letterOf(itemKey(it)) === letter);
}
function emptyFilterMessage() {
  const noun = filterNoun();
  if (ui.letter && ui.letter !== '⚡') return 'No ' + noun + ' starting with "' + ui.letter + '"';
  return 'No matches.';
}
function maxPage() {
  return Math.max(0, Math.ceil(ui.items.length / PAGE_SIZE()) - 1);
}
function allTracks() { return (ui.library && ui.library.tracks) || []; }
function allAlbums() { return (ui.library && ui.library.albums) || []; }
function foldSearch(value) {
  return String(value || '').toLowerCase().replace(/['’]/g, '').replace(/[.\-]/g, ' ').replace(/\s+/g, ' ').trim();
}
function searchIncludes(hay, needle) {
  const h = String(hay || '').toLowerCase();
  const n = String(needle || '').trim().toLowerCase();
  if (!n) return false;
  if (h.includes(n)) return true;
  const foldedNeedle = foldSearch(n);
  return !!(foldedNeedle && foldSearch(h).includes(foldedNeedle));
}

let libraryLoadPromise = null;
function maybeReloadLibrary(info, opts) {
  const Sync = librarySync();
  const reload = typeof Sync.shouldReloadLibrary === 'function'
    ? Sync.shouldReloadLibrary(ui.library, info, Object.assign({ reconnect: ui.libraryNeedsSync }, opts || {}))
    : true;
  if (!reload) return Promise.resolve(ui.library);
  return loadLibrary({ silent: true });
}
async function loadLibrary(opts) {
  if (libraryLoadPromise) return libraryLoadPromise;
  libraryLoadPromise = loadLibraryNow(opts).finally(() => { libraryLoadPromise = null; });
  return libraryLoadPromise;
}
async function loadLibraryNow(opts) {
  const silent = !!(opts && opts.silent);
  const Sync = librarySync();
  const cached = typeof Sync.readCachedDriveLibrary === 'function' ? Sync.readCachedDriveLibrary() : null;
  if (!ui.library && cached) {
    ui.library = cached;
    applyLibraryChrome();
    await refreshBrowse({ silent: true });
    showDriveSearch(false);
  }
  const hadDrive = typeof Sync.isDriveLibrary === 'function' && Sync.isDriveLibrary(ui.library);
  if (!hadDrive && !silent) showLoad(true);
  let incoming = null;
  try { incoming = await (await fetch('/api/jukebox/library')).json(); } catch (e) { incoming = null; }
  if (incoming && typeof Sync.shouldIgnoreLibraryPayload === 'function' && Sync.shouldIgnoreLibraryPayload(ui.library || cached, incoming)) {
    incoming = ui.library || cached;
  }
  if (incoming) ui.library = incoming;
  else if (!ui.library && cached) ui.library = cached;
  if (typeof Sync.isDriveLibrary === 'function' && Sync.isDriveLibrary(ui.library) && typeof Sync.writeCachedDriveLibrary === 'function') {
    Sync.writeCachedDriveLibrary(ui.library);
  }
  applyLibraryChrome();
  const waitingForDrive = typeof Sync.shouldShowDriveSearchOverlay === 'function' && Sync.shouldShowDriveSearchOverlay(ui.library, incoming || ui.library);
  if (waitingForDrive) {
    showDriveSearch(true, incoming || ui.library);
    return;
  }
  await refreshBrowse({ silent: silent || hadDrive });
  if ((ui.library && ui.library.tracks || []).length) showDriveSearch(false);
  else if (ui.library && ui.library.demo) showLoad(true);
  else showDriveSearch(!!(ui.library && ui.library.driveConfigured), ui.library);
  if (ui.library && ui.library.scanning) startScanWatch();
  if (ui.library && Array.isArray(ui.library.tracks)) ui.libraryNeedsSync = false;
}

async function refreshBrowse(opts) {
  const silent = !!(opts && opts.silent);
  const keepDetail = silent && ui.detail;
  if (!silent) hideDetail();
  if (ui.view === 'playlist') {
    renderPlaylist();
    return;
  }
  if (ui.view === 'search') {
    showSearch();
    return;
  }
  hideSearch();
  hidePlaylist();
  const params = new URLSearchParams({ view: ui.view, sort: ui.sort, q: ui.q, group: ui.group, artist: ui.artist });
  const data = await (await fetch('/api/jukebox/browse?' + params)).json();
  ui.allItems = data.items || [];
  applyLetterFilter();
  ui.page = Math.min(ui.page, maxPage());
  if (keepDetail) {
    renderDetail();
    return;
  }
  renderStage();
}
function jumpToLetter(letter, animate) {
  const next = letter === '⚡' || letter === '~' ? '' : letter;
  if (next && ui.letter === next) ui.letter = '';
  else ui.letter = next;
  ui.page = 0;
  ui.focus = 0;
  applyLetterFilter();
  renderLetters();
  if (animate && ui.view !== 'songs' && ui.view !== 'artists') flipTo(ui.page, 1, true);
  else renderStage();
}
function cubeTurn(axis, dir, after) {
  const cube = $('cube');
  if (!cube || ui.flipping) { after(); return; }
  ui.flipping = true;
  cube.classList.remove('turnRight', 'turnLeft', 'turnUp', 'turnDown', 'axisX', 'axisY');
  cube.classList.add(axis === 'x' ? 'axisX' : 'axisY');
  const side = $('pagePaneB');
  side.classList.toggle('fromLeft', axis === 'y' && dir < 0);
  side.classList.toggle('fromBottom', axis === 'x' && dir > 0);
  cube.style.transition = 'none';
  cube.style.transform = '';
  void cube.offsetWidth;
  cube.style.transition = '';
  requestAnimationFrame(() => {
    cube.classList.add(axis === 'x' ? (dir > 0 ? 'turnUp' : 'turnDown') : (dir > 0 ? 'turnRight' : 'turnLeft'));
  });
  setTimeout(() => {
    after();
    cube.classList.remove('turnRight', 'turnLeft', 'turnUp', 'turnDown');
    cube.style.transition = 'none';
    cube.style.transform = '';
    void cube.offsetWidth;
    cube.style.transition = '';
    $('pagePaneB').innerHTML = '';
    ui.flipping = false;
  }, 340);
}
function paintSideFromFront() {
  $('pagePaneB').innerHTML = $('pagePane').innerHTML;
}
function flipTo(next, dir, force) {
  if (ui.detail) return flipDetailTracks(dir);
  next = Math.max(0, Math.min(maxPage(), next));
  if (!force && next === ui.page) return;
  const prev = ui.page;
  ui.page = next;
  renderStage();
  paintSideFromFront();
  ui.page = prev;
  renderStage();
  cubeTurn('y', dir, () => { ui.page = next; ui.focus = 0; renderStage(); });
}
function switchView(view) {
  hideDetail();
  const prev = { view: ui.view, page: ui.page, group: ui.group, artist: ui.artist };
  ui.view = view; ui.page = 0; ui.group = ''; ui.artist = ''; ui.letter = '';
  if (view !== 'search') { ui.q = ''; if ($('searchInput')) $('searchInput').value = ''; }
  const done = () => {
    paintSideFromFront();
    ui.view = prev.view; ui.page = prev.page; ui.group = prev.group; ui.artist = prev.artist;
    renderStage();
    cubeTurn('x', 1, () => {
      ui.view = view; ui.page = 0; ui.group = ''; ui.artist = ''; ui.focus = 0; ui.letter = '';
      refreshBrowse();
    });
  };
  if (view === 'search' || view === 'playlist' || view === 'years') {
    if (view === 'playlist') renderPlaylist();
    else if (view === 'search') showSearch();
    else refreshBrowse();
    done();
    return;
  }
  const params = new URLSearchParams({ view, sort: ui.sort, q: ui.q });
  fetch('/api/jukebox/browse?' + params).then(r => r.json()).then(data => {
    ui.allItems = data.items || [];
    applyLetterFilter();
    renderStage();
    done();
  }).catch(() => done());
}

function viewTitle() {
  if (ui.detail) return ui.detail.title;
  return ({ albums: 'Albums', artists: 'Artists', songs: 'Songs', genres: 'Genres', years: 'Years', search: 'Search', playlist: 'Playlist' })[ui.view] || 'Albums';
}

function renderFilterBar() {
  const alpha = $('alphaBar');
  const letters = $('letters');
  const genres = $('genreBar');
  alpha.classList.toggle('emptyBar', ui.view === 'years' || ui.view === 'search' || ui.view === 'playlist' || !!ui.detail);
  if (ui.view === 'genres' && !ui.detail) {
    letters.classList.add('hidden');
    genres.classList.remove('hidden');
    const names = [...new Set(allAlbums().map(a => a.genre || 'Library'))].sort();
    genres.innerHTML = names.map(g => '<button type="button" data-genre="' + esc(g) + '"' + (ui.group === g ? ' class="on"' : '') + '>' + esc(g) + '</button>').join('');
    genres.querySelectorAll('button').forEach(b => b.onclick = () => { ui.group = b.dataset.genre; openGenreDetail(b.dataset.genre); });
    return;
  }
  genres.classList.add('hidden');
  if (ui.view === 'years' || ui.view === 'search' || ui.view === 'playlist' || ui.detail) {
    letters.classList.add('hidden');
    letters.innerHTML = '';
    return;
  }
  letters.classList.remove('hidden');
  renderLetters();
}

function renderStage() {
  $('viewLabel').textContent = viewTitle();
  $('themeName').textContent = ui.detail ? (ui.detail.subtitle || 'TriCity') : (ui.artist || ui.group || 'TriCity');
  $('listHead').classList.toggle('detailHead', !!ui.detail);
  $('detailBack').classList.toggle('hidden', !ui.detail);
  document.querySelectorAll('#dock [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === ui.view));
  renderFilterBar();
  if (ui.detail) {
    renderDetail();
    return;
  }
  $('detailView').classList.add('hidden');
  hidePlaylist();
  $('cube').classList.remove('hidden');
  if (ui.view === 'search') {
    showSearch();
    $('rangeLabel').textContent = '';
    return;
  }
  if (ui.view === 'playlist') {
    renderPlaylist();
    return;
  }
  hideSearch();
  const size = PAGE_SIZE();
  const start = ui.page * size;
  const slice = ui.items.slice(start, start + size);
  const noun = filterNoun();
  const from = ui.items.length ? start + 1 : 0;
  const to = Math.min(ui.items.length, start + slice.length);
  const filterTag = ui.letter && ui.letter !== '⚡' ? ' (' + ui.letter + ')' : '';
  $('rangeLabel').textContent = from + '-' + to + ' of ' + ui.items.length + ' ' + noun + filterTag;

  const grid = $('grid'), pills = $('pillGrid'), list = $('listView'), flow = $('flowView');
  const pillMode = isPillView();
  const listMode = !pillMode && ui.browse === 'list' && ui.view === 'albums';
  const coverflow = !pillMode && !listMode && ui.browse === 'coverflow';
  const carousel = !pillMode && !listMode && ui.browse === 'carousel';
  grid.classList.toggle('hidden', pillMode || coverflow || listMode);
  pills.classList.toggle('hidden', !pillMode);
  list.classList.toggle('hidden', !listMode);
  flow.classList.toggle('hidden', !coverflow);
  grid.classList.toggle('carousel', carousel);
  const empty = '<p class="emptyFilter">' + esc(emptyFilterMessage()) + '</p>';

  if (pillMode) {
    pills.innerHTML = slice.map(it => barHtml(it)).join('') || empty;
    pills.querySelectorAll('[data-id]').forEach((el, i) => {
      el.onclick = () => openItem(el.dataset);
      el.onmouseenter = () => setFocus(i);
      if (i === ui.focus) el.classList.add('focus');
    });
    return;
  }
  if (coverflow) {
    flow.innerHTML = slice.map((it, i) => {
      const mid = Math.floor(slice.length / 2);
      const off = i - mid;
      const meta = cardMeta(it);
      return '<div class="flowItem" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '" style="transform:translateX(' + (off * 46) + '%) rotateY(' + (off * -28) + 'deg) scale(' + (1 - Math.abs(off) * 0.12) + ');opacity:' + (1 - Math.abs(off) * 0.18) + ';z-index:' + (20 - Math.abs(off)) + '"><img src="' + (it.cover || '') + '" alt=""><div class="meta"><b>' + esc(meta.title) + '</b><span>' + esc(meta.sub) + '</span></div></div>';
    }).join('') || empty;
    flow.querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
    return;
  }
  if (listMode) {
    list.innerHTML = slice.map(it => {
      const meta = cardMeta(it);
      return '<div class="listRow" data-id="' + it.id + '" data-type="album"><img src="' + (it.cover || '') + '" alt=""><div><b>' + esc(meta.title) + '</b><div>' + esc(meta.sub) + '</div></div></div>';
    }).join('') || empty;
    list.querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
    return;
  }
  grid.innerHTML = slice.map((it, i) => {
    const ry = carousel ? ((i - 2.5) * 8) : 0;
    const meta = cardMeta(it);
    return '<article class="card" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '" style="--ry:' + ry + 'deg"><div class="meta"><b>' + esc(meta.title) + '</b><span>' + esc(meta.sub) + '</span></div><img src="' + (it.cover || '') + '" alt=""></article>';
  }).join('') || empty;
  grid.querySelectorAll('[data-id]').forEach((el, i) => {
    el.onclick = () => openItem(el.dataset);
    el.onmouseenter = () => setFocus(i);
    if (i === ui.focus) el.classList.add('focus');
  });
}
function cardMeta(it) {
  if (ui.view === 'artists' || it.type === 'artist') {
    const albums = Number(it.albums) || 0;
    const tracks = Number(it.tracks) || 0;
    const sub = tracks ? (tracks + ' song' + (tracks === 1 ? '' : 's') + ' · ' + albums + ' album' + (albums === 1 ? '' : 's')) : (albums + ' album' + (albums === 1 ? '' : 's'));
    return { title: it.artist || it.title, sub };
  }
  if (ui.view === 'songs' || it.type === 'track') return { title: it.title, sub: it.artist || '' };
  if (ui.view === 'genres' || it.type === 'genre') {
    const albums = Number(it.albums) || 0;
    const tracks = Number(it.tracks) || 0;
    return { title: it.title, sub: (tracks ? tracks + ' songs · ' : '') + albums + ' album' + (albums === 1 ? '' : 's') };
  }
  if (ui.view === 'years' || it.type === 'decade' || it.type === 'year') {
    const albums = Number(it.albums) || 0;
    const tracks = Number(it.tracks) || 0;
    return { title: it.title, sub: (tracks ? tracks + ' songs · ' : '') + albums + ' album' + (albums === 1 ? '' : 's') };
  }
  return { title: it.artist || it.title, sub: it.title || '' };
}
function barHtml(it) {
  const type = it.type || (ui.view === 'songs' ? 'track' : ui.view === 'artists' ? 'artist' : ui.view === 'genres' ? 'genre' : ui.view === 'years' ? (it.type || 'year') : 'album');
  if (ui.view === 'songs' || type === 'track') {
    return '<div class="pillItem songBar" data-id="' + it.id + '" data-type="track"><img class="thumb" src="' + (it.cover || '') + '" alt=""><div class="songText"><b>' + esc(it.title) + '</b><span>' + esc(it.artist || '') + '</span></div><em class="dur">' + (it.duration ? fmt(it.duration) : '--:--') + '</em></div>';
  }
  const label = ui.view === 'artists' ? (it.artist || it.title) : (it.title || it.artist);
  return '<div class="pillItem" data-id="' + it.id + '" data-type="' + type + '"><span>' + esc(label) + '</span></div>';
}
function visibleItems() {
  const size = PAGE_SIZE();
  return ui.items.slice(ui.page * size, ui.page * size + size);
}
function setFocus(i) {
  ui.focus = i;
  document.querySelectorAll('#pillGrid [data-id], #grid [data-id]').forEach((el, idx) => el.classList.toggle('focus', idx === i));
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function hideDetail() {
  ui.detail = null;
  $('detailView').classList.add('hidden');
  $('cube').classList.remove('hidden');
  $('detailBack').classList.add('hidden');
  $('listHead').classList.remove('detailHead');
}
function hidePlaylist() {
  const view = $('playlistView');
  if (view) view.classList.add('hidden');
  document.body.classList.remove('playlistOpen');
}
function hideSearch() {
  $('searchView').classList.add('hidden');
  if (ui.view !== 'playlist') $('cube').classList.remove('hidden');
}
function showSearch() {
  hideDetail();
  hidePlaylist();
  $('cube').classList.add('hidden');
  $('searchView').classList.remove('hidden');
  $('viewLabel').textContent = 'Search';
  $('themeName').textContent = 'TriCity';
  $('rangeLabel').textContent = '';
  renderFilterBar();
  runSearch($('searchInput').value || '');
  $('searchInput').focus();
}

function detailPageSize() {
  if (!ui.detail) return 8;
  if (ui.detail.kind === 'artist' && ui.detail.tracks.length > 8 && ui.detail.page > 0) return 16;
  return 8;
}
function renderDetail() {
  const d = ui.detail;
  $('cube').classList.add('hidden');
  $('searchView').classList.add('hidden');
  hidePlaylist();
  $('detailView').classList.remove('hidden');
  $('detailCover').src = d.cover || '';
  $('detailTitle').textContent = d.title;
  $('detailMeta').innerHTML = d.metaHtml;
  $('detailAddAll').classList.toggle('hidden', d.kind === 'playlist');
  $('detailShuffle').classList.toggle('hidden', d.kind !== 'playlist');
  $('detailDeleteAll').classList.toggle('hidden', d.kind !== 'playlist');
  const size = detailPageSize();
  const start = d.page * size;
  const slice = d.tracks.slice(start, start + size);
  const twoCol = d.kind === 'artist' && d.tracks.length > 8 && d.page > 0;
  $('detailTracks').classList.toggle('twoCol', twoCol);
  $('detailTracks').innerHTML = slice.map(t => {
    const queued = d.kind === 'playlist' && t.qid && !(ui.state && ui.state.now && ui.state.now.qid === t.qid);
    return '<div class="trackRow" data-id="' + t.id + '" data-qid="' + (t.qid || '') + '"' + (queued ? ' data-queued="1"' : '') + '><span>' + (t.track || '') + '</span><b>' + esc(t.title) + '</b><span class="dur">' + (t.duration ? fmt(t.duration) : '--:--') + '</span></div>';
  }).join('') || '<p>No songs.</p>';
  $('detailTracks').querySelectorAll('.trackRow').forEach(row => {
    if (row.dataset.queued === '1') return;
    row.onclick = () => queueTrack(row.dataset.id, ui.addingTo ? {} : (ui.state && ui.state.now ? {} : { now: 1 }));
  });
  const from = d.tracks.length ? start + 1 : 0;
  const to = Math.min(d.tracks.length, start + slice.length);
  $('rangeLabel').textContent = d.kind === 'playlist' ? fmtLong(d.total || 0) : (from + '-' + to + ' of ' + d.tracks.length + ' songs');
  $('themeName').textContent = d.kind === 'playlist' ? fmtLong(d.total || 0) : (d.subtitle || 'TriCity');
}
function flipDetailTracks(dir) {
  if (!ui.detail) return;
  const size = detailPageSize();
  const max = Math.max(0, Math.ceil(ui.detail.tracks.length / size) - 1);
  const next = Math.max(0, Math.min(max, ui.detail.page + dir));
  if (next === ui.detail.page) return;
  ui.detail.page = next;
  $('detailTracks').classList.remove('flipV');
  void $('detailTracks').offsetWidth;
  $('detailTracks').classList.add('flipV');
  renderDetail();
}

async function openItem(ds) {
  const type = ds.type || 'album';
  if (type === 'album') return openAlbum(ds.id);
  if (type === 'track') return queueTrack(ds.id);
  if (type === 'artist') return openArtist(ui.items.find(i => i.id === ds.id)?.artist || '');
  if (type === 'genre') return openGenreDetail(ui.items.find(i => i.id === ds.id)?.title || '');
  if (type === 'decade' || type === 'year') return openYearGroup(ui.items.find(i => i.id === ds.id)?.title || '');
}

function showDetail(detail) {
  ui.detail = detail;
  cubeTurn('y', 1, () => renderStage());
}

async function openAlbum(id) {
  const data = await (await fetch('/api/jukebox/album/' + encodeURIComponent(id))).json();
  if (!data.ok) return toast('Album not found');
  const a = data.album;
  const tracks = a.trackList || [];
  if (ui.addingTo) {
    await addTracksToPlaylist(tracks.map(t => t.id));
    return;
  }
  const total = tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);
  showDetail({
    kind: 'album',
    id: a.id,
    title: a.title,
    subtitle: a.artist || '',
    cover: a.cover,
    tracks,
    page: 0,
    total,
    metaHtml: '<dt>Artists</dt><dd>' + esc(a.artist || '') + '</dd><dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Start/End year</dt><dd>' + esc(a.year || '—') + '</dd><dt>Genre</dt><dd>' + esc(a.genre || '—') + '</dd><dt>Albums</dt><dd>1</dd><dt>Total</dt><dd>' + fmt(total) + '</dd>',
  });
}

function openArtist(artist) {
  const albums = allAlbums().filter(a => sameArtist(a.artist, artist));
  const tracks = allTracks().filter(t => sameArtist(t.artist, artist));
  if (ui.addingTo) {
    addTracksToPlaylist(tracks.map(t => t.id));
    return;
  }
  const years = albums.map(a => a.year).filter(Boolean);
  const total = tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);
  showDetail({
    kind: 'artist',
    title: artist,
    subtitle: artist,
    cover: (albums[0] && albums[0].cover) || (tracks[0] && tracks[0].cover) || '',
    tracks,
    page: 0,
    total,
    albumIds: albums.map(a => a.id),
    metaHtml: '<dt>Artists</dt><dd>' + esc(artist) + '</dd><dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Start/End year</dt><dd>' + (years.length ? Math.min(...years) + '–' + Math.max(...years) : '—') + '</dd><dt>Genre</dt><dd>' + esc((albums[0] && albums[0].genre) || '—') + '</dd><dt>Albums</dt><dd>' + albums.length + '</dd>',
  });
}

function openGenreDetail(genre) {
  const albums = allAlbums().filter(a => (a.genre || 'Library') === genre);
  const ids = new Set(albums.map(a => a.id));
  const tracks = allTracks().filter(t => ids.has(t.albumId));
  showDetail({
    kind: 'genre',
    title: genre,
    subtitle: genre,
    cover: (albums[0] && albums[0].cover) || '',
    tracks,
    page: 0,
    albumIds: albums.map(a => a.id),
    metaHtml: '<dt>Genre</dt><dd>' + esc(genre) + '</dd><dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Albums</dt><dd>' + albums.length + '</dd>',
  });
}

function yearOfItem(item) {
  return validMusicYear(item && item.year) || 0;
}
function tracksForYearGroup(label) {
  const range = String(label || '').match(/^(\d{4})-(\d{4})$/);
  const year = validMusicYear(label);
  return allTracks().filter(t => {
    const y = yearOfItem(t) || yearOfItem(allAlbums().find(a => a.id === t.albumId));
    if (!y) return false;
    if (range) return y >= Number(range[1]) && y <= Number(range[2]);
    return year ? y === year : false;
  });
}
function openYearGroup(label) {
  const tracks = tracksForYearGroup(label);
  const albumIds = [...new Set(tracks.map(t => t.albumId).filter(Boolean))];
  const albums = allAlbums().filter(a => albumIds.includes(a.id));
  showDetail({
    kind: String(label).includes('-') ? 'decade' : 'year',
    title: label,
    subtitle: label,
    cover: (tracks[0] && tracks[0].cover) || (albums[0] && albums[0].cover) || '',
    tracks,
    page: 0,
    albumIds,
    metaHtml: '<dt>Years</dt><dd>' + esc(label) + '</dd><dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Albums</dt><dd>' + albums.length + '</dd>',
  });
}
function openDecade(label) { return openYearGroup(label); }

function addingPlaylist() {
  return ui.addingTo && ui.playlists.find(p => p.id === ui.addingTo);
}
function renderAddBanner() {
  const banner = $('addBanner');
  if (!banner) return;
  const pl = addingPlaylist();
  if (!pl) { banner.classList.add('hidden'); banner.innerHTML = ''; return; }
  banner.classList.remove('hidden');
  banner.innerHTML = 'Adding songs to <b>' + esc(pl.name) + '</b> · tap songs, albums, or artists. <button type="button" id="addBannerDone">Done</button>';
  const done = $('addBannerDone');
  if (done) done.onclick = () => { ui.addingTo = ''; renderAddBanner(); switchView('playlist'); ui.playlistId = pl.id; loadSavedPlaylist(pl.id); };
}
async function addTracksToPlaylist(ids) {
  const pl = addingPlaylist() || (ui.playlistId && ui.playlist);
  const id = (pl && (pl.id || ui.addingTo || ui.playlistId)) || '';
  if (!id) return false;
  const trackIds = (ids || []).filter(Boolean);
  if (!trackIds.length) return false;
  const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(id) + '/tracks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trackIds }),
  }).then(x => x.json()).catch(() => null);
  if (r && r.ok) {
    ui.playlist = r.playlist;
    toast('Added to ' + (r.playlist && r.playlist.name || 'playlist'));
    await refreshPlaylistIndex();
    return true;
  }
  toast((r && r.error) || 'Could not add songs');
  return false;
}

function queueTrack(id, extra) {
  if (ui.addingTo) return addTracksToPlaylist([id]);
  sock.emit('queue', { id, ...(extra || {}) }, r => toast(r && r.ok ? (extra && extra.now ? 'Playing now' : extra && extra.next ? 'Playing next' : 'Queued') : (r && r.error) || 'Could not queue'));
}

function renderLetters() {
  const active = ui.letter || '⚡';
  $('letters').innerHTML = LETTERS.map(L => '<button type="button" data-letter="' + L + '"' + (active === L ? ' class="on"' : '') + '>' + L + '</button>').join('');
  $('letters').querySelectorAll('button').forEach(b => b.onclick = () => jumpToLetter(b.dataset.letter, false));
}

let queueHold = false;
let queueConfirmQid = '';
function queuedItem(qid) {
  return ((ui.state && ui.state.queue) || []).find(q => q.qid === qid) || null;
}
let pendingCutQid = '';
function requestCut(qid) {
  pendingCutQid = qid || '';
}
function playQueuedNow(qid) {
  if (!qid) return;
  const item = queuedItem(qid);
  if (ROLE === 'player' && item && window.JukeboxPlayer) {
    player.prime(item);
    requestCut(qid);
  }
  sock.emit('playQueue', { qid }, r => {
    if (r && r.ok && r.state) applyState(r.state);
    toast(r && r.ok ? 'Playing now' : (r && r.error) || 'Could not play song');
  });
}
function skipQueued() {
  const queued = ui.state && ui.state.queue && ui.state.queue[0];
  if (!queued) return;
  if (ROLE === 'player' && window.JukeboxPlayer) {
    player.prime(queued);
    requestCut(queued.qid);
  }
  control('skip');
}
function openQueueDelete(qid) {
  const item = queuedItem(qid);
  if (!item) return;
  queueConfirmQid = qid;
  $('queueConfirmSong').innerHTML = '<b>' + esc(item.title) + '</b>' + esc(item.artist || '');
  $('queueConfirm').classList.remove('hidden');
}
function closeQueueDelete() {
  queueConfirmQid = '';
  $('queueConfirm').classList.add('hidden');
}
function confirmQueueDelete() {
  const qid = queueConfirmQid;
  closeQueueDelete();
  if (!qid) return;
  sock.emit('removeQueue', { qid }, r => toast(r && r.ok ? 'Removed from queue' : (r && r.error) || 'Could not remove song'));
}
function liveWaitSeconds(qid) {
  const st = ui.state || {};
  if (st.now && st.now.qid === qid) return 0;
  let wait = liveRemain(st);
  for (const item of st.queue || []) {
    if (item.qid === qid) return wait;
    wait += Number(item.duration) || 0;
  }
  return wait;
}
function formatWait(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function findSongOptionTrack(opts) {
  const qid = opts && opts.qid;
  if (qid && ui.state && ui.state.now && ui.state.now.qid === qid) return { ...ui.state.now, now: true };
  if (qid) {
    const queued = queuedItem(qid);
    if (queued) return queued;
  }
  if (opts && opts.track) return opts.track;
  const id = opts && opts.id;
  return allTracks().find(t => t.id === id) || null;
}
let songOpt = null;
function closeSongOptions() {
  songOpt = null;
  const sheet = $('songOptions');
  if (sheet) sheet.classList.add('hidden');
}
function openSongOptions(opts) {
  const track = findSongOptionTrack(opts || {});
  if (!track) return;
  songOpt = {
    track,
    qid: (opts && opts.qid) || track.qid || '',
    playlistIndex: opts && Number.isInteger(opts.playlistIndex) ? opts.playlistIndex : -1,
    saved: !!(opts && opts.saved),
  };
  const year = validMusicYear(track.year);
  const genre = String(track.genre || '').trim();
  $('songOptTitle').textContent = track.title || '';
  $('songOptArtist').textContent = track.artist || '';
  $('songOptDur').textContent = track.duration ? fmt(track.duration) : '--:--';
  $('songOptCover').src = track.cover || '';
  $('songOptAlbum').textContent = track.album || '';
  $('songOptGenre').textContent = genre || '—';
  $('songOptYear').textContent = year || '—';
  $('songOptStatus').textContent = 'Is already in the playlist';
  const wait = songOpt.qid ? liveWaitSeconds(songOpt.qid) : (songOpt.saved ? savedPlaylistWait(songOpt.playlistIndex) : 0);
  $('songOptWait').textContent = track.now || (ui.state && ui.state.now && ui.state.now.qid && ui.state.now.qid === songOpt.qid)
    ? 'Playing now'
    : ('Playing in: ' + formatWait(wait));
  $('songOptArtistBtn').classList.toggle('hidden', !track.artist);
  $('songOptGenreBtn').classList.toggle('hidden', !genre || genre === 'Library');
  $('songOptYearBtn').classList.toggle('hidden', !year);
  $('songOptDelete').classList.toggle('hidden', !songOpt.qid && !songOpt.saved);
  $('songOptPlayNext').classList.toggle('hidden', !!(ui.state && ui.state.now && songOpt.qid && ui.state.now.qid === songOpt.qid));
  $('songOptions').classList.remove('hidden');
}
function savedPlaylistWait(index) {
  const tracks = (ui.playlist && ui.playlist.tracks) || [];
  let wait = 0;
  for (let i = 0; i < index && i < tracks.length; i++) wait += Number(tracks[i].duration) || 0;
  return wait;
}
function playSongOptionNow() {
  if (!songOpt) return;
  const { track, qid } = songOpt;
  closeSongOptions();
  if (qid && queuedItem(qid)) return playQueuedNow(qid);
  if (ROLE === 'player' && window.JukeboxPlayer) player.prime(track);
  sock.emit('queue', { id: track.id, now: 1 }, r => toast(r && r.ok ? 'Playing now' : (r && r.error) || 'Could not play song'));
}
function playSongOptionNext() {
  if (!songOpt) return;
  const { track, qid } = songOpt;
  closeSongOptions();
  if (qid && queuedItem(qid)) {
    sock.emit('playNext', { qid }, r => toast(r && r.ok ? 'Playing next' : (r && r.error) || 'Could not move song'));
    return;
  }
  sock.emit('queue', { id: track.id, next: 1 }, r => toast(r && r.ok ? 'Playing next' : (r && r.error) || 'Could not queue'));
}
function deleteSongOption() {
  if (!songOpt) return;
  const { qid, saved, playlistIndex } = songOpt;
  closeSongOptions();
  if (saved && playlistIndex >= 0) return removePlaylistTrack(playlistIndex);
  if (qid) sock.emit('removeQueue', { qid }, r => toast(r && r.ok ? 'Removed from queue' : (r && r.error) || 'Could not remove song'));
}
function attachQueueGestures(container) {
  if (!container || container._queueGestures) return;
  container._queueGestures = true;
  let pressTimer = null, startX = 0, startY = 0, longFired = false, lastTap = 0, lastQid = '', activeQid = '';
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  const queuedEl = e => e.target.closest('[data-qid][data-queued="1"]');
  let tapTimer = null;
  container.addEventListener('pointerdown', e => {
    const el = queuedEl(e);
    if (!el || e.button && e.button !== 0) return;
    queueHold = true;
    activeQid = el.dataset.qid;
    startX = e.clientX; startY = e.clientY;
    longFired = false;
    clearPress();
    pressTimer = setTimeout(() => {
      longFired = true;
      openQueueDelete(activeQid);
    }, 500);
  });
  container.addEventListener('pointermove', e => {
    if (!pressTimer) return;
    if (Math.abs(e.clientX - startX) > 12 || Math.abs(e.clientY - startY) > 12) clearPress();
  });
  const endPress = e => {
    const el = queuedEl(e);
    const qid = (el && el.dataset.qid) || activeQid;
    clearPress();
    queueHold = false;
    if (longFired) {
      longFired = false;
      e.preventDefault();
      activeQid = '';
      return;
    }
    if (!qid || !el) { activeQid = ''; return; }
    const now = Date.now();
    if (lastQid === qid && now - lastTap < 380) {
      lastTap = 0; lastQid = '';
      clearTimeout(tapTimer);
      playQueuedNow(qid);
    } else {
      lastTap = now; lastQid = qid;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => openSongOptions({ qid }), 300);
    }
    activeQid = '';
  };
  container.addEventListener('pointerup', endPress);
  container.addEventListener('pointercancel', () => { clearPress(); queueHold = false; longFired = false; activeQid = ''; });
  container.addEventListener('contextmenu', e => {
    if (queuedEl(e)) e.preventDefault();
  });
}

function renderQueue() {
  if (queueHold) return;
  const st = ui.state || { queue: [], now: null };
  const slots = [];
  if (st.now) slots.push({ ...st.now, now: true, eta: liveRemain(st) });
  for (const q of st.queue || []) slots.push(q);
  while (slots.length < 5) slots.push(null);
  const visible = slots.slice(0, 5);
  const peek = slots[5] || null;
  $('queueStrip').innerHTML = visible.map(s => {
    if (!s) return '<div class="slot empty"><div></div><div><b>Empty</b><span>Waiting for a song</span><em>--:--</em></div></div>';
    if (s.now) {
      const dur = Number(st.now && st.now.duration) || 0;
      const elapsed = Math.max(0, dur - liveRemain(st));
      const pct = dur ? Math.min(100, (elapsed / dur) * 100) : 0;
      const longTitle = String(s.title || '').length > 18;
      const longArtist = String(s.artist || '').length > 18;
      const title = longTitle ? (esc(s.title) + ' · ' + esc(s.title)) : esc(s.title);
      const artist = longArtist ? (esc(s.artist) + ' · ' + esc(s.artist)) : esc(s.artist);
      return '<div class="slot now" data-qid="' + esc(s.qid || '') + '" data-songopt="1"><img src="' + (s.cover || '') + '" alt=""><div><div class="marquee' + (longTitle ? ' long' : '') + '"><b>' + title + '</b></div><div class="marquee' + (longArtist ? ' long' : '') + '"><span>' + artist + '</span></div><em>' + fmt(elapsed) + ' / ' + fmt(dur) + '</em></div><div class="prog"><i style="width:' + pct + '%"></i></div></div>';
    }
    return '<div class="slot" data-qid="' + esc(s.qid || '') + '" data-queued="1" data-songopt="1"><img src="' + (s.cover || '') + '" alt=""><div><b>' + esc(s.title) + '</b><span>' + esc(s.artist) + '</span><em>' + fmt(s.eta) + '</em></div></div>';
  }).join('') + (peek ? '<div class="slot peek" data-qid="' + esc(peek.qid || '') + '" data-queued="1"><img src="' + (peek.cover || '') + '" alt=""><div></div></div>' : '');
  $('playBtn').querySelector('span').textContent = st.playing ? 'Pause' : 'Play';
  $('playBtn').querySelector('i').className = 'ico ' + (st.playing ? 'ico-pause' : 'ico-play');
}

function liveRemain(st) {
  if (!st.now) return 0;
  const dur = Number(st.now.duration) || 0;
  let head = Number(st.playhead) || 0;
  if (st.playing) head += (Date.now() - (st.playheadAt || Date.now())) / 1000;
  return Math.max(0, dur - head);
}

function playlistTracks() {
  const rows = [];
  if (ui.state && ui.state.now) rows.push(ui.state.now);
  rows.push(...((ui.state && ui.state.queue) || []));
  return rows;
}
function playlistStats(tracks) {
  const artists = new Set(tracks.map(t => t.artist).filter(Boolean));
  const albums = new Set(tracks.map(t => t.albumId || t.album).filter(Boolean));
  const years = tracks.map(t => validMusicYear(t.year)).filter(Boolean);
  const genres = [...new Set(tracks.map(t => t.genre).filter(Boolean))];
  const total = tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);
  return {
    artists: artists.size,
    songs: tracks.length,
    albums: albums.size,
    start: years.length ? Math.min(...years) : '—',
    end: years.length ? Math.max(...years) : '—',
    genre: genres.length === 1 ? genres[0] : (genres.length ? 'Mixed' : '—'),
    total,
  };
}
function cachePlaylists(list, full) {
  ui.playlists = list || [];
  try {
    const prev = JSON.parse(localStorage.getItem(PLAYLIST_CACHE) || '{}');
    const saved = { playlists: ui.playlists, full: full || prev.full || {}, at: Date.now() };
    if (ui.playlist && ui.playlist.id) saved.full[ui.playlist.id] = ui.playlist;
    localStorage.setItem(PLAYLIST_CACHE, JSON.stringify(saved));
  } catch (e) {}
}
function readCachedPlaylists() {
  try { return JSON.parse(localStorage.getItem(PLAYLIST_CACHE) || 'null'); } catch (e) { return null; }
}
async function refreshPlaylistIndex() {
  try {
    const data = await (await fetch('/api/jukebox/playlists')).json();
    if (data && data.ok) cachePlaylists(data.playlists || []);
  } catch (e) {}
  const cached = readCachedPlaylists();
  if ((!ui.playlists || !ui.playlists.length) && cached && Array.isArray(cached.playlists) && cached.playlists.length) {
    const restored = await fetch('/api/jukebox/playlists/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playlists: Object.values(cached.full || {}).length ? Object.values(cached.full) : cached.playlists }),
    }).then(r => r.json()).catch(() => null);
    if (restored && restored.ok) cachePlaylists(restored.playlists || []);
    else ui.playlists = cached.playlists;
  }
  return ui.playlists;
}
async function loadSavedPlaylist(id) {
  if (!id) {
    ui.playlistId = '';
    ui.playlist = null;
    ui.playlistPage = 0;
    renderPlaylist();
    return;
  }
  try {
    const data = await (await fetch('/api/jukebox/playlists/' + encodeURIComponent(id))).json();
    if (data && data.ok) {
      ui.playlistId = id;
      ui.playlist = data.playlist;
      ui.playlistPage = 0;
      ui.playlistSel = 0;
      cachePlaylists(ui.playlists, { [id]: data.playlist });
    } else toast((data && data.error) || 'Playlist not found');
  } catch (e) { toast('Could not load playlist'); }
  renderPlaylist();
}
function currentPlaylistTracks() {
  if (ui.playlistId && ui.playlist) return ui.playlist.tracks || [];
  if (ui.playlistId === '__browse') return [];
  return playlistTracks();
}
function openPlaylistSheet(mode, name) {
  ui.sheetMode = mode;
  $('playlistSheetTitle').textContent = mode === 'rename' ? 'Rename playlist' : mode === 'create' ? 'New playlist' : 'Save playlist';
  $('playlistNameInput').value = name || '';
  $('playlistSheetErr').textContent = '';
  $('playlistSheetOk').textContent = mode === 'rename' ? 'Rename' : 'Save';
  $('playlistSheet').classList.remove('hidden');
  $('playlistNameInput').focus();
}
async function submitPlaylistSheet() {
  const name = $('playlistNameInput').value.trim();
  if (!name) { $('playlistSheetErr').textContent = 'Enter a playlist name'; return; }
  try {
    if (ui.sheetMode === 'rename' && ui.playlistId) {
      const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      }).then(x => x.json());
      if (!r.ok) throw new Error(r.error || 'Rename failed');
      ui.playlist = r.playlist;
    } else if (ui.sheetMode === 'create') {
      const r = await fetch('/api/jukebox/playlists', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, trackIds: [] }),
      }).then(x => x.json());
      if (!r.ok) throw new Error(r.error || 'Create failed');
      ui.playlistId = r.playlist.id;
      ui.playlist = r.playlist;
    } else {
      const body = { name, fromQueue: !ui.playlistId };
      if (ui.playlistId && ui.playlist) body.trackIds = ui.playlist.trackIds || (ui.playlist.tracks || []).map(t => t.id);
      const existing = ui.playlists.find(p => p.name.toLowerCase() === name.toLowerCase());
      let r;
      if (ui.playlistId) {
        r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, trackIds: body.trackIds }),
        }).then(x => x.json());
      } else if (existing) {
        r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(existing.id), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, fromQueue: true }),
        }).then(x => x.json());
      } else {
        r = await fetch('/api/jukebox/playlists', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, fromQueue: true }),
        }).then(x => x.json());
      }
      if (!r.ok) throw new Error(r.error || 'Save failed');
      ui.playlistId = r.playlist.id;
      ui.playlist = r.playlist;
    }
    $('playlistSheet').classList.add('hidden');
    await refreshPlaylistIndex();
    toast('Playlist saved');
    renderPlaylist();
  } catch (e) {
    $('playlistSheetErr').textContent = e.message || 'Could not save playlist';
  }
}
async function playlistAction(act) {
  if (act === 'queue') { ui.playlistId = ''; ui.playlist = null; ui.playlistPage = 0; return renderPlaylist(); }
  if (act === 'browse') { ui.playlistId = '__browse'; ui.playlist = null; ui.playlistPage = 0; return renderPlaylist(); }
  if (act === 'new') return openPlaylistSheet('create', '');
  if (act === 'save') return openPlaylistSheet('save', (ui.playlist && ui.playlist.name) || '');
  if (act === 'rename') return openPlaylistSheet('rename', (ui.playlist && ui.playlist.name) || '');
  if (act === 'add') {
    if (!ui.playlistId || ui.playlistId === '__browse') return toast('Open a saved playlist first');
    ui.addingTo = ui.playlistId;
    renderAddBanner();
    $('playlistPickSearch').value = '';
    renderPlaylistPicker('');
    $('playlistPickSheet').classList.remove('hidden');
    return;
  }
  if (act === 'browseAdd') {
    if (!ui.playlistId) return;
    ui.addingTo = ui.playlistId;
    renderAddBanner();
    switchView('songs');
    return;
  }
  if (!ui.playlistId || ui.playlistId === '__browse') {
    if (act === 'shuffle') {
      if (!await needPin(() => playlistAction('shuffle'))) return;
      control('shuffle', { shuffle: !(ui.state && ui.state.shuffle) });
      return;
    }
    if (act === 'clear') {
      if (!await needPin(() => playlistAction('clear'))) return;
      control('clear');
      return;
    }
  }
  if (act === 'shuffle' && ui.playlistId) {
    const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId) + '/shuffle', { method: 'POST' }).then(x => x.json());
    if (r && r.ok) { ui.playlist = r.playlist; renderPlaylist(); }
    return;
  }
  if (act === 'clear' && ui.playlistId) {
    const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId) + '/clear', { method: 'POST' }).then(x => x.json());
    if (r && r.ok) { ui.playlist = r.playlist; renderPlaylist(); }
    return;
  }
  if (act === 'delete' && ui.playlistId) {
    const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId), { method: 'DELETE' }).then(x => x.json());
    if (r && r.ok) { ui.playlistId = ''; ui.playlist = null; await refreshPlaylistIndex(); toast('Playlist deleted'); renderPlaylist(); }
    return;
  }
  if ((act === 'play' || act === 'enqueue') && ui.playlistId) {
    const body = { mode: act === 'play' ? 'play' : 'queue', pw: ui.hostPw };
    const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId) + '/load', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': ui.hostPw || '' }, body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 || data.locked) {
      needPin(() => playlistAction(act));
      return;
    }
    if (data && data.ok) {
      if (data.state) applyState(data.state);
      toast(act === 'play' ? 'Playing playlist' : 'Added to queue');
    } else toast((data && data.error) || 'Could not load playlist');
  }
}
async function movePlaylistTrack(dir) {
  if (!ui.playlistId || !ui.playlist) return;
  const from = ui.playlistSel;
  const to = from + dir;
  const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId) + '/move', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }),
  }).then(x => x.json());
  if (r && r.ok) { ui.playlist = r.playlist; ui.playlistSel = Math.max(0, Math.min((r.playlist.tracks || []).length - 1, to)); renderPlaylist(); }
}
async function removePlaylistTrack(index) {
  if (!ui.playlistId) return;
  const r = await fetch('/api/jukebox/playlists/' + encodeURIComponent(ui.playlistId) + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ index }),
  }).then(x => x.json());
  if (r && r.ok) { ui.playlist = r.playlist; ui.playlistSel = Math.min(ui.playlistSel, Math.max(0, (r.playlist.tracks || []).length - 1)); renderPlaylist(); }
}
function renderPlaylistPicker(q) {
  const needle = String(q || '').trim().toLowerCase();
  const hits = allTracks().filter(t => !needle || searchIncludes([t.title, t.artist, t.album].join(' '), needle)).slice(0, 40);
  $('playlistPickHits').innerHTML = hits.map(t =>
    '<div class="hit" data-id="' + t.id + '"><img src="' + (t.cover || '') + '" alt=""><div><b>' + esc(t.title) + '</b><div>' + esc(t.artist) + '</div></div></div>'
  ).join('') || '<p>No matches.</p>';
  $('playlistPickHits').querySelectorAll('.hit').forEach(el => el.onclick = () => addTracksToPlaylist([el.dataset.id]));
}
function flipPlaylistTracks(dir) {
  const tracks = ui.playlistId === '__browse' ? ui.playlists : currentPlaylistTracks();
  const max = Math.max(0, Math.ceil(tracks.length / PLAYLIST_PAGE()) - 1);
  const next = Math.max(0, Math.min(max, ui.playlistPage + dir));
  if (next === ui.playlistPage) return;
  ui.playlistPage = next;
  renderPlaylist();
}
function renderPlaylist() {
  if (queueHold && !ui.playlistId) return;
  hideDetail();
  hideSearch();
  $('cube').classList.add('hidden');
  $('searchView').classList.add('hidden');
  $('detailView').classList.add('hidden');
  $('playlistView').classList.remove('hidden');
  document.body.classList.add('playlistOpen');
  $('viewLabel').textContent = 'Playlist';
  document.querySelectorAll('#dock [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === 'playlist'));
  renderFilterBar();
  renderAddBanner();

  if (ui.playlistId === '__browse') {
    const list = ui.playlists || [];
    const start = ui.playlistPage * PLAYLIST_PAGE();
    const slice = list.slice(start, start + PLAYLIST_PAGE());
    $('themeName').textContent = 'Saved';
    $('rangeLabel').textContent = (list.length ? start + 1 : 0) + '-' + Math.min(list.length, start + slice.length) + ' of ' + list.length + ' playlists';
    $('plTotal').textContent = String(list.length);
    $('plCover').src = '';
    $('plName').textContent = 'Saved playlists';
    $('plMeta').innerHTML = '<dt>Playlists</dt><dd>' + list.length + '</dd><dt>Queue</dt><dd>' + playlistTracks().length + '</dd>';
    $('plActions').innerHTML = '<button type="button" data-pl="queue">Queue</button><button type="button" data-pl="new">New</button><button type="button" data-pl="save">Save queue</button>';
    $('plTracks').innerHTML = slice.map(p => '<div class="pillItem" data-open="' + p.id + '"><span>' + esc(p.name) + '</span><small>' + (p.trackCount || 0) + ' songs</small></div>').join('') || '<p class="emptyFilter">No saved playlists yet.</p>';
    $('plTracks').querySelectorAll('[data-open]').forEach(el => el.onclick = () => loadSavedPlaylist(el.dataset.open));
    $('plActions').querySelectorAll('[data-pl]').forEach(b => b.onclick = () => playlistAction(b.dataset.pl));
    return;
  }

  const saved = !!(ui.playlistId && ui.playlist);
  const tracks = currentPlaylistTracks();
  const stats = playlistStats(tracks);
  const start = ui.playlistPage * PLAYLIST_PAGE();
  const slice = tracks.slice(start, start + PLAYLIST_PAGE());
  const from = tracks.length ? start + 1 : 0;
  const to = Math.min(tracks.length, start + slice.length);
  $('themeName').textContent = saved ? ui.playlist.name : 'Queue';
  $('rangeLabel').textContent = from + '-' + to + ' of ' + tracks.length + ' songs';
  $('plTotal').textContent = fmtLong(stats.total);
  $('plCover').src = (tracks[0] && tracks[0].cover) || '';
  $('plName').textContent = saved ? ui.playlist.name : 'Now playing queue';
  $('plMeta').innerHTML = '<dt>Artists</dt><dd>' + stats.artists + '</dd><dt>Songs</dt><dd>' + stats.songs + '</dd><dt>Start year</dt><dd>' + stats.start + '</dd><dt>End year</dt><dd>' + stats.end + '</dd><dt>Genre</dt><dd>' + esc(stats.genre) + '</dd><dt>Albums</dt><dd>' + stats.albums + '</dd>';
  if (saved) {
    $('plActions').innerHTML = '<button type="button" data-pl="play">Load &amp; Play</button><button type="button" data-pl="enqueue">Add to Queue</button><button type="button" data-pl="shuffle">Shuffle</button><button type="button" data-pl="add">Add songs</button><button type="button" data-pl="browseAdd">Browse add</button><button type="button" data-pl="save">Save</button><button type="button" data-pl="rename">Rename</button><button type="button" data-pl="clear">Delete all</button><button type="button" data-pl="delete">Delete playlist</button><button type="button" data-pl="browse">Playlists</button><button type="button" data-pl="queue">Queue</button>';
  } else {
    $('plActions').innerHTML = '<button type="button" data-pl="shuffle">Shuffle</button><button type="button" data-pl="clear">Delete all</button><button type="button" data-pl="save">Save queue</button><button type="button" data-pl="new">New</button><button type="button" data-pl="browse">Playlists</button>';
  }
  $('plActions').querySelectorAll('[data-pl]').forEach(b => b.onclick = () => playlistAction(b.dataset.pl));
  $('plTracks').innerHTML = slice.map((t, i) => {
    const idx = start + i;
    const now = !saved && ui.state && ui.state.now && t.qid && ui.state.now.qid === t.qid;
    const queued = !saved && t.qid && !now;
    const sel = saved && idx === ui.playlistSel;
    const edit = saved ? '<span class="plEdit"><button type="button" data-up="' + idx + '">▲</button><button type="button" data-down="' + idx + '">▼</button><button type="button" data-rm="' + idx + '">✕</button></span>' : '';
    return '<div class="pillItem songBar' + (now || sel ? ' now sel' : '') + '" data-id="' + t.id + '" data-qid="' + (t.qid || '') + '" data-idx="' + idx + '" data-songopt="1"' + (queued ? ' data-queued="1"' : '') + '><img class="thumb" src="' + (t.cover || '') + '" alt=""><div class="songText"><b>' + esc(t.title) + '</b><span>' + esc(t.artist || '') + '</span></div><em class="dur">' + (t.duration ? fmt(t.duration) : '--:--') + '</em>' + edit + '</div>';
  }).join('') || '<p class="emptyFilter">No songs.</p>';
  $('plTracks').querySelectorAll('.pillItem').forEach(el => {
    el.onclick = e => {
      if (e.target.closest('.plEdit')) return;
      const idx = Number(el.dataset.idx);
      if (el.dataset.queued === '1') return;
      const track = (saved ? (ui.playlist && ui.playlist.tracks) : currentPlaylistTracks())[idx];
      if (saved) ui.playlistSel = idx;
      openSongOptions({ id: el.dataset.id, qid: el.dataset.qid, track, playlistIndex: idx, saved });
    };
  });
  $('plTracks').querySelectorAll('[data-up]').forEach(b => b.onclick = e => { e.stopPropagation(); ui.playlistSel = Number(b.dataset.up); movePlaylistTrack(-1); });
  $('plTracks').querySelectorAll('[data-down]').forEach(b => b.onclick = e => { e.stopPropagation(); ui.playlistSel = Number(b.dataset.down); movePlaylistTrack(1); });
  $('plTracks').querySelectorAll('[data-rm]').forEach(b => b.onclick = e => { e.stopPropagation(); removePlaylistTrack(Number(b.dataset.rm)); });
}

async function runSearch(q) {
  ui.q = q;
  const needle = String(q || '').trim().toLowerCase();
  const hits = [];
  if (needle) {
    for (const t of allTracks()) {
      if (searchIncludes([t.title, t.artist, t.album, t.genre].join(' '), needle)) hits.push({ type: 'track', id: t.id, title: t.title, artist: t.artist, album: t.album, cover: t.cover });
      if (hits.length >= 16) break;
    }
    if (hits.length < 16) {
      const seen = new Set();
      for (const a of allAlbums()) {
        if (!seen.has(a.artist) && (searchIncludes(a.artist, needle) || searchIncludes(a.genre, needle))) {
          seen.add(a.artist);
          hits.push({ type: 'artist', id: 'art-' + a.artist, title: a.artist, artist: a.artist, album: a.title, cover: a.cover });
        }
        if (hits.length >= 16) break;
      }
    }
    if (hits.length < 16) {
      for (const a of allAlbums()) {
        if (searchIncludes(String(a.title || '') + ' ' + String(a.genre || ''), needle)) hits.push({ type: 'album', id: a.id, title: a.title, artist: a.artist, album: a.title, cover: a.cover });
        if (hits.length >= 16) break;
      }
    }
  }
  $('searchHits').innerHTML = hits.map(h =>
    '<div class="hit" data-id="' + h.id + '" data-type="' + h.type + '" data-artist="' + esc(h.artist || '') + '"><img src="' + (h.cover || '') + '" alt=""><div><b>' + esc(h.title) + '</b><div>' + esc(h.artist) + (h.album && h.type !== 'artist' ? ' · ' + esc(h.album) : '') + '</div></div></div>'
  ).join('') || (needle ? '<p>No matches.</p>' : '<p>Type to search songs, artists, and albums.</p>');
  $('searchHits').querySelectorAll('.hit').forEach(el => el.onclick = () => {
    if (ui.addingTo && el.dataset.type === 'track') return addTracksToPlaylist([el.dataset.id]);
    if (el.dataset.type === 'artist') openArtist(el.dataset.artist);
    else openItem(el.dataset);
  });
}

function buildKeys() {
  const keys = ['1','2','3','4','5','6','7','8','9','0','Q','W','E','R','T','Y','U','I','O','P','A','S','D','F','G','H','J','K','L','⌫','Z','X','C','V','B','N','M',' ','-','.'];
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

let consecutivePlayFailures = 0;
const MAX_CONSECUTIVE_PLAY_FAILURES = 3;
let lastFailedQid = '';

function notePlaybackProgress() {
  consecutivePlayFailures = 0;
  lastFailedQid = '';
}

function handleTrackFailure(info) {
  const qid = (info && info.qid) || (ui.state && ui.state.now && ui.state.now.qid) || '';
  if (qid && qid === lastFailedQid) return;
  lastFailedQid = qid;
  consecutivePlayFailures += 1;
  const title = (ui.state && ui.state.now && ui.state.now.title) || 'This song';
  if (consecutivePlayFailures >= MAX_CONSECUTIVE_PLAY_FAILURES) {
    toast('Playback paused after several songs failed to load.');
    if (player) player.pauseAll();
    sock.emit('failed', { qid, stop: 1 });
    return;
  }
  toast(title + ' failed to load. Skipping…');
  sock.emit('failed', { qid });
}

const player = (window.JukeboxPlayer && ROLE === 'player')
  ? window.JukeboxPlayer.createPlayer({
    audioA: $('audioA'),
    audioB: $('audioB'),
    onProgress: info => {
      if (info && info.playhead > 0.2) notePlaybackProgress();
      sock.emit('progress', info);
      if (ui.state && ui.state.now && (!ui.state.now.duration || ui.state.now.duration < 1) && info.duration) ui.state.now.duration = info.duration;
    },
    onEnded: () => { notePlaybackProgress(); sock.emit('ended'); },
    onNeedGesture: () => toast('Tap Play to start audio'),
    onError: handleTrackFailure,
  })
  : null;

function setVol() {
  const st = ui.state || {};
  if (player) player.setMix(st);
  $('volSlider').value = st.volume == null ? 0.85 : st.volume;
}

function applyState(st) {
  if (!st) return;
  const prev = ui.state;
  const fromQueue = !!(st.now && prev && prev.now && st.now.qid !== prev.now.qid && (prev.queue || []).some(q => q.qid === st.now.qid));
  const cut = !!((pendingCutQid && st.now && st.now.qid === pendingCutQid) || fromQueue);
  if (cut) pendingCutQid = '';
  ui.state = st;
  if (st.now && prev && prev.now && st.now.qid !== prev.now.qid) lastFailedQid = '';
  if (!st.now) { consecutivePlayFailures = 0; lastFailedQid = ''; }
  if (!queueHold) renderQueue();
  setVol();
  if (ROLE === 'player' && player) player.sync(st, { cut });
  if (ui.view === 'playlist' && !ui.playlistId) renderPlaylist();
  $('libNote').textContent = (st.library && st.library.note) || '';
  $('statsBox').textContent = 'History: ' + ((st.history || []).map(h => h.title).slice(-5).join(' · ') || 'none yet');
  $('partyToggle').checked = !!st.partyMode;
  $('shuffleToggle').checked = !!st.shuffle;
  $('autoRandom').checked = !!st.autoRandom;
  $('repeatSelect').value = st.repeat || 'off';
  $('crossfade').value = st.crossfade || 0;
  $('crossfadeV').textContent = (st.crossfade || 0) + 's';
}

sock.on('connect', () => {
  sock.emit('hello', { role: ROLE, name: ROLE === 'player' ? 'Jukebox' : 'Guest' });
  requestBackgroundScan();
  if (ui.librarySocketReady) {
    ui.libraryNeedsSync = true;
    maybeReloadLibrary(null, { reconnect: true });
  }
  ui.librarySocketReady = true;
});
sock.on('disconnect', () => { ui.libraryNeedsSync = true; });
sock.on('state', applyState);
sock.on('tick', t => {
  if (!ui.state) return;
  ui.state.playhead = t.playhead; ui.state.playheadAt = t.playheadAt; ui.state.playing = t.playing;
  if (ui.state.now && t.duration) ui.state.now.duration = t.duration;
  if (!queueHold) renderQueue();
});
sock.on('playlists', payload => {
  if (payload && Array.isArray(payload.playlists)) cachePlaylists(payload.playlists);
  if (ui.view === 'playlist' && ui.playlistId === '__browse') renderPlaylist();
});
sock.on('library', payload => {
  const Sync = librarySync();
  if (payload && typeof Sync.shouldIgnoreLibraryPayload === 'function' && Sync.shouldIgnoreLibraryPayload(ui.library, payload)) return;
  maybeReloadLibrary(payload, { fromLibraryEvent: true });
});
sock.on('scan', info => {
  applyLiveScan(info);
  if (info && !info.scanning) maybeReloadLibrary(info, { fromScan: true });
});

document.querySelectorAll('#dock [data-view]').forEach(b => b.onclick = () => {
  if (b.dataset.view === ui.view && !ui.detail && ui.view !== 'search' && ui.view !== 'playlist') return;
  if (b.dataset.view === 'playlist') { ui.playlistPage = 0; }
  switchView(b.dataset.view);
});
$('prevPage').onclick = () => ui.view === 'playlist' && !ui.detail ? flipPlaylistTracks(-1) : ui.detail ? flipDetailTracks(-1) : flipTo(ui.page - 1, -1);
$('nextPage').onclick = () => ui.view === 'playlist' && !ui.detail ? flipPlaylistTracks(1) : ui.detail ? flipDetailTracks(1) : flipTo(ui.page + 1, 1);
$('trackPrev').onclick = () => flipDetailTracks(-1);
$('trackNext').onclick = () => flipDetailTracks(1);
function goBack() {
  if (ui.detail) {
    hideDetail();
    cubeTurn('y', -1, () => refreshBrowse());
    return;
  }
  if (ui.group || ui.artist) { ui.group = ''; ui.artist = ''; return refreshBrowse(); }
  ui.view = 'albums'; ui.letter = ''; ui.page = 0; renderLetters(); refreshBrowse();
}
$('backBtn').onclick = goBack;
$('detailBack').onclick = goBack;
$('detailAddAll').onclick = () => {
  if (!ui.detail) return;
  if (ui.addingTo) {
    addTracksToPlaylist((ui.detail.tracks || []).map(t => t.id));
    return;
  }
  if (ui.detail.kind === 'album') sock.emit('queueAlbum', { id: ui.detail.id }, () => toast('Album queued'));
  else {
    for (const t of ui.detail.tracks) sock.emit('queue', { id: t.id });
    toast('Added all');
  }
};
$('detailShuffle').onclick = async () => { if (!await needPin(() => $('detailShuffle').click())) return; control('shuffle', { shuffle: !(ui.state && ui.state.shuffle) }); };
$('detailDeleteAll').onclick = async () => { if (!await needPin(() => $('detailDeleteAll').click())) return; control('clear'); };
(() => {
  const stage = $('stage');
  let startX = 0, startY = 0;
  stage.addEventListener('touchstart', e => { startX = e.changedTouches[0].clientX; startY = e.changedTouches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (ui.view === 'playlist' && Math.abs(dy) > 50) return flipPlaylistTracks(dy < 0 ? 1 : -1);
    if (ui.detail && Math.abs(dy) > 50) return flipDetailTracks(dy < 0 ? 1 : -1);
    if (Math.abs(dx) < 50) return;
    if (ui.view === 'playlist') flipPlaylistTracks(dx < 0 ? 1 : -1);
    else if (ui.detail) flipDetailTracks(dx < 0 ? 1 : -1);
    else flipTo(ui.page + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { passive: true });
  stage.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) < 8 && Math.abs(e.deltaX) < 8) return;
    e.preventDefault();
    const dir = (e.deltaY || e.deltaX) > 0 ? 1 : -1;
    if (ui.view === 'playlist') flipPlaylistTracks(dir);
    else if (ui.detail) flipDetailTracks(dir);
    else flipTo(ui.page + dir, dir);
  }, { passive: false });
})();
$('homeBtn').onclick = () => { location.href = '/club'; };
$('playBtn').onclick = async () => {
  if (ui.state && ui.state.playing) {
    if (!await needPin(() => $('playBtn').click())) return;
    control('pause');
  } else control('play');
  if (player) player.unlock();
};
$('nextBtn').onclick = async () => {
  const queued = ui.state && ui.state.queue && ui.state.queue[0];
  if (!queued) return;
  if (player) player.prime(queued);
  if (!await needPin(() => $('nextBtn').click())) {
    if (player) player.interrupt();
    return;
  }
  skipQueued();
};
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
});
$('queueConfirmCancel').onclick = closeQueueDelete;
$('queueConfirmDelete').onclick = confirmQueueDelete;
$('queueConfirm').addEventListener('click', e => { if (e.target === $('queueConfirm')) closeQueueDelete(); });
$('songOptClose').onclick = closeSongOptions;
$('songOptDelete').onclick = deleteSongOption;
$('songOptPlayNow').onclick = playSongOptionNow;
$('songOptPlayNext').onclick = playSongOptionNext;
$('songOptArtistBtn').onclick = () => { const artist = songOpt && songOpt.track && songOpt.track.artist; closeSongOptions(); if (artist) openArtist(artist); };
$('songOptGenreBtn').onclick = () => { const genre = songOpt && songOpt.track && songOpt.track.genre; closeSongOptions(); if (genre) openGenreDetail(genre); };
$('songOptYearBtn').onclick = () => { const year = songOpt && validMusicYear(songOpt.track && songOpt.track.year); closeSongOptions(); if (year) openYearGroup(String(year)); };
$('songOptions').addEventListener('click', e => { if (e.target === $('songOptions')) closeSongOptions(); });
$('queueStrip').addEventListener('click', e => {
  const now = e.target.closest('.slot.now[data-songopt="1"]');
  if (now) openSongOptions({ qid: now.dataset.qid });
});
attachQueueGestures($('queueStrip'));
attachQueueGestures($('detailTracks'));
attachQueueGestures($('plTracks'));
$('plPrev').onclick = () => flipPlaylistTracks(-1);
$('plNext').onclick = () => flipPlaylistTracks(1);
$('playlistSheetOk').onclick = submitPlaylistSheet;
$('playlistPickSearch').oninput = () => renderPlaylistPicker($('playlistPickSearch').value);
$('playlistNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') submitPlaylistSheet(); });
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
$('browseMode').onchange = () => { ui.browse = $('browseMode').value; localStorage.setItem('jukeboxBrowse', ui.browse); ui.page = Math.min(ui.page, maxPage()); renderStage(); };
$('crossfade').onchange = async () => { if (!await needPin()) return; control('crossfade', { crossfade: Number($('crossfade').value) }); };
$('shuffleToggle').onchange = async () => { if (!await needPin()) return; control('shuffle', { shuffle: $('shuffleToggle').checked }); };
$('repeatSelect').onchange = async () => { if (!await needPin()) return; control('repeat', { repeat: $('repeatSelect').value }); };
$('autoRandom').onchange = async () => { if (!await needPin()) return; control('autoRandom', { autoRandom: $('autoRandom').checked }); };
$('partyToggle').onchange = () => control('party', { partyMode: $('partyToggle').checked, pw: ui.hostPw });
$('volumeCap').onchange = async () => { if (!await needPin()) return; control('cap', { volumeCap: Number($('volumeCap').value) }); };
$('rescanBtn').onclick = async () => {
  if (!ui.hostPw && !await needPin(() => $('rescanBtn').click())) return;
  toast('Scanning Google Drive…');
  setScanBadge('Checking Drive for new music…', true);
  const r = await fetch('/api/jukebox/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-host-pin': ui.hostPw }, body: JSON.stringify({ pw: ui.hostPw }) });
  const j = await r.json();
  applyScanStatus({ ...j, scanning: 0 });
  toast(j.ok ? (j.note || 'Scan complete') : (j.error || 'Scan failed'));
  maybeReloadLibrary(j, { fromScan: true });
};
$('clearQueueBtn').onclick = async () => { if (!await needPin()) return; control('clear'); };

applySkin(localStorage.getItem('jukeboxSkin') || 'classic');
$('skinSelect').value = localStorage.getItem('jukeboxSkin') || 'classic';
ui.browse = localStorage.getItem('jukeboxBrowse') || 'grid';
$('browseMode').value = ui.browse;
renderLetters();
buildKeys();
loadLibrary();
refreshPlaylistIndex();
requestBackgroundScan();
setInterval(() => { if (ui.state && !queueHold) renderQueue(); }, 500);
addEventListener('keydown', e => {
  if (ui.view === 'search' && e.target !== $('searchInput') && e.key.length === 1) $('searchInput').focus();
  if (e.key === '/' && document.activeElement !== $('searchInput')) { e.preventDefault(); switchView('search'); }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') && ui.view !== 'search') return;
  if (ui.view === 'search' && e.target === $('searchInput') && e.key !== 'Escape') return;
  if (e.key === 'ArrowRight') { e.preventDefault(); ui.view === 'playlist' && !ui.detail ? flipPlaylistTracks(1) : ui.detail ? flipDetailTracks(1) : flipTo(ui.page + 1, 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); ui.view === 'playlist' && !ui.detail ? flipPlaylistTracks(-1) : ui.detail ? flipDetailTracks(-1) : flipTo(ui.page - 1, -1); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (ui.detail) return flipDetailTracks(e.key === 'ArrowDown' ? 1 : -1);
    const n = visibleItems().length;
    if (!n) return;
    setFocus((ui.focus + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
  }
  if (e.key === 'Enter' && !ui.detail) {
    const item = visibleItems()[ui.focus];
    if (item) openItem({ id: item.id, type: item.type || 'album' });
  }
  if (e.key === 'Escape' && songOpt) { closeSongOptions(); return; }
  if (e.key === 'Escape' || e.key === 'Backspace' && ui.detail) goBack();
  if (e.key === 'MediaTrackNext' || e.key === 'MediaNextTrack') {
    e.preventDefault();
    $('nextBtn').click();
  }
});
if (navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function') {
  try { navigator.mediaSession.setActionHandler('nexttrack', () => $('nextBtn').click()); } catch (e) {}
  try { navigator.mediaSession.setActionHandler('play', () => $('playBtn').click()); } catch (e) {}
  try { navigator.mediaSession.setActionHandler('pause', () => $('playBtn').click()); } catch (e) {}
}
addEventListener('resize', () => { ui.page = Math.min(ui.page, maxPage()); renderStage(); });
})();
