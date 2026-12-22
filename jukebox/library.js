'use strict';
const Demo = require('./demo');
const Drive = require('./drive');

function letterOf(name) {
  const s = String(name || '').trim().toUpperCase();
  if (!s) return '#';
  const ch = s[0];
  if (/[A-Z]/.test(ch)) return ch;
  if (/[0-9]/.test(ch)) return '#';
  return '~';
}

function hay(item) {
  return [item.title, item.artist, item.album, item.genre, item.year].filter(Boolean).join(' ').toLowerCase();
}

function matchQuery(item, q) {
  if (!q) return true;
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const h = hay(item);
  return words.every(w => h.includes(w));
}

class Library {
  constructor(opts = {}) {
    this.demo = Demo.ensureDemo();
    this.drive = { albums: [], tracks: [], note: '', private: true, files: 0 };
    this.mode = 'demo';
    this.scanning = false;
    this.progress = null;
    this.scannedAt = 0;
    this.scanCount = 0;
    this.scanPromise = null;
    this.scanDelayMs = Math.max(0, Number(opts.scanDelayMs != null ? opts.scanDelayMs : process.env.JUKEBOX_SCAN_DELAY_MS) || 0);
    this.indexLibrary = typeof opts.indexLibrary === 'function' ? opts.indexLibrary : (onProgress => Drive.indexLibrary(onProgress));
    this.albumsById = new Map();
    this.tracksById = new Map();
    this.rebuild();
  }

  rebuild() {
    const useDrive = this.drive.tracks && this.drive.tracks.length;
    this.mode = useDrive ? 'drive' : 'demo';
    const src = useDrive ? this.drive : this.demo;
    this.albums = src.albums.slice();
    this.tracks = src.tracks.slice();
    this.albumsById = new Map(this.albums.map(a => [a.id, a]));
    this.tracksById = new Map(this.tracks.map(t => [t.id, t]));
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
      hasAuth: !!(process.env.GOOGLE_DRIVE_ACCESS_TOKEN || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT),
      note: this.mode === 'drive' ? this.drive.note : (this.drive.note || 'Demo catalog is loaded until Google Drive tracks are detected.'),
      driveTracks: (this.drive.tracks || []).length,
    };
  }

  catalog() {
    return {
      ...this.status(),
      albums: this.albums,
      tracks: this.tracks.map(t => ({
        id: t.id, title: t.title, artist: t.artist, album: t.album, albumId: t.albumId,
        track: t.track, year: t.year, genre: t.genre, duration: t.duration, source: t.source,
        url: t.url, cover: t.cover,
      })),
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
    let items = [];
    if (view === 'artists') {
      const map = new Map();
      const albumIdsByArtist = new Map();
      for (const t of this.tracks) {
        const artist = t.artist || 'Unknown Artist';
        if (q && !matchQuery({ title: artist, artist, album: t.album, genre: t.genre, year: t.year }, q)) continue;
        if (!map.has(artist)) {
          map.set(artist, { id: 'art-' + artist, type: 'artist', title: artist, artist, cover: t.cover, albums: 0, year: t.year, genre: t.genre });
          albumIdsByArtist.set(artist, new Set());
        }
        albumIdsByArtist.get(artist).add(t.albumId);
      }
      for (const a of this.albums) {
        const artist = a.artist || 'Unknown Artist';
        if (q && !matchQuery({ title: artist, artist, album: a.title, genre: a.genre, year: a.year }, q)) continue;
        if (!map.has(artist)) {
          map.set(artist, { id: 'art-' + artist, type: 'artist', title: artist, artist, cover: a.cover, albums: 0, year: a.year, genre: a.genre });
          albumIdsByArtist.set(artist, new Set());
        }
        albumIdsByArtist.get(artist).add(a.id);
      }
      for (const [artist, item] of map) item.albums = albumIdsByArtist.get(artist).size;
      items = [...map.values()];
    } else if (view === 'songs') {
      items = this.tracks.filter(t => matchQuery(t, q)).map(t => ({ ...t, type: 'track' }));
    } else if (view === 'genres') {
      const map = new Map();
      for (const a of this.albums) {
        const g = a.genre || 'Library';
        if (q && !g.toLowerCase().includes(q.toLowerCase()) && !matchQuery(a, q)) continue;
        if (!map.has(g)) map.set(g, { id: 'gen-' + g, type: 'genre', title: g, artist: g, cover: a.cover, albums: 0 });
        map.get(g).albums++;
      }
      items = [...map.values()];
    } else if (view === 'years') {
      const map = new Map();
      for (const a of this.albums) {
        const y = a.year || 0;
        const label = y ? String(y) : 'Unknown';
        if (q && !label.includes(q) && !matchQuery(a, q)) continue;
        if (!map.has(label)) map.set(label, { id: 'yr-' + label, type: 'year', title: label, artist: label, year: y, cover: a.cover, albums: 0 });
        map.get(label).albums++;
      }
      items = [...map.values()];
    } else {
      items = this.albums.filter(a => matchQuery({ title: a.title, artist: a.artist, album: a.title, genre: a.genre, year: a.year }, q)).map(a => ({ ...a, type: 'album' }));
    }
    if (group) {
      if (view === 'albums' || view === 'artists') items = items.filter(it => (it.artist || it.title) === group || it.title === group);
      if (view === 'genres') items = this.albums.filter(a => (a.genre || 'Library') === group).map(a => ({ ...a, type: 'album' }));
      if (view === 'years') items = this.albums.filter(a => String(a.year || 'Unknown') === group || String(a.year || 0) === group).map(a => ({ ...a, type: 'album' }));
      if (opts.artist) items = this.albums.filter(a => a.artist === opts.artist).map(a => ({ ...a, type: 'album' }));
    }
    if (opts.artist && view !== 'songs') items = this.albums.filter(a => a.artist === opts.artist).map(a => ({ ...a, type: 'album' }));
    if (letter && letter !== 'ALL') {
      items = items.filter(it => letterOf(view === 'artists' || view === 'albums' ? (it.artist || it.title) : it.title) === letter || (letter === '#' && letterOf(it.title) === '#'));
    }
    const key = sort === 'artist' ? 'artist' : sort === 'year' ? 'year' : sort === 'track' ? 'track' : 'title';
    items.sort((a, b) => {
      if (key === 'year' || key === 'track') return (Number(a[key]) || 0) - (Number(b[key]) || 0) || String(a.title).localeCompare(String(b.title));
      return String(a[key] || a.title).localeCompare(String(b[key] || b.title)) || String(a.title).localeCompare(String(b.title));
    });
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
        const result = await this.indexLibrary(p => { this.progress = p; });
        this.drive = result;
        this.scannedAt = Date.now();
        this.rebuild();
        return { ...this.status(), error: result.error || null };
      } finally {
        this.scanning = false;
        this.progress = null;
        this.scanPromise = null;
      }
    })();
    return this.scanPromise;
  }
}

module.exports = { Library, letterOf, matchQuery };
