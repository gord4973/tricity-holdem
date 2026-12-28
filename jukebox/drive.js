'use strict';
// Recursive Google Drive indexer + Range-capable streaming proxy for the Jukebox Music folder.
const crypto = require('crypto');

const DEFAULT_FOLDER_ID = '12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E';
const AUDIO_EXT = 'mp3|m4a|aac|flac|ogg|oga|wav|opus|wma|webm|aiff?|mp4|caf';
const AUDIO_RE = new RegExp('\\.(' + AUDIO_EXT + ')$', 'i');
const PLAYLIST_RE = /\.(m3u8?|pls)$/i;
const PLAYLIST_MIME_RE = /mpegurl|scpls|x-mpegurl|x-scpls|audio\/playlist/i;
const IMAGE_RE = /\.(jpe?g|png|webp|gif)$/i;
const COVER_NAMES = /^(cover|folder|front|album|artwork)\.(jpe?g|png|webp)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const AUDIO_EXT_RE = new RegExp('\\.(' + AUDIO_EXT + ')$', 'i');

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
  if (n.endsWith('.m4a') || n.endsWith('.aac') || n.endsWith('.mp4')) return 'audio/mp4';
  if (n.endsWith('.flac')) return 'audio/flac';
  if (n.endsWith('.ogg') || n.endsWith('.oga') || n.endsWith('.opus')) return 'audio/ogg';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (n.endsWith('.wma')) return 'audio/x-ms-wma';
  if (n.endsWith('.webm')) return 'audio/webm';
  if (n.endsWith('.aif') || n.endsWith('.aiff')) return 'audio/aiff';
  if (n.endsWith('.m3u') || n.endsWith('.m3u8')) return 'audio/x-mpegurl';
  if (n.endsWith('.pls')) return 'audio/x-scpls';
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

function isPlaylistFile(file) {
  const name = String(file && file.name != null ? file.name : file || '');
  const mime = String(file && file.mimeType || '');
  if (PLAYLIST_RE.test(name)) return true;
  if (PLAYLIST_MIME_RE.test(mime) && !AUDIO_RE.test(name)) return true;
  return false;
}

function isAudioFile(file) {
  if (!file) return false;
  const name = String(file.name || '');
  const mime = String(file.mimeType || '');
  if (isPlaylistFile(file)) return false;
  if (AUDIO_RE.test(name)) return true;
  if (/\.[a-z0-9]{2,5}$/i.test(name)) return false;
  return /^audio\//i.test(mime) && !PLAYLIST_MIME_RE.test(mime);
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

let tokenCache = { token: '', exp: 0 };
let refreshCache = { token: '', exp: 0 };

function envTrim(name, env) {
  const src = env || process.env;
  return String(src[name] || '').trim();
}

function refreshTokenConfigured(env) {
  return !!(envTrim('GOOGLE_DRIVE_REFRESH_TOKEN', env) && envTrim('GOOGLE_DRIVE_CLIENT_ID', env) && envTrim('GOOGLE_DRIVE_CLIENT_SECRET', env));
}

function hasAuth(env) {
  return !!(
    envTrim('GOOGLE_DRIVE_ACCESS_TOKEN', env)
    || envTrim('GOOGLE_SERVICE_ACCOUNT_JSON', env)
    || envTrim('GOOGLE_DRIVE_SERVICE_ACCOUNT', env)
    || refreshTokenConfigured(env)
  );
}

function resetAuthCache() {
  tokenCache = { token: '', exp: 0 };
  refreshCache = { token: '', exp: 0 };
}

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

async function refreshTokenAccess() {
  if (!refreshTokenConfigured()) return '';
  if (refreshCache.token && Date.now() < refreshCache.exp - 60000) return refreshCache.token;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: envTrim('GOOGLE_DRIVE_REFRESH_TOKEN'),
    client_id: envTrim('GOOGLE_DRIVE_CLIENT_ID'),
    client_secret: envTrim('GOOGLE_DRIVE_CLIENT_SECRET'),
  });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) return '';
  refreshCache = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return refreshCache.token;
}

async function bearerToken() {
  const refreshed = await refreshTokenAccess();
  if (refreshed) return refreshed;
  const service = await serviceAccountToken();
  if (service) return service;
  return envTrim('GOOGLE_DRIVE_ACCESS_TOKEN');
}

async function authHeaders() {
  const headers = { 'User-Agent': ua() };
  const bearer = await bearerToken();
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  return headers;
}

function apiKey() {
  return String(process.env.GOOGLE_DRIVE_API_KEY || '').trim();
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function yieldTick() {
  return new Promise(resolve => setImmediate(resolve));
}

function createYielder(budgetMs, everyN) {
  const budget = Math.max(8, Number(budgetMs) || 16);
  const batch = Math.max(50, Number(everyN) || 200);
  let slice = Date.now();
  let count = 0;
  return async function yieldIfNeeded(force) {
    count += 1;
    if (!force && count < batch && Date.now() - slice < budget) return;
    count = 0;
    await yieldTick();
    slice = Date.now();
  };
}

function slimDriveFile(file) {
  if (!file) return { id: '', name: '', mimeType: 'application/octet-stream', size: 0 };
  const name = String(file.name || '');
  return {
    id: String(file.id || ''),
    name,
    mimeType: file.mimeType || mimeFromName(name),
    size: Number(file.size) || 0,
  };
}

async function sortAsync(items, compare) {
  const list = items || [];
  if (list.length < 2) return list;
  let src = list;
  let dst = list.slice();
  for (let width = 1; width < list.length; width *= 2) {
    for (let i = 0; i < list.length; i += 2 * width) {
      const mid = Math.min(i + width, list.length);
      const end = Math.min(i + 2 * width, list.length);
      let left = i;
      let right = mid;
      let out = i;
      while (left < mid && right < end) {
        dst[out++] = compare(src[left], src[right]) <= 0 ? src[left++] : src[right++];
      }
      while (left < mid) dst[out++] = src[left++];
      while (right < end) dst[out++] = src[right++];
    }
    const swap = src;
    src = dst;
    dst = swap;
    await yieldTick();
  }
  if (src !== list) {
    for (let i = 0; i < list.length; i++) list[i] = src[i];
  }
  return list;
}

async function stringifyJsonAsync(value) {
  if (Array.isArray(value)) {
    const parts = ['['];
    for (let i = 0; i < value.length; i++) {
      if (i) parts.push(',');
      parts.push(JSON.stringify(value[i]));
      if (i && i % 200 === 0) await yieldTick();
    }
    parts.push(']');
    return parts.join('');
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    const parts = ['{'];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i) parts.push(',');
      parts.push(JSON.stringify(key) + ':');
      const child = value[key];
      parts.push(Array.isArray(child) ? await stringifyJsonAsync(child) : JSON.stringify(child));
      if (i && i % 8 === 0) await yieldTick();
    }
    parts.push('}');
    return parts.join('');
  }
  return JSON.stringify(value);
}

function isTransientDriveError(status, message) {
  const code = Number(status) || 0;
  if (code === 429 || code >= 500) return true;
  return /internal error|backend error|rate limit|quota|timeout|unavailable|temporarily/i.test(String(message || ''));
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
    // Drive rejects a Bearer token combined with an API key from a different project.
    if (key && !headers.Authorization) u.searchParams.set('key', key);
    if (pageToken) u.searchParams.set('pageToken', pageToken);
    let lastErr = null;
    let page = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch(u, { headers });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          const err = (j.error && j.error.message) || ('Drive API ' + r.status);
          const e = new Error(err);
          e.status = r.status;
          e.private = r.status === 401 || r.status === 403 || r.status === 404;
          e.transient = isTransientDriveError(r.status, err);
          throw e;
        }
        page = j;
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        const transient = e.transient || isTransientDriveError(e.status, e.message);
        if (!transient || attempt === 3) throw e;
        await sleep(250 * Math.pow(2, attempt));
      }
    }
    if (lastErr) throw lastErr;
    for (const f of (page && page.files) || []) files.push(slimDriveFile(f));
    pageToken = (page && page.nextPageToken) || '';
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
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': ua(), 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow' });
        const text = await r.text();
        if (r.status === 401 || r.status === 403 || /accounts\.google\.com\/.*ServiceLogin/i.test(r.url)) break;
        if (!r.ok && isTransientDriveError(r.status, text) && attempt < 2) {
          await sleep(250 * Math.pow(2, attempt));
          continue;
        }
        const files = parsePublicFolder(text);
        if (files.length) return files;
        break;
      } catch (e) {
        if (attempt === 2) break;
        await sleep(250 * Math.pow(2, attempt));
      }
    }
  }
  return [];
}

async function listChildren(parentId) {
  try {
    const api = await listChildrenApi(parentId);
    if (api) return { files: api, via: 'api' };
  } catch (e) {
    // Retry already happened for transient API errors. Fall back to the public
    // folder listing on auth failures and on remaining 5xx / Internal Error.
  }
  const files = await listChildrenPublic(parentId);
  return { files, via: 'public' };
}

async function walkFolder(rootId, onProgress) {
  const files = [];
  const queue = [{ id: rootId, path: [] }];
  const seen = new Set();
  let folders = 0;
  if (onProgress) onProgress({ folders, files: files.length, queued: queue.length });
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
        const slim = slimDriveFile(f);
        if (slim.mimeType === FOLDER_MIME) queue.push({ id: slim.id, path: node.path.concat(slim.name) });
        else files.push({ ...slim, path: node.path.concat(slim.name) });
      }
      if (onProgress) onProgress({ folders, files: files.length, queued: queue.length });
      if (files.length && files.length % 200 === 0) await yieldTick();
    }
    await yieldTick();
    if (folders > 8000 || files.length > 40000) break;
  }
  return files;
}

function stripLeadingSeparators(s) {
  let out = String(s || '').trim();
  for (let i = 0; i < 6; i++) {
    const next = out
      .replace(/^[-–—•]+\s*/, '')
      .replace(/^\.(?!\.)\s*/, '')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function cleanLabel(s) {
  return stripLeadingSeparators(
    String(s || '')
      .replace(AUDIO_EXT_RE, '')
      .replace(/\s*@\s*\d+\s*(kbps)?/ig, '')
      .replace(/\s*\[[^\]]*(discography|edition|remaster)[^\]]*\]/ig, '')
      .replace(/\s*complete discography.*$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[\s]*[-–—]+[\s]*$/g, '')
      .trim(),
  );
}

function yearFrom(text) {
  const m = String(text || '').match(/\b((?:19|20)\d{2})\b/);
  return m ? Number(m[1]) : 0;
}

function parseBareYear(text) {
  const m = String(text || '').trim().match(/^((?:19|20)\d{2})$/);
  if (!m) return 0;
  const year = Number(m[1]);
  return year >= 1900 && year <= 2099 ? year : 0;
}

function hasYearRange(text) {
  return /(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}/.test(String(text || ''));
}

function isCollectionFolder(name) {
  const s = String(name || '');
  if (!s.trim()) return false;
  if (hasYearRange(s)) return true;
  return /\b(billboard|top\s*\d+|hits|now that'?s|best of|junos?|grammys?|greatest albums|rolling stone|compilations?)\b/i.test(s);
}

function isRankedCollectionFolder(name) {
  const s = String(name || '');
  return /\b(rolling stone|greatest albums|ranked|top\s*\d+)\b/i.test(s) || /\b500\b/.test(s);
}

function stripTrailingYearRange(name) {
  return String(name || '')
    .replace(/\s*[\(\[]?\s*(?:of\s+)?(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}\s*[\)\]]?\s*$/ig, '')
    .replace(/\s+of\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripRankPrefix(title) {
  let s = String(title || '').trim();
  s = s.replace(/^\d{1,4}\s*#\s*/, '').trim();
  const numbered = s.match(/^\d{1,3}\.\s+(.+)$/);
  if (numbered && String(numbered[1] || '').trim()) s = String(numbered[1]).trim();
  return s;
}

function looksLikeArtistFolder(name) {
  const cleaned = cleanArtist(name) || cleanLabel(name);
  if (!cleaned) return false;
  if (isCompilationArtist(cleaned)) return false;
  if (isCollectionFolder(name) || isCollectionFolder(cleaned)) return false;
  if (isRankedCollectionFolder(name) || isRankedCollectionFolder(cleaned)) return false;
  return true;
}

const KEEP_YEAR_ALBUM_REST = /^(juno awards|hits|top|billboard|volume)\b/i;

function parseLeadingYearTitle(title, opts) {
  const s = String(title || '').trim();
  const parentIsArtist = !!(opts && opts.parentIsArtist);
  let m = s.match(/^[\[\(]\s*((?:19|20)\d{2})\s*[\]\)]\s+(.+)$/);
  if (!m) m = s.match(/^((?:19|20)\d{2})\s*[-–—.]\s+(.+)$/);
  if (m && String(m[2] || '').trim()) return { year: Number(m[1]), title: String(m[2]).trim() };
  m = s.match(/^((?:19|20)\d{2})\s+(.+)$/);
  if (m && parentIsArtist) {
    const rest = String(m[2] || '').trim();
    if (rest && !KEEP_YEAR_ALBUM_REST.test(rest)) return { year: Number(m[1]), title: rest };
  }
  return null;
}

function splitRankedAlbumArtist(name) {
  const s = String(name || '').trim();
  const idx = Math.max(s.lastIndexOf(' - '), s.lastIndexOf(' – '), s.lastIndexOf(' — '));
  if (idx < 1) return null;
  const title = s.slice(0, idx).trim();
  const artist = s.slice(idx + 3).trim();
  if (!title || !artist) return null;
  return { title, artist };
}

function collectionAlbumTitle(parent, year) {
  const raw = cleanLabel(parent) || String(parent || '').trim();
  const base = stripTrailingYearRange(raw) || raw;
  return (base + ' ' + year).replace(/\s+/g, ' ').trim();
}

function escapeRegExp(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function filenamePrefixLabels(folders, album, year) {
  const labels = [];
  const add = value => {
    const label = cleanLabel(value) || String(value || '').trim();
    if (label && !labels.includes(label)) labels.push(label);
  };
  for (const folder of folders || []) add(folder);
  add(album);
  const parent = folders && folders.length >= 2 ? folders[folders.length - 2] : (folders && folders[0]) || '';
  if (parent && year) {
    const base = stripTrailingYearRange(cleanLabel(parent) || parent);
    add(base + ' Of ' + year);
    add(base + ' ' + year);
  }
  return labels;
}

function stripFilenameAlbumPrefix(filename, labels) {
  const raw = String(filename || '');
  const extMatch = raw.match(AUDIO_EXT_RE);
  const ext = extMatch ? extMatch[0] : '';
  let name = ext ? raw.slice(0, -ext.length) : raw;
  const sorted = (labels || []).slice().sort((a, b) => String(b).length - String(a).length);
  for (const label of sorted) {
    if (!label || String(label).length < 4) continue;
    const re = new RegExp('^' + escapeRegExp(label) + '\\s*[-–—]\\s+', 'i');
    if (re.test(name)) {
      name = name.replace(re, '');
      break;
    }
  }
  return name + ext;
}

function compareLibraryText(a, b) {
  return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

function normalizeAlbumFolder(folderName, parentName) {
  const parentRaw = String(parentName || '');
  const parent = cleanArtist(parentRaw) || cleanLabel(parentRaw) || parentRaw.trim();
  let title = cleanLabel(folderName) || String(folderName || '').trim();
  title = stripRankPrefix(title) || title;
  const disc = parseDiscLabel(title);
  if (disc.title) title = disc.title;

  const bareYear = parseBareYear(title);
  if (bareYear && parentRaw && isCollectionFolder(parentRaw)) {
    return {
      title: collectionAlbumTitle(parentRaw, bareYear),
      artist: 'Various Artists',
      year: bareYear,
      disc: disc.disc || 0,
      collection: true,
    };
  }

  let year = 0;
  const leading = parseLeadingYearTitle(title, { parentIsArtist: looksLikeArtistFolder(parentRaw) });
  if (leading) {
    year = leading.year;
    title = leading.title;
  } else {
    year = yearFrom(title) || yearFrom(parentRaw);
  }

  let artist = '';
  if (parentRaw && (isRankedCollectionFolder(parentRaw) || isRankedCollectionFolder(parent))) {
    const split = splitRankedAlbumArtist(title);
    if (split) {
      title = split.title;
      artist = split.artist;
      if (!year) year = yearFrom(title);
    }
  }

  return {
    title: displayAlbumTitle(title) || title,
    artist,
    year,
    disc: disc.disc || 0,
    collection: false,
  };
}

function restAfterPrefix(name, prefix) {
  return String(name || '').slice(String(prefix || '').length);
}

function hasUsableRest(rest) {
  return !!String(rest || '').replace(AUDIO_EXT_RE, '').trim();
}

function looksLikeArtistTitle(text) {
  return /\s[-–—]\s/.test(String(text || ''));
}

function matchTrackPrefix(name) {
  const s = String(name || '');
  const candidates = [
    // [01] Artist / (01) Artist
    s.match(/^\s*[\(\[]\s*(\d{1,4})\s*[\)\]](?:\s*[.)\]_])?\s*/),
    // CD1 - 03 Title / Disc 1 - 03 Artist
    s.match(/^\s*(?:cd|disc|disk)\s*[-.]?\s*\d{1,2}\s*(?:[-–—._:]\s*|\s+)(\d{1,3})(?:\s*[-–—._:)]\s*|\s+)/i),
    // 1-01. Artist / 01-02) Artist
    s.match(/^\s*\d{1,2}\s*-\s*(\d{1,3})\s*[.)\]_]\s*/),
    // 1-01 - Artist - Title
    s.match(/^\s*\d{1,2}\s*-\s*(\d{1,3})\s+[-–—]\s+/),
    // 1-01 Title / 2-03 Poison
    s.match(/^\s*\d{1,2}\s*-\s*(\d{1,3})\s+(?=[A-Za-z])/),
    // 0001. Artist / 01) Artist / 01_Artist
    s.match(/^\s*(\d{1,4})\s*[.)\]_]\s*/),
    // Zero-padded 01 - Artist / 001 – Artist
    s.match(/^\s*(0\d{1,3})\s*[-–—]\s+/),
    // Unpadded 1-2 digit track index: "10 - Title" or "10 - Artist - Title"
    s.match(/^\s*(\d{1,2})\s+[-–—]\s+/),
    // Unpadded 3-4 digit "100 - Artist - Title", but not "311 - Down"
    s.match(/^\s*(\d{3,4})\s+[-–—]\s+/),
    // Zero-padded index plus whitespace: 01 Queen / 001 Queen / 0102 Nirvana
    s.match(/^\s*(0\d{1,3})\s+/),
  ];
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    if (!m) continue;
    const rest = restAfterPrefix(s, m[0]);
    if (!hasUsableRest(rest)) continue;
    // Unpadded 3-4 digit "N - …" is a track index only when the remainder is still Artist - Title.
    if (i === 8 && !looksLikeArtistTitle(rest)) continue;
    return { track: Number(m[1]), rest, prefix: m[0] };
  }
  return null;
}

function isBareTrackNumber(s) {
  return /^\d{1,2}$/.test(String(s || '').trim());
}

function stripLeadingCollectionLabel(name) {
  const s = String(name || '');
  const m = s.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m && isCollectionFolder(m[1]) && String(m[2] || '').trim()) return m[2];
  return s;
}

function parseTrackNumber(name) {
  const matched = matchTrackPrefix(stripLeadingCollectionLabel(name));
  return matched ? matched.track : 0;
}

function stripTrackPrefix(name) {
  let s = stripLeadingCollectionLabel(name);
  const first = matchTrackPrefix(s);
  if (first) s = first.rest;
  s = cleanLabel(s);
  const second = matchTrackPrefix(s);
  if (second && String(second.rest).trim()) s = cleanLabel(second.rest);
  return s;
}

function cleanTitle(title) {
  const cleaned = stripTrackPrefix(title) || cleanLabel(title);
  return stripLeadingSeparators(cleaned) || cleaned;
}

const NUMERIC_ARTIST_ALLOWLIST = [
  '10 cc', '10cc', '4 non blondes', '4 strings', '4pm', '5 seconds of summer', '5th dimension',
  '7 skies', '7 mile', "7 o'clock news", '8 wonders', '8th day', '2pac', '2 unlimited',
  '2 live crew', '2 chainz', '2 pistols', '2 players', '3 doors down', '3oh!3', '3lw', '3t',
  '3rd moon', '38 special', '50 cent', '69 boyz', '98 degrees', '10,000 maniacs', '10000 maniacs',
  '10 years', '21 pilots', '21 savage', '311', '411', '702', '808 state', '999',
  '1910 fruitgum company', '30 seconds to mars', '112', '5000 volts', '70s', '12 flake',
  '20 fingers', '100 proof aged in soul', '1968', '2 unlimited',
];

const NUMERIC_ARTIST_KEYS = NUMERIC_ARTIST_ALLOWLIST
  .map(name => String(name).trim().toLowerCase().replace(/\s+/g, ' '))
  .sort((a, b) => b.length - a.length);

const ARTIST_ACRONYMS = new Map([
  ['abba', 'ABBA'], ['ac/dc', 'AC/DC'], ['acdc', 'AC/DC'], ['inxs', 'INXS'], ['rem', 'REM'],
  ['r.e.m.', 'R.E.M.'], ['tlc', 'TLC'], ['zz top', 'ZZ Top'], ['nwa', 'NWA'], ['n.w.a.', 'N.W.A.'],
  ['elo', 'ELO'], ['ub40', 'UB40'], ['10 cc', '10 CC'], ['10cc', '10cc'], ['3oh!3', '3OH!3'],
  ['2pac', '2Pac'], ['4pm', '4PM'],
]);

function numericArtistKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function startsWithChartToken(name) {
  const s = String(name || '').trim();
  return /^[\(\[\d]/.test(s) || /^(?:cd|disc|disk)\b/i.test(s);
}

function isKnownNumericArtist(name) {
  const key = numericArtistKey(name);
  if (!key || !/^\d/.test(key)) return false;
  for (const allowed of NUMERIC_ARTIST_KEYS) {
    if (key === allowed) return true;
    if (!key.startsWith(allowed)) continue;
    const rest = key.slice(allowed.length);
    if (!rest) return true;
    if (/^[\s,&+/]/.test(rest) || /^(?:\s+)?(?:ft|feat|featuring|and|with|vs|x)\b/.test(rest)) return true;
  }
  return false;
}

function stripGluedChartPrefix(name) {
  let s = String(name || '').trim();
  if (!startsWithChartToken(s) && !/^[-–—.•]/.test(s)) return stripLeadingSeparators(s);
  for (let i = 0; i < 3; i++) {
    let next = s;
    let m = next.match(/^[\(\[]\s*\d{1,4}\s*[\)\]]\s*[-–—._:]?\s*(.+)$/);
    if (m && /[A-Za-z]/.test(m[1])) next = m[1].trim();
    m = next.match(/^(?:cd|disc|disk)\s*[-.]?\s*\d{1,2}\s*(?:[-–—._:]\s*|\s+)\d{1,3}\s*[-–—._:]*\s*(.+)$/i);
    if (m && /[A-Za-z]/.test(m[1])) next = m[1].trim();
    m = next.match(/^\d{1,2}\s*[-_.]\s*\d{1,3}\s*[-–—._:)]*\s*(.+)$/);
    if (m && /[A-Za-z]/.test(m[1])) next = m[1].trim();
    m = next.match(/^(?:0\d{1,3}|\d{2,4})\s*[-–—._:]+\s*(?=[A-Za-z])(.+)$/);
    if (m && /[A-Za-z]/.test(m[1]) && !isKnownNumericArtist(s)) next = m[1].trim();
    next = stripLeadingSeparators(next);
    if (next === s) break;
    s = next;
  }
  return s;
}

function stripThreeDigitArtistPrefix(name) {
  const s = String(name || '').trim();
  if (!/^\d{3,4}\s+/.test(s) || isKnownNumericArtist(s)) return s;
  const m = s.match(/^(\d{3,4})\s+(.+)$/);
  if (!m) return s;
  const n = Number(m[1]);
  if (n >= 1900 && n <= 2035) return s;
  const rest = String(m[2] || '').trim();
  if (!rest || !/[A-Za-z]/.test(rest)) return s;
  if (/^(?:ft|feat|featuring)\b/i.test(rest)) return s;
  return rest;
}

function formatArtistName(name) {
  const raw = String(name || '').trim();
  if (!raw) return raw;
  const letters = raw.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
  if (!letters || letters !== letters.toLowerCase()) return raw;
  const whole = ARTIST_ACRONYMS.get(raw.toLowerCase());
  if (whole) return whole;
  return raw.split(/(\s+)/).map(part => {
    if (!part || /^\s+$/.test(part)) return part;
    const mapped = ARTIST_ACRONYMS.get(part.toLowerCase());
    if (mapped) return mapped;
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join('');
}

function cleanArtist(s) {
  const cleaned = stripTrackPrefix(s);
  let out = cleaned || cleanLabel(s);
  out = stripGluedChartPrefix(out);
  out = stripThreeDigitArtistPrefix(out);
  out = stripLeadingSeparators(out);
  if (isBareTrackNumber(out)) return '';
  return out;
}

function parseArtistTitle(filename) {
  const base = stripTrackPrefix(filename);
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) {
    const artist = cleanArtist(m[1]);
    const title = cleanTitle(m[2]);
    if (artist && isCollectionFolder(artist) && looksLikeArtistTitle(title)) {
      const inner = parseArtistTitle(title);
      if (inner.artist) return inner;
    }
    if (!artist) return { artist: '', title: title || cleanTitle(base) };
    return { artist, title };
  }
  return { artist: '', title: cleanTitle(base) };
}

function artistKey(name) {
  return String(name || '').trim().toLowerCase();
}

function artistCaseScore(name) {
  const s = String(name || '').trim();
  const letters = s.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
  if (!letters) return 0;
  if (letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return 1;
  if (letters === letters.toLowerCase()) return 2;
  return 3;
}

function preferArtistName(current, candidate) {
  if (!current) return candidate;
  if (!candidate) return current;
  const sc = artistCaseScore(current);
  const sn = artistCaseScore(candidate);
  if (sn !== sc) return sn > sc ? candidate : current;
  return current;
}

function isSpacedChartArtist(name) {
  const s = String(name || '').trim();
  if (!s || !/^\d{1,2}\s+\S/.test(s) || isKnownNumericArtist(s)) return false;
  return true;
}

function isCompilationContext(item, album) {
  const values = [
    item && item.album, item && item.genre, item && item.title, item && item.artist,
    album && album.title, album && album.artist, album && album.genre,
  ];
  for (const value of values) {
    const s = String(value || '').trim();
    if (!s) continue;
    if (isCompilationArtist(s) || isCollectionFolder(s) || isRankedCollectionFolder(s)) return true;
    if (/^(?:va|various)\b/i.test(s) || /\bva[-_]/i.test(s)) return true;
    if (/\b(top\s*\d+|billboard|hits|chart|now that'?s|ballads|disc|disk)\b/i.test(s)) return true;
    if (/^(?:19|20)\d{2}$/.test(s)) return true;
  }
  return false;
}

function albumLookup(albums) {
  return new Map((albums || []).map(album => [album.id, album]));
}

function collectKnownArtists(albums, tracks) {
  const known = new Set();
  const add = name => {
    const cleaned = String(name || '').trim();
    if (!cleaned || isSpacedChartArtist(cleaned) || isBareTrackNumber(cleaned)) return;
    known.add(artistKey(cleaned));
  };
  for (const item of tracks || []) add(item && item.artist);
  for (const item of albums || []) add(item && item.artist);
  return known;
}

function stripSpacedChartArtist(name, ctx) {
  const s = String(name || '').trim();
  if (!s || !/^\d{1,2}\s+\S/.test(s) || isKnownNumericArtist(s)) return s;
  const m = s.match(/^(\d{1,2})\s+(.+)$/);
  if (!m) return s;
  const rest = String(m[2] || '').trim();
  if (!rest || !/[A-Za-z0-9]/.test(rest)) return s;
  if (/^(?:ft|feat|featuring)\b/i.test(rest)) return s;
  if (isKnownNumericArtist(rest)) return rest;
  const restKey = artistKey(rest);
  if (ctx && ctx.knownArtists && ctx.knownArtists.has(restKey)) return rest;
  if (ctx && ctx.albumKeys && ctx.albumKeys.has(restKey)) return rest;
  if (ctx && ctx.compilation) return rest;
  return s;
}

function artistStripContext(item, albumsById, knownArtists) {
  const album = item && item.albumId && albumsById ? albumsById.get(item.albumId) : item;
  const albumKeys = new Set();
  const add = value => {
    const key = artistKey(value);
    if (key) albumKeys.add(key);
    const titled = artistKey(cleanTitle(value));
    if (titled) albumKeys.add(titled);
  };
  if (item) {
    add(item.album);
    add(item.title);
  }
  if (album) {
    add(album.title);
    add(album.artist);
  }
  return {
    knownArtists,
    albumKeys,
    compilation: isCompilationContext(item, album),
  };
}

function sanitizeTrackTitle(track) {
  if (!track) return;
  const cleaned = cleanTitle(track.title);
  if (cleaned) track.title = cleaned;
}

function sanitizeArtistName(item, albumsById, knownArtists) {
  if (!item) return;
  const cleaned = cleanArtist(item.artist);
  if (!cleaned) return;
  item.artist = stripSpacedChartArtist(cleaned, artistStripContext(item, albumsById, knownArtists));
}

function canonicalizeArtists(albums, tracks) {
  const albumsById = albumLookup(albums);
  for (const track of tracks || []) sanitizeTrackTitle(track);
  for (const item of tracks || []) {
    const cleaned = cleanArtist(item && item.artist);
    if (cleaned) item.artist = cleaned;
  }
  for (const item of albums || []) {
    const cleaned = cleanArtist(item && item.artist);
    if (cleaned) item.artist = cleaned;
  }
  const knownArtists = collectKnownArtists(albums, tracks);
  for (const item of tracks || []) sanitizeArtistName(item, albumsById, knownArtists);
  for (const item of albums || []) sanitizeArtistName(item, albumsById, knownArtists);
  const best = new Map();
  const consider = item => {
    const key = artistKey(item && item.artist);
    if (!key) return;
    best.set(key, preferArtistName(best.get(key), item.artist));
  };
  for (const item of tracks || []) consider(item);
  for (const item of albums || []) consider(item);
  const apply = item => {
    const key = artistKey(item && item.artist);
    if (key && best.has(key)) item.artist = formatArtistName(best.get(key));
  };
  for (const item of tracks || []) apply(item);
  for (const item of albums || []) apply(item);
  return best;
}

async function canonicalizeArtistsAsync(albums, tracks) {
  const yieldIfNeeded = createYielder(12, 80);
  const albumsById = albumLookup(albums);
  for (const track of tracks || []) {
    sanitizeTrackTitle(track);
    await yieldIfNeeded();
  }
  for (const item of tracks || []) {
    const cleaned = cleanArtist(item && item.artist);
    if (cleaned) item.artist = cleaned;
    await yieldIfNeeded();
  }
  for (const item of albums || []) {
    const cleaned = cleanArtist(item && item.artist);
    if (cleaned) item.artist = cleaned;
    await yieldIfNeeded();
  }
  const knownArtists = collectKnownArtists(albums, tracks);
  await yieldIfNeeded(true);
  for (const item of tracks || []) {
    sanitizeArtistName(item, albumsById, knownArtists);
    await yieldIfNeeded();
  }
  for (const item of albums || []) {
    sanitizeArtistName(item, albumsById, knownArtists);
    await yieldIfNeeded();
  }
  const best = new Map();
  const consider = item => {
    const key = artistKey(item && item.artist);
    if (!key) return;
    best.set(key, preferArtistName(best.get(key), item.artist));
  };
  for (const item of tracks || []) {
    consider(item);
    await yieldIfNeeded();
  }
  for (const item of albums || []) {
    consider(item);
    await yieldIfNeeded();
  }
  const apply = item => {
    const key = artistKey(item && item.artist);
    if (key && best.has(key)) item.artist = formatArtistName(best.get(key));
  };
  for (const item of tracks || []) {
    apply(item);
    await yieldIfNeeded();
  }
  for (const item of albums || []) {
    apply(item);
    await yieldIfNeeded();
  }
  return best;
}

function parseDiscLabel(name) {
  const s = String(name || '').trim();
  const only = s.match(/^(?:cd|disc|disk)\s*[-.]?\s*(\d{1,2})$/i);
  if (only) return { disc: Number(only[1]) || 0, title: '' };
  const onlyOf = s.match(/^(?:\(|\[)?\s*(?:(?:cd|disc|disk|part)\s*[-.]?\s*)?(\d{1,2})\s*of\s*\d{1,2}\s*(?:\)|\])?\s*$/i);
  if (onlyOf) return { disc: Number(onlyOf[1]) || 0, title: '' };
  const ofM = s.match(/^(.*?)(?:[\s._\-–—(\[]+)(?:(?:cd|disc|disk|part)\s*[-.]?\s*)?(\d{1,2})\s*of\s*\d{1,2}\s*[)\]]?\s*$/i);
  if (ofM && String(ofM[1] || '').trim()) {
    return { disc: Number(ofM[2]) || 0, title: String(ofM[1]).replace(/[\s._\-–—(\[]+$/, '').trim() };
  }
  const m = s.match(/^(.*?)(?:[\s._\-–—(\[]+)(?:cd|disc|disk)\s*[-.]?\s*(\d{1,2})\s*[)\]]?\s*$/i);
  if (m && String(m[1] || '').trim()) return { disc: Number(m[2]) || 0, title: String(m[1]).replace(/[\s._\-–—(\[]+$/, '').trim() };
  return { disc: 0, title: s };
}

function displayAlbumTitle(title) {
  const cleaned = stripRankPrefix(cleanLabel(title)) || cleanLabel(title);
  const parsed = parseDiscLabel(cleaned);
  return parsed.title || cleaned || String(title || '').trim();
}

function normalizeAlbumTitle(title) {
  return displayAlbumTitle(title)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTrackTitle(title) {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isCompilationArtist(artist) {
  const key = artistKey(artist);
  return !key || key === 'various artists' || key === 'various' || key === 'va' || key === 'library' || key === 'unknown artist';
}

const GENERIC_ALBUM_TITLES = new Set([
  'greatest hits', 'best of', 'anthology', 'live', 'gold', 'essentials',
  'collection', 'singles', 'unplugged', 'unknown album', 'hits',
]);

function isYearAlbumTitle(title) {
  return /^\d{4}$/.test(normalizeAlbumTitle(title));
}

function isGenericAlbumTitle(title) {
  const key = normalizeAlbumTitle(title);
  if (!key) return true;
  if (isYearAlbumTitle(title)) return true;
  if (GENERIC_ALBUM_TITLES.has(key) || GENERIC_ALBUM_TITLES.has(key.replace(/^the /, ''))) return true;
  return false;
}

function artistPhraseIn(haystack, needle) {
  const hay = ' ' + normalizeAlbumTitle(haystack) + ' ';
  const bit = ' ' + normalizeAlbumTitle(needle) + ' ';
  return bit.trim().length >= 3 && hay.includes(bit);
}

function albumIsCompilation(album, tracksById) {
  if (isCompilationArtist(album && album.artist)) return true;
  const artists = new Set();
  for (const id of (album && album.tracks) || []) {
    const track = tracksById.get(id);
    const key = artistKey(track && track.artist);
    if (key) artists.add(key);
  }
  return artists.size > 1;
}

function displayArtistName(key, tracks, albums) {
  let name = '';
  for (const item of tracks || []) {
    if (artistKey(item && item.artist) === key) name = preferArtistName(name, item.artist);
  }
  for (const item of albums || []) {
    if (artistKey(item && item.artist) === key) name = preferArtistName(name, item.artist);
  }
  return name;
}

function buildLibraryArtistIndex(tracks) {
  const libraryArtists = new Map();
  for (const track of tracks || []) {
    const key = artistKey(track && track.artist);
    if (!key || isCompilationArtist(track.artist)) continue;
    libraryArtists.set(key, preferArtistName(libraryArtists.get(key), track.artist));
  }
  return libraryArtists;
}

function pickMergedAlbumArtist(groupAlbums, albumTracks, allTracks, libraryArtists) {
  const titleKeys = new Set();
  for (const album of groupAlbums || []) {
    titleKeys.add(normalizeAlbumTitle(album.title));
    if (normalizeAlbumTitle(album.artist) === normalizeAlbumTitle(album.title)) {
      titleKeys.add(normalizeAlbumTitle(album.artist));
    }
  }
  const counts = new Map();
  for (const track of albumTracks || []) {
    const key = artistKey(track && track.artist);
    if (!key || isCompilationArtist(track.artist)) continue;
    if (titleKeys.has(normalizeAlbumTitle(track.artist))) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const counted = ranked.reduce((sum, row) => sum + row[1], 0);
  if (ranked.length === 1) return displayArtistName(ranked[0][0], albumTracks, groupAlbums) || ranked[0][0];
  if (ranked.length && ranked[0][1] > counted / 2) {
    return displayArtistName(ranked[0][0], albumTracks, groupAlbums) || ranked[0][0];
  }

  const index = libraryArtists || buildLibraryArtistIndex(allTracks);
  const haystacks = (albumTracks || []).map(track => ' ' + normalizeAlbumTitle(track && track.artist) + ' ');
  const featured = [];
  for (const [key, name] of index) {
    const needle = normalizeAlbumTitle(name);
    if (needle.length < 3 || titleKeys.has(needle)) continue;
    if (!haystacks.some(hay => hay.includes(' ' + needle + ' '))) continue;
    let score = 0;
    let contained = 0;
    for (const track of albumTracks || []) {
      if (artistKey(track.artist) === key) score += 1;
      else if (artistPhraseIn(track.artist, name)) {
        score += 1;
        contained += 1;
      }
    }
    if (score && contained) featured.push({ key, name, score, contained });
  }
  featured.sort((a, b) => b.score - a.score || b.contained - a.contained || a.name.localeCompare(b.name));
  if (featured.length && featured[0].score >= 2 && (!featured[1] || featured[0].score > featured[1].score)) {
    return featured[0].name;
  }

  if (ranked.length > 1) return 'Various Artists';
  const fallback = (groupAlbums || []).map(a => a.artist).find(name => name && !isCompilationArtist(name) && !titleKeys.has(normalizeAlbumTitle(name)));
  return fallback || 'Various Artists';
}

function coverScore(url) {
  const s = String(url || '');
  if (!s) return 0;
  if (/\/api\/jukebox\/stream\//.test(s) || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(s)) return 3;
  if (/\/api\/jukebox\/demo-cover\//.test(s)) return 2;
  return 1;
}

function preferAlbumTitle(current, candidate) {
  const a = displayAlbumTitle(current);
  const b = displayAlbumTitle(candidate);
  if (!a) return b;
  if (!b) return a;
  const sa = artistCaseScore(a);
  const sb = artistCaseScore(b);
  if (sb !== sa) return sb > sa ? b : a;
  return a.length >= b.length ? a : b;
}

function betterTrack(current, candidate) {
  if (!current) return candidate;
  if (!candidate) return current;
  const score = t => (Number(t.duration) || 0) + coverScore(t.cover) * 10 + (t.title ? 1 : 0);
  return score(candidate) > score(current) ? candidate : current;
}

function shouldUnionAlbums(a, b) {
  if (!a.titleKey || a.titleKey !== b.titleKey) return false;
  if (a.generic || b.generic) {
    if (a.artistKey && a.artistKey === b.artistKey) return true;
    return !!(a.compilation && b.compilation);
  }
  return true;
}

function consolidateAlbums(albums, tracks) {
  const albumList = (albums || []).map(a => ({ ...a, tracks: (a.tracks || []).slice() }));
  const trackList = (tracks || []).map(t => ({ ...t }));
  const tracksById = new Map(trackList.map(t => [t.id, t]));
  const libraryArtists = buildLibraryArtistIndex(trackList);
  const items = albumList.map(album => ({
    album,
    titleKey: normalizeAlbumTitle(album.title),
    artistKey: artistKey(album.artist),
    compilation: albumIsCompilation(album, tracksById),
    generic: isGenericAlbumTitle(album.title),
  }));
  const parent = items.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => {
    const a = find(i), b = find(j);
    if (a !== b) parent[b] = a;
  };
  const byTitle = new Map();
  for (let i = 0; i < items.length; i++) {
    if (!items[i].titleKey) continue;
    if (!byTitle.has(items[i].titleKey)) byTitle.set(items[i].titleKey, []);
    byTitle.get(items[i].titleKey).push(i);
  }
  for (const idxs of byTitle.values()) {
    for (let a = 0; a < idxs.length; a++) {
      for (let b = a + 1; b < idxs.length; b++) {
        const i = idxs[a], j = idxs[b];
        if (shouldUnionAlbums(items[i], items[j])) union(i, j);
      }
    }
  }

  const groups = new Map();
  items.forEach((item, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(item);
  });

  const keptTracks = new Set();
  const mergedAlbums = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      const album = group[0].album;
      album.title = displayAlbumTitle(album.title) || album.title;
      for (const id of album.tracks) keptTracks.add(id);
      album.trackCount = album.tracks.length;
      mergedAlbums.push(album);
      continue;
    }

    const primary = group.slice().sort((a, b) => (b.album.tracks.length - a.album.tracks.length) || String(a.album.id).localeCompare(String(b.album.id)))[0].album;
    let title = primary.title;
    let artist = primary.artist;
    let year = Number(primary.year) || 0;
    let genre = primary.genre || '';
    let cover = primary.cover || '';
    const ordered = [];
    const folderArtistNames = new Set();
    for (const item of group) {
      title = preferAlbumTitle(title, item.album.title);
      if (!year && item.album.year) year = Number(item.album.year) || 0;
      if ((!genre || genre === 'Library') && item.album.genre && item.album.genre !== 'Library') genre = item.album.genre;
      else if (!genre && item.album.genre) genre = item.album.genre;
      if (coverScore(item.album.cover) > coverScore(cover)) cover = item.album.cover;
      const discHint = parseDiscLabel(item.album.title).disc;
      if (normalizeAlbumTitle(item.album.artist) === normalizeAlbumTitle(item.album.title) || artistKey(item.album.artist) === artistKey(item.album.title)) {
        folderArtistNames.add(normalizeAlbumTitle(item.album.artist));
        folderArtistNames.add(normalizeAlbumTitle(item.album.title));
      }
      for (const id of item.album.tracks) {
        const track = tracksById.get(id);
        if (!track) continue;
        if (!track.disc && discHint) track.disc = discHint;
        ordered.push(track);
      }
    }
    ordered.sort((a, b) => (Number(a.disc) || 1) - (Number(b.disc) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0) || String(a.title).localeCompare(String(b.title)));

    const chosen = [];
    const seen = new Map();
    for (const track of ordered) {
      const key = normalizeTrackTitle(track.title) + '|' + artistKey(track.artist);
      if (!seen.has(key)) {
        seen.set(key, track);
        chosen.push(track);
      } else {
        const winner = betterTrack(seen.get(key), track);
        if (winner !== seen.get(key)) {
          const idx = chosen.indexOf(seen.get(key));
          if (idx >= 0) chosen[idx] = winner;
          seen.set(key, winner);
        }
      }
    }

    artist = pickMergedAlbumArtist(group.map(item => item.album), chosen, trackList, libraryArtists);
    const merged = {
      ...primary,
      title: displayAlbumTitle(title) || title,
      artist,
      year,
      genre: genre || primary.genre || 'Library',
      cover: cover || primary.cover || '',
      tracks: chosen.map(t => t.id),
      trackCount: chosen.length,
    };
    for (const track of chosen) {
      if (artist === 'Various Artists' && folderArtistNames.has(normalizeAlbumTitle(track.artist))) {
        track.artist = 'Various Artists';
      }
      track.album = merged.title;
      track.albumId = merged.id;
      if (merged.cover) track.cover = merged.cover;
      if (!track.year && merged.year) track.year = merged.year;
      if ((!track.genre || track.genre === 'Library') && merged.genre) track.genre = merged.genre;
      keptTracks.add(track.id);
    }
    mergedAlbums.push(merged);
  }

  const albumTrackIds = new Set();
  for (const album of albumList) for (const id of album.tracks || []) albumTrackIds.add(id);
  const nextTracks = trackList.filter(t => keptTracks.has(t.id) || !albumTrackIds.has(t.id));
  const nextById = new Map(nextTracks.map(t => [t.id, t]));
  for (const album of mergedAlbums) {
    for (const id of album.tracks) {
      const track = nextById.get(id);
      if (track) {
        track.album = album.title;
        track.albumId = album.id;
      }
    }
  }
  mergedAlbums.sort((a, b) => {
    if (isYearAlbumTitle(a.title) && isYearAlbumTitle(b.title) && artistKey(a.artist) === artistKey(b.artist)) {
      return Number(a.title) - Number(b.title);
    }
    return compareLibraryText(a.artist, b.artist) || compareLibraryText(a.title, b.title);
  });
  return { albums: mergedAlbums, tracks: nextTracks };
}

async function consolidateAlbumsAsync(albums, tracks) {
  const yieldIfNeeded = createYielder(20);
  const albumList = [];
  for (const a of albums || []) {
    albumList.push({ ...a, tracks: (a.tracks || []).slice() });
    await yieldIfNeeded();
  }
  const trackList = [];
  for (const t of tracks || []) {
    trackList.push({ ...t });
    await yieldIfNeeded();
  }
  const tracksById = new Map(trackList.map(t => [t.id, t]));
  const libraryArtists = buildLibraryArtistIndex(trackList);
  const items = [];
  for (const album of albumList) {
    items.push({
      album,
      titleKey: normalizeAlbumTitle(album.title),
      artistKey: artistKey(album.artist),
      compilation: albumIsCompilation(album, tracksById),
      generic: isGenericAlbumTitle(album.title),
    });
    await yieldIfNeeded();
  }
  const parent = items.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => {
    const a = find(i), b = find(j);
    if (a !== b) parent[b] = a;
  };
  const byTitle = new Map();
  for (let i = 0; i < items.length; i++) {
    if (!items[i].titleKey) continue;
    if (!byTitle.has(items[i].titleKey)) byTitle.set(items[i].titleKey, []);
    byTitle.get(items[i].titleKey).push(i);
    await yieldIfNeeded();
  }
  for (const idxs of byTitle.values()) {
    let checks = 0;
    for (let a = 0; a < idxs.length; a++) {
      for (let b = a + 1; b < idxs.length; b++) {
        const i = idxs[a], j = idxs[b];
        if (shouldUnionAlbums(items[i], items[j])) union(i, j);
        checks += 1;
        if (checks % 400 === 0) await yieldIfNeeded(true);
      }
    }
    await yieldIfNeeded();
  }

  const groups = new Map();
  items.forEach((item, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(item);
  });

  const keptTracks = new Set();
  const mergedAlbums = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      const album = group[0].album;
      album.title = displayAlbumTitle(album.title) || album.title;
      for (const id of album.tracks) keptTracks.add(id);
      album.trackCount = album.tracks.length;
      mergedAlbums.push(album);
      await yieldIfNeeded();
      continue;
    }

    const primary = group.slice().sort((a, b) => (b.album.tracks.length - a.album.tracks.length) || String(a.album.id).localeCompare(String(b.album.id)))[0].album;
    let title = primary.title;
    let artist = primary.artist;
    let year = Number(primary.year) || 0;
    let genre = primary.genre || '';
    let cover = primary.cover || '';
    const ordered = [];
    const folderArtistNames = new Set();
    for (const item of group) {
      title = preferAlbumTitle(title, item.album.title);
      if (!year && item.album.year) year = Number(item.album.year) || 0;
      if ((!genre || genre === 'Library') && item.album.genre && item.album.genre !== 'Library') genre = item.album.genre;
      else if (!genre && item.album.genre) genre = item.album.genre;
      if (coverScore(item.album.cover) > coverScore(cover)) cover = item.album.cover;
      const discHint = parseDiscLabel(item.album.title).disc;
      if (normalizeAlbumTitle(item.album.artist) === normalizeAlbumTitle(item.album.title) || artistKey(item.album.artist) === artistKey(item.album.title)) {
        folderArtistNames.add(normalizeAlbumTitle(item.album.artist));
        folderArtistNames.add(normalizeAlbumTitle(item.album.title));
      }
      for (const id of item.album.tracks) {
        const track = tracksById.get(id);
        if (!track) continue;
        if (!track.disc && discHint) track.disc = discHint;
        ordered.push(track);
      }
    }
    ordered.sort((a, b) => (Number(a.disc) || 1) - (Number(b.disc) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0) || String(a.title).localeCompare(String(b.title)));

    const chosen = [];
    const seen = new Map();
    for (const track of ordered) {
      const key = normalizeTrackTitle(track.title) + '|' + artistKey(track.artist);
      if (!seen.has(key)) {
        seen.set(key, track);
        chosen.push(track);
      } else {
        const winner = betterTrack(seen.get(key), track);
        if (winner !== seen.get(key)) {
          const idx = chosen.indexOf(seen.get(key));
          if (idx >= 0) chosen[idx] = winner;
          seen.set(key, winner);
        }
      }
    }

    artist = pickMergedAlbumArtist(group.map(item => item.album), chosen, trackList, libraryArtists);
    const merged = {
      ...primary,
      title: displayAlbumTitle(title) || title,
      artist,
      year,
      genre: genre || primary.genre || 'Library',
      cover: cover || primary.cover || '',
      tracks: chosen.map(t => t.id),
      trackCount: chosen.length,
    };
    for (const track of chosen) {
      if (artist === 'Various Artists' && folderArtistNames.has(normalizeAlbumTitle(track.artist))) {
        track.artist = 'Various Artists';
      }
      track.album = merged.title;
      track.albumId = merged.id;
      if (merged.cover) track.cover = merged.cover;
      if (!track.year && merged.year) track.year = merged.year;
      if ((!track.genre || track.genre === 'Library') && merged.genre) track.genre = merged.genre;
      keptTracks.add(track.id);
    }
    mergedAlbums.push(merged);
    await yieldIfNeeded();
  }

  const albumTrackIds = new Set();
  for (const album of albumList) {
    for (const id of album.tracks || []) albumTrackIds.add(id);
    await yieldIfNeeded();
  }
  const nextTracks = [];
  for (const t of trackList) {
    if (keptTracks.has(t.id) || !albumTrackIds.has(t.id)) nextTracks.push(t);
    await yieldIfNeeded();
  }
  const nextById = new Map(nextTracks.map(t => [t.id, t]));
  for (const album of mergedAlbums) {
    for (const id of album.tracks) {
      const track = nextById.get(id);
      if (track) {
        track.album = album.title;
        track.albumId = album.id;
      }
    }
    await yieldIfNeeded();
  }
  await yieldIfNeeded(true);
  mergedAlbums.sort((a, b) => {
    if (isYearAlbumTitle(a.title) && isYearAlbumTitle(b.title) && artistKey(a.artist) === artistKey(b.artist)) {
      return Number(a.title) - Number(b.title);
    }
    return compareLibraryText(a.artist, b.artist) || compareLibraryText(a.title, b.title);
  });
  await yieldIfNeeded(true);
  return { albums: mergedAlbums, tracks: nextTracks };
}

function pickCover(images) {
  if (!images.length) return null;
  return images.find(f => COVER_NAMES.test(f.name)) || images.find(f => IMAGE_RE.test(f.name)) || images[0];
}

function addFileToLibraryBuckets(byDir, f) {
  const parts = f.path || [f.name];
  const dir = parts.slice(0, -1).join('/');
  if (!byDir.has(dir)) byDir.set(dir, { audio: [], images: [], path: parts.slice(0, -1) });
  const bucket = byDir.get(dir);
  if (isAudioFile(f)) bucket.audio.push(f);
  else if (IMAGE_RE.test(f.name) || /^image\//i.test(f.mimeType || '')) bucket.images.push(f);
}

function indexLibraryBucket(dir, bucket, albums, tracks) {
  if (!bucket.audio.length) return;
  const folders = bucket.path;
  const cover = pickCover(bucket.images);
  let artist = 'Unknown Artist';
  let album = 'Singles';
  let genre = 'Library';
  let year = 0;
  let disc = 0;
  const leaf = folders.length ? cleanLabel(folders[folders.length - 1]) : '';
  const discLabel = parseDiscLabel(stripRankPrefix(leaf) || leaf);
  if (discLabel.disc && !discLabel.title && folders.length >= 2) {
    disc = discLabel.disc;
    const albumFolder = folders[folders.length - 2];
    const parentFolder = folders[folders.length - 3] || albumFolder;
    const normalized = normalizeAlbumFolder(albumFolder, folders.length >= 3 ? parentFolder : '');
    album = normalized.title || displayAlbumTitle(albumFolder) || cleanLabel(albumFolder) || album;
    artist = normalized.artist || (normalized.collection ? 'Various Artists' : (cleanArtist(parentFolder) || artist));
    year = normalized.year || yearFrom(albumFolder) || yearFrom(leaf);
    if (folders.length >= 4) genre = cleanLabel(folders[0]) || genre;
  } else if (folders.length >= 2) {
    const parentFolder = folders[folders.length - 2];
    const normalized = normalizeAlbumFolder(folders[folders.length - 1], parentFolder);
    artist = normalized.artist || (normalized.collection ? 'Various Artists' : (cleanArtist(parentFolder) || artist));
    album = normalized.title || displayAlbumTitle(leaf) || leaf || album;
    if (normalized.disc) disc = normalized.disc;
    else if (discLabel.disc) disc = discLabel.disc;
    year = normalized.year || yearFrom(leaf) || yearFrom(parentFolder);
    if (folders.length >= 3) genre = cleanLabel(folders[0]) || genre;
  } else if (folders.length === 1) {
    const folder = cleanArtist(folders[0]);
    const normalized = normalizeAlbumFolder(folders[0], '');
    year = normalized.year || yearFrom(folders[0]);
    album = normalized.title || displayAlbumTitle(folders[0]) || folder || album;
    artist = normalized.artist || folder || artist;
    if (normalized.collection) artist = 'Various Artists';
    if (normalized.disc) disc = normalized.disc;
    else if (discLabel.disc) disc = discLabel.disc;
  }
  const albumId = 'alb-' + crypto.createHash('sha1').update(dir || album).digest('hex').slice(0, 12);
  const albumTracks = [];
  const prefixLabels = filenamePrefixLabels(folders, album, year);
  const trackName = name => stripFilenameAlbumPrefix(name, prefixLabels);
  bucket.audio.sort((a, b) => (parseTrackNumber(trackName(a.name)) - parseTrackNumber(trackName(b.name))) || a.name.localeCompare(b.name));
  const addTrack = (f, i) => {
    const parsed = parseArtistTitle(trackName(f.name));
    let trackArtist = cleanArtist(parsed.artist || artist) || artist;
    if (isBareTrackNumber(trackArtist)) trackArtist = artist && !isBareTrackNumber(artist) ? artist : 'Unknown Artist';
    const title = cleanTitle(parsed.title || stripTrackPrefix(f.name) || f.name);
    const track = {
      id: 'trk-' + f.id,
      driveId: f.id,
      title,
      artist: trackArtist,
      album,
      albumId,
      track: parseTrackNumber(trackName(f.name)) || (i + 1),
      disc: disc || 1,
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
  };
  for (let i = 0; i < bucket.audio.length; i++) addTrack(bucket.audio[i], i);
  if (isBareTrackNumber(artist)) artist = 'Unknown Artist';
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

async function indexLibraryBucketAsync(dir, bucket, albums, tracks) {
  if (!bucket.audio.length) return;
  indexLibraryBucket(dir, bucket, albums, tracks);
  if (bucket.audio.length > 80 || tracks.length % 80 === 0) await yieldTick();
}

function buildLibrary(files) {
  const byDir = new Map();
  for (const f of files) addFileToLibraryBuckets(byDir, f);
  const albums = [];
  const tracks = [];
  for (const [dir, bucket] of byDir) indexLibraryBucket(dir, bucket, albums, tracks);
  canonicalizeArtists(albums, tracks);
  return consolidateAlbums(albums, tracks);
}

async function buildLibraryAsync(files) {
  const yieldIfNeeded = createYielder(16, 200);
  const byDir = new Map();
  for (const f of files || []) {
    addFileToLibraryBuckets(byDir, f);
    await yieldIfNeeded();
  }
  const albums = [];
  const tracks = [];
  for (const [dir, bucket] of byDir) {
    await indexLibraryBucketAsync(dir, bucket, albums, tracks);
    await yieldIfNeeded();
  }
  await canonicalizeArtistsAsync(albums, tracks);
  await yieldIfNeeded(true);
  return consolidateAlbumsAsync(albums, tracks);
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

const DRIVE_CHUNK_SIZES = [256 * 1024, 64 * 1024, 8 * 1024, 4 * 1024, 2 * 1024, 1024, 512, 256];

function contentTypeOf(res) {
  return String((res && res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || '').toLowerCase();
}

function isHtmlMediaResponse(res) {
  return /text\/html|application\/xhtml\+xml/i.test(contentTypeOf(res));
}

function isNonMediaErrorResponse(res) {
  const ctype = contentTypeOf(res);
  return /^(text\/plain|application\/json|application\/xml|text\/xml)\b/.test(ctype);
}

function isPlayableDriveResponse(res) {
  if (!res) return false;
  if (!(res.ok || res.status === 206)) return false;
  if (isHtmlMediaResponse(res) || isNonMediaErrorResponse(res)) return false;
  return true;
}

function parseRangeHeader(range) {
  const raw = String(range || '').trim();
  if (!raw) return { present: false, start: 0, end: null, unbounded: true };
  const m = raw.match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return { present: true, start: 0, end: null, unbounded: true };
  if (m[1] === '' && m[2] !== '') {
    return { present: true, start: 0, end: null, unbounded: true, suffix: Number(m[2]) || 0 };
  }
  const start = m[1] === '' ? 0 : Number(m[1]);
  const end = m[2] === '' ? null : Number(m[2]);
  return {
    present: true,
    start: Number.isFinite(start) ? Math.max(0, start) : 0,
    end: Number.isFinite(end) ? end : null,
    unbounded: m[2] === '',
  };
}

function parseContentRange(value) {
  const m = String(value || '').match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
  if (!m) return null;
  return {
    start: Number(m[1]),
    end: Number(m[2]),
    total: m[3] === '*' ? 0 : Number(m[3]) || 0,
  };
}

function driveApiMediaUrl(id, key) {
  const u = new URL('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id));
  u.searchParams.set('alt', 'media');
  u.searchParams.set('supportsAllDrives', 'true');
  if (key) u.searchParams.set('key', key);
  return u.toString();
}

async function drainResponse(res) {
  if (!res) return;
  try {
    if (res.body && typeof res.body.cancel === 'function') {
      await res.body.cancel();
      return;
    }
  } catch (e) {}
  try { await res.arrayBuffer(); } catch (e) {}
}

async function readHtmlSnippet(res) {
  try { return String(await res.text() || '').slice(0, 8000); } catch (e) { return ''; }
}

function confirmTokenFromHtml(html) {
  return ((String(html || '').match(/confirm=([0-9A-Za-z_]+)/) || [])[1]) || '';
}

function isQuotaHtml(html) {
  return /quota exceeded|too many users have viewed|download quota|sorry, you can.?t view or download/i.test(String(html || ''));
}

async function fetchDriveUrl(url, headers, range) {
  const next = { ...(headers || {}) };
  if (range) next.Range = range;
  else delete next.Range;
  return fetch(url, { headers: next, redirect: 'follow' });
}

function mediaSources(id, auth) {
  const key = apiKey();
  const sources = [];
  if (auth && auth.Authorization) {
    sources.push({ kind: 'auth', url: driveApiMediaUrl(id), headers: { ...auth } });
  }
  if (key) {
    // Keep the API-key source unauthenticated so it is never mixed with a Bearer token.
    sources.push({ kind: 'key', url: driveApiMediaUrl(id, key), headers: { 'User-Agent': ua() } });
  }
  const publicHeaders = { 'User-Agent': ua() };
  sources.push({ kind: 'public', url: 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id), headers: publicHeaders });
  sources.push({
    kind: 'public',
    url: 'https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t',
    headers: publicHeaders,
  });
  return sources;
}

async function pumpBody(res, controller) {
  if (!res || !res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length) controller.enqueue(buf);
    return buf.length;
  }
  const reader = res.body.getReader();
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength) {
      controller.enqueue(value);
      total += value.byteLength;
    }
  }
  return total;
}

async function fetchPlayableRange(source, range) {
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetchDriveUrl(source.url, source.headers, range);
    last = res;
    if (isPlayableDriveResponse(res)) return { res, html: '' };
    if (isHtmlMediaResponse(res)) {
      const html = await readHtmlSnippet(res);
      return { res: null, html, lastStatus: res.status };
    }
    await drainResponse(res);
    if (attempt === 0 && isTransientDriveError(res.status, '')) await sleep(120);
    else return { res: null, html: '', lastStatus: res.status, last: res };
  }
  return { res: null, html: '', lastStatus: last && last.status, last };
}

async function assembleBoundedMedia(source, id, range) {
  const parsed = parseRangeHeader(range);
  const start = parsed.start || 0;
  const hardEnd = parsed.end;
  let chunkSize = 0;
  let first = null;
  let html = '';

  const requestedLen = hardEnd != null ? (hardEnd - start + 1) : 0;
  const probeSizes = [];
  for (const size of DRIVE_CHUNK_SIZES) {
    if (requestedLen && size >= requestedLen) continue;
    probeSizes.push(size);
  }
  if (requestedLen) probeSizes.push(Math.min(requestedLen, DRIVE_CHUNK_SIZES[DRIVE_CHUNK_SIZES.length - 1]));
  if (!probeSizes.length) probeSizes.push.apply(probeSizes, DRIVE_CHUNK_SIZES);

  for (const size of probeSizes) {
    const end = hardEnd != null ? Math.min(start + size - 1, hardEnd) : (start + size - 1);
    if (end < start) break;
    const got = await fetchPlayableRange(source, 'bytes=' + start + '-' + end);
    html = got.html || html;
    if (got.res) {
      first = got.res;
      chunkSize = size;
      break;
    }
  }
  if (!first) return null;

  const firstRange = parseContentRange(first.headers.get('content-range'));
  if (!firstRange && first.status === 200) return first;
  const total = firstRange && firstRange.total ? firstRange.total : 0;
  const firstEnd = firstRange ? firstRange.end : (start + Math.max(0, (Number(first.headers.get('content-length')) || 1) - 1));
  const ctype = first.headers.get('content-type') || 'application/octet-stream';

  const stream = new ReadableStream({
    async start(controller) {
      try {
        await pumpBody(first, controller);
        let next = firstEnd + 1;
        const limit = hardEnd != null ? hardEnd : (total ? total - 1 : null);
        while (limit == null || next <= limit) {
          if (total && next >= total) break;
          let got = null;
          let usedEnd = next;
          const sizes = [chunkSize].concat(DRIVE_CHUNK_SIZES.filter(size => size < chunkSize));
          for (const size of sizes) {
            const end = Math.min(next + size - 1, limit != null ? limit : (next + size - 1));
            const piece = await fetchPlayableRange(source, 'bytes=' + next + '-' + end);
            if (piece.res) {
              got = piece.res;
              chunkSize = size;
              usedEnd = end;
              break;
            }
          }
          if (!got) {
            controller.error(new Error('Drive media chunk failed'));
            return;
          }
          const cr = parseContentRange(got.headers.get('content-range'));
          await pumpBody(got, controller);
          if (cr) next = cr.end + 1;
          else {
            next = usedEnd + 1;
            if (!total) break;
          }
        }
        controller.close();
      } catch (e) {
        try { controller.error(e); } catch (e2) {}
      }
    },
  });

  const headers = new Headers();
  headers.set('Content-Type', /text\/html/i.test(ctype) ? 'application/octet-stream' : ctype);
  headers.set('Accept-Ranges', 'bytes');
  const status = parsed.present ? 206 : 200;
  if (status === 206) {
    const endByte = hardEnd != null ? hardEnd : (total ? total - 1 : firstEnd);
    headers.set('Content-Range', 'bytes ' + start + '-' + endByte + '/' + (total || '*'));
    if (total || hardEnd != null) headers.set('Content-Length', String(endByte - start + 1));
  } else if (total) {
    headers.set('Content-Length', String(Math.max(0, total - start)));
  }
  return new Response(stream, { status, headers });
}

async function fetchFromSource(source, id, range) {
  const original = await fetchDriveUrl(source.url, source.headers, range);
  if (isPlayableDriveResponse(original)) return { response: original, html: false };

  let html = '';
  if (isHtmlMediaResponse(original)) html = await readHtmlSnippet(original);
  else await drainResponse(original);

  const confirm = confirmTokenFromHtml(html);
  if (confirm && source.kind === 'public' && !isQuotaHtml(html)) {
    const confirmUrl = 'https://drive.google.com/uc?export=download&confirm=' + encodeURIComponent(confirm) + '&id=' + encodeURIComponent(id);
    const confirmed = await fetchDriveUrl(confirmUrl, source.headers, range);
    if (isPlayableDriveResponse(confirmed)) return { response: confirmed, html: false };
    if (isHtmlMediaResponse(confirmed)) html = await readHtmlSnippet(confirmed);
    else await drainResponse(confirmed);
  }

  if (html) {
    const assembled = await assembleBoundedMedia(source, id, range);
    if (assembled && isPlayableDriveResponse(assembled)) return { response: assembled, html: false };
    return { response: null, html: true };
  }
  return { response: original && original.status >= 400 ? original : null, html: false };
}

function htmlRejectedResponse() {
  return new Response(JSON.stringify({ ok: 0, error: 'Google Drive returned an HTML error page instead of audio.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function driveFetch(fileId, range) {
  const id = safeFileId(fileId);
  if (!id) return null;
  const headers = await authHeaders();
  const sources = mediaSources(id, headers);
  let sawHtml = false;
  let last = null;
  for (const source of sources) {
    try {
      const got = await fetchFromSource(source, id, range);
      if (got && got.response && isPlayableDriveResponse(got.response)) return got.response;
      if (got && got.html) {
        sawHtml = true;
        continue;
      }
      if (got && got.response) last = got.response;
    } catch (e) {
      last = last || null;
    }
  }
  if (sawHtml) return htmlRejectedResponse();
  return last;
}

async function indexLibrary(onProgress) {
  const id = folderId();
  const folderUrl = 'https://drive.google.com/drive/folders/' + id;
  const hasKey = !!apiKey();
  const authReady = hasAuth();
  try {
    const files = await walkFolder(id, onProgress);
    await yieldTick();
    const lib = await buildLibraryAsync(files);
    const privateFolder = !lib.tracks.length;
    return {
      ok: 1,
      folderId: id,
      folderUrl,
      hasKey,
      hasAuth: authReady,
      private: privateFolder,
      files: files.length,
      ...lib,
      note: lib.tracks.length
        ? ('Indexed ' + lib.tracks.length + ' track(s) from Google Drive.')
        : (hasKey || authReady
          ? 'No audio tracks were found yet. Share Jukebox Music as Anyone with the link can view, then tap Rescan Google Drive.'
          : 'Set GOOGLE_DRIVE_API_KEY and share the Jukebox Music folder as Anyone with the link can view.'),
    };
  } catch (e) {
    return {
      ok: 0,
      folderId: id,
      folderUrl,
      hasKey,
      hasAuth: authReady,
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
  DEFAULT_FOLDER_ID, folderId, safeFileId, mimeFromName, indexLibrary, driveFetch, coverSvg, AUDIO_RE, PLAYLIST_RE,
  listChildren, listChildrenApi, listChildrenPublic, isTransientDriveError,
  hasAuth, resetAuthCache, authHeaders, isHtmlMediaResponse, isPlayableDriveResponse, parseRangeHeader,
  isAudioFile, isPlaylistFile, isBareTrackNumber, artistKey, canonicalizeArtists, canonicalizeArtistsAsync, preferArtistName,
  slimDriveFile, stringifyJsonAsync, sortAsync, yieldTick,
  cleanLabel, cleanArtist, cleanTitle, parseArtistTitle, parseTrackNumber, stripTrackPrefix, buildLibrary, buildLibraryAsync,
  isKnownNumericArtist, formatArtistName, stripLeadingSeparators,
  parseDiscLabel, displayAlbumTitle, normalizeAlbumTitle, normalizeTrackTitle, consolidateAlbums, consolidateAlbumsAsync,
  isGenericAlbumTitle, isYearAlbumTitle, pickMergedAlbumArtist, compareLibraryText,
  parseBareYear, isCollectionFolder, isRankedCollectionFolder, stripRankPrefix, stripTrailingYearRange,
  parseLeadingYearTitle, normalizeAlbumFolder, splitRankedAlbumArtist,
};
