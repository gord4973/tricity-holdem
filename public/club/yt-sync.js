'use strict';
// YouTube iframe clocks drift and getCurrentTime() is coarse. Correct only on real drift,
// and never seek so often that audio restarts in a machine-gun loop.
(() => {
  const DRIFT_SEC = 0.85;
  const SEEK_COOLDOWN_MS = 1600;

  function shouldSeekYouTube(opts) {
    const o = opts || {};
    if (!o.playing) return false;
    if (o.force) return true;
    const cur = o.currentTime;
    const target = Number(o.targetTime);
    if (cur == null || !Number.isFinite(cur) || !Number.isFinite(target)) return false;
    if (Math.abs(cur - target) < (o.driftSec != null ? o.driftSec : DRIFT_SEC)) return false;
    const last = Number(o.lastSeekAt) || 0;
    const now = Number(o.now) || Date.now();
    if (last && now - last < (o.cooldownMs != null ? o.cooldownMs : SEEK_COOLDOWN_MS)) return false;
    return true;
  }

  const api = { DRIFT_SEC, SEEK_COOLDOWN_MS, shouldSeekYouTube };
  if (typeof window !== 'undefined') window.KaraokeeYtSync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
