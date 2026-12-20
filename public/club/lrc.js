'use strict';
function parseLrc(text) {
  const lines = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const re = /\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]/g; let m, last = 0, stamps = [];
    while ((m = re.exec(raw))) { stamps.push(parseInt(m[1], 10) * 60 + parseFloat(m[2])); last = re.lastIndex; }
    const lyric = raw.slice(last).trim();
    for (const t of stamps) if (lyric) lines.push({ t, text: lyric });
  }
  lines.sort((a, b) => a.t - b.t);
  return lines;
}
function lineAt(lines, t) {
  let i = 0; while (i + 1 < lines.length && lines[i + 1].t <= t) i++;
  return { cur: lines[i] || null, next: lines[i + 1] || null, index: i };
}
window.parseLrc = parseLrc; window.lineAt = lineAt;
