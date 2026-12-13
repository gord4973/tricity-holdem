// Casino app icons: casino chip. PLAYER = red chip, white inserts, suits; HOST = gold chip, black inserts, crown + HOST banner.
// node tools/make-casino-icons.js  -> public/icon-casino-{player,host}-*.png, apple-touch, favicon; copies to /workspace/casino-notes/icons
const P = require('puppeteer-core'), fs = require('fs'), path = require('path');
const T = {
  player: { base: 'url(#red)', insert: '#fff7e6', ring: '#fff7e6', inlay: 'url(#ivory)', ink: '#b3122a', label: 'PLAYER', bFill: '#b3122a', bStroke: '#fff7e6', bInk: '#fff', bg: ['#4a0610', '#120204'] },
  host: { base: 'url(#gold)', insert: '#14100a', ring: '#3a2600', inlay: 'url(#black)', ink: 'url(#gold)', label: 'HOST', bFill: '#14100a', bStroke: 'url(#gold)', bInk: '#ffd75a', bg: ['#3a2600', '#0c0700'] },
};
const suits = ink => '<g font-family="DejaVu Sans, Arial, sans-serif" font-size="30" text-anchor="middle" dominant-baseline="central">' +
  [['♠', 0, -24, ink], ['♥', 24, 0, '#d0102a'], ['♣', 0, 24, ink], ['♦', -24, 0, '#d0102a']].map(([c, x, y, f]) => '<text x="' + x + '" y="' + y + '" fill="' + f + '">' + c + '</text>').join('') + '</g>';
const crown = '<g transform="translate(0 -4) scale(1.05)"><path d="M-30 14 L-34 -14 L-17 0 L0 -24 L17 0 L34 -14 L30 14 Z" fill="url(#gold)" stroke="#7a4a00" stroke-width="2" stroke-linejoin="round"/><rect x="-31" y="15" width="62" height="9" rx="3" fill="url(#gold)" stroke="#7a4a00" stroke-width="2"/><circle cx="0" cy="-27" r="5" fill="#ff3b4e"/><circle cx="-35" cy="-17" r="4" fill="#ffd75a"/><circle cx="35" cy="-17" r="4" fill="#ffd75a"/><circle cx="-12" cy="19.5" r="2.6" fill="#b3122a"/><circle cx="0" cy="19.5" r="2.6" fill="#1b5bd6"/><circle cx="12" cy="19.5" r="2.6" fill="#b3122a"/></g>';
function svg(kind, scale, k = 1, withLabel = true) {
  const t = T[kind];
  const inserts = Array.from({ length: 8 }, (_, i) => '<rect x="-9" y="-92" width="18" height="22" rx="2" fill="' + t.insert + '" transform="rotate(' + (i * 45 + 22.5) + ')"/>').join('');
  const banner = withLabel ? '<g transform="scale(' + k + ')"><rect x="-74" y="44" width="148" height="34" rx="11" fill="' + t.bFill + '" stroke="' + t.bStroke + '" stroke-width="4"/><text x="0" y="62" text-anchor="middle" dominant-baseline="central" font-family="Archivo Black, Arial Black, DejaVu Sans, sans-serif" font-weight="900" font-size="23" fill="' + t.bInk + '" letter-spacing="3">' + t.label + '</text></g>' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="512" height="512"><defs>' +
    '<radialGradient id="bg" cx="0" cy="-30" r="150" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="' + t.bg[0] + '"/><stop offset="1" stop-color="' + t.bg[1] + '"/></radialGradient>' +
    '<linearGradient id="gold" x1="0" y1="-90" x2="0" y2="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff0a8"/><stop offset=".45" stop-color="#f0b429"/><stop offset="1" stop-color="#a86a08"/></linearGradient>' +
    '<linearGradient id="red" x1="-80" y1="-80" x2="80" y2="80" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff4256"/><stop offset=".55" stop-color="#c8102e"/><stop offset="1" stop-color="#7d0718"/></linearGradient>' +
    '<radialGradient id="ivory" cx="-10" cy="-14" r="70" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fffdf5"/><stop offset="1" stop-color="#e9dcc0"/></radialGradient>' +
    '<radialGradient id="black" cx="-10" cy="-14" r="70" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2e2618"/><stop offset="1" stop-color="#0a0805"/></radialGradient>' +
    '<radialGradient id="shine" cx="-30" cy="-45" r="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
    '<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-opacity=".6"/></filter></defs>' +
    '<rect x="-100" y="-100" width="200" height="200" fill="url(#bg)"/>' +
    '<g transform="scale(' + scale + ')"><g filter="url(#sh)"><circle r="92" fill="' + t.base + '"/>' + inserts +
    '<circle r="68" fill="none" stroke="' + t.ring + '" stroke-width="3" stroke-dasharray="4 5"/>' +
    '<circle r="60" fill="' + t.inlay + '" stroke="' + (kind === 'host' ? 'url(#gold)' : '#c8102e') + '" stroke-width="4"/>' +
    (kind === 'host' ? crown : suits('#14100a')) + '<circle r="92" fill="url(#shine)"/></g></g>' + banner + '</svg>';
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
