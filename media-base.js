'use strict';
// Offloaded static media lives in the public Supabase Storage bucket. Render keeps HTML/CSS/JS/fonts
// plus lightweight manifests so directory listings and voice packs still resolve after the bytes leave disk.
const DEFAULT_MEDIA_BASE_URL = 'https://jlyeinkoqfswvzxlrqaj.supabase.co/storage/v1/object/public/app-media/tricity-club';

const KEEP_LOCAL = new Set([
  '/gorilla/media/manifest.json',
  '/gorilla/media/README.md',
  '/gorilla/media/v3/README.md',
  '/craps/voice/manifest.js',
  '/craps/voice/CREDITS.md',
  '/craps/sfx/CREDITS.md',
  '/roulette/voice/manifest.js',
  '/madness/sfx/index.json',
  '/madness/sfx/CREDITS.md',
  '/madness/photo/wheel-rim.json',
  '/host-dj/manual/videos/index.json',
  '/host/dj/manual/videos/index.json',
  '/club/songs/CREDITS.txt',
  '/training/index.html',
  '/training/guides.js',
  '/training/training.css',
]);

function mediaBase() {
  return String(process.env.MEDIA_BASE_URL || DEFAULT_MEDIA_BASE_URL).replace(/\/$/, '');
}

function pathnameOf(u) {
  const s = String(u || '');
  const q = s.indexOf('?');
  const h = s.indexOf('#');
  let end = s.length;
  if (q >= 0) end = Math.min(end, q);
  if (h >= 0) end = Math.min(end, h);
  return s.slice(0, end);
}

function storagePath(p) {
  if (p.startsWith('/host/dj/manual/')) return '/host-dj/manual/' + p.slice('/host/dj/manual/'.length);
  return p;
}

function isOffloadedPath(p) {
  const pathOnly = pathnameOf(p);
  if (!pathOnly || KEEP_LOCAL.has(pathOnly)) return false;
  if (pathOnly.startsWith('/gorilla/media/')) return true;
  if (pathOnly.startsWith('/club/songs/')) return true;
  if (pathOnly.startsWith('/craps/voice/') || pathOnly.startsWith('/craps/sfx/')) return true;
  if (pathOnly.startsWith('/roulette/voice/')) return true;
  if (pathOnly.startsWith('/madness/art/') || pathOnly.startsWith('/madness/photo/') || pathOnly.startsWith('/madness/sfx/')) return true;
  if (pathOnly.startsWith('/finder/img/')) return true;
  if (pathOnly.startsWith('/host-dj/manual/') || pathOnly.startsWith('/host/dj/manual/')) return true;
  return /^\/training\/[^/]+\.(?:pdf|jpe?g|png|webp|mp3|mp4|m4a)$/i.test(pathOnly);
}

function encodeMediaPath(p) {
  return String(p).replace(/@/g, '%40');
}

function mediaUrl(u) {
  if (!u || typeof u !== 'string') return u;
  if (/^(?:https?:|blob:|data:)/i.test(u)) return u;
  const pathOnly = pathnameOf(u);
  const rest = u.slice(pathOnly.length);
  const abs = pathOnly.startsWith('/') ? pathOnly : '/' + pathOnly;
  if (!isOffloadedPath(abs)) return u;
  return mediaBase() + encodeMediaPath(storagePath(abs)) + rest;
}

function rewriteMediaUrls(text) {
  if (!text) return text;
  return String(text).replace(/(^|["'(=\s])(\/(?:gorilla\/media|club\/songs|craps\/(?:voice|sfx)|roulette\/voice|madness\/(?:art|photo|sfx)|finder\/img|host-dj\/manual|host\/dj\/manual|training)\/[^"' )\s]+)/g, (all, pre, url) => pre + mediaUrl(url));
}

function injectMediaTags(html, ver) {
  const tags = `<script src="/media-config.js"></script><script src="/media.js?v=${ver || ''}"></script>`;
  const rewritten = rewriteMediaUrls(html);
  if (/<head[^>]*>/i.test(rewritten)) return rewritten.replace(/<head([^>]*)>/i, `<head$1>${tags}`);
  return tags + rewritten;
}

function staticCacheControl(filePath) {
  const f = String(filePath || '');
  if (f.endsWith('.html')) return 'no-store, max-age=0';
  if (f.endsWith('sw.js') || f.endsWith('media-config.js')) return 'no-cache';
  if (/manifest[^/]*\.json$/.test(f) || f.endsWith('.webmanifest')) return 'no-cache';
  if (/[\\/]host-dj[\\/]assets[\\/]/.test(f)) return 'public, max-age=31536000, immutable';
  if (/\.(?:woff2?|ttf|otf)$/i.test(f)) return 'public, max-age=31536000, immutable';
  if (/\.(?:js|css)$/i.test(f)) return 'public, max-age=86400';
  if (/\.(?:png|jpe?g|webp|gif|svg|ico|mp3|mp4|m4a|pdf|wav|json)$/i.test(f)) return 'public, max-age=604800';
  return 'public, max-age=3600';
}

module.exports = {
  DEFAULT_MEDIA_BASE_URL,
  KEEP_LOCAL,
  mediaBase,
  isOffloadedPath,
  encodeMediaPath,
  mediaUrl,
  rewriteMediaUrls,
  injectMediaTags,
  staticCacheControl,
  storagePath,
};
