// Roulette app icons (a single-zero wheel with gold turret and ivory ball on dark felt, PLAYER crimson / HOST gold banner).
// Same frame as the craps icons. node tools/make-roulette-icons.js
const P = require('puppeteer-core'), fs = require('fs'), path = require('path');
const LABEL = { player: { text: 'PLAYER', fill: '#b3122a', stroke: '#fff', ink: '#fff' }, host: { text: 'HOST', fill: 'url(#gold)', stroke: '#3a2600', ink: '#3a1a00' } };
const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const pt = (r, a) => [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)];
function wheel(R) {
  const N = ORDER.length, seg = Math.PI * 2 / N, off = -Math.PI / 2; let o = '';
  o += `<circle r="${R}" fill="url(#wood)" stroke="url(#gold)" stroke-width="${R * .045}"/><circle r="${R * .86}" fill="url(#track)"/>`;
  for (let i = 0; i < N; i++) { const n = ORDER[i], a0 = off + i * seg - seg / 2, a1 = a0 + seg, c = n === 0 ? '#0e8a3e' : RED.has(n) ? '#d0101c' : '#141414';
    const [x0, y0] = pt(R * .74, a0), [x1, y1] = pt(R * .74, a1), [x2, y2] = pt(R * .5, a1), [x3, y3] = pt(R * .5, a0);
    o += `<path d="M${x0} ${y0} A${R * .74} ${R * .74} 0 0 1 ${x1} ${y1} L${x2} ${y2} A${R * .5} ${R * .5} 0 0 0 ${x3} ${y3}Z" fill="${c}" stroke="#e9c770" stroke-width="${R * .012}"/>`; }
  o += `<circle r="${R * .5}" fill="url(#cone)" stroke="url(#gold)" stroke-width="${R * .03}"/>`;
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, [x, y] = pt(R * .33, a); o += `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="url(#gold)" stroke-width="${R * .07}" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="${R * .06}" fill="url(#knob)"/>`; }
  o += `<circle r="${R * .13}" fill="url(#knob)"/>`;
  const [bx, by] = pt(R * .62, off + 3 * seg); o += `<circle cx="${bx}" cy="${+by + R * .02}" r="${R * .075}" fill="#000" opacity=".45"/><circle cx="${bx}" cy="${by}" r="${R * .07}" fill="url(#ball)"/>`;
  return o;
}
function banner(label, k) { const L = LABEL[label], w = 80, top = 42, h = 36;
  return `<g transform="scale(${k})"><rect x="${-w}" y="${top}" width="${2 * w}" height="${h}" rx="12" fill="${L.fill}" stroke="${L.stroke}" stroke-width="4"/><text x="0" y="${top + h / 2 + 1}" text-anchor="middle" dominant-baseline="central" font-family="Archivo Black, Arial Black, sans-serif" font-size="25" fill="${L.ink}" letter-spacing="3">${L.text}</text></g>`; }
function svg(scale, label, k = 1) {
  const ring = label === 'host' ? 'url(#gold)' : '#b3122a';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="512" height="512"><defs>
  <radialGradient id="bg" cx="0" cy="-20" r="140" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0d4a24"/><stop offset="1" stop-color="#03140a"/></radialGradient>
  <linearGradient id="gold" x1="0" y1="-90" x2="0" y2="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#f0b429"/><stop offset="1" stop-color="#b8790f"/></linearGradient>
  <radialGradient id="wood" r="1"><stop offset=".8" stop-color="#7a3f17"/><stop offset="1" stop-color="#2a1205"/></radialGradient>
  <radialGradient id="track" r="1"><stop offset=".8" stop-color="#6e5232"/><stop offset=".9" stop-color="#e9d6ad"/><stop offset="1" stop-color="#8e7048"/></radialGradient>
  <radialGradient id="cone" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#b06a2e"/><stop offset="1" stop-color="#3a1c08"/></radialGradient>
  <radialGradient id="knob" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#e7c66d"/><stop offset="1" stop-color="#7a5a17"/></radialGradient>
  <radialGradient id="ball" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#ecebe6"/><stop offset="1" stop-color="#8d8b84"/></radialGradient>
  <filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-opacity=".6"/></filter></defs>
  <rect x="-100" y="-100" width="200" height="200" fill="url(#bg)"/>
  <g transform="scale(${scale})"><circle r="92" fill="#0f6a31" stroke="${ring}" stroke-width="7"/><circle r="84" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-dasharray="5 6"/>
  <g transform="translate(0 -8)" filter="url(#sh)">${wheel(64)}</g></g>${label ? banner(label, k) : ''}</svg>`; }
module.exports = { svg };
if (require.main === module) (async () => {
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), pg = await b.newPage(), notes = '/workspace/casino-notes/shots/roulette/icons'; fs.mkdirSync(notes, { recursive: true });
  for (const label of ['player', 'host']) { const suf = '-roulette-' + label;
    for (const [f, px, sc, k] of [[`icon${suf}-192.png`, 192, 0.9, 1], [`icon${suf}-512.png`, 512, 0.9, 1], [`icon${suf}-192-maskable.png`, 192, 0.66, 0.72], [`icon${suf}-512-maskable.png`, 512, 0.66, 0.72], [`apple-touch-icon${suf}.png`, 180, 0.86, 0.95], [`favicon${suf}.png`, 64, 1, 1.08]]) {
      await pg.setViewport({ width: px, height: px }); await pg.setContent(`<html><body style="margin:0">${svg(sc, label, k).replace('width="512" height="512"', `width="${px}" height="${px}"`)}</body></html>`); await pg.evaluate(() => document.fonts.ready);
      const out = path.join(__dirname, '../public', f); await pg.screenshot({ path: out, clip: { x: 0, y: 0, width: px, height: px } }); fs.copyFileSync(out, path.join(notes, f)); }
    fs.writeFileSync(path.join(__dirname, `icon-roulette-${label}.svg`), svg(0.9, label)); }
  await b.close(); console.log('roulette icons done');
})();
