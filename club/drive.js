'use strict';
// Google Drive folder listing + media proxy so Karaokee can play Gord's Karaokee songs.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DEFAULT_DRIVE_FOLDER_ID } = require('./catalog');

const CACHE = path.join(__dirname, '..', 'data', 'club-cache', 'drive');
const AUDIO_RE = /\.(mp3|m4a|mp4|wav|lrc)$/i;
const PRIVATE_NOTE = "Share the folder as 'Anyone with the link can view' to auto-sync files, or use Local Upload.";

function folderId() {
  return String(process.env.GOOGLE_DRIVE_FOLDER_ID || DEFAULT_DRIVE_FOLDER_ID).trim();
}

function cacheDir() { fs.mkdirSync(CACHE, { recursive: true }); return CACHE; }

function ua() {
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
}

function looksPrivate(status, html, finalUrl) {
  const text = String(html || '');
  const url = String(finalUrl || '');
  if (status === 401 || status === 403 || status === 404) return true;
  if (/accounts\.google\.com\/.*ServiceLogin|signin\/identifier/i.test(url)) return true;
  if (/You must sign in to access this content|Sign in to your Google Account|show-login-page/i.test(text)) return true;
  return false;
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': ua(), 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow' });
  const text = await r.text();
  return { status: r.status, text, url: r.url, ok: r.ok };
}

function parseEmbeddedFolder(html) {
  const files = [];
  const seen = new Set();
  const re = /\/file\/d\/([\w-]{10,})\/[^"']*["'][^>]*>([^<]{1,180})</g;
  let m;
  while ((m = re.exec(html))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    files.push({ id: m[1], name: decodeHtml(m[2]).trim(), mimeType: mimeFromName(m[2]) });
  }
  const re2 = /\["([\w-]{25,})",\["([^"]+\.(?:mp3|m4a|mp4|wav|lrc))"/gi;
  while ((m = re2.exec(html))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    files.push({ id: m[1], name: m[2], mimeType: mimeFromName(m[2]) });
  }
  const re3 = /data-id="([\w-]{10,})"[^>]*>[\s\S]{0,400}?flip-entry-title">([^<]+)</g;
  while ((m = re3.exec(html))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    files.push({ id: m[1], name: decodeHtml(m[2]).trim(), mimeType: mimeFromName(m[2]) });
  }
  return files;
}

function decodeHtml(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function mimeFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.mp3')) return 'audio/mpeg';
  if (n.endsWith('.m4a')) return 'audio/mp4';
  if (n.endsWith('.mp4')) return 'video/mp4';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (n.endsWith('.lrc')) return 'text/plain';
  return 'application/octet-stream';
}

async function listWithApi(id) {
  const key = process.env.GOOGLE_DRIVE_API_KEY;
  if (!key) return null;
  const files = [];
  let pageToken = '';
  do {
    const u = new URL('https://www.googleapis.com/drive/v3/files');
    u.searchParams.set('q', "'" + id.replace(/'/g, '') + "' in parents and trashed = false");
    u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size)');
    u.searchParams.set('pageSize', '1000');
    u.searchParams.set('supportsAllDrives', 'true');
    u.searchParams.set('includeItemsFromAllDrives', 'true');
    u.searchParams.set('key', key);
    if (pageToken) u.searchParams.set('pageToken', pageToken);
    const r = await fetch(u);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = (j.error && j.error.message) || ('Drive API ' + r.status);
      const e = new Error(err); e.private = r.status === 403 || r.status === 404; throw e;
    }
    for (const f of j.files || []) files.push(f);
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return files;
}

async function listPublicFolder(id) {
  const urls = [
    'https://drive.google.com/embeddedfolderview?id=' + encodeURIComponent(id) + '#list',
    'https://drive.google.com/drive/folders/' + encodeURIComponent(id),
  ];
  let last = null;
  for (const url of urls) {
    const got = await fetchText(url);
    last = got;
    if (looksPrivate(got.status, got.text, got.url)) continue;
    const files = parseEmbeddedFolder(got.text);
    if (files.length) return { files, private: false };
  }
  if (last && looksPrivate(last.status, last.text, last.url)) return { files: [], private: true };
  return { files: [], private: true };
}

function groupDriveSongs(files) {
  const audio = (files || []).filter(f => AUDIO_RE.test(f.name || '') || /audio|mpeg|mp4/i.test(f.mimeType || ''));
  const byBase = new Map();
  const leftover = [];
  const stem = name => String(name || '').replace(/\.[^.]+$/, '');
  for (const f of audio) {
    const baseName = stem(f.name);
    const inst = baseName.match(/^(.*)[_-]instrumental$/i);
    const voc = baseName.match(/^(.*)[_-](vocals|guide)$/i);
    const lrc = /\.lrc$/i.test(f.name);
    const key = ((inst && inst[1]) || (voc && voc[1]) || (lrc ? baseName : '')).trim().toLowerCase();
    if (key) {
      if (!byBase.has(key)) byBase.set(key, { title: (inst && inst[1]) || (voc && voc[1]) || baseName, instrumental: null, guide: null, lrc: null });
      const g = byBase.get(key);
      if (inst) g.instrumental = f;
      else if (voc) g.guide = f;
      else if (lrc) g.lrc = f;
    } else leftover.push(f);
  }
  const songs = [];
  for (const g of byBase.values()) {
    if (!g.instrumental && !g.guide) continue;
    const id = 'drive-' + ((g.instrumental || g.guide).id);
    songs.push({
      id,
      title: g.title.replace(/[_-]+/g, ' '),
      artist: 'Google Drive',
      genre: 'Drive Files',
      source: 'drive',
      stems: !!(g.instrumental && g.guide),
      driveFileId: (g.instrumental || g.guide).id,
      instrumental: g.instrumental ? '/api/club/drive-media/' + g.instrumental.id : (g.guide ? '/api/club/drive-media/' + g.guide.id : undefined),
      guide: g.guide ? '/api/club/drive-media/' + g.guide.id : undefined,
      lrc: g.lrc ? '/api/club/drive-media/' + g.lrc.id : undefined,
    });
  }
  const used = new Set();
  for (const g of byBase.values()) {
    if (g.instrumental) used.add(g.instrumental.id);
    if (g.guide) used.add(g.guide.id);
    if (g.lrc) used.add(g.lrc.id);
  }
  for (const f of leftover) {
    if (used.has(f.id) || /\.lrc$/i.test(f.name)) continue;
    songs.push({
      id: 'drive-' + f.id,
      title: stem(f.name).replace(/[_-]+/g, ' '),
      artist: 'Google Drive',
      genre: 'Drive Files',
      source: 'drive',
      stems: false,
      driveFileId: f.id,
      instrumental: '/api/club/drive-media/' + f.id,
    });
  }
  return songs;
}

async function syncFolder() {
  const id = folderId();
  const folderUrl = 'https://drive.google.com/drive/folders/' + id;
  try {
    let files = await listWithApi(id);
    let priv = false;
    if (!files) {
      const listed = await listPublicFolder(id);
      files = listed.files;
      priv = listed.private;
    }
    if (priv || !files.length) {
      return {
        ok: 1,
        private: true,
        folderId: id,
        folderUrl,
        files: [],
        songs: [],
        note: PRIVATE_NOTE,
      };
    }
    const songs = groupDriveSongs(files);
    return { ok: 1, private: false, folderId: id, folderUrl, files, songs, note: songs.length ? ('Synced ' + songs.length + ' Drive song(s).') : 'The folder is shared, but no .mp3, .m4a, .mp4, or stem packs were found yet.' };
  } catch (e) {
    return { ok: 0, private: !!e.private, folderId: id, folderUrl, files: [], songs: [], note: PRIVATE_NOTE, error: e.message };
  }
}

function safeFileId(id) {
  return /^[\w-]{10,128}$/.test(String(id || '')) ? String(id) : null;
}

async function downloadDriveFile(fileId) {
  const id = safeFileId(fileId);
  if (!id) return null;
  const dest = path.join(cacheDir(), id);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    const metaPath = dest + '.json';
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
    return { path: dest, mimeType: meta.mimeType || 'application/octet-stream', name: meta.name || id };
  }
  const key = process.env.GOOGLE_DRIVE_API_KEY;
  const urls = [];
  if (key) urls.push('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&key=' + encodeURIComponent(key));
  urls.push('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id));
  urls.push('https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t');
  for (const url of urls) {
    const r = await fetch(url, { headers: { 'User-Agent': ua() }, redirect: 'follow' });
    if (!r.ok) continue;
    const ctype = r.headers.get('content-type') || '';
    if (/text\/html/i.test(ctype)) {
      const html = await r.text();
      const confirm = (html.match(/confirm=([0-9A-Za-z_]+)/) || [])[1];
      if (confirm) {
        const r2 = await fetch('https://drive.google.com/uc?export=download&confirm=' + confirm + '&id=' + encodeURIComponent(id), { headers: { 'User-Agent': ua() }, redirect: 'follow' });
        if (r2.ok && !/text\/html/i.test(r2.headers.get('content-type') || '')) {
          return saveDownload(dest, r2, id);
        }
      }
      continue;
    }
    return saveDownload(dest, r, id);
  }
  return null;
}

async function saveDownload(dest, response, id) {
  const buf = Buffer.from(await response.arrayBuffer());
  if (!buf.length) return null;
  fs.writeFileSync(dest, buf);
  const mimeType = response.headers.get('content-type') || 'application/octet-stream';
  const disp = response.headers.get('content-disposition') || '';
  const name = ((disp.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i) || [])[1] || id).replace(/"/g, '');
  fs.writeFileSync(dest + '.json', JSON.stringify({ mimeType, name, bytes: buf.length, hash: crypto.createHash('sha1').update(buf).digest('hex') }));
  return { path: dest, mimeType, name };
}

module.exports = { folderId, syncFolder, downloadDriveFile, safeFileId, groupDriveSongs, PRIVATE_NOTE, CACHE };
