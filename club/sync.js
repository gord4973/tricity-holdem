'use strict';
// Karaokee singer/lyric sync helpers: clamp offsets, PA/voice delay, and 1-tap Auto-Sync.

const SINGER_LEAD_MIN_MS = -5000;
const SINGER_LEAD_MAX_MS = 5000;
const LYRIC_OFFSET_MIN_MS = -10000;
const LYRIC_OFFSET_MAX_MS = 10000;
const AUTO_SYNC_MAX_MS = 2500;
const MAX_SYNC_DELAY_SEC = SINGER_LEAD_MAX_MS / 1000;

function clampSingerLeadMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(SINGER_LEAD_MIN_MS, Math.min(SINGER_LEAD_MAX_MS, n));
}

function clampLyricOffsetMs(v) {
  const n = Math.round(+v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(LYRIC_OFFSET_MIN_MS, Math.min(LYRIC_OFFSET_MAX_MS, n));
}

function autoSyncLeadMs(measuredMs) {
  const n = Math.round((+measuredMs || 0) / 10) * 10;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(AUTO_SYNC_MAX_MS, n));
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

function tempoFactor(tempoPct) {
  const t = Math.max(-25, Math.min(25, Math.round(+tempoPct || 0)));
  return 1 + t / 100;
}

// Positive Singer Sync delays Host PA music so a late remote voice can land on, or ahead of, the beat.
function paDelayMs(leadMs) {
  return Math.max(0, clampSingerLeadMs(leadMs));
}

// Negative Singer Sync delays the remote singer voice on the Host so it sits further behind the music.
function voiceDelayMs(leadMs) {
  return Math.max(0, -clampSingerLeadMs(leadMs));
}

function paDelaySongSec(leadMs, tempoPct) {
  return paDelayMs(leadMs) / 1000 * tempoFactor(tempoPct);
}

function performanceNow(base, playing, playheadAt, now, tempoPct) {
  const start = Math.max(0, +base || 0);
  if (!playing) return start;
  const elapsed = Math.max(0, ((+now || 0) - (+playheadAt || 0)) / 1000);
  return start + elapsed * tempoFactor(tempoPct);
}

function paPlayheadSec(performanceSec, leadMs, tempoPct) {
  return Math.max(0, (+performanceSec || 0) - paDelaySongSec(leadMs, tempoPct));
}

function singerPlayheadSec(performanceSec) {
  return Math.max(0, +performanceSec || 0);
}

module.exports = {
  SINGER_LEAD_MIN_MS,
  SINGER_LEAD_MAX_MS,
  LYRIC_OFFSET_MIN_MS,
  LYRIC_OFFSET_MAX_MS,
  AUTO_SYNC_MAX_MS,
  MAX_SYNC_DELAY_SEC,
  clampSingerLeadMs,
  clampLyricOffsetMs,
  autoSyncLeadMs,
  lyricOffsetFromSettings,
  normalizeSyncSettings,
  tempoFactor,
  paDelayMs,
  voiceDelayMs,
  paDelaySongSec,
  performanceNow,
  paPlayheadSec,
  singerPlayheadSec,
};
