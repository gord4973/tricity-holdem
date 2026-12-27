'use strict';
// TriCity Club / Karaokee: socket namespace /club, host PIN, guest join, queue, stage sync, persistence.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { openStore } = require('./persist');
const Demo = require('./demo');
const Library = require('./library');
const Score = require('./score');
const Catalog = require('./catalog');
const Drive = require('./drive');
const Sync = require('./sync');
const Media = require('../media-base');

const MAX_GUESTS = 100;

module.exports = function attach({ app, io, pwOk }) {
  const nsp = io.of('/club');
  const tok = () => crypto.randomBytes(16).toString('hex');
  let store = null, catalog = [], driveSongs = [], libraryMeta = null, saveTimer = null;
  let catalogWire = { key: '', json: '', gzip: null, etag: '' };
  const state = {
    pin: null, hostSid: null, created: 0,
    guests: {}, // id -> { id, name, token, sid, singalong, level, admitted, keyShift, guideLevel, micStatus, transport }
    queue: [], // { id, guestId, name, song, status }
    rotation: [], // guest ids in fair order
    now: null, // current queue item
    playing: false, playhead: 0, playheadAt: 0,
    song: null, // library item currently loaded
    mixer: { instrumental: 0.9, guide: 0.7, backing: 0.45, guideLatched: true, rescue: false, key: 0, tempo: 0 },
    settings: { mode: 'easy', songLimit: 2, autoApprove: false, filler: true, lyricsOffset: 0, lyricOffsetMs: 0, singerLeadMs: 0, scoring: false },
    ticker: 'Welcome to TriCity Club · Karaokee',
    nextUp: '',
    singPreset: 'lyrics',
    perf: null, // open scoring window for the current singer
    lastAward: null,
    ended: false,
    final: null,
  };

  let readySettled = false;
  let readyResolve, readyReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  function gzipAsync(buf) {
    return new Promise((resolve, reject) => zlib.gzip(buf, { level: 6 }, (err, out) => err ? reject(err) : resolve(out)));
  }
  async function warmCatalogWire() {
    const payload = catalogPayload({});
    const json = JSON.stringify(payload);
    await new Promise(resolve => setImmediate(resolve));
    const gzip = await gzipAsync(Buffer.from(json));
    const etag = '"' + crypto.createHash('sha1').update(catalogVersion()).digest('hex') + '"';
    catalogWire = { key: catalogVersion() + '|full', json, gzip, etag };
  }
  async function boot() {
    if (boot.started) return ready;
    boot.started = true;
    try {
      await new Promise(resolve => setImmediate(resolve));
      libraryMeta = await Catalog.loadDriveLibraryAsync();
      catalog = [...Catalog.studioSongs(), ...libraryMeta.songs, ...Demo.ensureDemo()];
      store = await openStore();
      const saved = await store.load();
      if (saved && saved.pin) restore(saved);
      await warmCatalogWire();
      console.log('club store', store.kind, 'catalog songs', catalog.length);
      readySettled = true;
      readyResolve();
    } catch (e) {
      console.error('club boot failed', e);
      readyReject(e);
    }
    return ready;
  }
  boot.started = false;

  function snapshot() {
    const guests = {};
    for (const [id, g] of Object.entries(state.guests)) guests[id] = { id: g.id, name: g.name, token: g.token, singalong: !!g.singalong, level: g.level || 0, admitted: g.admitted !== false, keyShift: g.keyShift || 0, guideLevel: g.guideLevel == null ? 0.7 : g.guideLevel, score: g.score || 0, joined: g.joined || 0, micStatus: g.micStatus || 'off', transport: g.transport || 'idle' };
    return { pin: state.pin, created: state.created, guests, queue: state.queue, rotation: state.rotation, now: state.now, song: state.song, mixer: state.mixer, settings: state.settings, ticker: state.ticker, nextUp: state.nextUp, singPreset: state.singPreset, perf: state.perf, lastAward: state.lastAward, ended: state.ended, final: state.final };
  }
  function restore(s) {
    state.pin = s.pin; state.created = s.created || Date.now();
    state.guests = {};
    for (const [id, g] of Object.entries(s.guests || {})) state.guests[id] = { ...g, sid: null, level: 0, micStatus: 'off', transport: 'idle' };
    state.queue = s.queue || []; state.rotation = s.rotation || []; state.now = s.now || null;
    state.song = s.song || null; state.mixer = { ...state.mixer, ...(s.mixer || {}) };
    state.settings = Sync.normalizeSyncSettings({ ...state.settings, ...(s.settings || {}), autoApprove: false });
    state.ticker = s.ticker || state.ticker; state.nextUp = s.nextUp || ''; state.singPreset = s.singPreset || 'lyrics';
    state.perf = s.perf || null; state.lastAward = s.lastAward || null; state.ended = !!s.ended; state.final = s.final || null;
    state.playing = false; state.playhead = 0;
  }
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (store) store.save(snapshot()).catch(e => console.error('club save', e.message)); }, 200);
  }
  function newPin() { let p; do p = String(crypto.randomInt(1000, 9999)); while (p === state.pin); return p; }
  function publicGuest(g) { return { id: g.id, name: g.name, connected: !!(g.sid && nsp.sockets.get(g.sid)), singalong: !!g.singalong, level: g.level || 0, admitted: g.admitted !== false, keyShift: g.keyShift || 0, guideLevel: g.guideLevel == null ? 0.7 : g.guideLevel, score: g.score || 0, joined: g.joined || 0, micStatus: g.micStatus || 'off', micOn: g.micStatus === 'on', transport: g.transport || 'idle', rttMs: g.rttMs || 0 }; }
  function syncPayload() {
    Sync.normalizeSyncSettings(state.settings);
    return { singerLeadMs: state.settings.singerLeadMs || 0, lyricOffsetMs: state.settings.lyricOffsetMs || 0, lyricsOffset: state.settings.lyricsOffset || 0 };
  }
  function emitSync() { nsp.emit('karaoke:sync', syncPayload()); }
  function applySync(o) {
    const patch = {};
    if (o.autoSync) patch.singerLeadMs = Sync.autoSyncLeadMs(o.measuredMs);
    if (o.singerLeadMs != null) patch.singerLeadMs = Sync.clampSingerLeadMs(o.singerLeadMs);
    if (o.lyricOffsetMs != null || o.lyricsOffset != null) {
      const lyric = Sync.clampLyricOffsetMs(o.lyricOffsetMs != null ? o.lyricOffsetMs : o.lyricsOffset);
      patch.lyricOffsetMs = lyric;
      patch.lyricsOffset = lyric;
    }
    Object.assign(state.settings, patch);
    Sync.normalizeSyncSettings(state.settings);
    emitSync();
    return syncPayload();
  }
  function leaderboard() { return Score.board(state.guests); }
  function performancePlayheadNow() {
    return Sync.performanceNow(state.playhead, state.playing, state.playheadAt, Date.now(), state.mixer && state.mixer.tempo);
  }
  function paPlayheadNow() {
    return Sync.paPlayheadSec(performancePlayheadNow(), state.settings.singerLeadMs, state.mixer && state.mixer.tempo);
  }
  function view() {
    const guests = Object.values(state.guests).map(publicGuest);
    return {
      pin: state.pin, guests, guestCount: guests.length, maxGuests: MAX_GUESTS,
      queue: state.queue, rotation: state.rotation, now: state.now, playing: state.playing,
      playhead: paPlayheadNow(),
      performancePlayhead: performancePlayheadNow(),
      serverNow: Date.now(), song: state.song, mixer: state.mixer, settings: state.settings,
      ticker: state.ticker, nextUp: state.nextUp || nextName(), singPreset: state.singPreset,
      webrtc: true,
      audioRelay: true,
      cloudflare: !!(process.env.CLOUDFLARE_APP_ID && process.env.CLOUDFLARE_APP_TOKEN),
      youtube: !!process.env.YOUTUBE_API_KEY, replicate: !!process.env.REPLICATE_API_TOKEN,
      scoring: !!state.settings.scoring, leaderboard: state.settings.scoring ? leaderboard() : [],
      top: state.settings.scoring ? leaderboard().slice(0, 5) : [],
      perf: state.settings.scoring ? publicPerf() : null, lastAward: state.settings.scoring ? state.lastAward : null,
      ended: !!state.ended, final: state.ended ? (state.final || leaderboard()) : null,
    }; }
  function publicPerf() {
    if (!state.perf) return null;
    const votes = Object.values(state.perf.votes || {});
    return { open: !!state.perf.open, singerId: state.perf.singerId, name: state.perf.name, song: state.perf.song, pitch: state.perf.pitch, livePitch: state.perf.livePitch, votes: votes.length, hostStars: state.perf.hostStars || null };
  }
  function nextName() {
    const up = state.queue.find(q => q.status === 'approved' || q.status === 'queued');
    return up ? up.name + ' · ' + (up.song && up.song.title || 'song') : '';
  }
  function broadcast() {
    const v = view();
    nsp.emit('state', v);
    persist();
  }
  setInterval(() => { if (state.playing) nsp.emit('state', view()); }, 500);
  function hostOk(s) { return state.hostSid === s.id; }
  function guestOf(s) { const id = s.data.guestId; return id && state.guests[id] && state.guests[id].sid === s.id ? state.guests[id] : null; }

  function ensureSession() {
    if (!state.pin) { state.pin = newPin(); state.created = Date.now(); }
    return state.pin;
  }

  nsp.on('connection', s => {
    const ok = (cb, x = {}) => typeof cb === 'function' && cb({ ok: 1, ...x });
    const err = (cb, e, code) => typeof cb === 'function' && cb(code ? { error: e, code } : { error: e });
    s.emit('hello', { webrtc: true, audioRelay: true, cloudflare: !!(process.env.CLOUDFLARE_APP_ID && process.env.CLOUDFLARE_APP_TOKEN) });

    s.on('host:auth', async (o = {}, cb) => {
      if (!pwOk(String(o.pw || ''))) return err(cb, 'Wrong host PIN');
      await ready;
      ensureSession();
      state.hostSid = s.id; s.data.host = true;
      ok(cb, { pin: state.pin, state: view(), songs: catalog.length });
      nsp.emit('rtc:hello', { id: 'host', role: 'host' });
      broadcast();
    });
    s.on('host:resume', async (o = {}, cb) => {
      if (!pwOk(String(o.pw || ''))) return err(cb, 'Wrong host PIN');
      await ready;
      ensureSession();
      state.hostSid = s.id; s.data.host = true;
      ok(cb, { pin: state.pin, state: view(), songs: catalog.length });
      nsp.emit('rtc:hello', { id: 'host', role: 'host' });
      broadcast();
    });
    const H = (ev, fn) => s.on(ev, (o = {}, cb) => { if (!hostOk(s)) return err(cb, 'Not host'); try { const x = fn(o || {}) || {}; ok(cb, { ...x, state: view() }); broadcast(); } catch (e) { err(cb, e.message); } });

    H('host:settings', o => {
      Object.assign(state.settings, clampSettings(o));
      Sync.normalizeSyncSettings(state.settings);
      if (o.lyricsOffset != null || o.lyricOffsetMs != null || o.singerLeadMs != null) emitSync();
    });
    H('host:sync', o => applySync(o || {}));
    H('host:ticker', o => { state.ticker = String(o.text || '').slice(0, 140); });
    H('host:mixer', o => {
      const m = state.mixer;
      for (const k of ['instrumental', 'guide', 'backing']) if (o[k] != null) m[k] = clamp01(o[k]);
      if (o.guideLatched != null) m.guideLatched = !!o.guideLatched;
      if (o.rescue != null) m.rescue = !!o.rescue;
      if (o.key != null) m.key = Math.max(-12, Math.min(12, Math.round(+o.key || 0)));
      if (o.tempo != null) m.tempo = Math.max(-25, Math.min(25, Math.round(+o.tempo || 0)));
    });
    H('host:load', o => {
      const song = o.song || findSong(o.id);
      if (!song) throw new Error('Song not found');
      state.song = sanitizeSong(song); state.playhead = 0; state.playing = false; state.playheadAt = Date.now();
      if (state.now && state.now.guestId && state.guests[state.now.guestId]) {
        const g = state.guests[state.now.guestId];
        state.mixer.key = g.keyShift || 0;
        if (g.guideLevel != null) state.mixer.guide = g.guideLevel;
        armSinger(g.id);
      }
      queueYouTubeResolve(state.song, yt => {
        if (state.song && yt && yt.youtubeId) state.song = sanitizeSong({ ...state.song, ...yt });
      });
    });
    H('host:play', o => {
      if (o.playhead != null) state.playhead = Math.max(0, +o.playhead || 0);
      state.playing = o.on != null ? !!o.on : !state.playing;
      state.playheadAt = Date.now();
      if (state.playing && state.now && state.now.guestId) armSinger(state.now.guestId);
    });
    H('host:seek', o => { state.playhead = Math.max(0, +o.t || 0); state.playheadAt = Date.now(); });
    H('host:queue:add', o => { addRequest({ name: 'Host', guestId: null }, o.song, true); });
    H('host:queue:approve', o => {
      const q = state.queue.find(x => x.id === o.id); if (!q) throw new Error('Request not found');
      q.status = 'approved'; placeRotation(q.guestId);
      if (q.guestId) armSinger(q.guestId);
      queueYouTubeResolve(q.song, yt => { if (yt && yt.youtubeId) q.song = sanitizeSong({ ...q.song, ...yt }); });
    });
    H('host:queue:reject', o => { const q = state.queue.find(x => x.id === o.id); if (!q) throw new Error('Request not found'); q.status = 'rejected'; });
    H('host:queue:reorder', o => {
      const ids = Array.isArray(o.ids) ? o.ids : [];
      const map = new Map(state.queue.map(q => [q.id, q]));
      const next = ids.map(id => map.get(id)).filter(Boolean);
      for (const q of state.queue) if (!next.includes(q)) next.push(q);
      state.queue = next;
    });
    H('host:queue:remove', o => { state.queue = state.queue.filter(q => q.id !== o.id); });
    H('host:next', () => { if (state.settings.scoring && state.now && state.perf && state.perf.open) awardCurrent(); advance(); });
    H('host:queue:cue', o => { cueQueueItem(o.id); });
    H('host:skip', () => { if (state.now) state.now.status = 'skipped'; state.perf = null; advance(); });
    H('host:score:open', () => { openScoring(); });
    H('host:pitch', o => { if (!state.settings.scoring) throw new Error('Scoring is off'); openScoring(); state.perf.pitch = Math.max(0, Math.min(100, Math.round(+o.score || 0))); });
    H('host:live', o => { if (!state.settings.scoring || !state.perf) return; state.perf.livePitch = Math.max(0, Math.min(100, Math.round(+o.score || 0))); });
    H('host:vote', o => { vote('host', o.stars); });
    H('host:award', () => { awardCurrent(); });
    H('host:finish', () => { if (state.settings.scoring && state.perf && state.perf.open) awardCurrent(); state.ended = true; state.playing = false; state.final = leaderboard(); });
    H('host:newNight', () => { state.ended = false; state.final = null; state.lastAward = null; state.perf = null; for (const g of Object.values(state.guests)) g.score = 0; });
    H('host:guest:singalong', o => {
      const g = state.guests[o.id]; if (!g) throw new Error('Guest not found');
      g.singalong = !!o.on;
    });
    H('host:guest:readmit', o => {
      const g = state.guests[o.id]; if (!g) throw new Error('Guest not found');
      g.admitted = true; if (g.sid) nsp.to(g.sid).emit('readmitted');
      if (state.now && state.now.guestId === g.id) armSinger(g.id);
    });
    H('host:guest:kick', o => {
      const g = state.guests[o.id]; if (!g) throw new Error('Guest not found');
      g.admitted = false; if (g.sid) nsp.to(g.sid).emit('kicked', { msg: 'The host removed you from the room. Ask them to re-admit you.' });
      g.sid = null;
    });
    H('host:guest:key', o => {
      const g = state.guests[o.id]; if (!g) throw new Error('Guest not found');
      g.keyShift = Math.max(-12, Math.min(12, Math.round(+o.key || 0)));
      if (o.guideLevel != null) g.guideLevel = clamp01(o.guideLevel);
    });
    H('host:preset', o => {
      const p = String(o.preset || '');
      const singers = Object.values(state.guests).filter(g => g.admitted !== false);
      if (p === 'mute' || p === 'lyrics') { singers.forEach(g => g.singalong = false); state.singPreset = 'lyrics'; }
      else if (p === 'all') { singers.forEach(g => g.singalong = true); state.singPreset = 'all'; }
      else if (p === 'solo') { const id = state.now && state.now.guestId; singers.forEach(g => g.singalong = g.id === id); state.singPreset = 'solo'; }
      else if (p === 'duet') {
        const ids = state.queue.filter(q => q.status === 'approved' || q.status === 'playing').slice(0, 2).map(q => q.guestId);
        if (state.now && state.now.guestId && !ids.includes(state.now.guestId)) ids.unshift(state.now.guestId);
        singers.forEach(g => g.singalong = ids.includes(g.id)); state.singPreset = 'duet';
      } else if (p === 'group') {
        const ids = new Set(state.rotation.slice(0, 4));
        singers.forEach(g => g.singalong = ids.has(g.id)); state.singPreset = 'group';
      } else throw new Error('Unknown preset');
    });
    H('host:level', o => { const g = state.guests[o.id]; if (g) g.level = clamp01(o.level); });
    H('host:youtube', o => {
      if (!state.song) throw new Error('No song loaded');
      const id = Library.youtubeId(o.youtubeId || o.id || o.url || '');
      if (!id) throw new Error('Paste a YouTube link or pick a search result');
      state.song = { ...state.song, youtubeId: id, youtubeTitle: o.title ? String(o.title).slice(0, 160) : state.song.youtubeTitle, stems: false };
    });

    s.on('guest:join', (o = {}, cb) => {
      if (!state.pin) return err(cb, 'No karaoke session is open yet');
      const pin = String(o.pin || '').trim();
      if (pin !== state.pin) return err(cb, 'Check the PIN on the host screen');
      if (o.token) {
        const g = Object.values(state.guests).find(x => x.token === o.token);
        if (g) {
          if (g.admitted === false) return err(cb, 'The host needs to re-admit you', 'readmit');
          if (g.sid && g.sid !== s.id) nsp.to(g.sid).emit('kicked', { soft: true, msg: 'Joined on another screen.' });
          g.sid = s.id; s.data.guestId = g.id;
          nsp.emit('rtc:hello', { id: g.id, role: 'guest' });
          return ok(cb, { token: g.token, id: g.id, name: g.name, state: view() });
        }
      }
      const name = String(o.name || '').replace(/\s+/g, ' ').trim().slice(0, 18);
      if (!name) return err(cb, 'Enter a nickname');
      if (Object.keys(state.guests).length >= MAX_GUESTS) return err(cb, 'This room is full (100 guests)');
      if (Object.values(state.guests).some(g => g.name.toLowerCase() === name.toLowerCase())) return err(cb, 'That nickname is taken — try another, or reopen the page you joined with');
      const id = 'g' + crypto.randomBytes(4).toString('hex');
      state.guests[id] = { id, name, token: tok(), sid: s.id, singalong: false, level: 0, admitted: true, keyShift: 0, guideLevel: 0.7, score: 0, joined: Date.now(), micStatus: 'off', transport: 'idle' };
      s.data.guestId = id;
      if (!state.rotation.includes(id)) state.rotation.push(id);
      if (state.now && state.now.guestId === id) armSinger(id);
      ok(cb, { token: state.guests[id].token, id, name, state: view() });
      nsp.emit('rtc:hello', { id, role: 'guest' });
      broadcast();
    });
    s.on('guest:request', (o = {}, cb) => {
      const g = guestOf(s); if (!g) return err(cb, 'Join the room first');
      if (g.admitted === false) return err(cb, 'Waiting for the host to re-admit you');
      try {
        const mine = state.queue.filter(q => q.guestId === g.id && !['rejected', 'done', 'skipped'].includes(q.status)).length;
        if (mine >= (state.settings.songLimit || 2)) throw new Error('Song limit reached (' + state.settings.songLimit + ')');
        const item = addRequest(g, o.song, false);
        ok(cb, { item }); broadcast();
        queueYouTubeResolve(item.song, yt => { if (yt && yt.youtubeId) item.song = sanitizeSong({ ...item.song, ...yt }); });
      } catch (e) { err(cb, e.message); }
    });
    s.on('guest:level', (o = {}) => { const g = guestOf(s); if (g) { g.level = clamp01(o.level); nsp.emit('levels', { id: g.id, level: g.level }); } });
    s.on('guest:latency', (o = {}) => {
      const g = guestOf(s); if (!g) return;
      const rtt = Math.max(0, Math.min(4000, Math.round(+o.rttMs || +o.rtt || 0)));
      g.rttMs = rtt;
    });
    s.on('karaoke:ping', (o = {}, cb) => {
      if (typeof cb === 'function') cb({ ok: 1, t: o && o.t, now: Date.now() });
    });
    s.on('guest:mic', (o = {}, cb) => {
      const g = guestOf(s); if (!g) return err(cb, 'Join the room first');
      const allowed = ['off', 'on', 'muted', 'needed', 'denied'];
      g.micStatus = allowed.includes(o.status) ? o.status : (o.on ? 'on' : 'off');
      if (o.level != null) g.level = clamp01(o.level);
      if (g.micStatus !== 'on') g.level = g.micStatus === 'muted' ? 0 : g.level;
      ok(cb, { micStatus: g.micStatus, singalong: !!g.singalong });
      broadcast();
    });
    s.on('guest:vote', (o = {}, cb) => {
      const g = guestOf(s); if (!g) return err(cb, 'Join the room first');
      try { vote(g.id, o.stars); ok(cb); broadcast(); } catch (e) { err(cb, e.message); }
    });
    s.on('rtc', (m = {}) => {
      if (!m || typeof m !== 'object') return;
      const from = s.data.host ? 'host' : (guestOf(s) && guestOf(s).id);
      if (!from || from === m.to) return;
      let targetSid = null;
      if (m.to === 'host') targetSid = state.hostSid;
      else if (state.guests[m.to] && state.guests[m.to].sid) targetSid = state.guests[m.to].sid;
      if (!targetSid) return;
      const payload = { kind: String(m.kind || '').slice(0, 16), from, to: m.to };
      if (m.sdp) payload.sdp = m.sdp;
      if (m.cand) payload.cand = m.cand;
      if (JSON.stringify(payload).length > 60000) return;
      nsp.to(targetSid).emit('rtc', payload);
    });
    s.on('rtc:hello', () => {
      const from = s.data.host ? 'host' : (guestOf(s) && guestOf(s).id);
      if (!from) return;
      nsp.emit('rtc:hello', { id: from, role: s.data.host ? 'host' : 'guest' });
    });
    s.on('singer:transport', (o = {}) => {
      const g = guestOf(s); if (!g) return;
      const t = String(o.transport || '');
      g.transport = ['idle', 'connecting', 'webrtc', 'relay'].includes(t) ? t : g.transport;
    });
    s.on('singer:pcm', payload => {
      const g = guestOf(s);
      if (!g || g.admitted === false || !g.singalong || g.micStatus !== 'on') return;
      const raw = payload && payload.pcm != null ? payload.pcm : payload;
      let buf = null;
      if (Buffer.isBuffer(raw)) buf = raw;
      else if (raw instanceof ArrayBuffer) buf = Buffer.from(raw);
      else if (raw && raw.buffer instanceof ArrayBuffer) buf = Buffer.from(raw.buffer, raw.byteOffset || 0, raw.byteLength || raw.buffer.byteLength);
      else if (typeof raw === 'string') buf = Buffer.from(raw, 'base64');
      if (!buf || buf.length < 2 || buf.length > 8192) return;
      const now = Date.now();
      if (g._pcmAt && now - g._pcmAt < 8) return;
      g._pcmAt = now;
      g.transport = 'relay';
      const msg = { from: g.id, seq: payload && payload.seq || 0, pcm: buf };
      if (state.hostSid) nsp.to(state.hostSid).emit('singer:pcm', msg);
      for (const other of Object.values(state.guests)) {
        if (!other.sid || other.id === g.id) continue; // never echo a singer back to themselves
        nsp.to(other.sid).emit('singer:pcm', msg);
      }
    });
    s.on('stage:watch', async (o = {}, cb) => {
      await ready;
      s.join('stage');
      const v = view();
      s.emit('state', v);
      ok(cb, { state: v, pin: state.pin, joinPath: state.pin ? ('/k/' + state.pin) : '' });
    });
    s.on('disconnect', () => {
      if (state.hostSid === s.id) state.hostSid = null;
      const g = guestOf(s); if (g) { g.sid = null; g.level = 0; g.micStatus = 'off'; broadcast(); }
    });
  });

  function openScoring() {
    if (!state.settings.scoring) throw new Error('Scoring is off');
    if (!state.now || !state.now.guestId) throw new Error('No singer on stage');
    if (state.perf && state.perf.open && state.perf.queueId === state.now.id) return;
    state.perf = { open: true, queueId: state.now.id, singerId: state.now.guestId, name: state.now.name, song: state.now.song && state.now.song.title, pitch: null, livePitch: null, votes: {}, hostStars: null };
    state.ended = false;
  }
  function vote(voterId, stars) {
    if (!state.settings.scoring) throw new Error('Scoring is off');
    if (!state.perf || !state.perf.open) openScoring();
    const n = Math.round(+stars);
    if (!(n >= 1 && n <= 5)) throw new Error('Vote 1 to 5 stars');
    if (voterId !== 'host' && voterId === state.perf.singerId) throw new Error('Singers do not vote on their own song');
    state.perf.votes[voterId] = n;
    if (voterId === 'host') state.perf.hostStars = n;
  }
  function awardCurrent() {
    if (!state.settings.scoring) throw new Error('Scoring is off');
    if (!state.perf || !state.perf.open) throw new Error('No performance is open for scoring');
    const g = state.guests[state.perf.singerId];
    if (!g) throw new Error('Singer not found');
    const votes = Object.values(state.perf.votes || {});
    const gained = Score.performancePoints({ pitch: state.perf.pitch, votes });
    g.score = (g.score || 0) + gained;
    const row = leaderboard().find(r => r.id === g.id) || { rank: leaderboard().length, score: g.score };
    state.lastAward = { id: g.id, name: g.name, song: state.perf.song, gained, score: g.score, rank: row.rank, pitch: state.perf.pitch, votes: votes.length, badge: row.badge };
    state.perf.open = false;
  }
  function addRequest(g, song, approve) {
    if (!song || !song.title) throw new Error('Pick a song');
    const item = { id: 'q' + crypto.randomBytes(3).toString('hex'), guestId: g.guestId || g.id || null, name: g.name, song: sanitizeSong(song), status: approve ? 'approved' : 'pending', at: Date.now() };
    state.queue.push(item);
    if (approve) placeRotation(item.guestId);
    queueYouTubeResolve(item.song, yt => { if (yt && yt.youtubeId) item.song = sanitizeSong({ ...item.song, ...yt }); });
    return item;
  }
  function placeRotation(guestId) {
    if (!guestId) return;
    if (!state.rotation.includes(guestId)) state.rotation.push(guestId);
  }
  function advance() {
    if (state.now) {
      const cur = state.queue.find(q => q.id === state.now.id);
      if (cur && cur.status === 'playing') cur.status = 'done';
      // fair rotation: move singer to the end
      if (state.now.guestId) {
        state.rotation = state.rotation.filter(id => id !== state.now.guestId);
        state.rotation.push(state.now.guestId);
        if (state.guests[state.now.guestId]) state.guests[state.now.guestId].singalong = false;
      }
    }
    const next = pickNext();
    state.now = next || null;
    state.playing = false; state.playhead = 0; state.playheadAt = Date.now();
    if (next) {
      next.status = 'playing';
      state.song = sanitizeSong(next.song);
      const g = next.guestId && state.guests[next.guestId];
      if (g) { state.mixer.key = g.keyShift || 0; if (g.guideLevel != null) state.mixer.guide = g.guideLevel; armSinger(g.id); }
      queueYouTubeResolve(state.song, yt => {
        if (yt && yt.youtubeId && state.song) {
          state.song = sanitizeSong({ ...state.song, ...yt });
          if (state.now) state.now.song = state.song;
        }
      });
    }
    state.nextUp = nextName();
  }
  function armSinger(guestId) {
    const g = guestId && state.guests[guestId];
    if (g && g.admitted !== false) g.singalong = true;
  }
  function cueQueueItem(id) {
    const item = state.queue.find(q => q.id === id);
    if (!item) throw new Error('Song not found in rotation');
    if (!['approved', 'queued', 'playing'].includes(item.status)) throw new Error('That song is not ready to cue');
    if (state.now && state.now.id !== item.id) {
      const cur = state.queue.find(q => q.id === state.now.id);
      if (cur && cur.status === 'playing') cur.status = 'done';
      if (state.now.guestId && state.guests[state.now.guestId] && state.now.guestId !== item.guestId) {
        state.guests[state.now.guestId].singalong = false;
      }
    }
    item.status = 'playing';
    state.now = item;
    state.song = sanitizeSong(item.song);
    state.playing = false;
    state.playhead = 0;
    state.playheadAt = Date.now();
    const g = item.guestId && state.guests[item.guestId];
    if (g) {
      state.mixer.key = g.keyShift || 0;
      if (g.guideLevel != null) state.mixer.guide = g.guideLevel;
      armSinger(g.id);
    }
    queueYouTubeResolve(state.song, yt => {
      if (yt && yt.youtubeId && state.song) {
        state.song = sanitizeSong({ ...state.song, ...yt });
        if (state.now) state.now.song = state.song;
      }
    });
    state.nextUp = nextName();
  }
  function needsYouTube(song) {
    return !!(song && !song.youtubeId && (song.youtubeQuery || song.source === 'drive-catalog'));
  }
  function queueYouTubeResolve(song, apply) {
    if (!needsYouTube(song)) return;
    const q = song.youtubeQuery || ((song.title || '') + ' ' + (song.artist || '') + ' karaoke lyrics');
    Library.youtubeSearch(q).then(j => {
      const id = j && (j.best || (j.results && j.results[0] && j.results[0].id));
      if (!id) return;
      apply({ youtubeId: id, youtubeTitle: (j.bestTitle || (j.results && j.results[0] && j.results[0].title) || song.title), stems: false });
      broadcast();
    }).catch(() => {});
  }
  function pickNext() {
    const approved = state.queue.filter(q => q.status === 'approved' || q.status === 'queued');
    if (!approved.length) return null;
    for (const id of state.rotation) {
      const hit = approved.find(q => q.guestId === id);
      if (hit) return hit;
    }
    return approved[0];
  }
  function sanitizeSong(song) {
    const src = catalog.find(c => c.id === song.id) || driveSongs.find(c => c.id === song.id) || {};
    const merged = { ...src, ...song };
    return {
      id: String(merged.id || '').slice(0, 80),
      title: String(merged.title || 'Untitled').slice(0, 120),
      artist: String(merged.artist || '').slice(0, 80),
      genre: merged.genre ? String(merged.genre).slice(0, 60) : undefined,
      decade: merged.decade ? String(merged.decade).slice(0, 20) : undefined,
      source: String(merged.source || 'demo').slice(0, 32),
      stems: !!merged.stems,
      youtubeId: merged.youtubeId ? String(merged.youtubeId).slice(0, 20) : undefined,
      youtubeQuery: merged.youtubeQuery ? String(merged.youtubeQuery).slice(0, 180) : undefined,
      youtubeTitle: merged.youtubeTitle ? String(merged.youtubeTitle).slice(0, 160) : undefined,
      driveFileId: merged.driveFileId ? String(merged.driveFileId).slice(0, 128) : undefined,
      instrumental: merged.instrumental, guide: merged.guide, backing: merged.backing, lrc: merged.lrc, lrcText: merged.lrcText,
      key: merged.key, bpm: merged.bpm, duration: merged.duration, duet: !!merged.duet,
      crowdPleaser: !!merged.crowdPleaser, rank: merged.rank,
      chartYear: merged.chartYear, chartRank: merged.chartRank, top500: !!merged.top500,
    };
  }
  function rebuildCatalog() {
    catalog = [...Catalog.studioSongs(), ...driveSongs, ...(libraryMeta && libraryMeta.songs || []), ...Demo.ensureDemo()];
    catalogWire = { key: '', json: '', gzip: null, etag: '' };
    warmCatalogWire().catch(e => console.error('club catalog cache', e && e.message || e));
  }
  function findSong(id) {
    return catalog.find(c => c.id === id) || driveSongs.find(c => c.id === id) || null;
  }
  function clamp01(v) { v = +v; if (!Number.isFinite(v)) return 0; return Math.max(0, Math.min(1, v)); }
  function clampSettings(o) {
    const s = {};
    if (o.mode) s.mode = o.mode === 'pro' ? 'pro' : 'easy';
    if (o.songLimit != null) s.songLimit = Math.max(1, Math.min(8, Math.round(+o.songLimit || 2)));
    if (o.autoApprove != null) s.autoApprove = false; // guest requests always wait for the host
    if (o.filler != null) s.filler = !!o.filler;
    if (o.lyricsOffset != null || o.lyricOffsetMs != null) {
      const lyric = Sync.clampLyricOffsetMs(o.lyricOffsetMs != null ? o.lyricOffsetMs : o.lyricsOffset);
      s.lyricOffsetMs = lyric;
      s.lyricsOffset = lyric;
    }
    if (o.singerLeadMs != null) s.singerLeadMs = Sync.clampSingerLeadMs(o.singerLeadMs);
    if (o.scoring != null) s.scoring = !!o.scoring;
    return s;
  }

  // ---- HTTP ----
  app.get('/api/club/status', async (q, r) => { await ready; r.set('Cache-Control', 'no-store'); r.json({ ok: 1, pin: state.pin, guests: Object.keys(state.guests).length, webrtc: !!(process.env.CLOUDFLARE_APP_ID && process.env.CLOUDFLARE_APP_TOKEN), store: store && store.kind, songs: catalog.length, driveFolderId: Drive.folderId() }); });
  function catalogVersion() {
    return [catalog.length, driveSongs.length, libraryMeta && libraryMeta.count, driveSongs.map(s => s.id).join(',')].join('|');
  }
  function wantsGzip(req) {
    const ae = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(ae)) return false;
    return !/\bgzip\s*;\s*q=0(?:\.0+)?\b/i.test(ae);
  }
  function catalogPayload(query) {
    const songs = Catalog.filterSongs(catalog, query || {});
    return {
      ok: 1, songs, total: catalog.length, filtered: songs.length,
      library: libraryMeta ? { driveFolderId: Drive.folderId(), driveFolderUrl: libraryMeta.driveFolderUrl, sheetUrl: libraryMeta.sheetUrl, sheetId: libraryMeta.sheetId, count: libraryMeta.count } : null,
    };
  }
  async function sendCatalog(req, res, payload, cacheable) {
    const key = catalogVersion() + (cacheable ? '|full' : '|' + JSON.stringify(req.query || {}));
    let json, gzip, etag;
    if (cacheable && catalogWire.key === key && catalogWire.gzip) {
      json = catalogWire.json; gzip = catalogWire.gzip; etag = catalogWire.etag;
    } else {
      json = JSON.stringify(payload);
      await new Promise(resolve => setImmediate(resolve));
      gzip = await gzipAsync(Buffer.from(json));
      etag = '"' + crypto.createHash('sha1').update(cacheable ? catalogVersion() : json).digest('hex') + '"';
      if (cacheable) catalogWire = { key, json, gzip, etag };
    }
    res.set('Vary', 'Accept-Encoding');
    res.set('ETag', etag);
    res.set('Cache-Control', 'private, max-age=30, must-revalidate');
    const inm = String(req.headers['if-none-match'] || '');
    if (inm && inm === etag) return res.status(304).end();
    if (wantsGzip(req)) {
      res.set('Content-Encoding', 'gzip');
      res.set('Content-Type', 'application/json; charset=utf-8');
      res.set('Content-Length', String(gzip.length));
      return res.end(gzip);
    }
    res.set('Content-Type', 'application/json; charset=utf-8');
    return res.send(json);
  }
  app.get('/api/club/catalog', async (q, r) => {
    await ready;
    const query = q.query || {};
    const cacheable = !query.q && !query.genre && !query.decade && !query.source && query.duet == null && query.crowd == null;
    await sendCatalog(q, r, catalogPayload(query), cacheable);
  });
  app.get('/club/songs/:song/:file', (q, r) => {
    if (!/^[\w-]+$/.test(q.params.song) || !/^(instrumental|vocals)\.mp3$|^lyrics\.lrc$/.test(q.params.file)) return r.status(404).end();
    const local = Catalog.studioFile(q.params.song, q.params.file);
    if (local) {
      r.set('Cache-Control', 'public, max-age=86400');
      return r.sendFile(local);
    }
    r.set('Cache-Control', 'public, max-age=86400');
    r.redirect(302, Media.mediaUrl('/club/songs/' + q.params.song + '/' + q.params.file));
  });
  app.get('/club/demo/:song/:file', async (q, r) => {
    await ready;
    const p = await Demo.ensureDemoFile(q.params.song, q.params.file);
    if (!p) return r.status(404).end();
    r.set('Cache-Control', 'no-cache'); r.sendFile(p);
  });
  app.get('/club/cache/:hash/:file', (q, r) => { const p = Library.cacheFile(q.params.hash, q.params.file); if (!p) return r.status(404).end(); r.sendFile(p); });
  app.get('/api/club/youtube', async (q, r) => { try { r.json(await Library.youtubeSearch(q.query.q)); } catch (e) { r.json({ ok: 0, error: e.message }); } });
  app.get('/api/club/youtube-search', async (q, r) => { try { r.json(await Library.youtubeSearch(q.query.q, { original: /^(1|true|original)$/i.test(String(q.query.original || '')) })); } catch (e) { r.json({ ok: 0, error: e.message, results: [] }); } });
  app.get('/api/club/drive-status', async (q, r) => {
    await ready;
    r.set('Cache-Control', 'no-store');
    r.json({ ok: 1, folderId: Drive.folderId(), folderUrl: 'https://drive.google.com/drive/folders/' + Drive.folderId(), sheetUrl: libraryMeta && libraryMeta.sheetUrl, songs: driveSongs.length, note: Drive.PRIVATE_NOTE });
  });
  app.post('/api/club/drive-sync', async (q, r) => {
    if (!pwOk(String(q.headers['x-host-pin'] || (q.body && q.body.pw) || ''))) return r.status(401).json({ ok: 0, error: 'Host PIN required' });
    await ready;
    const result = await Drive.syncFolder();
    if (result.songs && result.songs.length) { driveSongs = result.songs; rebuildCatalog(); }
    r.json({ ...result, catalog: catalog.length });
  });
  app.get('/api/club/drive-media/:fileId', async (q, r) => {
    const id = Drive.safeFileId(q.params.fileId);
    if (!id) return r.status(400).end();
    try {
      const file = await Drive.downloadDriveFile(id);
      if (!file) return r.status(404).json({ ok: 0, error: 'Drive file is unavailable. Share the folder as Anyone with the link can view, or use Local Upload.' });
      r.set('Access-Control-Allow-Origin', '*');
      r.set('Cache-Control', 'public, max-age=3600');
      r.set('Accept-Ranges', 'bytes');
      if (file.mimeType) r.type(file.mimeType);
      r.sendFile(file.path);
    } catch (e) { r.status(502).json({ ok: 0, error: e.message }); }
  });
  app.get('/api/club/lyrics', async (q, r) => { try { r.json(await Library.lrclib(q.query.q)); } catch (e) { r.json({ ok: 0, error: e.message }); } });
  app.get('/api/club/rtc/status', (q, r) => r.json({ ok: 1, configured: true, webrtc: true, audioRelay: true, cloudflare: !!(process.env.CLOUDFLARE_APP_ID && process.env.CLOUDFLARE_APP_TOKEN), fallback: true }));

  const cf = async (method, urlPath, body) => {
    const appId = process.env.CLOUDFLARE_APP_ID, token = process.env.CLOUDFLARE_APP_TOKEN;
    if (!appId || !token) { const e = new Error('Cloudflare Realtime is not configured'); e.code = 'fallback'; throw e; }
    const r = await fetch('https://rtc.live.cloudflare.com/v1/apps/' + appId + urlPath, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.errorDescription || j.error || ('Cloudflare ' + r.status));
    return j;
  };
  app.post('/api/club/rtc/session', async (q, r) => {
    try { r.json({ ok: 1, ...(await cf('POST', '/sessions/new')) }); }
    catch (e) { r.status(e.code === 'fallback' ? 503 : 502).json({ ok: 0, fallback: e.code === 'fallback', error: e.message }); }
  });
  app.post('/api/club/rtc/tracks', async (q, r) => {
    try { const sid = String((q.body && q.body.sessionId) || ''); if (!/^[\w-]+$/.test(sid)) return r.status(400).json({ ok: 0, error: 'Bad session' });
      r.json({ ok: 1, ...(await cf('POST', '/sessions/' + sid + '/tracks/new', { sessionDescription: q.body.sessionDescription, tracks: q.body.tracks })) });
    } catch (e) { r.status(e.code === 'fallback' ? 503 : 502).json({ ok: 0, fallback: e.code === 'fallback', error: e.message }); }
  });
  app.put('/api/club/rtc/renegotiate', async (q, r) => {
    try { const sid = String((q.body && q.body.sessionId) || ''); if (!/^[\w-]+$/.test(sid)) return r.status(400).json({ ok: 0, error: 'Bad session' });
      r.json({ ok: 1, ...(await cf('PUT', '/sessions/' + sid + '/renegotiate', { sessionDescription: q.body.sessionDescription })) });
    } catch (e) { r.status(502).json({ ok: 0, error: e.message }); }
  });

  // stem separation upload (raw body)
  app.post('/api/club/separate', async (q, r) => {
    if (!pwOk(String(q.headers['x-host-pin'] || ''))) return r.status(401).json({ ok: 0, error: 'Host PIN required' });
    try {
      const chunks = []; let n = 0;
      for await (const c of q) { n += c.length; if (n > 12 * 1024 * 1024) return r.status(413).json({ ok: 0, error: 'File too large' }); chunks.push(c); }
      const buf = Buffer.concat(chunks);
      const name = String(q.headers['x-filename'] || 'upload.mp3');
      r.json(await Library.separate(buf, name));
    } catch (e) { r.status(500).json({ ok: 0, error: e.message }); }
  });

  return {
    ready,
    boot,
    catalogReady: () => readySettled,
    has: pin => state.pin === pin,
    health: () => ({ pin: state.pin, guests: Object.keys(state.guests).length, queue: state.queue.length, songs: catalog.length, ready: readySettled }),
    catalog: () => catalog,
  };
};
