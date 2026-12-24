'use strict';

function livePlayhead(state, nowMs) {
  if (!state) return 0;
  let head = Number(state.playhead) || 0;
  if (state.playing) {
    const at = Number(state.playheadAt) || nowMs || Date.now();
    head += Math.max(0, ((nowMs || Date.now()) - at) / 1000);
  }
  return Math.max(0, head);
}

function remainingNow(state, nowMs) {
  if (!state || !state.now) return 0;
  const dur = Number(state.now.duration) || 0;
  if (!dur) return 0;
  return Math.max(0, dur - livePlayhead(state, nowMs));
}

function queueWaitSeconds(state, qid, nowMs) {
  if (!state || !qid) return 0;
  if (state.now && state.now.qid === qid) return 0;
  let wait = remainingNow(state, nowMs);
  for (const item of state.queue || []) {
    if (item && item.qid === qid) return wait;
    wait += Number(item && item.duration) || 0;
  }
  return wait;
}

function formatWait(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

module.exports = { livePlayhead, remainingNow, queueWaitSeconds, formatWait };
