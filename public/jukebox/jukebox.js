'use strict';
(() => {
const $ = id => document.getElementById(id);
const ROLE = document.body.dataset.role || 'player';
const LETTERS = ['⚡', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '~'];
const PILL_VIEWS = new Set();
const GENRE_COLORS = ['#d84a1b', '#c47a12', '#2f8f4e', '#2a6fbf', '#8a3d9b', '#b8324a', '#1f8a8a', '#a15c12'];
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
function applyScanStatus(info) {
  if (!info) return;
  if (info.scanning || info.started) {
    setScanBadge('Checking Drive for new music…', true);
    return;
  }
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
    clearInterval(showLoad._tm);
    $('loadFill').style.width = '100%';
    return;
  }
  card.classList.remove('hidden');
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
function showDriveSearch(on) {
  const card = $('loadCard');
  if (!card) return;
  if (!on) {
    showLoad(false);
    return;
  }
  card.classList.remove('hidden');
  clearInterval(showLoad._tm);
  $('loadStatus').textContent = 'Searching for new music…';
  $('loadFill').style.width = '28%';
}
function librarySync() {
  return window.JukeboxLibrarySync || {};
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
function decadeOf(year) {
  const y = Number(year) || 0;
  if (!y) return 'Unknown';
  const start = Math.floor(y / 10) * 10;
  return start + '-' + (start + 9);
}
function isPillView() {
  return ui.browse === 'list' && ui.view !== 'search' && ui.view !== 'playlist';
}
function PAGE_SIZE() {
  if (isPillView()) return innerWidth <= 640 ? 8 : 16;
  return innerWidth <= 640 ? 8 : 12;
}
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

async function loadLibrary(opts) {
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
    showDriveSearch(true);
    return;
  }
  await refreshBrowse({ silent: silent || hadDrive });
  if ((ui.library && ui.library.tracks || []).length) showDriveSearch(false);
  else if (ui.library && ui.library.demo) showLoad(true);
  else showDriveSearch(!!(ui.library && ui.library.driveConfigured));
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
  if (ui.view === 'years') {
    const data = await (await fetch('/api/jukebox/browse?view=albums')).json();
    const map = new Map();
    for (const a of data.items || []) {
      const label = decadeOf(a.year);
      if (!map.has(label)) map.set(label, { id: 'dec-' + label, type: 'decade', title: label, artist: label, cover: a.cover, albums: 0, tracks: 0, year: a.year || 0 });
      const decade = map.get(label);
      decade.albums++;
      decade.tracks += Number(a.trackCount) || (a.tracks && a.tracks.length) || 0;
    }
    ui.allItems = [...map.values()].sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.title).localeCompare(String(b.title)));
  } else {
    const params = new URLSearchParams({ view: ui.view, sort: ui.sort, q: ui.q, group: ui.group, artist: ui.artist });
    const data = await (await fetch('/api/jukebox/browse?' + params)).json();
    ui.allItems = data.items || [];
  }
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
    else renderStage();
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
    genres.innerHTML = names.map((g, i) => '<button type="button" data-genre="' + esc(g) + '" style="background:' + GENRE_COLORS[i % GENRE_COLORS.length] + '"' + (ui.group === g ? ' class="on"' : '') + '>' + esc(g) + '</button>').join('');
    genres.querySelectorAll('button').forEach(b => b.onclick = () => openGenreDetail(b.dataset.genre));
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
  $('cube').classList.remove('hidden');
  if (ui.view === 'search') {
    showSearch();
    $('rangeLabel').textContent = '';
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
  const coverflow = !pillMode && ui.browse === 'coverflow';
  const carousel = !pillMode && ui.browse === 'carousel';
  grid.classList.toggle('hidden', pillMode || coverflow);
  pills.classList.toggle('hidden', !pillMode);
  list.classList.add('hidden');
  flow.classList.toggle('hidden', !coverflow);
  grid.classList.toggle('carousel', carousel);
  const empty = '<p class="emptyFilter">' + esc(emptyFilterMessage()) + '</p>';

  if (pillMode) {
    pills.innerHTML = slice.map(it => {
      const meta = cardMeta(it);
      const thumb = '<img class="thumb" src="' + (it.cover || '') + '" alt="">';
      return '<div class="pillItem" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '">' + thumb + '<span>' + esc(meta.title) + '</span>' + (meta.sub ? '<small>' + esc(meta.sub) + '</small>' : '') + '</div>';
    }).join('') || empty;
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
function hideSearch() {
  $('searchView').classList.add('hidden');
  $('cube').classList.remove('hidden');
}
function showSearch() {
  hideDetail();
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
    row.onclick = () => queueTrack(row.dataset.id, ui.state && ui.state.now ? {} : { now: 1 });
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
  if (type === 'decade' || type === 'year') return openDecade(ui.items.find(i => i.id === ds.id)?.title || '');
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

function openDecade(label) {
  const albums = allAlbums().filter(a => decadeOf(a.year) === label);
  const ids = new Set(albums.map(a => a.id));
  const tracks = allTracks().filter(t => ids.has(t.albumId));
  showDetail({
    kind: 'decade',
    title: label,
    subtitle: label,
    cover: (albums[0] && albums[0].cover) || '',
    tracks,
    page: 0,
    albumIds: albums.map(a => a.id),
    metaHtml: '<dt>Years</dt><dd>' + esc(label) + '</dd><dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Albums</dt><dd>' + albums.length + '</dd>',
  });
}

function queueTrack(id, extra) {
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
function playQueuedNow(qid) {
  if (!qid) return;
  sock.emit('playQueue', { qid }, r => toast(r && r.ok ? 'Playing now' : (r && r.error) || 'Could not play song'));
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
function attachQueueGestures(container) {
  if (!container || container._queueGestures) return;
  container._queueGestures = true;
  let pressTimer = null, startX = 0, startY = 0, longFired = false, lastTap = 0, lastQid = '', activeQid = '';
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  const queuedEl = e => e.target.closest('[data-qid][data-queued="1"]');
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
      playQueuedNow(qid);
    } else {
      lastTap = now; lastQid = qid;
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
      return '<div class="slot now"><img src="' + (s.cover || '') + '" alt=""><div><div class="marquee' + (longTitle ? ' long' : '') + '"><b>' + title + '</b></div><div class="marquee' + (longArtist ? ' long' : '') + '"><span>' + artist + '</span></div><em>' + fmt(elapsed) + ' / ' + fmt(dur) + '</em></div><div class="prog"><i style="width:' + pct + '%"></i></div></div>';
    }
    return '<div class="slot" data-qid="' + esc(s.qid || '') + '" data-queued="1"><img src="' + (s.cover || '') + '" alt=""><div><b>' + esc(s.title) + '</b><span>' + esc(s.artist) + '</span><em>' + fmt(s.eta) + '</em></div></div>';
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
function renderPlaylist() {
  const tracks = playlistTracks();
  const total = tracks.reduce((n, t) => n + (Number(t.duration) || 0), 0);
  ui.items = tracks.map(q => ({ ...q, type: 'track' }));
  const detail = {
    kind: 'playlist',
    title: 'Playlist',
    subtitle: fmtLong(total),
    cover: (tracks[0] && tracks[0].cover) || '',
    tracks,
    page: ui.detail && ui.detail.kind === 'playlist' ? ui.detail.page : 0,
    total,
    metaHtml: '<dt>Songs</dt><dd>' + tracks.length + '</dd><dt>Total time</dt><dd>' + fmtLong(total) + '</dd><dt>Status</dt><dd>' + (ui.state && ui.state.playing ? 'Playing' : 'Paused') + '</dd>',
  };
  if (ui.detail && ui.detail.kind === 'playlist') {
    if (queueHold) return;
    ui.detail = detail;
    renderStage();
    return;
  }
  showDetail(detail);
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

sock.on('connect', () => {
  sock.emit('hello', { role: ROLE, name: ROLE === 'player' ? 'Jukebox' : 'Guest' });
  requestBackgroundScan();
});
sock.on('state', st => {
  ui.state = st;
  if (!queueHold) renderQueue();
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
  if (!queueHold) renderQueue();
});
sock.on('library', payload => {
  const Sync = librarySync();
  if (payload && typeof Sync.shouldIgnoreLibraryPayload === 'function' && Sync.shouldIgnoreLibraryPayload(ui.library, payload)) return;
  loadLibrary({ silent: true });
});
sock.on('scan', info => {
  applyScanStatus(info);
  if (info && (info.scanning || info.started) && librarySync().shouldShowDriveSearchOverlay && librarySync().shouldShowDriveSearchOverlay(ui.library, info)) {
    showDriveSearch(true);
  }
  if (info && !info.scanning) loadLibrary({ silent: true });
});

document.querySelectorAll('#dock [data-view]').forEach(b => b.onclick = () => {
  if (b.dataset.view === ui.view && !ui.detail && ui.view !== 'search') return;
  switchView(b.dataset.view);
});
$('prevPage').onclick = () => ui.detail ? flipDetailTracks(-1) : flipTo(ui.page - 1, -1);
$('nextPage').onclick = () => ui.detail ? flipDetailTracks(1) : flipTo(ui.page + 1, 1);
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
    if (ui.detail && Math.abs(dy) > 50) return flipDetailTracks(dy < 0 ? 1 : -1);
    if (Math.abs(dx) < 50) return;
    if (ui.detail) flipDetailTracks(dx < 0 ? 1 : -1);
    else flipTo(ui.page + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { passive: true });
  stage.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) < 8 && Math.abs(e.deltaX) < 8) return;
    e.preventDefault();
    const dir = (e.deltaY || e.deltaX) > 0 ? 1 : -1;
    if (ui.detail) flipDetailTracks(dir);
    else flipTo(ui.page + dir, dir);
  }, { passive: false });
})();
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
});
$('queueConfirmCancel').onclick = closeQueueDelete;
$('queueConfirmDelete').onclick = confirmQueueDelete;
$('queueConfirm').addEventListener('click', e => { if (e.target === $('queueConfirm')) closeQueueDelete(); });
attachQueueGestures($('queueStrip'));
attachQueueGestures($('detailTracks'));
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
  loadLibrary({ silent: true });
};
$('clearQueueBtn').onclick = async () => { if (!await needPin()) return; control('clear'); };

applySkin(localStorage.getItem('jukeboxSkin') || 'classic');
$('skinSelect').value = localStorage.getItem('jukeboxSkin') || 'classic';
ui.browse = localStorage.getItem('jukeboxBrowse') || 'grid';
$('browseMode').value = ui.browse;
renderLetters();
buildKeys();
loadLibrary();
requestBackgroundScan();
setInterval(() => { if (ui.state && !queueHold) renderQueue(); }, 500);
addEventListener('keydown', e => {
  if (ui.view === 'search' && e.target !== $('searchInput') && e.key.length === 1) $('searchInput').focus();
  if (e.key === '/' && document.activeElement !== $('searchInput')) { e.preventDefault(); switchView('search'); }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') && ui.view !== 'search') return;
  if (ui.view === 'search' && e.target === $('searchInput') && e.key !== 'Escape') return;
  if (e.key === 'ArrowRight') { e.preventDefault(); ui.detail ? flipDetailTracks(1) : flipTo(ui.page + 1, 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); ui.detail ? flipDetailTracks(-1) : flipTo(ui.page - 1, -1); }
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
  if (e.key === 'Escape' || e.key === 'Backspace' && ui.detail) goBack();
});
addEventListener('resize', () => { ui.page = Math.min(ui.page, maxPage()); renderStage(); });
})();
