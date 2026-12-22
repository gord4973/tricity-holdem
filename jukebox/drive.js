'use strict';
// Recursive Google Drive indexer + Range-capable streaming proxy for the Jukebox Music folder.
const crypto = require('crypto');

const DEFAULT_FOLDER_ID = '12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E';
const AUDIO_RE = /\.(mp3|m4a|flac|ogg|wav|aac)$/i;
const IMAGE_RE = /\.(jpe?g|png|webp|gif)$/i;
const COVER_NAMES = /^(cover|folder|front|album|artwork)\.(jpe?g|png|webp)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function folderId() {
  return String(process.env.JUKEBOX_DRIVE_FOLDER_ID || DEFAULT_FOLDER_ID).trim();
}

function ua() {
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
}

function safeFileId(id) {
  return /^[\w-]{10,128}$/.test(String(id || '')) ? String(id) : null;
}

function mimeFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.mp3')) return 'audio/mpeg';
  if (n.endsWith('.m4a') || n.endsWith('.aac')) return 'audio/mp4';
  if (n.endsWith('.flac')) return 'audio/flac';
  if (n.endsWith('.ogg')) return 'audio/ogg';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

let tokenCache = { token: '', exp: 0 };

async function serviceAccountToken() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT || '';
  if (!raw) return '';
  if (tokenCache.token && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { return ''; }
  if (!sa.client_email || !sa.private_key) return '';
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(header + '.' + claim);
  const jwt = header + '.' + claim + '.' + b64url(signer.sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(jwt),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) return '';
  tokenCache = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

async function authHeaders() {
  const headers = { 'User-Agent': ua() };
  const bearer = process.env.GOOGLE_DRIVE_ACCESS_TOKEN || await serviceAccountToken();
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  return headers;
}

function apiKey() {
  return String(process.env.GOOGLE_DRIVE_API_KEY || '').trim();
}

async function listChildrenApi(parentId) {
  const key = apiKey();
  const headers = await authHeaders();
  if (!key && !headers.Authorization) return null;
  const files = [];
  let pageToken = '';
  do {
    const u = new URL('https://www.googleapis.com/drive/v3/files');
    u.searchParams.set('q', "'" + parentId.replace(/'/g, '') + "' in parents and trashed = false");
    u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,modifiedTime)');
    u.searchParams.set('pageSize', '1000');
    u.searchParams.set('supportsAllDrives', 'true');
    u.searchParams.set('includeItemsFromAllDrives', 'true');
    if (key) u.searchParams.set('key', key);
    if (pageToken) u.searchParams.set('pageToken', pageToken);
    const r = await fetch(u, { headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = (j.error && j.error.message) || ('Drive API ' + r.status);
      const e = new Error(err);
      e.status = r.status;
      e.private = r.status === 401 || r.status === 403 || r.status === 404;
      throw e;
    }
    for (const f of j.files || []) files.push(f);
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return files;
}

function decodeHtml(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function parsePublicFolder(html) {
  const files = [];
  const seen = new Set();
  const add = (id, name, mimeType) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    files.push({ id, name: decodeHtml(name).trim(), mimeType: mimeType || mimeFromName(name) });
  };
  let m;
  const fileRe = /\/file\/d\/([\w-]{10,})\/[^"']*["'][^>]*>([^<]{1,220})</g;
  while ((m = fileRe.exec(html))) add(m[1], m[2]);
  const folderRe = /\/drive\/folders\/([\w-]{10,})[^"']*["'][^>]*>([^<]{1,220})</g;
  while ((m = folderRe.exec(html))) add(m[1], m[2], FOLDER_MIME);
  const dataRe = /data-id="([\w-]{10,})"[^>]*>[\s\S]{0,500}?flip-entry-title">([^<]+)</g;
  while ((m = dataRe.exec(html))) add(m[1], m[2]);
  return files;
}

async function listChildrenPublic(parentId) {
  const urls = [
    'https://drive.google.com/embeddedfolderview?id=' + encodeURIComponent(parentId) + '#list',
    'https://drive.google.com/drive/folders/' + encodeURIComponent(parentId),
  ];
  for (const url of urls) {
    const r = await fetch(url, { headers: { 'User-Agent': ua(), 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow' });
    const text = await r.text();
    if (r.status === 401 || r.status === 403 || /accounts\.google\.com\/.*ServiceLogin/i.test(r.url)) continue;
    const files = parsePublicFolder(text);
    if (files.length) return files;
  }
  return [];
}

async function listChildren(parentId) {
  try {
    const api = await listChildrenApi(parentId);
    if (api) return { files: api, via: 'api' };
  } catch (e) {
    if (!e.private) throw e;
  }
  const files = await listChildrenPublic(parentId);
  return { files, via: 'public' };
}

async function walkFolder(rootId, onProgress) {
  const files = [];
  const queue = [{ id: rootId, path: [] }];
  const seen = new Set();
  let folders = 0;
  while (queue.length) {
    const batch = queue.splice(0, 4);
    const listed = await Promise.all(batch.map(async node => {
      if (seen.has(node.id)) return { node, files: [] };
      seen.add(node.id);
      const got = await listChildren(node.id);
      return { node, files: got.files || [] };
    }));
    for (const { node, files: kids } of listed) {
      folders++;
      for (const f of kids) {
        const mime = f.mimeType || mimeFromName(f.name);
        if (mime === FOLDER_MIME) queue.push({ id: f.id, path: node.path.concat(f.name) });
        else files.push({ ...f, mimeType: mime, path: node.path.concat(f.name) });
      }
      if (onProgress) onProgress({ folders, files: files.length, queued: queue.length });
    }
    if (folders > 8000 || files.length > 40000) break;
  }
  return files;
}

function cleanLabel(s) {
  return String(s || '')
    .replace(/\.(mp3|m4a|flac|ogg|wav|aac)$/i, '')
    .replace(/\s*@\s*\d+\s*(kbps)?/ig, '')
    .replace(/\s*\[[^\]]*(discography|edition|remaster)[^\]]*\]/ig, '')
    .replace(/\s*complete discography.*$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s]*[-–—]+[\s]*$/g, '')
    .trim();
}

function yearFrom(text) {
  const m = String(text || '').match(/\b((?:19|20)\d{2})\b/);
  return m ? Number(m[1]) : 0;
}

function restAfterPrefix(name, prefix) {
  return String(name || '').slice(String(prefix || '').length);
}

function hasUsableRest(rest) {
  return !!String(rest || '').replace(/\.(mp3|m4a|flac|ogg|wav|aac)$/i, '').trim();
}

function looksLikeArtistTitle(text) {
  return /\s[-–—]\s/.test(String(text || ''));
}

function matchTrackPrefix(name) {
  const s = String(name || '');
  const candidates = [
    // [01] Artist / (01) Artist
    s.match(/^\s*[\(\[]\s*(\d{1,4})\s*[\)\]](?:\s*[.)\]_])?\s*/),
    // 1-01. Artist / 01-02) Artist
    s.match(/^\s*\d{1,2}\s*-\s*(\d{1,3})\s*[.)\]_]\s*/),
    // 1-01 - Artist - Title
    s.match(/^\s*\d{1,2}\s*-\s*(\d{1,3})\s+[-–—]\s+/),
    // 0001. Artist / 01) Artist / 01_Artist
    s.match(/^\s*(\d{1,4})\s*[.)\]_]\s*/),
    // Zero-padded 01 - Artist / 001 – Artist
    s.match(/^\s*(0\d{1,3})\s*[-–—]\s+/),
    // Unpadded 1 - Artist - Title, but not "311 - Down" or "50 Cent - ..."
    s.match(/^\s*(\d{1,4})\s+[-–—]\s+/),
    // Zero-padded index plus whitespace: 01 Queen / 001 Queen / 0102 Nirvana
    s.match(/^\s*(0\d{1,3})\s+/),
  ];
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    if (!m) continue;
    const rest = restAfterPrefix(s, m[0]);
    if (!hasUsableRest(rest)) continue;
    // Unpadded "N - …" is a track index only when the remainder is still Artist - Title.
    if (i === 5 && !looksLikeArtistTitle(rest)) continue;
    return { track: Number(m[1]), rest, prefix: m[0] };
  }
  return null;
}

function parseTrackNumber(name) {
  const matched = matchTrackPrefix(name);
  return matched ? matched.track : 0;
}

function stripTrackPrefix(name) {
  let s = String(name || '');
  const first = matchTrackPrefix(s);
  if (first) s = first.rest;
  s = cleanLabel(s);
  const second = matchTrackPrefix(s);
  if (second && String(second.rest).trim()) s = cleanLabel(second.rest);
  return s;
}

function cleanArtist(s) {
  const cleaned = stripTrackPrefix(s);
  return cleaned || cleanLabel(s);
}

function parseArtistTitle(filename) {
  const base = stripTrackPrefix(filename);
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: cleanArtist(m[1]), title: cleanLabel(m[2]) };
  return { artist: '', title: base };
}

function pickCover(images) {
  if (!images.length) return null;
  return images.find(f => COVER_NAMES.test(f.name)) || images.find(f => IMAGE_RE.test(f.name)) || images[0];
}

function buildLibrary(files) {
  const byDir = new Map();
  for (const f of files) {
    const parts = f.path || [f.name];
    const dir = parts.slice(0, -1).join('/');
    if (!byDir.has(dir)) byDir.set(dir, { audio: [], images: [], path: parts.slice(0, -1) });
    const bucket = byDir.get(dir);
    if (AUDIO_RE.test(f.name) || /^audio\//i.test(f.mimeType || '')) bucket.audio.push(f);
    else if (IMAGE_RE.test(f.name) || /^image\//i.test(f.mimeType || '')) bucket.images.push(f);
  }

  const albums = [];
  const tracks = [];
  for (const [dir, bucket] of byDir) {
    if (!bucket.audio.length) continue;
    const folders = bucket.path;
    const cover = pickCover(bucket.images);
    let artist = 'Unknown Artist';
    let album = 'Singles';
    let genre = 'Library';
    let year = 0;
    if (folders.length >= 2) {
      artist = cleanArtist(folders[folders.length - 2]) || artist;
      album = cleanLabel(folders[folders.length - 1]) || album;
      year = yearFrom(folders[folders.length - 1]) || yearFrom(folders[folders.length - 2]);
      if (folders.length >= 3) genre = cleanLabel(folders[0]) || genre;
    } else if (folders.length === 1) {
      const folder = cleanArtist(folders[0]);
      year = yearFrom(folders[0]);
      if (year && /[-–]/.test(folders[0])) {
        album = cleanLabel(folders[0].replace(/^\s*(?:19|20)\d{2}\s*[-–.]\s*/, '')) || folder;
        artist = folder;
      } else {
        artist = folder || artist;
        album = folder || album;
      }
    }
    const albumId = 'alb-' + crypto.createHash('sha1').update(dir || album).digest('hex').slice(0, 12);
    const albumTracks = [];
    bucket.audio.sort((a, b) => (parseTrackNumber(a.name) - parseTrackNumber(b.name)) || a.name.localeCompare(b.name));
    bucket.audio.forEach((f, i) => {
      const parsed = parseArtistTitle(f.name);
      const trackArtist = cleanArtist(parsed.artist || artist) || artist;
      const title = parsed.title || stripTrackPrefix(f.name) || f.name;
      const track = {
        id: 'trk-' + f.id,
        driveId: f.id,
        title,
        artist: trackArtist,
        album,
        albumId,
        track: parseTrackNumber(f.name) || (i + 1),
        year: year || yearFrom(f.name),
        genre,
        duration: 0,
        source: 'drive',
        mimeType: f.mimeType || mimeFromName(f.name),
        size: Number(f.size) || 0,
        url: '/api/jukebox/stream/' + f.id,
        cover: cover ? '/api/jukebox/stream/' + cover.id : '/api/jukebox/cover/' + albumId + '.svg',
      };
      tracks.push(track);
      albumTracks.push(track.id);
      if (!artist || artist === 'Unknown Artist') artist = trackArtist;
    });
    albums.push({
      id: albumId,
      title: album,
      artist,
      year,
      genre,
      cover: cover ? '/api/jukebox/stream/' + cover.id : '/api/jukebox/cover/' + albumId + '.svg',
      trackCount: albumTracks.length,
      tracks: albumTracks,
      hue: Math.abs(crypto.createHash('sha1').update(albumId).digest()[0] * 7) % 360,
    });
  }
  albums.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
  return { albums, tracks };
}

function coverSvg(album) {
  const h = album.hue || 28;
  const title = String(album.title || 'Album').slice(0, 22);
  const artist = String(album.artist || '').slice(0, 24);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="hsl(${h},70%,22%)"/>
  <circle cx="256" cy="220" r="120" fill="none" stroke="#ffcc66" stroke-width="12"/>
  <circle cx="256" cy="220" r="26" fill="#140800"/>
  <text x="256" y="400" text-anchor="middle" fill="#fff4d0" font-family="Georgia,serif" font-size="32">${esc(title)}</text>
  <text x="256" y="444" text-anchor="middle" fill="#ffd27a" font-family="Arial,sans-serif" font-size="20">${esc(artist)}</text>
</svg>`;
}

async function driveFetch(fileId, range) {
  const id = safeFileId(fileId);
  if (!id) return null;
  const headers = await authHeaders();
  if (range) headers.Range = range;
  const key = apiKey();
  const urls = [];
  if (key || headers.Authorization) {
    const u = new URL('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id));
    u.searchParams.set('alt', 'media');
    u.searchParams.set('supportsAllDrives', 'true');
    if (key) u.searchParams.set('key', key);
    urls.push(u.toString());
  }
  urls.push('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id));
  urls.push('https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t');
  let last = null;
  for (const url of urls) {
    const r = await fetch(url, { headers, redirect: 'follow' });
    last = r;
    const ctype = r.headers.get('content-type') || '';
    if (r.ok && !/text\/html/i.test(ctype)) return r;
    if (r.status === 206) return r;
  }
  return last;
}

async function indexLibrary(onProgress) {
  const id = folderId();
  const folderUrl = 'https://drive.google.com/drive/folders/' + id;
  const hasKey = !!apiKey();
  const hasAuth = !!(process.env.GOOGLE_DRIVE_ACCESS_TOKEN || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT);
  try {
    const files = await walkFolder(id, onProgress);
    const lib = buildLibrary(files);
    const privateFolder = !lib.tracks.length;
    return {
      ok: 1,
      folderId: id,
      folderUrl,
      hasKey,
      hasAuth,
      private: privateFolder,
      files: files.length,
      ...lib,
      note: lib.tracks.length
        ? ('Indexed ' + lib.tracks.length + ' track(s) from Google Drive.')
        : (hasKey || hasAuth
          ? 'No audio tracks were found yet. Share Jukebox Music as Anyone with the link can view, then tap Rescan Google Drive.'
          : 'Set GOOGLE_DRIVE_API_KEY and share the Jukebox Music folder as Anyone with the link can view.'),
    };
  } catch (e) {
    return {
      ok: 0,
      folderId: id,
      folderUrl,
      hasKey,
      hasAuth,
      private: !!e.private,
      files: 0,
      albums: [],
      tracks: [],
      note: e.message || 'Google Drive scan failed.',
      error: e.message,
    };
  }
}

module.exports = {
  DEFAULT_FOLDER_ID, folderId, safeFileId, mimeFromName, indexLibrary, driveFetch, coverSvg, AUDIO_RE,
  cleanLabel, cleanArtist, parseArtistTitle, parseTrackNumber, stripTrackPrefix, buildLibrary,
};
