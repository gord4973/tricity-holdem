// Casino app icons: both use the gold chip (black edge spots, dotted ring, dark centre, black banner with gold lettering).
// Centre = casino entrance (lit marquee + CASINO sign, columns, warm-lit doors); tiny crown only on the HOST marquee. HOST / PLAYER banner.
// node tools/make-casino-icons.js  -> public/icon-casino-{player,host}-*.png, apple-touch, favicon; copies to /workspace/casino-notes/icons
const P = require('puppeteer-core'), fs = require('fs'), path = require('path');
// Both icons share the gold-chip host style; centre = bold casino entrance (marquee, sign, columns, lit doors).
const entrance = (host) => {
  const bulbs = [];
  for (let x = -43; x <= 43; x += 7.2) bulbs.push('<circle cx="' + x.toFixed(1) + '" cy="2.4" r="1.6" fill="#fff6cc"/>');
  const col = x => '<rect x="' + (x - 3.4) + '" y="9" width="6.8" height="31" fill="url(#colG)"/><rect x="' + (x - 5) + '" y="6.4" width="10" height="3.2" rx="1" fill="url(#gold)"/><rect x="' + (x - 5) + '" y="39.6" width="10" height="3.2" rx="1" fill="url(#gold)"/>';
  const cols = [-40, -28, 28, 40].map(col).join('');
  const door = sd => '<path d="M' + (sd * 1.4) + ' 42 L' + (sd * 1.4) + ' 20 Q' + (sd * 1.4) + ' 9 ' + (sd * 9) + ' 9 L' + (sd * 17) + ' 9 L' + (sd * 17) + ' 42 Z" fill="url(#doorG)" stroke="#7a4a00" stroke-width="1.3"/><path d="M' + (sd * 5) + ' 38 L' + (sd * 5) + ' 21 Q' + (sd * 5) + ' 13 ' + (sd * 9.5) + ' 13 L' + (sd * 13.5) + ' 13 L' + (sd * 13.5) + ' 38 Z" fill="none" stroke="#a86a08" stroke-width=".9" opacity=".8"/>';
  const crown = host ? '<g transform="translate(0 -47) scale(.6)"><path d="M-16 6 L-18 -7 L-9 0 L0 -11 L9 0 L18 -7 L16 6 Z" fill="url(#gold)" stroke="#7a4a00" stroke-width="1.8" stroke-linejoin="round"/><rect x="-16.5" y="6" width="33" height="4.5" rx="1.5" fill="url(#gold)" stroke="#7a4a00" stroke-width="1.6"/><circle cx="0" cy="-13" r="2.6" fill="#ff3b4e"/></g>' : '';
  return '<clipPath id="inlay"><circle r="56"/></clipPath><g clip-path="url(#inlay)">' +
    '<circle r="58" fill="url(#black)"/>' +
    '<circle cx="0" cy="10" r="44" fill="#ffb300" opacity=".1"/>' +
    // facade
    '<path d="M-48 44 L-48 -8 L-30 -8 L-30 -20 L30 -20 L30 -8 L48 -8 L48 44 Z" fill="#3a0a12"/>' +
    '<path d="M-48 44 L-48 -8 L-30 -8 L-30 -20 L30 -20 L30 -8 L48 -8 L48 44 Z" fill="none" stroke="#a86a08" stroke-width="1.4"/>' +
    '<path d="M-30 -20 L0 -33 L30 -20 Z" fill="#3a0a12" stroke="#a86a08" stroke-width="1.4" stroke-linejoin="round"/>' +
    cols +
    // doors with warm glow
    '<path d="M-20 43 L-20 20 Q-20 6 -9 6 L9 6 Q20 6 20 20 L20 43 Z" fill="#ffd75a" opacity=".3"/>' +
    door(-1) + door(1) +
    '<circle cx="-3" cy="28" r="1.1" fill="#5a3200"/><circle cx="3" cy="28" r="1.1" fill="#5a3200"/>' +
    // steps + carpet
    '<rect x="-50" y="43" width="100" height="4" fill="#5a3a10"/><rect x="-54" y="47" width="108" height="4" fill="#3a2600"/><rect x="-58" y="51" width="116" height="8" fill="#2a1c08"/>' +
    '<path d="M-6 43 L-12 60 L12 60 L6 43 Z" fill="#c8102e"/>' +
    // marquee sign band across the top of the doors
    '<rect x="-46" y="-12" width="92" height="17" rx="3" fill="url(#redM)" stroke="#ffd75a" stroke-width="1.8"/>' + bulbs.join('') +
    '<text x="0" y="-3.2" text-anchor="middle" dominant-baseline="central" font-family="Playfair Display, DejaVu Serif, serif" font-weight="900" font-size="14" fill="#fff3c4" stroke="#ff9d00" stroke-width=".5" letter-spacing=".6" style="paint-order:stroke">CASINO</text>' +
    // neon arch above the marquee
    '<path d="M-26 -22 Q0 -36 26 -22" fill="none" stroke="#ff3b5c" stroke-width="2.2"/>' +
    crown + '</g>';
};
function banner(label, k) {
  const txt = label === 'host' ? 'HOST' : 'PLAYER', fs = label === 'host' ? 23 : 21, ls = label === 'host' ? 3 : 2;
  return '<g transform="scale(' + k + ')"><rect x="-74" y="44" width="148" height="34" rx="11" fill="#14100a" stroke="url(#gold)" stroke-width="4"/><text x="0" y="62" text-anchor="middle" dominant-baseline="central" font-family="Archivo Black, Arial Black, DejaVu Sans, sans-serif" font-weight="900" font-size="' + fs + '" fill="#ffd75a" letter-spacing="' + ls + '">' + txt + '</text></g>';
}
function svg(kind, scale, k = 1, withLabel = true) {
  const inserts = Array.from({ length: 8 }, (_, i) => '<rect x="-9" y="-92" width="18" height="22" rx="2" fill="#14100a" transform="rotate(' + (i * 45 + 22.5) + ')"/>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="512" height="512"><defs>' +
    '<radialGradient id="bg" cx="0" cy="-30" r="150" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3a2600"/><stop offset="1" stop-color="#0c0700"/></radialGradient>' +
    '<linearGradient id="gold" x1="0" y1="-90" x2="0" y2="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff0a8"/><stop offset=".45" stop-color="#f0b429"/><stop offset="1" stop-color="#a86a08"/></linearGradient>' +
    '<linearGradient id="colG" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a86a08"/><stop offset=".4" stop-color="#ffe9a0"/><stop offset="1" stop-color="#8a5a00"/></linearGradient>' +
    '<linearGradient id="doorG" x1="0" y1="9" x2="0" y2="42" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff6c8"/><stop offset=".5" stop-color="#ffcf4a"/><stop offset="1" stop-color="#d99a0c"/></linearGradient>' +
    '<linearGradient id="redM" x1="0" y1="-12" x2="0" y2="5" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6a0a18"/><stop offset="1" stop-color="#3a040c"/></linearGradient>' +
    '<radialGradient id="black" cx="-10" cy="-14" r="70" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2e2618"/><stop offset="1" stop-color="#0a0805"/></radialGradient>' +
    '<radialGradient id="shine" cx="-30" cy="-45" r="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
    '<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-opacity=".6"/></filter></defs>' +
    '<rect x="-100" y="-100" width="200" height="200" fill="url(#bg)"/>' +
    '<g transform="scale(' + scale + ')"><g filter="url(#sh)"><circle r="92" fill="url(#gold)"/>' + inserts +
    '<circle r="68" fill="none" stroke="#3a2600" stroke-width="3" stroke-dasharray="4 5"/>' +
    '<circle r="60" fill="url(#black)" stroke="url(#gold)" stroke-width="4"/>' +
    entrance(kind === 'host') + '<circle r="92" fill="url(#shine)" pointer-events="none"/></g></g>' + (withLabel ? banner(kind, k) : '') + '</svg>';
}
module.exports = { svg };
if (require.main === module) (async () => {
  const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), pg = await b.newPage(), notes = '/workspace/casino-notes/icons'; fs.mkdirSync(notes, { recursive: true });
  for (const kind of ['player', 'host']) { const suf = '-casino-' + kind;
    for (const [f, px, sc, k, lab] of [['icon' + suf + '-192.png', 192, 0.92, 1, 1], ['icon' + suf + '-512.png', 512, 0.92, 1, 1], ['icon' + suf + '-192-maskable.png', 192, 0.68, 0.72, 1], ['icon' + suf + '-512-maskable.png', 512, 0.68, 0.72, 1], ['apple-touch-icon' + suf + '.png', 180, 0.9, 0.95, 1], ['favicon' + suf + '.png', 64, 1.02, 1, 0]]) {
      await pg.setViewport({ width: px, height: px }); await pg.setContent('<html><body style="margin:0">' + svg(kind, sc, k, !!lab).replace('width="512" height="512"', 'width="' + px + '" height="' + px + '"') + '</body></html>'); await pg.evaluate(() => document.fonts.ready);
      const out = path.join(__dirname, '../public', f); await pg.screenshot({ path: out, clip: { x: 0, y: 0, width: px, height: px } });
      if (/-512\.png$/.test(f)) fs.copyFileSync(out, path.join(notes, 'casino-' + kind + '-512.png'));
      if (/apple-touch/.test(f)) fs.copyFileSync(out, path.join(notes, 'casino-' + kind + '-180.png'));
      if (/favicon/.test(f)) fs.copyFileSync(out, path.join(notes, 'casino-' + kind + '-favicon.png')); }
    fs.writeFileSync(path.join(__dirname, 'icon-casino-' + kind + '.svg'), svg(kind, 0.92, 1)); }
  await b.close(); console.log('casino icons done');
})();
