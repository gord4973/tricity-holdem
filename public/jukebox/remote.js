'use strict';
(() => {
const $ = id => document.getElementById(id);
const sock = io('/jukebox');
const ui = { view: 'albums', items: [], state: null, library: null, libraryNeedsSync: false, librarySocketReady: false };
let queueHold = false;
let queueConfirmQid = '';
let libraryLoadPromise = null;

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._tm); toast._tm = setTimeout(() => t.classList.remove('show'), 1600);
}
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function maybeReloadLibrary(info, opts) {
  const Sync = window.JukeboxLibrarySync || {};
  const reload = typeof Sync.shouldReloadLibrary === 'function'
    ? Sync.shouldReloadLibrary(ui.library, info, Object.assign({ reconnect: ui.libraryNeedsSync }, opts || {}))
    : true;
  if (!reload) return Promise.resolve(ui.library);
  return load();
}

async function load() {
  if (libraryLoadPromise) return libraryLoadPromise;
  libraryLoadPromise = loadNow().finally(() => { libraryLoadPromise = null; });
  return libraryLoadPromise;
}

async function loadNow() {
  const Sync = window.JukeboxLibrarySync || {};
  const cached = typeof Sync.readCachedDriveLibrary === 'function' ? Sync.readCachedDriveLibrary() : null;
  if (!ui.library && cached) ui.library = cached;
  let lib = null;
  try { lib = await (await fetch('/api/jukebox/library')).json(); } catch (e) { lib = null; }
  if (lib && typeof Sync.shouldIgnoreLibraryPayload === 'function' && Sync.shouldIgnoreLibraryPayload(ui.library || cached, lib)) {
    lib = ui.library || cached;
  }
  if (lib) ui.library = lib;
  else if (!ui.library && cached) ui.library = cached;
  if (ui.library && typeof Sync.isDriveLibrary === 'function' && Sync.isDriveLibrary(ui.library) && typeof Sync.writeCachedDriveLibrary === 'function') {
    Sync.writeCachedDriveLibrary(ui.library);
  }
  $('modePill').textContent = ui.library && ui.library.demo ? 'DEMO' : 'DRIVE';
  if (ui.library && Array.isArray(ui.library.tracks)) ui.libraryNeedsSync = false;
  await browse();
}

async function browse() {
  if (ui.view === 'playlist') {
    renderQueueList();
    return;
  }
  const data = await (await fetch('/api/jukebox/browse?view=' + encodeURIComponent(ui.view))).json();
  ui.items = data.items || [];
  $('remoteGrid').innerHTML = ui.items.map(it =>
    '<article class="card" data-id="' + it.id + '" data-type="' + (it.type || 'album') + '"><div class="meta"><b>' + esc(it.artist || it.title) + '</b><span>' + esc(it.title) + '</span></div><img src="' + (it.cover || '') + '" alt=""></article>'
  ).join('') || '<p>No matches.</p>';
  $('remoteGrid').querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem(el.dataset));
}

function renderQueueList() {
  const st = ui.state || { queue: [], now: null };
  const rows = [];
  if (st.now) rows.push({ ...st.now, now: true });
  rows.push(...(st.queue || []));
  $('remoteGrid').innerHTML = rows.map(t =>
    '<div class="listRow"' + (t.now ? '' : ' data-qid="' + esc(t.qid || '') + '" data-queued="1"') + '><img src="' + (t.cover || '') + '" alt=""><div><b>' + esc(t.title) + '</b><div>' + esc(t.artist) + (t.now ? ' · NOW' : '') + '</div></div></div>'
  ).join('') || '<p>Queue is empty.</p>';
}

async function openItem(ds) {
  if (ds.type === 'track') return sock.emit('queue', { id: ds.id }, r => toast(r && r.ok ? 'Queued' : 'Could not queue'));
  if (ds.type === 'artist') {
    const artist = ui.items.find(i => i.id === ds.id)?.artist;
    const data = await (await fetch('/api/jukebox/browse?view=albums&artist=' + encodeURIComponent(artist || ''))).json();
    ui.items = data.items || [];
    $('remoteGrid').innerHTML = ui.items.map(it =>
      '<article class="card" data-id="' + it.id + '" data-type="album"><div class="meta"><b>' + esc(it.artist) + '</b><span>' + esc(it.title) + '</span></div><img src="' + (it.cover || '') + '" alt=""></article>'
    ).join('');
    $('remoteGrid').querySelectorAll('[data-id]').forEach(el => el.onclick = () => openItem({ id: el.dataset.id, type: 'album' }));
    return;
  }
  const data = await (await fetch('/api/jukebox/album/' + encodeURIComponent(ds.id))).json();
  if (!data.ok) return;
  const a = data.album;
  $('albumTitle').textContent = a.title;
  $('albumMeta').textContent = a.artist;
  $('albumTracks').innerHTML = (a.trackList || []).map(t =>
    '<div class="trackRow"><span>' + (t.track || '') + '</span><div><b>' + esc(t.title) + '</b></div><div class="acts"><button data-q="' + t.id + '">Queue</button></div></div>'
  ).join('');
  $('albumSheet').classList.remove('hidden');
  $('albumTracks').querySelectorAll('[data-q]').forEach(b => b.onclick = () => sock.emit('queue', { id: b.dataset.q }, r => toast(r && r.ok ? 'Queued' : 'Could not queue')));
}

async function runSearch(q) {
  const data = await (await fetch('/api/jukebox/search?q=' + encodeURIComponent(q))).json();
  $('searchHits').innerHTML = (data.hits || []).map(h =>
    '<div class="hit" data-id="' + (h.type === 'album' ? h.albumId : h.id) + '" data-type="' + h.type + '"><img src="' + (h.cover || '') + '" alt=""><div><b>' + esc(h.title) + '</b><div>' + esc(h.artist) + '</div></div></div>'
  ).join('');
  $('searchHits').querySelectorAll('.hit').forEach(el => el.onclick = () => openItem(el.dataset));
}

function renderNow() {
  const st = ui.state;
  if (!st || !st.now) { $('nowCard').textContent = 'Nothing playing yet. Add a song.'; return; }
  $('nowCard').innerHTML = '<b>Now playing</b><div>' + esc(st.now.title) + ' · ' + esc(st.now.artist) + '</div><div>' + ((st.queue || []).length) + ' up next</div>';
}

function setScanBadge(msg, show) {
  const el = $('scanBadge');
  if (!el) return;
  if (!show) { el.classList.add('hidden'); return; }
  el.textContent = msg;
  el.classList.remove('hidden');
}
sock.on('connect', () => {
  sock.emit('hello', { role: 'remote', name: 'Phone' });
  if (ui.librarySocketReady) {
    ui.libraryNeedsSync = true;
    maybeReloadLibrary(null, { reconnect: true });
  }
  ui.librarySocketReady = true;
});
sock.on('disconnect', () => { ui.libraryNeedsSync = true; });
sock.on('state', st => { ui.state = st; renderNow(); if (ui.view === 'playlist' && !queueHold) renderQueueList(); });
sock.on('library', payload => {
  const Sync = window.JukeboxLibrarySync || {};
  if (payload && typeof Sync.shouldIgnoreLibraryPayload === 'function' && Sync.shouldIgnoreLibraryPayload(ui.library, payload)) return;
  maybeReloadLibrary(payload, { fromLibraryEvent: true });
});
function scanBadgeText(info) {
  const Sync = window.JukeboxLibrarySync || {};
  return typeof Sync.scanBadgeLabel === 'function' ? Sync.scanBadgeLabel(info) : 'Checking Drive…';
}
function stopRemoteScanWatch() {
  clearInterval(stopRemoteScanWatch._tm);
  stopRemoteScanWatch._tm = null;
}
function startRemoteScanWatch() {
  if (stopRemoteScanWatch._tm) return;
  pollRemoteScan();
  stopRemoteScanWatch._tm = setInterval(pollRemoteScan, 1500);
}
async function pollRemoteScan() {
  try {
    const st = await (await fetch('/api/jukebox/status')).json();
    if (st && (st.scanning || st.started)) setScanBadge(scanBadgeText(st), true);
    else {
      stopRemoteScanWatch();
      if (!(st && st.addedTracks > 0)) setScanBadge('', false);
    }
  } catch (e) {}
}
sock.on('scan', info => {
  if (info && (info.scanning || info.started)) {
    setScanBadge(scanBadgeText(info), true);
    startRemoteScanWatch();
  } else if (info && info.addedTracks > 0) {
    stopRemoteScanWatch();
    setScanBadge('+' + info.addedTracks + ' new track' + (info.addedTracks === 1 ? '' : 's') + ' added', true);
    setTimeout(() => setScanBadge('', false), 2400);
  } else {
    stopRemoteScanWatch();
    setScanBadge('', false);
  }
  if (info && !info.scanning) maybeReloadLibrary(info, { fromScan: true });
});
document.querySelectorAll('.remoteTabs [data-view]').forEach(b => b.onclick = () => {
  ui.view = b.dataset.view;
  document.querySelectorAll('.remoteTabs [data-view]').forEach(x => x.classList.toggle('on', x === b));
  browse();
});
$('searchInput').oninput = () => runSearch($('searchInput').value);
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).classList.add('hidden'));
function queuedItem(qid) {
  return ((ui.state && ui.state.queue) || []).find(q => q.qid === qid) || null;
}
function closeQueueDelete() {
  queueConfirmQid = '';
  $('queueConfirm').classList.add('hidden');
}
$('queueConfirmCancel').onclick = closeQueueDelete;
$('queueConfirmDelete').onclick = () => {
  const qid = queueConfirmQid;
  closeQueueDelete();
  if (!qid) return;
  sock.emit('removeQueue', { qid }, r => toast(r && r.ok ? 'Removed from queue' : (r && r.error) || 'Could not remove song'));
};
$('queueConfirm').addEventListener('click', e => { if (e.target === $('queueConfirm')) closeQueueDelete(); });
(() => {
  const container = $('remoteGrid');
  let pressTimer = null, startX = 0, startY = 0, longFired = false, lastTap = 0, lastQid = '', activeQid = '';
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  const queuedEl = e => e.target.closest('[data-qid][data-queued="1"]');
  container.addEventListener('pointerdown', e => {
    const el = queuedEl(e);
    if (!el) return;
    queueHold = true;
    activeQid = el.dataset.qid;
    startX = e.clientX; startY = e.clientY;
    longFired = false;
    clearPress();
    pressTimer = setTimeout(() => {
      longFired = true;
      const item = queuedItem(activeQid);
      if (!item) return;
      queueConfirmQid = activeQid;
      $('queueConfirmSong').innerHTML = '<b>' + esc(item.title) + '</b>' + esc(item.artist || '');
      $('queueConfirm').classList.remove('hidden');
    }, 500);
  });
  container.addEventListener('pointermove', e => {
    if (!pressTimer) return;
    if (Math.abs(e.clientX - startX) > 12 || Math.abs(e.clientY - startY) > 12) clearPress();
  });
  container.addEventListener('pointerup', e => {
    const el = queuedEl(e);
    const qid = (el && el.dataset.qid) || activeQid;
    clearPress();
    queueHold = false;
    if (longFired) { longFired = false; activeQid = ''; return; }
    if (!qid || !el) { activeQid = ''; return; }
    const now = Date.now();
    if (lastQid === qid && now - lastTap < 380) {
      lastTap = 0; lastQid = '';
      sock.emit('playQueue', { qid }, r => {
        if (r && r.ok && r.state) { ui.state = r.state; renderNow(); if (ui.view === 'playlist') renderQueueList(); }
        toast(r && r.ok ? 'Playing now' : (r && r.error) || 'Could not play song');
      });
    } else {
      lastTap = now; lastQid = qid;
    }
    activeQid = '';
  });
  container.addEventListener('pointercancel', () => { clearPress(); queueHold = false; longFired = false; activeQid = ''; });
  container.addEventListener('contextmenu', e => { if (queuedEl(e)) e.preventDefault(); });
})();
load();
})();
