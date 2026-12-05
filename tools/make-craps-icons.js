// Craps app icons (pair of red casino dice on dark felt, PLAYER crimson / HOST gold banner). node tools/make-craps-icons.js
const P = require('puppeteer-core'), fs = require('fs'), path = require('path');
const LABEL = { player: { text: 'PLAYER', fill: '#b3122a', stroke: '#fff', ink: '#fff' }, host: { text: 'HOST', fill: 'url(#gold)', stroke: '#3a2600', ink: '#3a1a00' } };
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
// isometric-ish die: top face n1, front face n2, side face n3
function die(x, y, s, rot, top, front, side) {
  const face = (n, tr, shade) => `<g transform="${tr}"><rect x="-1" y="-1" width="2" height="2" rx=".28" fill="url(#red)"/><rect x="-1" y="-1" width="2" height="2" rx=".28" fill="#000" opacity="${shade}"/>${PIPS[n].map(([a, b]) => `<circle cx="${a * .56}" cy="${b * .56}" r=".2" fill="#fff"/><circle cx="${a * .56}" cy="${b * .56 + .03}" r=".2" fill="#000" opacity=".12"/>`).join('')}</g>`;
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" filter="url(#sh)">
    ${face(top, 'translate(0 -1.15) matrix(.87 .5 -.87 .5 0 0)', 0)}
    ${face(front, 'translate(-.87 .5) matrix(.87 .5 0 1 0 0)', .18)}
    ${face(side, 'translate(.87 .5) matrix(.87 -.5 0 1 0 0)', .38)}
    <path d="M-1.6 -1.15 L0 -.25 L1.6 -1.15" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width=".05"/></g>`; }
function banner(label, k) { const L = LABEL[label], w = 80, top = 42, h = 36;
  return `<g transform="scale(${k})"><rect x="${-w}" y="${top}" width="${2 * w}" height="${h}" rx="12" fill="${L.fill}" stroke="${L.stroke}" stroke-width="4"/><text x="0" y="${top + h / 2 + 1}" text-anchor="middle" dominant-baseline="central" font-family="Archivo Black, Arial Black, sans-serif" font-size="25" fill="${L.ink}" letter-spacing="3">${L.text}</text></g>`; }
function svg(scale, label, k = 1) {
  const ring = label === 'host' ? 'url(#gold)' : '#b3122a';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="512" height="512"><defs>
  <radialGradient id="bg" cx="0" cy="-20" r="140" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0d4a24"/><stop offset="1" stop-color="#03140a"/></radialGradient>
  <linearGradient id="gold" x1="0" y1="-90" x2="0" y2="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#f0b429"/><stop offset="1" stop-color="#b8790f"/></linearGradient>
  <linearGradient id="red" x1="-1" y1="-1" x2="1" y2="1" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff4a5a"/><stop offset="1" stop-color="#c3101f"/></linearGradient>
  <filter id="sh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy=".25" stdDeviation=".18" flood-opacity=".55"/></filter></defs>
  <rect x="-100" y="-100" width="200" height="200" fill="url(#bg)"/>
  <g transform="scale(${scale})"><circle r="92" fill="#0f6a31" stroke="${ring}" stroke-width="7"/><circle r="80" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-dasharray="5 6"/>
  ${die(-30, -14, 25, -12, 5, 6, 4)}${die(34, -4, 25, 14, 6, 2, 3)}</g>${label ? banner(label, k) : ''}</svg>`; }
module.exports = { svg };
if (require.main === module) (async () => {
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), pg = await b.newPage(), notes = '/workspace/craps-notes/icons'; fs.mkdirSync(notes, { recursive: true });
  for (const label of ['player', 'host']) { const suf = '-craps-' + label;
    for (const [f, px, sc, k] of [[`icon${suf}-192.png`, 192, 0.9, 1], [`icon${suf}-512.png`, 512, 0.9, 1], [`icon${suf}-192-maskable.png`, 192, 0.66, 0.72], [`icon${suf}-512-maskable.png`, 512, 0.66, 0.72], [`apple-touch-icon${suf}.png`, 180, 0.86, 0.95], [`favicon${suf}.png`, 64, 1, 1.08]]) {
      await pg.setViewport({ width: px, height: px }); await pg.setContent(`<html><body style="margin:0">${svg(sc, label, k).replace('width="512" height="512"', `width="${px}" height="${px}"`)}</body></html>`); await pg.evaluate(() => document.fonts.ready);
      const out = path.join(__dirname, '../public', f); await pg.screenshot({ path: out, clip: { x: 0, y: 0, width: px, height: px } });
      if (/-512\.png$|apple-touch/.test(f)) fs.copyFileSync(out, path.join(notes, f.replace('apple-touch-icon', 'craps-' + label + '-180').replace(/^icon-craps-(\w+)-512/, 'craps-$1-512').replace(/-craps-\w+\.png$/, '.png'))); }
    fs.writeFileSync(path.join(__dirname, `icon-craps-${label}.svg`), svg(0.9, label)); }
  await b.close(); console.log('craps icons done');
})();
