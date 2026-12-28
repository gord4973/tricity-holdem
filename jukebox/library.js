'use strict';
const fs = require('fs'), path = require('path');
const Demo = require('./demo');
const Drive = require('./drive');

function letterOf(name) {
  const s = String(name || '').trim().toUpperCase();
  if (!s) return '#';
  const ch = s[0];
  if (/[A-Z]/.test(ch)) return ch;
  return '#';
}

function artistKey(name) {
  return String(name || '').trim().toLowerCase();
}

function browseLetterName(view, item) {
  if (view === 'artists') return item.artist || item.title;
  if (view === 'albums') return item.title;
  return item.title || item.artist;
}

const YEAR_MIN = 1900;
const YEAR_MAX = 2035;

function validMusicYear(year) {
  const y = Number(year) || 0;
  return y >= YEAR_MIN && y <= YEAR_MAX ? y : 0;
}

function decadeLabel(year) {
  const y = validMusicYear(year);
  if (!y) return '';
  const start = Math.floor(y / 10) * 10;
  return start + '-' + (start + 9);
}

function decadeRange(label) {
  const m = String(label || '').match(/^(\d{4})-(\d{4})$/);
  if (!m) return null;
  const start = Number(m[1]), end = Number(m[2]);
  if (!validMusicYear(start) || end !== start + 9) return null;
  return { start, end };
}

function yearOfTrack(track, albumsById) {
  const fromTrack = validMusicYear(track && track.year);
  if (fromTrack) return fromTrack;
  const album = albumsById && track && track.albumId ? albumsById.get(track.albumId) : null;
  return validMusicYear(album && album.year);
}

function buildYearBrowseItems(tracks, albums) {
  const albumsById = new Map((albums || []).map(a => [a.id, a]));
  const decades = new Map();
  const years = new Map();
  const touch = (map, key, seed, track) => {
    if (!map.has(key)) map.set(key, { ...seed, albums: new Set(), tracks: 0 });
    const item = map.get(key);
    item.tracks += 1;
    if (track.albumId) item.albums.add(track.albumId);
    if (!item.cover && track.cover) item.cover = track.cover;
  };
  for (const track of tracks || []) {
    const year = yearOfTrack(track, albumsById);
    if (!year) continue;
    const decade = decadeLabel(year);
    touch(decades, decade, {
      id: 'dec-' + decade, type: 'decade', title: decade, artist: decade, year: Math.floor(year / 10) * 10, cover: track.cover || '',
    }, track);
    touch(years, String(year), {
      id: 'yr-' + year, type: 'year', title: String(year), artist: String(year), year, cover: track.cover || '',
    }, track);
  }
  const finish = item => ({ ...item, albums: item.albums.size });
  const decadeItems = [...decades.values()].map(finish).sort((a, b) => (b.year || 0) - (a.year || 0));
  const yearItems = [...years.values()].map(finish).sort((a, b) => (b.year || 0) - (a.year || 0));
  return decadeItems.concat(yearItems);
}

function tracksForYearGroup(tracks, albums, group) {
  const albumsById = new Map((albums || []).map(a => [a.id, a]));
  const range = decadeRange(group);
  const year = validMusicYear(group);
  return (tracks || []).filter(track => {
    const y = yearOfTrack(track, albumsById);
    if (!y) return false;
    if (range) return y >= range.start && y <= range.end;
    if (year) return y === year;
    return false;
  });
}

function hay(item) {
  return [item.title, item.artist, item.album, item.genre, item.year].filter(Boolean).join(' ').toLowerCase();
}

function foldSearch(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[.\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchQuery(item, q) {
  if (!q) return true;
  const h = hay(item);
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (words.every(w => h.includes(w))) return true;
  const foldedHay = foldSearch(h);
  const foldedWords = foldSearch(q).split(/\s+/).filter(Boolean);
  if (!foldedWords.length) return false;
  return foldedWords.every(w => foldedHay.includes(w));
}

function driveIsConfigured(env) {
  const src = env || process.env;
  const folder = String(src.JUKEBOX_DRIVE_FOLDER_ID || Drive.folderId() || '').trim();
  const key = String(src.GOOGLE_DRIVE_API_KEY || '').trim();
  const auth = typeof Drive.hasAuth === 'function'
    ? Drive.hasAuth(src)
    : !!(src.GOOGLE_DRIVE_ACCESS_TOKEN || src.GOOGLE_SERVICE_ACCOUNT_JSON || src.GOOGLE_DRIVE_SERVICE_ACCOUNT
      || (src.GOOGLE_DRIVE_REFRESH_TOKEN && src.GOOGLE_DRIVE_CLIENT_ID && src.GOOGLE_DRIVE_CLIENT_SECRET));
  return !!(folder && (key || auth));
}

function withTimeout(promise, ms, message) {
  if (!ms) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message || 'Drive scan timed out')), ms);
    Promise.resolve(promise).then(
      value => { clearTimeout(timer); resolve(value); },
      err => { clearTimeout(timer); reject(err); },
    );
  });
}

class Library {
  constructor(opts = {}) {
    this.demo = { albums: [], tracks: [] };
    this.drive = { albums: [], tracks: [], note: '', private: true, files: 0 };
    this.mode = 'demo';
    this.scanning = false;
    this.progress = null;
    this.scannedAt = 0;
    this.scanCount = 0;
    this.scanPromise = null;
    this.scanDelayMs = Math.max(0, Number(opts.scanDelayMs != null ? opts.scanDelayMs : process.env.JUKEBOX_SCAN_DELAY_MS) || 0);
    this.scanTimeoutMs = Math.max(0, Number(opts.scanTimeoutMs != null ? opts.scanTimeoutMs : process.env.JUKEBOX_SCAN_TIMEOUT_MS) || 0);
    this.driveConfigured = typeof opts.driveConfigured === 'boolean' ? opts.driveConfigured : driveIsConfigured();
    this.indexLibrary = typeof opts.indexLibrary === 'function' ? opts.indexLibrary : (onProgress => Drive.indexLibrary(onProgress));
    this.libraryPath = opts.libraryPath != null ? String(opts.libraryPath) : String(process.env.JUKEBOX_LIBRARY_PATH || '');
    this.albumsById = new Map();
    this.tracksById = new Map();
    this.albums = [];
    this.tracks = [];
    this.catalogTracks = null;
    this.albumsJson = '';
    this.tracksJson = '';
    this.browseCache = new Map();
    if (!opts.deferInit) this.init();
  }

  init() {
    this.demo = Demo.ensureDemo();
    this.restoreLibrary();
    this.rebuild();
  }

  async initAsync() {
    this.demo = Demo.ensureDemo();
    await this.restoreLibraryAsync();
    await this.rebuildAsync();
  }

  applySavedLibrary(saved) {
    if (saved && Array.isArray(saved.tracks) && saved.tracks.length) {
      this.drive = {
        albums: Array.isArray(saved.albums) ? saved.albums : [],
        tracks: saved.tracks,
        note: saved.note || 'Restored last good Jukebox library.',
        private: !!saved.private,
        files: Number(saved.files) || saved.tracks.length,
      };
      return true;
    }
    return false;
  }

  restoreLibrary() {
    if (!this.libraryPath) return false;
    try {
      return this.applySavedLibrary(JSON.parse(fs.readFileSync(this.libraryPath, 'utf8')));
    } catch (e) {}
    return false;
  }

  async restoreLibraryAsync() {
    if (!this.libraryPath) return false;
    try {
      const raw = await fs.promises.readFile(this.libraryPath, 'utf8');
      await new Promise(resolve => setImmediate(resolve));
      return this.applySavedLibrary(JSON.parse(raw));
    } catch (e) {}
    return false;
  }

  persistPayload() {
    return {
      albums: this.drive.albums || [],
      tracks: this.drive.tracks || [],
      note: this.drive.note || '',
      private: !!this.drive.private,
      files: this.drive.files || 0,
      savedAt: Date.now(),
    };
  }

  persistLibrary() {
    if (!this.libraryPath || !(this.drive && this.drive.tracks && this.drive.tracks.length)) return;
    try {
      fs.mkdirSync(path.dirname(this.libraryPath), { recursive: true });
      const tmp = this.libraryPath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.persistPayload()));
      fs.renameSync(tmp, this.libraryPath);
    } catch (e) {}
  }

  async persistLibraryAsync() {
    if (!this.libraryPath || !(this.drive && this.drive.tracks && this.drive.tracks.length)) return;
    try {
      await fs.promises.mkdir(path.dirname(this.libraryPath), { recursive: true });
      await new Promise(resolve => setImmediate(resolve));
      const json = await Drive.stringifyJsonAsync(this.persistPayload());
      await new Promise(resolve => setImmediate(resolve));
      const tmp = this.libraryPath + '.tmp';
      await fs.promises.writeFile(tmp, json);
      await fs.promises.rename(tmp, this.libraryPath);
    } catch (e) {}
  }

  rebuildSource() {
    const useDrive = this.drive.tracks && this.drive.tracks.length;
    if (useDrive) this.mode = 'drive';
    else if (this.driveConfigured) this.mode = 'drive';
    else this.mode = 'demo';
    return useDrive ? this.drive : (this.driveConfigured ? { albums: [], tracks: [] } : this.demo);
  }

  applyRebuilt(consolidated) {
    this.albums = consolidated.albums;
    this.tracks = consolidated.tracks;
    this.albumsById = new Map(this.albums.map(a => [a.id, a]));
    this.tracksById = new Map(this.tracks.map(t => [t.id, t]));
    this.catalogTracks = null;
    this.albumsJson = '';
    this.tracksJson = '';
    this.browseCache = new Map();
  }

  catalogTrackView(track) {
    return {
      id: track.id, title: track.title, artist: track.artist, album: track.album, albumId: track.albumId,
      track: track.track, year: track.year, genre: track.genre, duration: track.duration, source: track.source,
      url: track.url, cover: track.cover,
    };
  }

  async warmCatalogCache() {
    const tracks = [];
    for (let i = 0; i < this.tracks.length; i++) {
      tracks.push(this.catalogTrackView(this.tracks[i]));
      if (i && i % 200 === 0) await Drive.yieldTick();
    }
    this.catalogTracks = tracks;
    this.albumsJson = await Drive.stringifyJsonAsync(this.albums);
    this.tracksJson = await Drive.stringifyJsonAsync(tracks);
    await this.warmBrowseCache();
  }

  browseSort(items, sort) {
    const key = sort === 'artist' ? 'artist' : sort === 'year' ? 'year' : sort === 'track' ? 'track' : 'title';
    return (a, b) => {
      if (key === 'year' || key === 'track') return (Number(a[key]) || 0) - (Number(b[key]) || 0) || Drive.compareLibraryText(a.title, b.title);
      return Drive.compareLibraryText(a[key] || a.title, b[key] || b.title) || Drive.compareLibraryText(a.title, b.title);
    };
  }

  async warmBrowseCache() {
    const songs = this.tracks.map(t => {
      const row = this.catalogTrackView(t);
      row.type = 'track';
      return row;
    });
    await Drive.sortAsync(songs, this.browseSort(songs, 'title'));
    this.browseCache.set(['songs', '', '', 'title', '', ''].join('\t'), songs);

    const albums = this.albums.map(a => ({ ...a, type: 'album' }));
    await Drive.sortAsync(albums, this.browseSort(albums, 'title'));
    this.browseCache.set(['albums', '', '', 'title', '', ''].join('\t'), albums);
  }

  async catalogJson() {
    if (!this.catalogTracks || !this.albumsJson || !this.tracksJson) await this.warmCatalogCache();
    const st = this.status();
    const head = {
      ok: 1,
      mode: st.mode,
      demo: st.demo,
      scanning: st.scanning,
      progress: st.progress,
      scannedAt: st.scannedAt,
      scanCount: st.scanCount,
      folderId: st.folderId,
      folderUrl: st.folderUrl,
      hasKey: st.hasKey,
      hasAuth: st.hasAuth,
      driveConfigured: st.driveConfigured,
      note: st.note,
      driveTracks: st.driveTracks,
    };
    const prefix = JSON.stringify(head).slice(0, -1);
    return prefix + ',"albums":' + this.albumsJson + ',"tracks":' + this.tracksJson + '}';
  }

  rebuild() {
    const src = this.rebuildSource();
    this.albums = (src.albums || []).map(a => ({ ...a, tracks: (a.tracks || []).slice() }));
    this.tracks = (src.tracks || []).map(t => ({ ...t }));
    Drive.canonicalizeArtists(this.albums, this.tracks);
    this.applyRebuilt(Drive.consolidateAlbums(this.albums, this.tracks));
  }

  async rebuildAsync() {
    const src = this.rebuildSource();
    const albums = [];
    for (const a of src.albums || []) {
      albums.push({ ...a, tracks: (a.tracks || []).slice() });
      if (albums.length % 80 === 0) await new Promise(resolve => setImmediate(resolve));
    }
    const tracks = [];
    for (const t of src.tracks || []) {
      tracks.push({ ...t });
      if (tracks.length % 200 === 0) await new Promise(resolve => setImmediate(resolve));
    }
    this.albums = albums;
    this.tracks = tracks;
    await Drive.canonicalizeArtistsAsync(this.albums, this.tracks);
    await new Promise(resolve => setImmediate(resolve));
    this.applyRebuilt(await Drive.consolidateAlbumsAsync(this.albums, this.tracks));
    await this.warmCatalogCache();
  }

  status() {
    return {
      mode: this.mode,
      demo: this.mode === 'demo',
      scanning: this.scanning,
      progress: this.progress,
      scannedAt: this.scannedAt,
      scanCount: this.scanCount,
      albums: this.albums.length,
      tracks: this.tracks.length,
      folderId: Drive.folderId(),
      folderUrl: 'https://drive.google.com/drive/folders/' + Drive.folderId(),
      hasKey: !!process.env.GOOGLE_DRIVE_API_KEY,
      hasAuth: Drive.hasAuth(),
      driveConfigured: !!this.driveConfigured,
      note: this.mode === 'drive'
        ? (this.drive.tracks && this.drive.tracks.length ? this.drive.note : (this.scanning ? 'Searching for new music…' : (this.drive.note || 'Waiting for Google Drive music.')))
        : (this.drive.note || 'Demo catalog is loaded until Google Drive tracks are detected.'),
      driveTracks: (this.drive.tracks || []).length,
    };
  }

  catalog() {
    if (!this.catalogTracks) this.catalogTracks = this.tracks.map(t => this.catalogTrackView(t));
    return {
      ...this.status(),
      albums: this.albums,
      tracks: this.catalogTracks,
    };
  }

  search(q, limit) {
    const query = String(q || '').trim();
    const cap = Math.min(40, Math.max(1, Number(limit) || 20));
    if (!query) return [];
    const hits = [];
    for (const t of this.tracks) {
      if (matchQuery(t, query)) hits.push({ type: 'track', id: t.id, title: t.title, artist: t.artist, album: t.album, albumId: t.albumId, cover: t.cover });
      if (hits.length >= cap) break;
    }
    if (hits.length < cap) {
      for (const a of this.albums) {
        if (matchQuery({ title: a.title, artist: a.artist, album: a.title, genre: a.genre, year: a.year }, query)) {
          hits.push({ type: 'album', id: a.id, title: a.title, artist: a.artist, album: a.title, albumId: a.id, cover: a.cover });
        }
        if (hits.length >= cap) break;
      }
    }
    return hits;
  }

  browse(opts) {
    const view = String(opts.view || 'albums');
    const letter = String(opts.letter || '').toUpperCase();
    const q = String(opts.q || '').trim();
    const sort = String(opts.sort || 'title');
    const group = String(opts.group || '');
    const cacheKey = [view, letter, q, sort, group, String(opts.artist || '')].join('\t');
    if (this.browseCache.has(cacheKey)) return this.browseCache.get(cacheKey);
    let items = [];
    if (view === 'artists') {
      const map = new Map();
      const albumIdsByArtist = new Map();
      for (const t of this.tracks) {
        const artist = t.artist || 'Unknown Artist';
        const key = artistKey(artist);
        if (q && !matchQuery({ title: artist, artist, album: t.album, genre: t.genre, year: t.year }, q)) continue;
        if (!map.has(key)) {
          map.set(key, { id: 'art-' + artist, type: 'artist', title: artist, artist, cover: t.cover, albums: 0, tracks: 0, year: t.year, genre: t.genre });
          albumIdsByArtist.set(key, new Set());
        }
        const item = map.get(key);
        item.tracks += 1;
        if (!item.cover && t.cover) item.cover = t.cover;
        albumIdsByArtist.get(key).add(t.albumId);
      }
      for (const [key, item] of map) item.albums = albumIdsByArtist.get(key).size;
      items = [...map.values()];
    } else if (view === 'songs') {
      items = this.tracks.filter(t => matchQuery(t, q)).map(t => {
        const row = this.catalogTrackView(t);
        row.type = 'track';
        return row;
      });
    } else if (view === 'genres') {
      const map = new Map();
      for (const a of this.albums) {
        const g = a.genre || 'Library';
        if (q && !g.toLowerCase().includes(q.toLowerCase()) && !matchQuery(a, q)) continue;
        if (!map.has(g)) map.set(g, { id: 'gen-' + g, type: 'genre', title: g, artist: g, cover: a.cover, albums: 0, tracks: 0 });
        const item = map.get(g);
        item.albums++;
        item.tracks += Number(a.trackCount) || (a.tracks && a.tracks.length) || 0;
      }
      items = [...map.values()];
    } else if (view === 'years') {
      items = buildYearBrowseItems(this.tracks, this.albums).filter(item => !q || String(item.title).includes(q));
    } else {
      items = this.albums.filter(a => matchQuery({ title: a.title, artist: a.artist, album: a.title, genre: a.genre, year: a.year }, q)).map(a => ({ ...a, type: 'album' }));
    }
    if (group) {
      if (view === 'albums' || view === 'artists') items = items.filter(it => artistKey(it.artist || it.title) === artistKey(group) || it.title === group);
      if (view === 'genres') items = this.albums.filter(a => (a.genre || 'Library') === group).map(a => ({ ...a, type: 'album' }));
      if (view === 'years') {
        const matched = tracksForYearGroup(this.tracks, this.albums, group);
        const albumIds = new Set(matched.map(t => t.albumId).filter(Boolean));
        items = this.albums.filter(a => albumIds.has(a.id) || String(a.year || '') === group || decadeLabel(a.year) === group).map(a => ({ ...a, type: 'album' }));
      }
      if (opts.artist) items = this.albums.filter(a => artistKey(a.artist) === artistKey(opts.artist)).map(a => ({ ...a, type: 'album' }));
    }
    if (opts.artist && view !== 'songs') items = this.albums.filter(a => artistKey(a.artist) === artistKey(opts.artist)).map(a => ({ ...a, type: 'album' }));
    if (letter && letter !== 'ALL' && letter !== '⚡' && letter !== '~') {
      items = items.filter(it => letterOf(browseLetterName(view, it)) === letter);
    }
    if (view === 'years' && !group) {
      items.sort((a, b) => {
        const aDec = a.type === 'decade' ? 0 : 1;
        const bDec = b.type === 'decade' ? 0 : 1;
        return aDec - bDec || (Number(b.year) || 0) - (Number(a.year) || 0) || Drive.compareLibraryText(a.title, b.title);
      });
      this.browseCache.set(cacheKey, items);
      return items;
    }
    items.sort(this.browseSort(items, sort));
    this.browseCache.set(cacheKey, items);
    return items;
  }

  album(id) {
    const album = this.albumsById.get(id);
    if (!album) return null;
    const tracks = album.tracks.map(tid => this.tracksById.get(tid)).filter(Boolean);
    return { ...album, trackList: tracks };
  }

  track(id) { return this.tracksById.get(id) || null; }

  randomTrack(exceptId) {
    if (!this.tracks.length) return null;
    const pool = exceptId ? this.tracks.filter(t => t.id !== exceptId) : this.tracks;
    return pool[Math.floor(Math.random() * pool.length)] || this.tracks[0];
  }

  scan() {
    if (this.scanPromise) return this.scanPromise;
    this.scanning = true;
    this.scanCount += 1;
    this.progress = { folders: 0, files: 0, queued: 0 };
    this.scanPromise = (async () => {
      try {
        if (this.scanDelayMs) await new Promise(resolve => setTimeout(resolve, this.scanDelayMs));
        const result = await withTimeout(
          this.indexLibrary(p => {
            this.progress = {
              folders: Math.max(0, Number(p && p.folders) || 0),
              files: Math.max(0, Number(p && p.files) || 0),
              queued: Math.max(0, Number(p && p.queued) || 0),
            };
          }),
          this.scanTimeoutMs,
          'Drive scan timed out',
        );
        const nextTracks = result && Array.isArray(result.tracks) ? result.tracks : [];
        const scanOk = result && result.ok !== 0 && !result.error && nextTracks.length;
        this.scannedAt = Date.now();
        if (scanOk) {
          this.drive = result;
          await this.rebuildAsync();
          await this.persistLibraryAsync();
        } else if (result && result.note && this.drive) {
          this.drive = { ...this.drive, note: result.note };
        }
        return { ...this.status(), error: (result && result.error) || (scanOk ? null : (result && result.note) || null) };
      } catch (e) {
        this.scannedAt = Date.now();
        return { ...this.status(), error: e.message || 'Drive scan failed' };
      } finally {
        this.scanning = false;
        this.progress = null;
        this.scanPromise = null;
      }
    })();
    return this.scanPromise;
  }
}

module.exports = {
  Library, letterOf, matchQuery, foldSearch, artistKey, browseLetterName, driveIsConfigured,
  validMusicYear, decadeLabel, decadeRange, buildYearBrowseItems, tracksForYearGroup, YEAR_MIN, YEAR_MAX,
};
