'use strict';
// TriCity Jukebox: library APIs, Range streaming proxy, live queue, party-mode PIN lock.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Readable } = require('stream');
const Demo = require('./demo');
const Drive = require('./drive');
const { Library } = require('./library');
const { pipeNodeStream } = require('./pipe');
const { PlaylistStore } = require('./playlists');
const { remainingNow } = require('./wait');

const STATE_PATH = process.env.JUKEBOX_STATE_PATH || path.join(__dirname, '..', 'data', 'jukebox-state.json');
const PLAYLISTS_PATH = process.env.JUKEBOX_PLAYLISTS_PATH || path.join(__dirname, '..', 'data', 'jukebox-playlists.json');
const REFRESH_MS = Math.max(60000, Number(process.env.JUKEBOX_REFRESH_MS) || 10 * 60 * 1000);
const AUTO_SCAN_COOLDOWN_MS = Math.max(0, Number(process.env.JUKEBOX_SCAN_COOLDOWN_MS) || 60000);

module.exports = function attach({ app, io, pwOk }) {
  const nsp = io.of('/jukebox');
  const LIBRARY_PATH = process.env.JUKEBOX_LIBRARY_PATH || path.join(__dirname, '..', 'data', 'jukebox-library.json');
  const lib = new Library({ deferInit: true, libraryPath: LIBRARY_PATH });
  const playlists = new PlaylistStore({ file: PLAYLISTS_PATH });
  const tok = () => crypto.randomBytes(12).toString('hex');
  let saveTimer = null;
  const state = {
    queue: [],
    now: null,
    playing: false,
    playhead: 0,
    playheadAt: 0,
    volume: 0.85,
    muted: false,
    shuffle: false,
    repeat: 'off',
    autoRandom: true,
    crossfade: 4,
    partyMode: true,
    volumeCap: 0.9,
    playerSid: null,
    history: [],
    stats: {},
    settingsOpen: false,
  };

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistState().catch(() => {});
    }, 250);
  }

  async function persistState() {
    try {
      await fs.promises.mkdir(path.dirname(STATE_PATH), { recursive: true });
      const tmp = STATE_PATH + '.tmp';
      await fs.promises.writeFile(tmp, JSON.stringify({
        queue: state.queue, now: state.now, volume: state.volume, muted: state.muted,
        shuffle: state.shuffle, repeat: state.repeat, autoRandom: state.autoRandom,
        crossfade: state.crossfade, partyMode: state.partyMode, volumeCap: state.volumeCap,
        history: state.history.slice(-80), stats: state.stats,
      }));
      await fs.promises.rename(tmp, STATE_PATH);
    } catch (e) {}
  }

  function restore() {
    try {
      const s = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
      if (Array.isArray(s.queue)) state.queue = s.queue;
      state.now = s.now || null;
      if (typeof s.volume === 'number') state.volume = s.volume;
      state.muted = !!s.muted;
      state.shuffle = !!s.shuffle;
      state.repeat = s.repeat || 'off';
      state.autoRandom = s.autoRandom !== false;
      if (typeof s.crossfade === 'number') state.crossfade = s.crossfade;
      state.partyMode = s.partyMode !== false;
      if (typeof s.volumeCap === 'number') state.volumeCap = s.volumeCap;
      state.history = Array.isArray(s.history) ? s.history : [];
      state.stats = s.stats && typeof s.stats === 'object' ? s.stats : {};
    } catch (e) {}
  }
  restore();

  function hostOk(pw) { return pwOk(String(pw || '')); }
  function locked(pw) { return state.partyMode && !hostOk(pw); }

  function publicTrack(t) {
    if (!t) return null;
    return {
      id: t.id, title: t.title, artist: t.artist, album: t.album, albumId: t.albumId,
      track: t.track, year: t.year, genre: t.genre, duration: t.duration, source: t.source,
      url: t.url, cover: t.cover,
    };
  }

  function remaining(item) {
    if (!item) return 0;
    if (state.now && item.qid === state.now.qid) return remainingNow(state);
    const dur = Number(item.duration) || 0;
    return Math.max(0, dur);
  }

  function snapshot() {
    const now = state.now ? { ...publicTrack(state.now), qid: state.now.qid, queuedBy: state.now.queuedBy || '' } : null;
    const queue = state.queue.map(q => ({ ...publicTrack(q), qid: q.qid, queuedBy: q.queuedBy || '' }));
    let eta = remaining(state.now);
    const upNext = queue.map(q => {
      const row = { ...q, eta };
      eta += Number(q.duration) || 0;
      return row;
    });
    return {
      now,
      queue: upNext,
      playing: state.playing,
      playhead: state.playhead,
      playheadAt: state.playheadAt,
      volume: state.volume,
      muted: state.muted,
      shuffle: state.shuffle,
      repeat: state.repeat,
      autoRandom: state.autoRandom,
      crossfade: state.crossfade,
      partyMode: state.partyMode,
      volumeCap: state.volumeCap,
      serverNow: Date.now(),
      library: lib.status(),
      history: state.history.slice(-12),
    };
  }

  function emitState() { nsp.emit('state', snapshot()); persist(); }
  function emitPlaylists() { nsp.emit('playlists', { ok: 1, playlists: playlists.list() }); }

  function resolveTrackIds(ids) {
    const tracks = [];
    for (const id of ids || []) {
      const live = lib.track(id);
      if (live) tracks.push(live);
    }
    return tracks;
  }

  function tracksFromQueue() {
    const rows = [];
    if (state.now) rows.push(state.now);
    rows.push(...state.queue);
    return rows;
  }

  function playlistError(res, err, fallback) {
    const status = err && err.status || 400;
    return res.status(status).json({ ok: 0, error: (err && err.message) || fallback || 'Playlist error' });
  }

  function catalogFingerprint() {
    return lib.tracks.map(t => [t.id, t.title, t.artist, t.album, t.cover, t.url].join('\t')).join('\n')
      + '\n#\n'
      + lib.albums.map(a => [a.id, a.title, a.artist, a.cover, a.trackCount].join('\t')).join('\n');
  }

  async function catalogFingerprintAsync() {
    const trackParts = [];
    for (let i = 0; i < lib.tracks.length; i++) {
      const t = lib.tracks[i];
      trackParts.push([t.id, t.title, t.artist, t.album, t.cover, t.url].join('\t'));
      if (i && i % 400 === 0) await new Promise(resolve => setImmediate(resolve));
    }
    const albumParts = [];
    for (let i = 0; i < lib.albums.length; i++) {
      const a = lib.albums[i];
      albumParts.push([a.id, a.title, a.artist, a.cover, a.trackCount].join('\t'));
      if (i && i % 200 === 0) await new Promise(resolve => setImmediate(resolve));
    }
    return trackParts.join('\n') + '\n#\n' + albumParts.join('\n');
  }

  let scanJob = null;

  function publicScan(extra) {
    const { promise, ...rest } = extra || {};
    return { ok: 1, cooldownMs: AUTO_SCAN_COOLDOWN_MS, ...lib.status(), ...rest };
  }

  function emitScanProgress(reason, force) {
    if (!lib.scanning) return;
    nsp.emit('scan', publicScan({ scanning: 1, reason, force: force ? 1 : 0, note: 'Checking Drive for new music…' }));
  }

  async function runScan({ force, reason }) {
    const beforeFp = await catalogFingerprintAsync();
    const beforeMode = lib.mode;
    const beforeTracks = new Set(lib.tracks.map(t => t.id));
    const beforeAlbums = new Set(lib.albums.map(a => a.id));
    nsp.emit('scan', publicScan({ scanning: 1, reason, force: force ? 1 : 0, note: 'Checking Drive for new music…' }));
    const progressTimer = setInterval(() => emitScanProgress(reason, force), 1000);
    if (progressTimer.unref) progressTimer.unref();
    try {
      const status = await lib.scan();
      await new Promise(resolve => setImmediate(resolve));
      const addedTracks = lib.tracks.filter(t => !beforeTracks.has(t.id)).length;
      const removedTracks = [...beforeTracks].filter(id => !lib.tracksById.has(id)).length;
      const addedAlbums = lib.albums.filter(a => !beforeAlbums.has(a.id)).length;
      const removedAlbums = [...beforeAlbums].filter(id => !lib.albumsById.has(id)).length;
      const changed = beforeFp !== await catalogFingerprintAsync() || beforeMode !== lib.mode;
      const note = addedTracks
        ? ('+' + addedTracks + ' new track' + (addedTracks === 1 ? '' : 's') + ' added')
        : (changed ? 'Library updated' : (status.note || 'Library is up to date'));
      const result = publicScan({
        scanning: 0,
        reason,
        force: force ? 1 : 0,
        addedTracks,
        removedTracks,
        addedAlbums,
        removedAlbums,
        changed: changed ? 1 : 0,
        note,
        error: status.error || null,
      });
      nsp.emit('scan', result);
      await new Promise(resolve => setImmediate(resolve));
      nsp.emit('library', lib.status());
      emitState();
      return result;
    } catch (e) {
      const result = publicScan({ scanning: 0, reason, force: force ? 1 : 0, ok: 0, error: e.message });
      nsp.emit('scan', result);
      emitState();
      return result;
    } finally {
      clearInterval(progressTimer);
    }
  }

  function requestScan({ force = false, reason = 'auto' } = {}) {
    if (!booted) {
      return publicScan({ started: 0, coalesced: 0, skipped: 1, scanning: lib.scanning ? 1 : 0, reason, force: force ? 1 : 0 });
    }
    if (scanJob || lib.scanning) {
      return publicScan({ started: 0, coalesced: 1, skipped: 0, scanning: 1, reason, force: force ? 1 : 0, promise: scanJob || lib.scanPromise });
    }
    if (!force && lib.scannedAt && (Date.now() - lib.scannedAt) < AUTO_SCAN_COOLDOWN_MS) {
      return publicScan({ started: 0, coalesced: 0, skipped: 1, scanning: 0, reason, force: 0 });
    }
    scanJob = runScan({ force, reason }).finally(() => { scanJob = null; });
    return publicScan({ started: 1, coalesced: 0, skipped: 0, scanning: 1, reason, force: force ? 1 : 0, promise: scanJob });
  }

  function enqueue(track, { next, now, by } = {}) {
    const item = { ...publicTrack(track), qid: tok(), queuedBy: by || '' };
    if (now) {
      if (state.now) state.queue.unshift(state.now);
      state.now = item;
      state.playing = true;
      state.playhead = 0;
      state.playheadAt = Date.now();
      bumpStat(track);
    } else if (next) state.queue.unshift(item);
    else state.queue.push(item);
    if (!state.now) startNext();
    emitState();
    return item;
  }

  function bumpStat(track) {
    if (!track) return;
    const key = track.id;
    state.stats[key] = (state.stats[key] || 0) + 1;
    state.history.push({ id: track.id, title: track.title, artist: track.artist, at: Date.now() });
    if (state.history.length > 200) state.history.shift();
  }

  function findQueueIndex({ qid, index } = {}) {
    if (qid) return state.queue.findIndex(q => q.qid === qid);
    const i = Number(index);
    return Number.isInteger(i) ? i : -1;
  }

  function playQueueItem(sel) {
    const i = findQueueIndex(sel);
    if (i < 0 || i >= state.queue.length) return null;
    const [item] = state.queue.splice(i, 1);
    if (state.now) state.queue.unshift(state.now);
    state.now = item;
    state.playing = true;
    state.playhead = 0;
    state.playheadAt = Date.now();
    bumpStat(item);
    emitState();
    return item;
  }

  function playQueueNext(sel) {
    const i = findQueueIndex(sel);
    if (i < 0 || i >= state.queue.length) return null;
    const [item] = state.queue.splice(i, 1);
    state.queue.unshift(item);
    emitState();
    return item;
  }

  function removeQueueItem(sel) {
    const i = findQueueIndex(sel);
    if (i < 0 || i >= state.queue.length) return null;
    const [item] = state.queue.splice(i, 1);
    emitState();
    return item;
  }

  function startNext() {
    if (state.repeat === 'one' && state.now) {
      state.playing = true;
      state.playhead = 0;
      state.playheadAt = Date.now();
      return;
    }
    let next = null;
    if (state.shuffle && state.queue.length) {
      const i = Math.floor(Math.random() * state.queue.length);
      next = state.queue.splice(i, 1)[0];
    } else next = state.queue.shift() || null;
    if (!next && state.repeat === 'all' && state.history.length) {
      const last = lib.track(state.history[state.history.length - 1].id);
      if (last) next = { ...publicTrack(last), qid: tok() };
    }
    if (!next && state.autoRandom) {
      const rnd = lib.randomTrack(state.now && state.now.id);
      if (rnd) next = { ...publicTrack(rnd), qid: tok(), queuedBy: 'Auto' };
    }
    state.now = next;
    state.playing = !!next;
    state.playhead = 0;
    state.playheadAt = Date.now();
    if (next) bumpStat(next);
  }

  function skipQueued() {
    if (!state.queue.length) return false;
    const next = state.queue.shift();
    state.now = next;
    state.playing = true;
    state.playhead = 0;
    state.playheadAt = Date.now();
    bumpStat(next);
    return true;
  }

  function failCurrent({ stop } = {}) {
    if (stop) {
      if (state.playing) {
        state.playhead += Math.max(0, (Date.now() - (state.playheadAt || Date.now())) / 1000);
      }
      state.playing = false;
      state.playheadAt = Date.now();
      return { advanced: 0, stopped: 1 };
    }
    if (skipQueued()) return { advanced: 1, stopped: 0 };
    state.now = null;
    state.playing = false;
    state.playhead = 0;
    state.playheadAt = Date.now();
    return { advanced: 0, stopped: 1 };
  }

  function rejectDriveStream(res, status, error) {
    res.set('Cache-Control', 'no-store');
    res.set('Access-Control-Allow-Origin', '*');
    return res.status(status).json({ ok: 0, error });
  }

  async function pipeDrive(req, res, fileId) {
    const id = Drive.safeFileId(fileId);
    if (!id) return rejectDriveStream(res, 400, 'Invalid Drive file id');
    try {
      const upstream = await Drive.driveFetch(id, req.headers.range);
      const html = !!(upstream && Drive.isHtmlMediaResponse && Drive.isHtmlMediaResponse(upstream));
      const playable = !!(upstream && Drive.isPlayableDriveResponse && Drive.isPlayableDriveResponse(upstream));
      if (!upstream || html || !playable) {
        if (html || (upstream && upstream.status === 503)) {
          console.warn('jukebox drive stream rejected non-audio response', { fileId: id, status: upstream && upstream.status, range: req.headers.range || '' });
        }
        if (upstream && upstream.body && typeof upstream.body.cancel === 'function') {
          try { await upstream.body.cancel(); } catch (e) {}
        }
        const status = html || (upstream && upstream.status === 503) ? 503 : ((upstream && upstream.status) || 502);
        const error = html || status === 503
          ? 'Google Drive did not return audio for this file.'
          : 'Drive file is unavailable. Share Jukebox Music as Anyone with the link can view.';
        return rejectDriveStream(res, status >= 400 ? status : 502, error);
      }
      res.status(upstream.status);
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Accept-Ranges', 'bytes');
      res.set('Cache-Control', 'public, max-age=3600');
      for (const h of ['content-type', 'content-length', 'content-range', 'etag', 'last-modified']) {
        const v = upstream.headers.get(h);
        if (v) res.set(h, v);
      }
      if (!upstream.body) return res.end();
      const nodeStream = Readable.fromWeb(upstream.body);
      pipeNodeStream(req, res, nodeStream);
    } catch (e) {
      if (!res.headersSent) return rejectDriveStream(res, 502, e.message);
    }
  }

  app.get('/api/jukebox/status', async (q, r) => { await ready; r.set('Cache-Control', 'no-store'); r.json({ ok: 1, ...lib.status(), state: snapshot() }); });
  app.get('/api/jukebox/library', async (q, r) => {
    await ready;
    r.set('Cache-Control', 'no-store');
    r.type('json').send(await lib.catalogJson());
  });
  app.get('/api/jukebox/search', async (q, r) => { await ready; r.set('Cache-Control', 'no-store'); r.json({ ok: 1, q: q.query.q || '', hits: lib.search(q.query.q, q.query.limit) }); });
  app.get('/api/jukebox/browse', async (q, r) => {
    await ready;
    r.set('Cache-Control', 'no-store');
    r.json({ ok: 1, items: lib.browse(q.query || {}) });
  });
  app.get('/api/jukebox/years', async (q, r) => {
    await ready;
    r.set('Cache-Control', 'no-store');
    const group = String((q.query && q.query.group) || '');
    if (group) {
      const { tracksForYearGroup } = require('./library');
      const tracks = tracksForYearGroup(lib.tracks, lib.albums, group).map(publicTrack);
      return r.json({ ok: 1, group, tracks, albums: lib.browse({ view: 'years', group }) });
    }
    r.json({ ok: 1, items: lib.browse({ view: 'years' }) });
  });

  app.get('/api/jukebox/playlists', (q, r) => {
    r.set('Cache-Control', 'no-store');
    r.json({ ok: 1, playlists: playlists.list(), store: playlists.store.kind });
  });
  app.get('/api/jukebox/playlists/:id', async (q, r) => {
    await ready;
    const playlist = playlists.get(q.params.id);
    if (!playlist) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    r.set('Cache-Control', 'no-store');
    r.json({ ok: 1, playlist: playlists.hydrate(playlist, lib) });
  });
  app.post('/api/jukebox/playlists', async (q, r) => {
    await ready;
    try {
      const body = q.body || {};
      let tracks = [];
      if (body.fromQueue) tracks = tracksFromQueue();
      else if (Array.isArray(body.trackIds)) tracks = resolveTrackIds(body.trackIds);
      else if (Array.isArray(body.tracks)) tracks = resolveTrackIds(body.tracks.map(t => t && t.id).filter(Boolean));
      const created = playlists.create({ name: body.name, trackIds: tracks.map(t => t.id), tracks, lib });
      emitPlaylists();
      r.json({ ok: 1, playlist: playlists.hydrate(created, lib), playlists: playlists.list() });
    } catch (e) { playlistError(r, e, 'Could not create playlist'); }
  });
  app.put('/api/jukebox/playlists/:id', async (q, r) => {
    await ready;
    const body = q.body || {};
    const patch = {};
    if (body.name != null) patch.name = body.name;
    if (body.fromQueue) patch.trackIds = tracksFromQueue().map(t => t.id);
    else if (Array.isArray(body.trackIds)) patch.trackIds = body.trackIds;
    const updated = playlists.update(q.params.id, patch, lib);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib), playlists: playlists.list() });
  });
  app.post('/api/jukebox/playlists/:id/tracks', async (q, r) => {
    await ready;
    const body = q.body || {};
    const ids = Array.isArray(body.trackIds) ? body.trackIds : body.id ? [body.id] : [];
    const tracks = resolveTrackIds(ids);
    if (!tracks.length) return r.status(404).json({ ok: 0, error: 'Track not found' });
    const updated = playlists.addTracks(q.params.id, tracks);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib) });
  });
  app.post('/api/jukebox/playlists/:id/remove', async (q, r) => {
    await ready;
    const updated = playlists.removeAt(q.params.id, q.body && q.body.index);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib) });
  });
  app.post('/api/jukebox/playlists/:id/move', async (q, r) => {
    await ready;
    const updated = playlists.move(q.params.id, q.body && q.body.from, q.body && q.body.to);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib) });
  });
  app.post('/api/jukebox/playlists/:id/shuffle', async (q, r) => {
    await ready;
    const updated = playlists.shuffle(q.params.id);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib) });
  });
  app.post('/api/jukebox/playlists/:id/clear', async (q, r) => {
    await ready;
    const updated = playlists.clear(q.params.id);
    if (!updated) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlist: playlists.hydrate(updated, lib) });
  });
  app.post('/api/jukebox/playlists/:id/load', async (q, r) => {
    await ready;
    const playlist = playlists.get(q.params.id);
    if (!playlist) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    const mode = String((q.body && q.body.mode) || 'queue');
    const pw = (q.body && q.body.pw) || q.headers['x-host-pin'];
    if (mode === 'play' && locked(pw)) return r.status(401).json({ ok: 0, error: 'Host PIN required', locked: 1 });
    const hydrated = playlists.hydrate(playlist, lib);
    const live = hydrated.tracks.map(t => lib.track(t.id)).filter(Boolean);
    if (!live.length) return r.status(400).json({ ok: 0, error: 'Playlist has no playable songs' });
    if (mode === 'play') {
      state.queue = [];
      state.now = null;
      live.forEach((track, i) => enqueue(track, { now: i === 0, by: 'Playlist' }));
    } else {
      for (const track of live) enqueue(track, { by: 'Playlist' });
    }
    r.json({ ok: 1, mode, state: snapshot(), playlist: hydrated });
  });
  app.post('/api/jukebox/playlists/sync', async (q, r) => {
    await ready;
    const restored = playlists.replaceAll(q.body && q.body.playlists, lib);
    emitPlaylists();
    r.json({ ok: 1, playlists: restored, restored: restored.length });
  });
  app.delete('/api/jukebox/playlists/:id', (q, r) => {
    if (!playlists.remove(q.params.id)) return r.status(404).json({ ok: 0, error: 'Playlist not found' });
    emitPlaylists();
    r.json({ ok: 1, playlists: playlists.list() });
  });
  app.get('/api/jukebox/album/:id', async (q, r) => {
    await ready;
    const album = lib.album(q.params.id);
    if (!album) return r.status(404).json({ ok: 0, error: 'Album not found' });
    r.json({ ok: 1, album });
  });
  app.get('/api/jukebox/cover/:id.svg', (q, r) => {
    const album = lib.albums.find(a => a.id === q.params.id) || { id: q.params.id, title: 'Album', artist: '', hue: 28 };
    r.set('Cache-Control', 'public, max-age=86400');
    r.type('image/svg+xml').send(Drive.coverSvg(album));
  });
  app.get('/api/jukebox/demo/:file', async (q, r) => {
    const p = await Demo.ensureDemoFile(q.params.file);
    if (!p) return r.status(404).end();
    r.set('Cache-Control', 'no-cache');
    r.set('Accept-Ranges', 'bytes');
    r.sendFile(p);
  });
  app.get('/api/jukebox/demo-cover/:file', async (q, r) => {
    const p = await Demo.ensureDemoFile(q.params.file);
    if (!p) return r.status(404).end();
    r.set('Cache-Control', 'public, max-age=86400');
    r.type('image/svg+xml');
    r.sendFile(p);
  });
  app.get('/api/jukebox/stream/:fileId', (q, r) => pipeDrive(q, r, q.params.fileId));

  app.post('/api/jukebox/refresh', async (q, r) => {
    await ready;
    const job = requestScan({ force: false, reason: 'open' });
    r.set('Cache-Control', 'no-store');
    r.json(publicScan(job));
  });
  app.post('/api/jukebox/rescan', async (q, r) => {
    if (!hostOk(q.headers['x-host-pin'] || (q.body && q.body.pw))) return r.status(401).json({ ok: 0, error: 'Host PIN required' });
    await ready;
    const job = requestScan({ force: true, reason: 'manual' });
    const status = await (job.promise || Promise.resolve(job));
    r.json({ ok: 1, ...status });
  });
  app.post('/api/jukebox/login', (q, r) => r.json({ ok: hostOk(q.body && q.body.pw) ? 1 : 0 }));
  app.post('/api/jukebox/queue', (q, r) => {
    const track = lib.track(q.body && q.body.id);
    if (!track) return r.status(404).json({ ok: 0, error: 'Track not found' });
    const item = enqueue(track, { next: !!(q.body && q.body.next), now: !!(q.body && q.body.now), by: (q.body && q.body.by) || '' });
    r.json({ ok: 1, item, state: snapshot() });
  });
  app.post('/api/jukebox/queue/play-now', (q, r) => {
    const item = playQueueItem({ qid: q.body && q.body.qid, index: q.body && q.body.index });
    if (!item) return r.status(404).json({ ok: 0, error: 'Queue item not found' });
    r.json({ ok: 1, item, state: snapshot() });
  });
  app.post('/api/jukebox/queue/play-next', (q, r) => {
    const item = playQueueNext({ qid: q.body && q.body.qid, index: q.body && q.body.index });
    if (!item) return r.status(404).json({ ok: 0, error: 'Queue item not found' });
    r.json({ ok: 1, item, state: snapshot() });
  });
  app.post('/api/jukebox/queue/remove', (q, r) => {
    const item = removeQueueItem({ qid: q.body && q.body.qid, index: q.body && q.body.index });
    if (!item) return r.status(404).json({ ok: 0, error: 'Queue item not found' });
    r.json({ ok: 1, item, state: snapshot() });
  });
  app.post('/api/jukebox/control', (q, r) => {
    const action = String((q.body && q.body.action) || '');
    const pw = (q.body && q.body.pw) || q.headers['x-host-pin'];
    const admin = ['skip', 'remove', 'clear', 'volume', 'mute', 'party', 'pause', 'seek', 'shuffle', 'repeat', 'crossfade', 'autoRandom', 'cap'];
    if (admin.includes(action) && locked(pw)) return r.status(401).json({ ok: 0, error: 'Host PIN required', locked: 1 });
    if (action === 'play') { if (!state.now) startNext(); state.playing = !!state.now; state.playheadAt = Date.now(); }
    else if (action === 'pause') { if (state.playing) { state.playhead += (Date.now() - state.playheadAt) / 1000; state.playing = false; } }
    else if (action === 'skip') {
      if (!skipQueued()) return r.json({ ok: 1, skipped: 0, state: snapshot() });
    }
    else if (action === 'clear') state.queue = [];
    else return r.status(400).json({ ok: 0, error: 'Unknown action' });
    emitState();
    r.json({ ok: 1, state: snapshot() });
  });

  let readyResolve;
  let booted = false;
  const ready = new Promise(resolve => { readyResolve = resolve; });
  async function boot() {
    if (boot.started) return ready;
    boot.started = true;
    try {
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
      await lib.initAsync();
      booted = true;
      requestScan({ force: true, reason: 'boot' });
      setInterval(() => { requestScan({ force: true, reason: 'interval' }); }, REFRESH_MS).unref();
      console.log('jukebox library', lib.status().mode, lib.tracks.length, 'tracks');
    } catch (e) {
      console.error('jukebox boot failed', e);
    }
    readyResolve();
    return ready;
  }
  boot.started = false;

  nsp.on('connection', s => {
    const emitJoin = () => {
      if (!s.connected) return;
      s.emit('state', snapshot());
      s.emit('library', lib.status());
      s.emit('playlists', { ok: 1, playlists: playlists.list() });
      if (lib.scanning) s.emit('scan', publicScan({ scanning: 1, reason: 'join', force: 0, note: 'Checking Drive for new music…' }));
    };
    if (booted) emitJoin();
    else ready.then(emitJoin);
    s.on('hello', (o = {}, cb) => {
      const run = () => {
        s.data.role = o.role === 'player' ? 'player' : 'remote';
        s.data.name = String(o.name || '').slice(0, 24);
        if (s.data.role === 'player' && (!state.playerSid || !nsp.sockets.get(state.playerSid))) state.playerSid = s.id;
        if (s.data.role === 'player') requestScan({ force: false, reason: 'open' });
        if (typeof cb === 'function') cb({ ok: 1, player: state.playerSid === s.id, state: snapshot() });
      };
      if (booted) run();
      else ready.then(run);
    });
    s.on('refresh', (o = {}, cb) => {
      const run = () => {
        const job = requestScan({ force: false, reason: String(o.reason || 'open').slice(0, 24) });
        if (typeof cb === 'function') cb(publicScan(job));
      };
      if (booted) run();
      else ready.then(run);
    });
    s.on('progress', (o = {}) => {
      if (s.id !== state.playerSid) return;
      state.playhead = Math.max(0, Number(o.playhead) || 0);
      state.playheadAt = Date.now();
      if (o.duration && state.now && !state.now.duration) state.now.duration = Number(o.duration) || 0;
      nsp.emit('tick', { playhead: state.playhead, playheadAt: state.playheadAt, playing: state.playing, duration: state.now && state.now.duration });
    });
    s.on('ended', () => {
      if (s.id !== state.playerSid) return;
      startNext();
      emitState();
    });
    s.on('failed', (o = {}, cb) => {
      if (s.id !== state.playerSid) {
        if (typeof cb === 'function') cb({ ok: 0, error: 'Player only' });
        return;
      }
      const result = failCurrent({ stop: !!(o && o.stop) });
      emitState();
      if (typeof cb === 'function') cb({ ok: 1, ...result, state: snapshot() });
    });
    s.on('queue', (o = {}, cb) => {
      const track = lib.track(o.id);
      if (!track) return typeof cb === 'function' && cb({ ok: 0, error: 'Track not found' });
      const item = enqueue(track, { next: !!o.next, now: !!o.now, by: s.data.name || o.by || '' });
      if (typeof cb === 'function') cb({ ok: 1, item });
    });
    s.on('queueAlbum', (o = {}, cb) => {
      const album = lib.album(o.id);
      if (!album) return typeof cb === 'function' && cb({ ok: 0, error: 'Album not found' });
      for (const t of album.trackList) enqueue(t, { by: s.data.name || '' });
      if (typeof cb === 'function') cb({ ok: 1 });
    });
    s.on('playQueue', (o = {}, cb) => {
      const item = playQueueItem({ qid: o.qid, index: o.index });
      if (!item) return typeof cb === 'function' && cb({ ok: 0, error: 'Queue item not found' });
      if (typeof cb === 'function') cb({ ok: 1, item, state: snapshot() });
    });
    s.on('playNext', (o = {}, cb) => {
      const item = playQueueNext({ qid: o.qid, index: o.index });
      if (!item) return typeof cb === 'function' && cb({ ok: 0, error: 'Queue item not found' });
      if (typeof cb === 'function') cb({ ok: 1, item, state: snapshot() });
    });
    s.on('removeQueue', (o = {}, cb) => {
      const item = removeQueueItem({ qid: o.qid, index: o.index });
      if (!item) return typeof cb === 'function' && cb({ ok: 0, error: 'Queue item not found' });
      if (typeof cb === 'function') cb({ ok: 1, item, state: snapshot() });
    });
    s.on('control', (o = {}, cb) => {
      const action = String(o.action || '');
      const pw = o.pw || s.data.pw;
      const admin = ['skip', 'remove', 'clear', 'volume', 'mute', 'party', 'settings', 'pause', 'seek', 'shuffle', 'repeat', 'crossfade', 'autoRandom', 'cap'];
      if (admin.includes(action) && locked(pw)) {
        return typeof cb === 'function' && cb({ ok: 0, error: 'Host PIN required', locked: 1 });
      }
      if (action === 'play') { if (!state.now) startNext(); state.playing = !!state.now; state.playheadAt = Date.now(); }
      else if (action === 'pause') {
        if (state.playing) { state.playhead += (Date.now() - state.playheadAt) / 1000; state.playing = false; }
      } else if (action === 'skip') {
        if (!skipQueued()) return typeof cb === 'function' && cb({ ok: 1, skipped: 0, state: snapshot() });
      }
      else if (action === 'remove') { state.queue = state.queue.filter(q => q.qid !== o.qid); }
      else if (action === 'clear') { state.queue = []; }
      else if (action === 'volume') {
        const cap = state.partyMode ? state.volumeCap : 1;
        state.volume = Math.max(0, Math.min(cap, Number(o.volume)));
      } else if (action === 'mute') state.muted = !!o.muted;
      else if (action === 'seek') { state.playhead = Math.max(0, Number(o.playhead) || 0); state.playheadAt = Date.now(); }
      else if (action === 'shuffle') state.shuffle = !!o.shuffle;
      else if (action === 'repeat') state.repeat = ['off', 'one', 'all'].includes(o.repeat) ? o.repeat : 'off';
      else if (action === 'crossfade') state.crossfade = Math.max(0, Math.min(12, Number(o.crossfade) || 0));
      else if (action === 'autoRandom') state.autoRandom = !!o.autoRandom;
      else if (action === 'cap') state.volumeCap = Math.max(0.1, Math.min(1, Number(o.volumeCap) || 0.9));
      else if (action === 'party') {
        if (!hostOk(pw)) return typeof cb === 'function' && cb({ ok: 0, error: 'Host PIN required', locked: 1 });
        state.partyMode = !!o.partyMode;
      } else if (action === 'unlock') {
        if (!hostOk(pw)) return typeof cb === 'function' && cb({ ok: 0, error: 'Wrong host PIN' });
        s.data.pw = pw;
        return typeof cb === 'function' && cb({ ok: 1, host: 1, state: snapshot() });
      }
      emitState();
      if (typeof cb === 'function') cb({ ok: 1, state: snapshot() });
    });
    s.on('disconnect', () => { if (state.playerSid === s.id) state.playerSid = null; });
  });

  return {
    ready,
    boot,
    health: () => ({ mode: lib.mode, tracks: lib.tracks.length, queue: state.queue.length, playing: state.playing, partyMode: state.partyMode, scanning: lib.scanning, scanCount: lib.scanCount, playlists: playlists.list().length }),
    library: lib,
    playlists,
  };
};
