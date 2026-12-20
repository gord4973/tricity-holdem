'use strict';
// Karaokee scoring uses the same point band and leaderboard order as Tricity Casino Team Quiz.
// Team Quiz: pts(ms) = max(10, round(100 - 90 * min(ms, QT) / QT)); board sorts by score, then join time; rank is 1-based.
const QT = 20000;
const pts = ms => Math.max(10, Math.round(100 - 90 * Math.min(ms, QT) / QT));

// quality 1 (perfect / 5 stars) scores 100, quality 0 scores 10 — the same 100→10 curve as a correct quiz answer.
function qualityPts(quality) {
  const q = Math.max(0, Math.min(1, +quality || 0));
  return pts((1 - q) * QT);
}

function performancePoints({ pitch, votes }) {
  const parts = [];
  if (pitch != null && Number.isFinite(+pitch)) parts.push(Math.max(0, Math.min(100, +pitch)) / 100);
  const stars = (votes || []).map(Number).filter(n => n >= 1 && n <= 5);
  if (stars.length) parts.push((stars.reduce((a, b) => a + b, 0) / stars.length) / 5);
  if (!parts.length) return 0;
  return qualityPts(parts.reduce((a, b) => a + b, 0) / parts.length);
}

function board(players) {
  return Object.values(players || {})
    .filter(p => p && p.admitted !== false)
    .sort((a, b) => (b.score || 0) - (a.score || 0) || (a.joined || 0) - (b.joined || 0))
    .map((p, i) => ({ id: p.id, name: p.name, score: p.score || 0, rank: i + 1, badge: badgeFor(i + 1) }));
}

function badgeFor(rank) {
  return rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '';
}

module.exports = { QT, pts, qualityPts, performancePoints, board, badgeFor };
