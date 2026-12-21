'use strict';
// Karaokee singer/lyric sync helpers: clamp offsets and 1-tap Auto-Sync.

function clampSingerLeadMs(v) {
  const n = Math.round((+v || 0) / 10) * 10;
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1000, Math.min(1000, n));
}

function clampLyricOffsetMs(v) {
  const n = Math.round((+v || 0) / 25) * 25;
  if (!Number.isFinite(n)) return 0;
  return Math.max(-2000, Math.min(2000, n));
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
  clampSingerLeadMs,
  clampLyricOffsetMs,
  autoSyncLeadMs,
  lyricOffsetFromSettings,
  normalizeSyncSettings,
};
