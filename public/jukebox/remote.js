'use strict';
(() => {
const $ = id => document.getElementById(id);
const sock = io('/jukebox');
const ui = { view: 'albums', items: [], state: null };

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._tm); toast._tm = setTimeout(() => t.classList.remove('show'), 1600);
}
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function load() {
  const lib = await (await fetch('/api/jukebox/library')).json();
  $('modePill').textContent = lib.demo ? 'DEMO' : 'DRIVE';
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
    '<div class="listRow"><img src="' + (t.cover || '') + '" alt=""><div><b>' + esc(t.title) + '</b><div>' + esc(t.artist) + (t.now ? ' · NOW' : '') + '</div></div></div>'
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
sock.on('connect', () => sock.emit('hello', { role: 'remote', name: 'Phone' }));
sock.on('state', st => { ui.state = st; renderNow(); if (ui.view === 'playlist') renderQueueList(); });
sock.on('library', () => load());
sock.on('scan', info => {
  if (info && (info.scanning || info.started)) setScanBadge('Checking Drive for new music…', true);
  else if (info && info.addedTracks > 0) {
    setScanBadge('+' + info.addedTracks + ' new track' + (info.addedTracks === 1 ? '' : 's') + ' added', true);
    setTimeout(() => setScanBadge('', false), 2400);
  } else setScanBadge('', false);
  if (info && !info.scanning) load();
});
document.querySelectorAll('.remoteTabs [data-view]').forEach(b => b.onclick = () => {
  ui.view = b.dataset.view;
  document.querySelectorAll('.remoteTabs [data-view]').forEach(x => x.classList.toggle('on', x === b));
  browse();
});
$('searchInput').oninput = () => runSearch($('searchInput').value);
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).classList.add('hidden'));
load();
})();
