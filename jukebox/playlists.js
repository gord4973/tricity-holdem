'use strict';
// Named jukebox playlists: file-backed JSON with memory fallback for Render restarts.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const FILE = process.env.JUKEBOX_PLAYLISTS_PATH || path.join(__dirname, '..', 'data', 'jukebox-playlists.json');
const MAX_PLAYLISTS = 80;
const MAX_TRACKS = 2000;
const MAX_NAME = 80;

function uid() {
  return crypto.randomBytes(8).toString('hex');
}

function cleanName(name, fallback) {
  const text = String(name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return text || fallback || 'Playlist';
}

function snapshotTrack(track) {
  if (!track || !track.id) return null;
  return {
    id: track.id,
    title: track.title || '',
    artist: track.artist || '',
    album: track.album || '',
    albumId: track.albumId || '',
    year: track.year || 0,
    genre: track.genre || '',
    duration: Number(track.duration) || 0,
    cover: track.cover || '',
    url: track.url || '',
  };
}

function memoryStore() {
  let mem = { playlists: [] };
  return {
    kind: 'memory',
    load() { return mem; },
    save(state) { mem = state; },
  };
}

function fileStore(file) {
  return {
    kind: 'file',
    load() {
      try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { playlists: [] }; }
    },
    save(state) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state));
      fs.renameSync(tmp, file);
    },
  };
}

function openStore(file) {
  const target = file || FILE;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.accessSync(path.dirname(target), fs.constants.W_OK);
    return fileStore(target);
  } catch (e) {
    return memoryStore();
  }
}

class PlaylistStore {
  constructor(opts) {
    this.file = (opts && opts.file) || FILE;
    this.store = (opts && opts.store) || openStore(this.file);
    this.playlists = [];
    this.load();
  }

  load() {
    const raw = this.store.load() || {};
    const list = Array.isArray(raw.playlists) ? raw.playlists : Array.isArray(raw) ? raw : [];
    this.playlists = list.map(p => this.normalize(p)).filter(Boolean).slice(0, MAX_PLAYLISTS);
    return this.playlists;
  }

  persist() {
    const state = { playlists: this.playlists, savedAt: Date.now(), store: this.store.kind };
    try { this.store.save(state); }
    catch (e) {
      this.store = memoryStore();
      this.store.save(state);
    }
    return state;
  }

  normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const trackIds = [];
    const snapshots = {};
    const source = Array.isArray(raw.trackIds) ? raw.trackIds : Array.isArray(raw.tracks) ? raw.tracks.map(t => t && t.id) : [];
    for (const id of source) {
      const tid = String(id || '').trim();
      if (!tid || trackIds.length >= MAX_TRACKS) continue;
      trackIds.push(tid);
    }
    const snapSrc = raw.snapshots && typeof raw.snapshots === 'object' ? raw.snapshots : {};
    for (const t of Array.isArray(raw.tracks) ? raw.tracks : []) {
      const snap = snapshotTrack(t);
      if (snap) snapshots[snap.id] = snap;
    }
    for (const [id, snap] of Object.entries(snapSrc)) {
      const clean = snapshotTrack({ ...snap, id: snap.id || id });
      if (clean) snapshots[clean.id] = clean;
    }
    return {
      id: String(raw.id || uid()),
      name: cleanName(raw.name, 'Playlist'),
      trackIds,
      snapshots,
      createdAt: Number(raw.createdAt) || Date.now(),
      updatedAt: Number(raw.updatedAt) || Date.now(),
    };
  }

  list() {
    return this.playlists.map(p => this.summary(p));
  }

  summary(p) {
    return {
      id: p.id,
      name: p.name,
      trackCount: p.trackIds.length,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  get(id) {
    return this.playlists.find(p => p.id === id) || null;
  }

  hydrate(playlist, lib) {
    if (!playlist) return null;
    const tracks = playlist.trackIds.map(id => {
      const live = lib && typeof lib.track === 'function' ? lib.track(id) : null;
      return snapshotTrack(live) || snapshotTrack(playlist.snapshots[id]) || { id, title: 'Missing track', artist: '', duration: 0, cover: '' };
    });
    return { ...this.summary(playlist), trackIds: playlist.trackIds.slice(), tracks, snapshots: playlist.snapshots };
  }

  remember(playlist, tracks) {
    for (const t of tracks || []) {
      const snap = snapshotTrack(t);
      if (snap) playlist.snapshots[snap.id] = snap;
    }
  }

  create({ name, trackIds, tracks, lib }) {
    if (this.playlists.length >= MAX_PLAYLISTS) {
      const err = new Error('Playlist limit reached');
      err.status = 400;
      throw err;
    }
    const playlist = this.normalize({
      id: uid(),
      name: cleanName(name, 'Playlist ' + (this.playlists.length + 1)),
      trackIds: trackIds || (tracks || []).map(t => t.id),
      tracks: tracks || [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    if (lib) this.remember(playlist, playlist.trackIds.map(id => lib.track(id)).filter(Boolean));
    this.remember(playlist, tracks);
    this.playlists.unshift(playlist);
    this.persist();
    return playlist;
  }

  update(id, patch, lib) {
    const playlist = this.get(id);
    if (!playlist) return null;
    if (patch && patch.name != null) playlist.name = cleanName(patch.name, playlist.name);
    if (patch && Array.isArray(patch.trackIds)) {
      playlist.trackIds = [];
      for (const tid of patch.trackIds) {
        const idStr = String(tid || '').trim();
        if (idStr && playlist.trackIds.length < MAX_TRACKS) playlist.trackIds.push(idStr);
      }
    }
    if (patch && Array.isArray(patch.tracks)) this.remember(playlist, patch.tracks);
    if (lib) this.remember(playlist, playlist.trackIds.map(tid => lib.track(tid)).filter(Boolean));
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  addTracks(id, tracks) {
    const playlist = this.get(id);
    if (!playlist) return null;
    for (const track of tracks || []) {
      const snap = snapshotTrack(track);
      if (!snap) continue;
      if (playlist.trackIds.length >= MAX_TRACKS) break;
      playlist.trackIds.push(snap.id);
      playlist.snapshots[snap.id] = snap;
    }
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  removeAt(id, index) {
    const playlist = this.get(id);
    if (!playlist) return null;
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= playlist.trackIds.length) return playlist;
    playlist.trackIds.splice(i, 1);
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  move(id, from, to) {
    const playlist = this.get(id);
    if (!playlist) return null;
    const a = Number(from), b = Number(to);
    if (!Number.isInteger(a) || !Number.isInteger(b)) return playlist;
    if (a < 0 || b < 0 || a >= playlist.trackIds.length || b >= playlist.trackIds.length || a === b) return playlist;
    const [item] = playlist.trackIds.splice(a, 1);
    playlist.trackIds.splice(b, 0, item);
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  shuffle(id) {
    const playlist = this.get(id);
    if (!playlist) return null;
    for (let i = playlist.trackIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [playlist.trackIds[i], playlist.trackIds[j]] = [playlist.trackIds[j], playlist.trackIds[i]];
    }
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  clear(id) {
    const playlist = this.get(id);
    if (!playlist) return null;
    playlist.trackIds = [];
    playlist.updatedAt = Date.now();
    this.persist();
    return playlist;
  }

  remove(id) {
    const before = this.playlists.length;
    this.playlists = this.playlists.filter(p => p.id !== id);
    if (this.playlists.length === before) return false;
    this.persist();
    return true;
  }

  replaceAll(list, lib) {
    if (this.playlists.length) return this.list();
    const incoming = Array.isArray(list) ? list : [];
    this.playlists = incoming.map(p => this.normalize(p)).filter(Boolean).slice(0, MAX_PLAYLISTS);
    if (lib) {
      for (const p of this.playlists) this.remember(p, p.trackIds.map(id => lib.track(id)).filter(Boolean));
    }
    this.persist();
    return this.list();
  }
}

module.exports = { PlaylistStore, FILE, cleanName, snapshotTrack, MAX_PLAYLISTS, MAX_TRACKS };
