'use strict';
// Hybrid library helpers: YouTube search, LRCLIB lyrics, Replicate stem separation with disk cache.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const CACHE = path.join(__dirname, '..', 'data', 'club-cache');

function cacheDir() { fs.mkdirSync(CACHE, { recursive: true }); return CACHE; }

const YT_CACHE = new Map();
const YT_TTL_MS = 60 * 60 * 1000;

function ytCacheGet(query) {
  const hit = YT_CACHE.get(query);
  if (!hit) return null;
  if (Date.now() - hit.at > YT_TTL_MS) { YT_CACHE.delete(query); return null; }
  return hit.value;
}
function ytCacheSet(query, value) {
  YT_CACHE.set(query, { at: Date.now(), value });
  if (YT_CACHE.size > 250) YT_CACHE.delete(YT_CACHE.keys().next().value);
}

function pickBestKaraoke(results) {
  const list = results || [];
  const scored = list.map((r, i) => {
    const t = String(r.title || '').toLowerCase();
    let score = 20 - i;
    if (/karaoke/.test(t)) score += 8;
    if (/lyric/.test(t)) score += 3;
    if (/instrumental|backing track/.test(t)) score += 2;
    if (/official video|vevo/.test(t) && !/karaoke/.test(t)) score -= 6;
    if (r.embeddable === false) score -= 30;
    return { r, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].r : null;
}

function pickBestOriginal(results) {
  const list = results || [];
  const scored = list.map((r, i) => {
    const t = String(r.title || '').toLowerCase();
    let score = 20 - i;
    if (/\bkaraoke\b|instrumental|backing track|in the style of|made famous/.test(t)) score -= 25;
    if (/\b(cover|remix|live|nightcore|sped up|slowed|8d|lyrics)\b/.test(t)) score -= 6;
    if (/official (audio|video|music video)|\baudio\b|\bvevo\b|topic/.test(t)) score += 8;
    if (/\b(topic)\b/.test(String(r.channel || '').toLowerCase())) score += 4;
    if (r.embeddable === false) score -= 30;
    return { r, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].r : null;
}

async function markEmbeddable(results) {
  const out = [];
  for (const r of results || []) {
    let embeddable = r.embeddable;
    if (embeddable == null) {
      try {
        const resp = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + r.id), { headers: { 'User-Agent': 'Mozilla/5.0' } });
        embeddable = resp.ok;
      } catch (e) { embeddable = true; }
    }
    out.push({ ...r, embeddable });
  }
  return out;
}

async function withBest(payload, original) {
  const results = await markEmbeddable(payload.results);
  const embeddable = results.filter(r => r.embeddable !== false);
  const best = (original ? pickBestOriginal : pickBestKaraoke)(embeddable.length ? embeddable : results);
  return { ...payload, results, best: best ? best.id : null, bestTitle: best ? best.title : null };
}

async function youtubeApiSearch(query, key) {
  const u = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8&videoEmbeddable=true&q=' + encodeURIComponent(query) + '&key=' + encodeURIComponent(key);
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || 'YouTube search failed');
  return (j.items || []).filter(it => it.id && it.id.videoId).map(it => ({
    id: it.id.videoId, title: it.snippet.title, channel: it.snippet.channelTitle,
    url: 'https://www.youtube.com/watch?v=' + it.id.videoId, stems: false,
    thumb: it.snippet.thumbnails && it.snippet.thumbnails.medium && it.snippet.thumbnails.medium.url,
  }));
}

function extractJsonAfter(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const start = html.indexOf('{', i);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let p = start; p < html.length; p++) {
    const c = html[p];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, p + 1)); } catch (e) { return null; } } }
  }
  return null;
}

function walkVideoRenderers(node, out) {
  if (!node || out.length >= 12) return;
  if (Array.isArray(node)) { for (const x of node) walkVideoRenderers(x, out); return; }
  if (typeof node !== 'object') return;
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const vr = node.videoRenderer;
    const title = (vr.title && ((vr.title.runs && vr.title.runs[0] && vr.title.runs[0].text) || vr.title.simpleText)) || ('YouTube video ' + vr.videoId);
    const channel = (vr.ownerText && vr.ownerText.runs && vr.ownerText.runs[0] && vr.ownerText.runs[0].text) || (vr.longBylineText && vr.longBylineText.runs && vr.longBylineText.runs[0] && vr.longBylineText.runs[0].text) || '';
    const thumb = vr.thumbnail && vr.thumbnail.thumbnails && vr.thumbnail.thumbnails.length ? vr.thumbnail.thumbnails[vr.thumbnail.thumbnails.length - 1].url : undefined;
    if (!out.some(x => x.id === vr.videoId)) out.push({ id: vr.videoId, title, channel, url: 'https://www.youtube.com/watch?v=' + vr.videoId, stems: false, thumb });
  }
  for (const v of Object.values(node)) walkVideoRenderers(v, out);
}

async function youtubeHtmlSearch(query) {
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } });
  if (!r.ok) throw new Error('YouTube search page failed (' + r.status + ')');
  const html = await r.text();
  const data = extractJsonAfter(html, 'var ytInitialData');
  const results = [];
  if (data) walkVideoRenderers(data, results);
  if (!results.length) {
    const ids = [...html.matchAll(/"videoId":"([\w-]{11})"/g)].map(m => m[1]);
    for (const id of ids) {
      if (results.some(x => x.id === id)) continue;
      results.push({ id, title: 'YouTube karaoke ' + id, channel: 'YouTube', url: 'https://www.youtube.com/watch?v=' + id, stems: false });
      if (results.length >= 8) break;
    }
  }
  return results.slice(0, 8);
}

async function youtubeSearch(q, opts) {
  const original = !!(opts && opts.original);
  const key = process.env.YOUTUBE_API_KEY;
  const query = String(q || '').trim().slice(0, 160);
  if (!query) return { ok: 0, error: 'Enter a song or artist' };
  const id = youtubeId(query);
  if (id) return await withBest({ ok: 1, fallback: !key, cached: false, q: query, results: [{ id, title: 'YouTube video ' + id, channel: 'Direct link', url: 'https://www.youtube.com/watch?v=' + id, stems: false }] });
  // original: DeckCraft Pro DJ booth (/host/dj) wants the original recording, not a karaoke cut.
  const searchQ = original || /karaoke|lyric/i.test(query) ? query : (query + ' karaoke');
  const cacheKey = (original ? 'orig:' : '') + (key ? 'api:' : 'html:') + searchQ.toLowerCase();
  const cached = ytCacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };
  try {
    let results = [];
    let fallback = false;
    if (key) {
      try { results = await youtubeApiSearch(searchQ, key); }
      catch (e) { results = await youtubeHtmlSearch(searchQ); fallback = true; }
    } else {
      results = await youtubeHtmlSearch(searchQ);
      fallback = true;
    }
    const payload = await withBest({ ok: 1, fallback, cached: false, q: query, results, hint: fallback ? 'Resolved from YouTube search without an API key. Paste another karaoke link if this cut is wrong.' : undefined }, original);
    ytCacheSet(cacheKey, payload);
    return payload;
  } catch (e) {
    return { ok: 0, error: e.message, fallback: !key, results: [] };
  }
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

module.exports = { youtubeSearch, youtubeId, lrclib, separate, cacheFile, CACHE, pickBestKaraoke };
