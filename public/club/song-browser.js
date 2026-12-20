'use strict';
(() => {
const CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'studio', label: 'Studio Tracks' },
  { id: 'top500', label: 'Top 500' },
  { id: 'Classic Rock', label: 'Classic Rock' },
  { id: 'Pop', label: 'Pop' },
  { id: 'Country', label: 'Country' },
  { id: 'Soul / R&B', label: 'Soul / R&B' },
  { id: 'Alt / Indie', label: 'Alt / Indie' },
  { id: 'Hip-Hop', label: 'Hip-Hop' },
  { id: 'duets', label: 'Duets' },
  { id: 'crowd', label: 'Crowd-Pleasers' },
  { id: 'drive', label: 'Drive Files' },
];

function badge(song) {
  const src = song && song.source;
  if (src === 'studio') return 'Studio Multi-Track';
  if (src === 'drive' || src === 'drive-file') return 'Google Drive';
  if (src === 'drive-catalog') return 'Top 500';
  if (src === 'demo') return 'Synth Demo';
  if (src === 'youtube') return 'YouTube';
  return 'Song';
}

function matchesChip(song, chip) {
  if (!chip || chip === 'all') return true;
  if (chip === 'studio') return song.source === 'studio';
  if (chip === 'top500') return song.source === 'drive-catalog';
  if (chip === 'duets') return !!song.duet;
  if (chip === 'crowd') return !!song.crowdPleaser;
  if (chip === 'drive') return song.source === 'drive' || song.source === 'drive-file';
  return String(song.genre || '') === chip;
}

function filter(songs, q, chip) {
  const needle = String(q || '').trim().toLowerCase();
  return (songs || []).filter(s => {
    if (!matchesChip(s, chip)) return false;
    if (!needle) return true;
    return [s.title, s.artist, s.genre, s.decade, s.source, badge(s)].join(' ').toLowerCase().includes(needle);
  });
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function rowHtml(song, actionAttr) {
  return '<button type="button" class="songRow ghost" ' + actionAttr + '="' + esc(song.id) + '">' +
    '<span class="songMain"><b>' + esc(song.title) + '</b><small>' + esc(song.artist || 'Unknown artist') +
    (song.genre ? ' · ' + esc(song.genre) : '') + (song.decade ? ' · ' + esc(song.decade) : '') +
    (song.duet ? ' · Duet' : '') + '</small></span>' +
    '<span class="songBadge">' + esc(badge(song)) + '</span></button>';
}

function mount(opts) {
  const root = typeof opts.root === 'string' ? document.getElementById(opts.root) : opts.root;
  const state = { songs: opts.songs || [], q: '', chip: 'all' };
  root.innerHTML =
    '<input class="songSearch" id="' + esc(opts.searchId || 'songSearch') + '" type="search" placeholder="Search title, artist, genre…" autocomplete="off">' +
    '<div class="chipRow" id="' + esc(opts.chipsId || 'songChips') + '"></div>' +
    '<div class="songCount" id="' + esc(opts.countId || 'songCount') + '"></div>' +
    '<div class="songList" id="' + esc(opts.listId || 'songList') + '"></div>';
  const search = root.querySelector('.songSearch');
  const chips = root.querySelector('.chipRow');
  const count = root.querySelector('.songCount');
  const list = root.querySelector('.songList');
  chips.innerHTML = CHIPS.map(c => '<button type="button" class="chip' + (c.id === 'all' ? ' on' : '') + '" data-chip="' + esc(c.id) + '">' + esc(c.label) + '</button>').join('');
  function paint() {
    const rows = filter(state.songs, state.q, state.chip);
    count.textContent = rows.length + ' of ' + state.songs.length + ' songs';
    list.innerHTML = rows.map(s => rowHtml(s, opts.actionAttr || 'data-song')).join('') || '<div class="banner">No songs match that search.</div>';
  }
  search.addEventListener('input', () => { state.q = search.value; paint(); });
  chips.addEventListener('click', e => {
    const b = e.target.closest('[data-chip]'); if (!b) return;
    state.chip = b.dataset.chip;
    chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b));
    paint();
  });
  paint();
  return {
    setSongs(songs) { state.songs = songs || []; paint(); },
    filter, badge, state,
  };
}

window.KaraokeeBrowser = { CHIPS, badge, filter, mount, rowHtml };
})();
