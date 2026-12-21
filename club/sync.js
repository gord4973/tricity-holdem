'use strict';
// Karaokee singer/lyric sync helpers: clamp offsets and 1-tap Auto-Sync.

const SINGER_LEAD_MIN_MS = -5000;
const SINGER_LEAD_MAX_MS = 5000;
const LYRIC_OFFSET_MIN_MS = -10000;
const LYRIC_OFFSET_MAX_MS = 10000;

function clampSingerLeadMs(v) {
  const n = Math.round((+v || 0) / 10) * 10;
  if (!Number.isFinite(n)) return 0;
  return Math.max(SINGER_LEAD_MIN_MS, Math.min(SINGER_LEAD_MAX_MS, n));
}

function clampLyricOffsetMs(v) {
  const n = Math.round((+v || 0) / 25) * 25;
  if (!Number.isFinite(n)) return 0;
  return Math.max(LYRIC_OFFSET_MIN_MS, Math.min(LYRIC_OFFSET_MAX_MS, n));
}

function autoSyncLeadMs(measuredMs) {
  const n = Math.round((+measuredMs || 0) / 10) * 10;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(800, n));
}

function lyricOffsetFromSettings(settings) {
  const s = settings || {};
  if (s.lyricOffsetMs != null) return clampLyricOffsetMs(s.lyricOffsetMs);
  return clampLyricOffsetMs(s.lyricsOffset || 0);
}

function normalizeSyncSettings(settings) {
  const s = settings || {};
  const lyric = lyricOffsetFromSettings(s);
  s.lyricOffsetMs = lyric;
  s.lyricsOffset = lyric;
  s.singerLeadMs = clampSingerLeadMs(s.singerLeadMs || 0);
  return s;
}

module.exports = {
  SINGER_LEAD_MIN_MS,
  SINGER_LEAD_MAX_MS,
  LYRIC_OFFSET_MIN_MS,
  LYRIC_OFFSET_MAX_MS,
  clampSingerLeadMs,
  clampLyricOffsetMs,
  autoSyncLeadMs,
  lyricOffsetFromSettings,
  normalizeSyncSettings,
};
