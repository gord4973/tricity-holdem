'use strict';
// Hybrid library helpers: YouTube search, LRCLIB lyrics, Replicate stem separation with disk cache.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const CACHE = path.join(__dirname, '..', 'data', 'club-cache');

function cacheDir() { fs.mkdirSync(CACHE, { recursive: true }); return CACHE; }

async function youtubeSearch(q) {
  const key = process.env.YOUTUBE_API_KEY;
  const query = String(q || '').trim().slice(0, 120);
  if (!query) return { ok: 0, error: 'Enter a song or artist' };
  const id = youtubeId(query);
  if (id) return { ok: 1, fallback: !key, results: [{ id, title: 'YouTube video ' + id, channel: 'Direct link', url: 'https://www.youtube.com/watch?v=' + id, stems: false }] };
  if (!key) {
    return { ok: 1, fallback: true, results: [], hint: 'Paste a YouTube karaoke link, or set YOUTUBE_API_KEY for search. YouTube tracks have no stem or key control.' };
  }
  const u = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8&videoEmbeddable=true&q=' + encodeURIComponent(query + ' karaoke') + '&key=' + encodeURIComponent(key);
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok) return { ok: 0, error: (j.error && j.error.message) || 'YouTube search failed' };
  const results = (j.items || []).map(it => ({
    id: it.id.videoId, title: it.snippet.title, channel: it.snippet.channelTitle,
    url: 'https://www.youtube.com/watch?v=' + it.id.videoId, stems: false,
    thumb: it.snippet.thumbnails && it.snippet.thumbnails.medium && it.snippet.thumbnails.medium.url,
  }));
  return { ok: 1, fallback: false, results };
}

function youtubeId(s) {
  const m = String(s).match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || String(s).match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}

async function lrclib(q) {
  const query = String(q || '').trim().slice(0, 160);
  if (!query) return { ok: 0, error: 'Enter a song title' };
  const r = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(query), { headers: { 'User-Agent': 'TricityClub-Karaokee/1.0' } });
  if (!r.ok) return { ok: 0, error: 'Lyrics lookup failed' };
  const arr = await r.json();
  const hit = (arr || []).find(x => x.syncedLyrics) || (arr || [])[0];
  if (!hit) return { ok: 1, found: false };
  return { ok: 1, found: true, title: hit.trackName, artist: hit.artistName, synced: hit.syncedLyrics || '', plain: hit.plainLyrics || '', duration: hit.duration || null };
}

async function separate(buf, filename) {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) return { ok: 0, error: 'AI stem separation needs REPLICATE_API_TOKEN on the server.' };
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24);
  const dir = path.join(cacheDir(), 'stems', hash);
  const meta = path.join(dir, 'meta.json');
  if (fs.existsSync(meta)) return { ok: 1, cached: true, ...JSON.parse(fs.readFileSync(meta, 'utf8')) };
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 'source' + path.extname(filename || '.mp3'));
  fs.writeFileSync(src, buf);

  // Host the file as a data URL for Replicate. Keep uploads modest.
  if (buf.length > 12 * 1024 * 1024) return { ok: 0, error: 'File is too large for separation (12 MB max).' };
  const mime = (filename || '').endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
  const dataUrl = 'data:' + mime + ';base64,' + buf.toString('base64');

  const created = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'wait' },
    body: JSON.stringify({
      version: '25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953', // cjwbw/demucs
      input: { audio: dataUrl, model_name: 'htdemucs', output_format: 'mp3' },
    }),
  });
  let pred = await created.json();
  if (!created.ok) return { ok: 0, error: pred.detail || pred.error || 'Replicate rejected the job' };
  const started = Date.now();
  while (pred.status !== 'succeeded' && pred.status !== 'failed' && pred.status !== 'canceled' && Date.now() - started < 180000) {
    await new Promise(r => setTimeout(r, 2000));
    const pr = await fetch('https://api.replicate.com/v1/predictions/' + pred.id, { headers: { Authorization: 'Bearer ' + token } });
    pred = await pr.json();
  }
  if (pred.status !== 'succeeded') return { ok: 0, error: 'Separation did not finish (' + (pred.status || 'unknown') + ')' };
  const out = pred.output || {};
  const map = {
    instrumental: out.other || out.accompaniment || out.no_vocals || out.instrumental,
    guide: out.vocals || out.lead || out.guide,
    backing: out.backing || out.vocals,
    bass: out.bass, drums: out.drums,
  };
  // Prefer a true instrumental: if demucs returned stems, mix non-vocal later on the client; store vocals as guide.
  const saved = {};
  for (const [k, url] of Object.entries({ guide: map.guide, backing: map.backing, instrumental: map.instrumental, bass: map.bass, drums: map.drums })) {
    if (!url || typeof url !== 'string') continue;
    const fr = await fetch(url);
    if (!fr.ok) continue;
    const ext = url.includes('.wav') ? '.wav' : '.mp3';
    const fp = path.join(dir, k + ext);
    fs.writeFileSync(fp, Buffer.from(await fr.arrayBuffer()));
    saved[k] = '/club/cache/' + hash + '/' + k + ext;
  }
  if (!saved.guide && !saved.instrumental) return { ok: 0, error: 'Separation returned no stems' };
  const info = { hash, stems: saved, source: filename || 'upload' };
  fs.writeFileSync(meta, JSON.stringify(info));
  return { ok: 1, cached: false, ...info };
}

function cacheFile(hash, file) {
  if (!/^[a-f0-9]{24}$/.test(hash) || !/^[\w.-]+$/.test(file)) return null;
  const p = path.join(CACHE, 'stems', hash, file);
  return fs.existsSync(p) ? p : null;
}

module.exports = { youtubeSearch, youtubeId, lrclib, separate, cacheFile, CACHE };
