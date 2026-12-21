'use strict';
(() => {
const PAGE = 80;
const CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'studio', label: 'Studio Tracks' },
  { id: 'top500', label: 'Top 500' },
  { id: 'billboard', label: 'Billboard Top 300' },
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
const DECADES = ['1970s', '1980s', '1990s', '2000s', '2010s', '2020s'];

function badge(song) {
  const src = song && song.source;
  if (src === 'studio') return 'Studio Multi-Track';
  if (src === 'drive' || src === 'drive-file') return 'Google Drive';
  if (src === 'drive-catalog') return 'Top 500';
  if (src === 'billboard') return 'Billboard';
  if (src === 'demo') return 'Synth Demo';
  if (src === 'youtube') return 'YouTube';
  return 'Song';
}

function matchesChip(song, chip) {
  if (!chip || chip === 'all') return true;
  if (chip === 'studio') return song.source === 'studio';
  if (chip === 'top500') return song.source === 'drive-catalog';
  if (chip === 'billboard') return song.source === 'billboard';
  if (chip === 'duets') return !!song.duet;
  if (chip === 'crowd') return !!song.crowdPleaser;
  if (chip === 'drive') return song.source === 'drive' || song.source === 'drive-file';
  return String(song.genre || '') === chip;
}

function norm(s) {
  return String(s == null ? '' : s).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function fieldRank(field, needle) {
  if (!field || !needle) return 0;
  if (field === needle) return 100;
  if (field.startsWith(needle)) return 85;
  const words = field.split(' ');
  if (words.some(w => w === needle)) return 75;
  if (words.some(w => w.startsWith(needle))) return 65;
  if (field.includes(needle)) return 40;
  return 0;
}

function songHay(song) {
  return norm([
    song.title, song.artist, song.genre, song.decade, song.source, badge(song),
    song.chartYear, song.chartRank, song.id,
    Array.isArray(song.chartYears) ? song.chartYears.join(' ') : '',
  ].join(' '));
}

function songScore(song, needle, tokens) {
  const title = norm(song.title);
  const artist = norm(song.artist);
  const year = String(song.chartYear || '');
  const years = Array.isArray(song.chartYears) ? song.chartYears.map(String) : [];
  const decade = norm(song.decade);
  const genre = norm(song.genre);
  const hay = songHay(song);
  if (tokens.some(t => !hay.includes(t))) return 0;
  let score = fieldRank(title, needle) * 4 + fieldRank(artist, needle) * 3;
  if (year && (year === needle || years.includes(needle))) score += 120;
  else if (year && year.startsWith(needle)) score += 40;
  for (const t of tokens) {
    score += fieldRank(title, t) * 4;
    score += fieldRank(artist, t) * 3;
    if (year === t || years.includes(t)) score += 55;
    else if (year.startsWith(t)) score += 18;
    if (decade.includes(t)) score += 10;
    if (genre.includes(t)) score += 8;
  }
  return score || 1;
}

function filter(songs, q, chip, decade) {
  const needle = norm(q);
  const tokens = needle ? needle.split(' ').filter(Boolean) : [];
  const decadeNeedle = String(decade || '').trim().toLowerCase();
  const matched = [];
  for (const s of songs || []) {
    if (!matchesChip(s, chip)) continue;
    if (decadeNeedle && String(s.decade || '').toLowerCase() !== decadeNeedle) continue;
    if (!tokens.length) { matched.push(s); continue; }
    const score = songScore(s, needle, tokens);
    if (score > 0) matched.push({ song: s, score });
  }
  if (!tokens.length) return matched;
  matched.sort((a, b) => b.score - a.score
    || (a.song.rank || 9999) - (b.song.rank || 9999)
    || String(a.song.title || '').localeCompare(String(b.song.title || '')));
  return matched.map(x => x.song);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function rowHtml(song, actionAttr) {
  const year = song.chartYear ? ' · ' + song.chartYear : '';
  return '<button type="button" class="songRow ghost" ' + actionAttr + '="' + esc(song.id) + '">' +
    '<span class="songMain"><b>' + esc(song.title) + '</b><small>' + esc(song.artist || 'Unknown artist') +
    (song.genre ? ' · ' + esc(song.genre) : '') + (song.decade ? ' · ' + esc(song.decade) : '') + year +
    (song.duet ? ' · Duet' : '') + '</small></span>' +
    '<span class="songBadge">' + esc(badge(song)) + '</span></button>';
}

function mount(opts) {
  const root = typeof opts.root === 'string' ? document.getElementById(opts.root) : opts.root;
  const state = { songs: opts.songs || [], q: '', chip: 'all', decade: '', shown: PAGE };
  root.innerHTML =
    '<input class="songSearch" id="' + esc(opts.searchId || 'songSearch') + '" type="search" placeholder="Search title, artist, year…" autocomplete="off">' +
    '<div class="chipRow" id="' + esc(opts.chipsId || 'songChips') + '"></div>' +
    '<div class="chipRow decadeRow" id="' + esc(opts.decadesId || 'songDecades') + '"></div>' +
    '<div class="songCount" id="' + esc(opts.countId || 'songCount') + '"></div>' +
    '<div class="songList" id="' + esc(opts.listId || 'songList') + '"></div>' +
    '<button type="button" class="songMore ghost" id="' + esc(opts.moreId || 'songMore') + '">Load more</button>';
  const search = root.querySelector('.songSearch');
  const chips = root.querySelector('.chipRow');
  const decades = root.querySelector('.decadeRow');
  const count = root.querySelector('.songCount');
  const list = root.querySelector('.songList');
  const more = root.querySelector('.songMore');
  chips.innerHTML = CHIPS.map(c => '<button type="button" class="chip' + (c.id === 'all' ? ' on' : '') + '" data-chip="' + esc(c.id) + '">' + esc(c.label) + '</button>').join('');
  decades.innerHTML = DECADES.map(d => '<button type="button" class="chip decade" data-decade="' + esc(d) + '">' + esc(d) + '</button>').join('');

  function matching() {
    return filter(state.songs, state.q, state.chip, state.decade);
  }
  function paint(reset) {
    if (reset) { state.shown = PAGE; list.scrollTop = 0; }
    const rows = matching();
    const slice = rows.slice(0, state.shown);
    const shown = slice.length;
    count.textContent = (rows.length > shown ? ('Showing ' + shown + ' of ' + rows.length + ' matching') : (rows.length + ' matching')) +
      ' · ' + state.songs.length + ' songs';
    list.innerHTML = slice.map(s => rowHtml(s, opts.actionAttr || 'data-song')).join('') || '<div class="banner">No songs match that search.</div>';
    list.dataset.rendered = String(shown);
    list.dataset.matched = String(rows.length);
    const remain = Math.max(0, rows.length - shown);
    more.hidden = remain <= 0;
    more.textContent = remain > 0 ? ('Load more · ' + Math.min(PAGE, remain) + ' more') : 'Load more';
  }
  function loadMore() {
    const total = Number(list.dataset.matched || 0);
    if (state.shown >= total) return;
    state.shown += PAGE;
    paint(false);
  }

  search.addEventListener('input', () => { state.q = search.value; paint(true); });
  chips.addEventListener('click', e => {
    const b = e.target.closest('[data-chip]'); if (!b) return;
    state.chip = b.dataset.chip;
    chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b));
    paint(true);
  });
  decades.addEventListener('click', e => {
    const b = e.target.closest('[data-decade]'); if (!b) return;
    state.decade = state.decade === b.dataset.decade ? '' : b.dataset.decade;
    decades.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.decade === state.decade));
    paint(true);
  });
  more.addEventListener('click', loadMore);
  list.addEventListener('scroll', () => {
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 48) loadMore();
  });
  paint(true);
  return {
    setSongs(songs) { state.songs = songs || []; paint(true); },
    filter, badge, state, loadMore,
  };
}

window.KaraokeeBrowser = { CHIPS, DECADES, PAGE, badge, filter, mount, rowHtml };
})();
