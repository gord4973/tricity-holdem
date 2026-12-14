// Sales Floor Showdown station art for the casino floors: game-show stage with a neon sign, trophy, mic and team score bars.
const P = require('puppeteer-core'), path = require('path');
const bulbs = []; for (let x = 34; x <= 606; x += 26) bulbs.push('<circle cx="' + x + '" cy="30" r="5" fill="#fff4c0"/><circle cx="' + x + '" cy="30" r="9" fill="#ffd75a" opacity=".25"/>');
for (let y = 56; y <= 250; y += 26) { bulbs.push('<circle cx="34" cy="' + y + '" r="5" fill="#fff4c0"/><circle cx="606" cy="' + y + '" r="5" fill="#fff4c0"/>'); }
const bars = [['#22d3ee', 250, 150], ['#f5b82e', 250, 205], ['#f43f6e', 250, 178]].map(([c, x, w], i) => '<rect x="' + x + '" y="' + (262 + i * 26) + '" width="' + w + '" height="14" rx="7" fill="' + c + '" opacity=".9"/>').join('');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><defs>' +
  '<radialGradient id="bg" cx="320" cy="150" r="420" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2a1240"/><stop offset=".55" stop-color="#12081c"/><stop offset="1" stop-color="#050207"/></radialGradient>' +
  '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a8"/><stop offset=".5" stop-color="#f0b429"/><stop offset="1" stop-color="#a86a08"/></linearGradient>' +
  '<linearGradient id="floor" x1="0" y1="300" x2="0" y2="400" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1a0c10"/><stop offset="1" stop-color="#3a0c14"/></linearGradient>' +
  '<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter></defs>' +
  '<rect width="640" height="400" fill="url(#bg)"/>' +
  // spotlights
  '<polygon points="120,0 60,330 250,330" fill="#22d3ee" opacity=".07"/><polygon points="520,0 390,330 580,330" fill="#f43f6e" opacity=".08"/><polygon points="320,0 230,330 410,330" fill="#ffd75a" opacity=".08"/>' +
  '<rect y="300" width="640" height="100" fill="url(#floor)"/><ellipse cx="320" cy="318" rx="250" ry="22" fill="#ffd75a" opacity=".08"/>' +
  // marquee frame
  '<rect x="22" y="16" width="596" height="250" rx="22" fill="#1a0508" stroke="url(#gold)" stroke-width="6"/>' + bulbs.join('') +
  // sign text
  '<text x="320" y="118" text-anchor="middle" font-family="Oswald, Arial Narrow, sans-serif" font-weight="700" font-size="62" letter-spacing="6" fill="#67e8f9" stroke="#0e7490" stroke-width="1.5" style="paint-order:stroke">SALES FLOOR</text>' +
  '<text x="320" y="118" text-anchor="middle" font-family="Oswald, Arial Narrow, sans-serif" font-weight="700" font-size="62" letter-spacing="6" fill="#67e8f9" filter="url(#glow)" opacity=".8">SALES FLOOR</text>' +
  '<text x="320" y="200" text-anchor="middle" font-family="Playfair Display, Georgia, serif" font-weight="900" font-size="70" letter-spacing="3" fill="#ffd1dc" stroke="#f43f6e" stroke-width="2" style="paint-order:stroke">SHOWDOWN</text>' +
  '<text x="320" y="200" text-anchor="middle" font-family="Playfair Display, Georgia, serif" font-weight="900" font-size="70" letter-spacing="3" fill="#fb7185" filter="url(#glow)" opacity=".9">SHOWDOWN</text>' +
  '<text x="320" y="240" text-anchor="middle" font-family="Oswald, sans-serif" font-weight="600" font-size="20" letter-spacing="7" fill="#ffe6a8">TEAM SALES GAME SHOW</text>' +
  // trophy left
  '<g transform="translate(118 330)"><path d="M-34 -78 L34 -78 L30 -34 Q26 -8 0 -6 Q-26 -8 -30 -34 Z" fill="url(#gold)" stroke="#7a4a00" stroke-width="2"/><path d="M-34 -72 Q-58 -70 -52 -48 Q-48 -34 -30 -34" fill="none" stroke="url(#gold)" stroke-width="6"/><path d="M34 -72 Q58 -70 52 -48 Q48 -34 30 -34" fill="none" stroke="url(#gold)" stroke-width="6"/><rect x="-6" y="-6" width="12" height="14" fill="url(#gold)"/><path d="M-26 8 L26 8 L30 20 L-30 20 Z" fill="#3a2600" stroke="url(#gold)" stroke-width="2"/><path d="M0 -66 L5 -54 L18 -53 L8 -45 L11 -32 L0 -39 L-11 -32 L-8 -45 L-18 -53 L-5 -54 Z" fill="#7a4a00" opacity=".7"/></g>' +
  // microphone right
  '<g transform="translate(522 330) rotate(18)"><rect x="-16" y="-84" width="32" height="44" rx="16" fill="#c9ced6" stroke="#6b7280" stroke-width="2"/><path d="M-16 -66 H16 M-16 -58 H16 M-8 -84 V-40 M0 -84 V-40 M8 -84 V-40" stroke="#6b7280" stroke-width="1.2"/><path d="M-12 -40 L-8 10 L8 10 L12 -40 Z" fill="#1f2329" stroke="#6b7280" stroke-width="2"/><rect x="-22" y="-44" width="44" height="7" rx="3" fill="url(#gold)"/></g>' +
  '</svg>';
(async () => { const b = await P.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), pg = await b.newPage();
  await pg.setViewport({ width: 640, height: 400 }); await pg.setContent('<html><body style="margin:0">' + svg + '</body></html>'); await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: path.join(__dirname, '../public/casino/art/showdown.png'), clip: { x: 0, y: 0, width: 640, height: 400 } }); await b.close();
  require('child_process'); console.log('ok'); })();
