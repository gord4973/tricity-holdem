// Tricity Roulette - shared client helpers (host + phones): layout, wheel, racetrack, install pop-up. Play money only.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = c => { const neg = c < 0; c = Math.abs(Math.round(c)); const s = '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return neg ? '−' + s : s; };
const netTxt = n => n > 0 ? '+' + money(n) : n < 0 ? money(n) : '$0';
function toast(m, cls = '') { let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); } t.className = 'toast show ' + cls; t.textContent = m; clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', 2600); }
const LVL = { beginner: 'Beginner', regular: 'Regular', pro: 'Pro', highroller: 'High Roller' };
const botTag = p => p && p.bot ? `<span class="botb ${p.bot}">🤖 ${LVL[p.bot]}</span>` : '';
const CHIPS = [{ v: 100, l: '1', c: 'c1' }, { v: 500, l: '5', c: 'c5' }, { v: 2500, l: '25', c: 'c25' }, { v: 10000, l: '100', c: 'c100' }, { v: 50000, l: '500', c: 'c500' }];
function breakChips(c) { const out = []; for (const d of [...CHIPS].reverse()) { const n = Math.floor(c / d.v); for (let i = 0; i < n; i++) out.push(d); c -= n * d.v; } return out; }
const chipHTML = (d, cls = '') => `<span class="chip ${d.c} ${cls}"><b>${d.l}</b></span>`;
function stackHTML(c, max = 5) { const ch = breakChips(c).slice(0, max).reverse(); return `<span class=stack>${ch.map((d, i) => `<span class="chip ${d.c}" style="--i:${i}"><b>${d.l}</b></span>`).join('')}</span>`; }
const vib = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };

// ---- wheel + bets (mirrors roulette/engine.js) ----
const R_WHEEL = { eu: [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26],
  us: [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2] };
const R_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const rColor = n => n === 0 || n === 37 ? 'green' : R_RED.has(n) ? 'red' : 'black';
const rLabel = n => n === 37 ? '00' : String(n);
const numBadge = (n, cls = '') => `<span class="rnum ${rColor(n)} ${cls}">${rLabel(n)}</span>`;
const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
function rCover(key) {
  const m = /^(n|sp|st|tr|co|sl|dz|cl):([\d-]+)$/.exec(key);
  if (!m) return ({ red: range(1, 36).filter(n => R_RED.has(n)), black: range(1, 36).filter(n => !R_RED.has(n)), odd: range(1, 36).filter(n => n % 2), even: range(1, 36).filter(n => !(n % 2)), low: range(1, 18), high: range(19, 36), ff: [0, 1, 2, 3], tl: [0, 37, 1, 2, 3] })[key] || [];
  const p = m[2].split('-').map(Number), a = p[0];
  return ({ n: [a], sp: p, tr: p, st: [a, a + 1, a + 2], co: [a, a + 1, a + 3, a + 4], sl: range(a, a + 5), dz: range(a * 12 - 11, a * 12), cl: range(1, 36).filter(n => (n - 1) % 3 === a - 1) })[m[1]];
}
const R_OUT = new Set(['red', 'black', 'odd', 'even', 'low', 'high', 'dz:1', 'dz:2', 'dz:3', 'cl:1', 'cl:2', 'cl:3']);
const rPays = key => { const c = rCover(key).length; return c === 5 ? 6 : 36 / c - 1; };
function rBetName(key) { const c = rCover(key), L = c.map(rLabel), K = ({ n: 'Straight', sp: 'Split', st: 'Street', tr: 'Trio', co: 'Corner', sl: 'Six Line', dz: 'Dozen', cl: 'Column' })[key.split(':')[0]];
  if (/^n:/.test(key)) return 'Straight ' + L[0]; if (/^dz:/.test(key)) return ['1st', '2nd', '3rd'][+key.slice(3) - 1] + ' 12 (' + c[0] + '-' + c[11] + ')'; if (/^cl:/.test(key)) return ['1st', '2nd', '3rd'][+key.slice(3) - 1] + ' Column';
  if (/^(st|sl):/.test(key)) return K + ' ' + c[0] + '-' + c[c.length - 1]; if (/^(sp|tr|co):/.test(key)) return K + ' ' + L.join('/'); if (key === 'ff') return 'First Four 0/1/2/3'; if (key === 'tl') return 'Top Line 0/00/1/2/3';
  return ({ red: 'Red', black: 'Black', odd: 'Odd', even: 'Even', low: '1 to 18', high: '19 to 36' })[key] || key; }
const R_TIP = { n: 'One number. Pays 35 to 1.', sp: 'Two numbers side by side - put the chip on the line between them. Pays 17 to 1.', st: 'A row of three numbers - chip on the outside edge of the row. Pays 11 to 1.', tr: 'Zero with two numbers next to it. Pays 11 to 1.',
  co: 'Four numbers that meet at a corner - chip where they touch. Pays 8 to 1.', sl: 'Two rows side by side, six numbers. Pays 5 to 1.', ff: 'Zero plus 1, 2 and 3. Pays 8 to 1.', tl: 'The five-number line 0, 00, 1, 2, 3. Pays 6 to 1 - the worst bet on a double-zero wheel.',
  dz: 'Twelve numbers. Pays 2 to 1.', cl: 'A column of twelve numbers (the "2 to 1" box at the end). Pays 2 to 1.', even: 'Half the numbers (red/black, odd/even, low/high). Pays 1 to 1. Zero loses these bets.' };
const rTip = key => R_TIP[key.split(':')[0]] || (R_OUT.has(key) ? R_TIP.even : '');

// ---- betting layout: horizontal (TV / landscape) or vertical (phones in portrait). All coordinates in cell units.
//  "c" runs along the 12 columns of numbers (0..12), "q" across the three rows (0 = the row of 1s, which is the street edge).
const RLayout = {
  dims(vert) { return vert ? { W: 4.6, H: 14 } : { W: 14, H: 4.6 }; },
  toUnit(vert, c, q) { return vert ? { x: 1.6 + q, y: 1 + c } : { x: 1 + c, y: 3 - q }; },
  fromUnit(vert, x, y) { return vert ? { c: y - 1, q: x - 1.6 } : { c: x - 1, q: 3 - y }; },
  boxes(vert, wheel) {
    const B = [], add = (key, x, y, w, h, cls, txt) => B.push({ key, x, y, w, h, cls, txt });
    for (let n = 1; n <= 36; n++) { const ci = Math.ceil(n / 3) - 1, ri = (n - 1) % 3, u = this.toUnit(vert, ci, ri), w = 1, h = 1; add('n:' + n, vert ? u.x : u.x, vert ? u.y : u.y - 1, w, h, 'num ' + rColor(n), String(n)); }
    if (vert) { if (wheel === 'us') { add('n:0', 1.6, 0, 1.5, 1, 'num green zero', '0'); add('n:37', 3.1, 0, 1.5, 1, 'num green zero', '00'); } else add('n:0', 1.6, 0, 3, 1, 'num green zero', '0');
      for (let i = 1; i <= 3; i++) add('cl:' + i, 1.6 + i - 1, 13, 1, 1, 'out col', '2:1');
      for (let i = 1; i <= 3; i++) add('dz:' + i, .8, 1 + (i - 1) * 4, .8, 4, 'out dz vtxt', ['1st 12', '2nd 12', '3rd 12'][i - 1]);
      ['low', 'even', 'red', 'black', 'odd', 'high'].forEach((k, i) => add(k, 0, 1 + i * 2, .8, 2, 'out em vtxt ' + k, ({ low: '1-18', even: 'EVEN', red: '', black: '', odd: 'ODD', high: '19-36' })[k])); }
    else { if (wheel === 'us') { add('n:37', 0, 0, 1, 1.5, 'num green zero', '00'); add('n:0', 0, 1.5, 1, 1.5, 'num green zero', '0'); } else add('n:0', 0, 0, 1, 3, 'num green zero', '0');
      for (let i = 1; i <= 3; i++) add('cl:' + i, 13, 3 - i, 1, 1, 'out col', '2:1');
      for (let i = 1; i <= 3; i++) add('dz:' + i, 1 + (i - 1) * 4, 3, 4, .8, 'out dz', ['1st 12', '2nd 12', '3rd 12'][i - 1]);
      ['low', 'even', 'red', 'black', 'odd', 'high'].forEach((k, i) => add(k, 1 + i * 2, 3.8, 2, .8, 'out em ' + k, ({ low: '1-18', even: 'EVEN', red: '', black: '', odd: 'ODD', high: '19-36' })[k])); }
    return B;
  },
  // centre of a number cell in units
  center(vert, n, wheel) { if (n === 0 || n === 37) { if (vert) return wheel === 'us' ? { x: n === 0 ? 2.35 : 3.85, y: .5 } : { x: 3.1, y: .5 }; return wheel === 'us' ? { x: .5, y: n === 0 ? 2.25 : .75 } : { x: .5, y: 1.5 }; }
    const u = this.toUnit(vert, Math.ceil(n / 3) - 1 + .5, (n - 1) % 3 + .5); return u; },
  // where the chips for a bet sit
  anchor(vert, key, wheel) {
    const box = this.boxes(vert, wheel).find(b => b.key === key && b.cls.startsWith('out')); if (box) return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const c = rCover(key); if (!c.length) return null; const T = (cc, q) => this.toUnit(vert, cc, q);
    if (/^st:/.test(key)) return T((c[0] - 1) / 3 + .5, .12); if (/^sl:/.test(key)) return T((c[0] - 1) / 3 + 1, .12);
    if (key === 'ff' || key === 'tl') return T(0, .12);
    if (/^tr:/.test(key)) { const rows = c.filter(n => n > 0 && n < 37); return T(0, Math.max(...rows.map(n => (n - 1) % 3))); }
    if (/^sp:/.test(key) && (c[0] === 0 || c[1] === 37)) { const nn = c.filter(n => n > 0 && n < 37); if (nn.length === 2 || !nn.length) { return key === 'sp:0-37' ? (vert ? { x: 3.1, y: .5 } : { x: .5, y: 1.5 }) : null; } const r = (nn[0] - 1) % 3; const off = wheel === 'us' && nn[0] === 2 ? (c[0] === 0 ? -.2 : .2) : 0; return T(0, r + .5 + off); }
    const pts = c.map(n => this.center(vert, n, wheel)); return { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length };
  },
  // which bet a tap at unit point (x,y) means
  hit(vert, x, y, wheel) {
    const us = wheel === 'us', E = .27;
    for (const b of this.boxes(vert, wheel)) if (b.cls.startsWith('out') && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b.key;
    let { c, q } = this.fromUnit(vert, x, y);
    if (q < 0 && q > -.35 && c >= 0 && c < 12) q = 0.001; // a touch just outside the street edge still counts as the edge
    if (c < 0) { // zero box
      if (c > -E && q >= 0 && q <= 3) c = 0.001; // near the numbers: handled as the zero side of the grid below
      else { if (!us) return 'n:0'; if (Math.abs(q - 1.5) < .22) return 'sp:0-37'; return q < 1.5 ? 'n:0' : 'n:37'; }
    }
    if (c >= 12 || q < 0 || q > 3) return null;
    const ci = Math.min(11, Math.floor(c)), ri = Math.min(2, Math.floor(q)), fc = c - ci, fq = q - ri, n = ci * 3 + ri + 1;
    let nc = fc < E ? -1 : fc > 1 - E ? 1 : 0, nq = fq < E ? -1 : fq > 1 - E ? 1 : 0;
    if (nc === 1 && ci === 11) nc = 0; if (nq === 1 && ri === 2) nq = 0;
    const street = nq === -1 && ri === 0, zero = nc === -1 && ci === 0;
    if (street) { if (zero) return us ? 'tl' : 'ff'; if (nc === 0) return 'st:' + (ci * 3 + 1); return 'sl:' + (Math.min(ci, ci + nc) * 3 + 1); }
    if (zero) { if (nq === 0) { if (!us) return 'sp:0-' + n; return n === 1 ? 'sp:0-1' : n === 3 ? 'sp:3-37' : fq < .5 ? 'sp:0-2' : 'sp:2-37'; }
      const rows = [ri, ri + nq].sort(); return rows[0] === 0 ? 'tr:0-1-2' : us ? 'tr:37-2-3' : 'tr:0-2-3'; }
    const ns = [n]; if (nc) ns.push(n + 3 * nc); if (nq) ns.push(n + nq); if (nc && nq) ns.push(n + 3 * nc + nq); ns.sort((a, b) => a - b);
    if (ns.length === 1) return 'n:' + n; if (ns.length === 2) return 'sp:' + ns.join('-'); return 'co:' + ns[0];
  },
  // build into an element; returns { k, vert, toPx(u) }
  build(el, wheel, opts = {}) {
    const aw = el.clientWidth, ah = el.clientHeight; const kH = Math.min(aw / 14, ah / 4.6), kV = Math.min(aw / 4.6, ah / 14); const vert = opts.vert != null ? opts.vert : kV > kH * 1.05; const k = Math.floor((vert ? kV : kH) * 100) / 100, D = this.dims(vert);
    el.innerHTML = ''; const b = document.createElement('div'); b.className = 'rboard ' + (vert ? 'vert' : 'horiz'); b.style.width = D.W * k + 'px'; b.style.height = D.H * k + 'px'; b.style.setProperty('--k', k + 'px'); el.appendChild(b);
    for (const x of this.boxes(vert, wheel)) { const d = document.createElement('div'); d.className = 'rb ' + x.cls; d.dataset.key = x.key; Object.assign(d.style, { left: x.x * k + 'px', top: x.y * k + 'px', width: x.w * k + 'px', height: x.h * k + 'px' });
      d.innerHTML = x.key === 'red' || x.key === 'black' ? `<i class="dia ${x.key}"></i>` : `<span>${x.txt}</span>`; if (/^n:/.test(x.key)) d.dataset.n = x.key.slice(2); b.appendChild(d); }
    const chips = document.createElement('div'); chips.className = 'rchips'; b.appendChild(chips);
    return { el: b, chips, k, vert, wheel, toPx: u => ({ x: u.x * k, y: u.y * k }) };
  },
  highlight(L, nums, cls) { L.el.querySelectorAll('.rb.' + cls).forEach(e => e.classList.remove(cls)); for (const n of nums) { const e = L.el.querySelector(`.rb[data-key="n:${n}"]`); if (e) e.classList.add(cls); } },
  flash(L, key) { const nums = rCover(key); this.highlight(L, nums, 'lit'); const out = L.el.querySelector(`.rb[data-key="${key}"]`); if (out && R_OUT.has(key)) out.classList.add('lit'); clearTimeout(L._fl); L._fl = setTimeout(() => { L.el.querySelectorAll('.rb.lit').forEach(e => e.classList.remove('lit')); }, 650); },
  // bets = { key: cents } (or { key: { amt, who } } on the host). Draws a chip stack at each anchor.
  chips(L, bets, opts = {}) {
    L.chips.innerHTML = ''; const sz = Math.max(18, Math.min(opts.max || 40, L.k * .62));
    for (const [key, v] of Object.entries(bets)) { const amt = typeof v === 'object' ? v.amt : v, a = this.anchor(L.vert, key, L.wheel); if (!a || !amt) continue;
      const d = document.createElement('div'); d.className = 'rbet' + (opts.win && opts.win[key] ? ' won' : '') + (opts.lose && opts.lose[key] ? ' lost' : ''); d.dataset.key = key; d.style.left = a.x * L.k + 'px'; d.style.top = a.y * L.k + 'px'; d.style.setProperty('--sz', sz + 'px');
      d.innerHTML = stackHTML(amt, 4) + (opts.labels !== false ? `<span class=amt>${money(amt)}${typeof v === 'object' && v.n > 1 ? ' ·' + v.n : ''}</span>` : ''); L.chips.appendChild(d); }
  },
};

// ---- the wheel: canvas drawing + a deterministic spin every screen computes from the server's {n, at, endAt, seed} ----
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
class RouletteWheel {
  constructor(canvas, o = {}) { this.cv = canvas; this.ctx = canvas.getContext('2d'); this.tilt = o.tilt || .62; this.type = 'eu'; this.spin = null; this.rest = null; this.offset = 0; this.onEvent = o.onEvent || (() => {}); this.WSPD = .55; this.size = 0; this.last = { pocket: -1, u: 0 }; this.glow = null;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement); this.resize(); const loop = () => { this.draw(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop); }
  setType(t) { t = t === 'us' ? 'us' : 'eu'; if (t !== this.type) { this.type = t; this.cache = null; } }
  get order() { return R_WHEEL[this.type]; }
  get seg() { return Math.PI * 2 / this.order.length; }
  resize() { const p = this.cv.parentElement, dpr = Math.min(2, devicePixelRatio || 1), w = p.clientWidth, h = p.clientHeight; if (!w || !h) return; const depth = .07; let D = Math.min(w * .96, h / (this.tilt + depth + .04) * .96);
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px'; this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr); this.dpr = dpr; this.D = D * dpr; this.cx = this.cv.width / 2; this.cy = this.cv.height / 2 - this.D * depth * .5; this.cache = null; }
  build() { const D = Math.round(this.D), R = D / 2; if (!D) return; const mk = () => { const c = document.createElement('canvas'); c.width = c.height = D; return c; };
    const st = mk(), g = st.getContext('2d'); g.translate(R, R);
    let gr = g.createRadialGradient(0, 0, R * .85, 0, 0, R); gr.addColorStop(0, '#7a3f17'); gr.addColorStop(.5, '#5a2c0f'); gr.addColorStop(1, '#2a1205'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    g.strokeStyle = '#e8c467'; g.lineWidth = R * .012; g.beginPath(); g.arc(0, 0, R * .985, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, R * .885, 0, 7); g.stroke();
    gr = g.createRadialGradient(0, 0, R * .74, 0, 0, R * .88); gr.addColorStop(0, '#6e5232'); gr.addColorStop(.35, '#cdb183'); gr.addColorStop(.7, '#e9d6ad'); gr.addColorStop(1, '#8e7048'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R * .88, 0, 7); g.fill();
    gr = g.createRadialGradient(0, 0, R * .6, 0, 0, R * .74); gr.addColorStop(0, '#0c1810'); gr.addColorStop(1, '#2b3a2e'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R * .74, 0, 7); g.fill();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; g.save(); g.rotate(a); g.translate(R * .685, 0); if (i % 2) g.rotate(Math.PI / 2); const dg = g.createLinearGradient(-R * .03, 0, R * .03, 0); dg.addColorStop(0, '#f5f5f5'); dg.addColorStop(.5, '#9aa2ad'); dg.addColorStop(1, '#e1e4e8'); g.fillStyle = dg; g.beginPath(); g.moveTo(-R * .035, 0); g.lineTo(0, -R * .014); g.lineTo(R * .035, 0); g.lineTo(0, R * .014); g.closePath(); g.fill(); g.restore(); }
    const ro = mk(), h = ro.getContext('2d'); h.translate(R, R); const N = this.order.length, seg = this.seg;
    const col = n => rColor(n) === 'red' ? '#c0141e' : rColor(n) === 'green' ? '#0e8a3e' : '#151515';
    h.fillStyle = '#c9a24a'; h.beginPath(); h.arc(0, 0, R * .625, 0, 7); h.fill();
    for (let i = 0; i < N; i++) { const n = this.order[i], a0 = i * seg - seg / 2, a1 = a0 + seg;
      h.fillStyle = col(n); h.beginPath(); h.arc(0, 0, R * .615, a0, a1); h.arc(0, 0, R * .5, a1, a0, true); h.closePath(); h.fill();
      const pg = h.createRadialGradient(0, 0, R * .4, 0, 0, R * .5); pg.addColorStop(0, '#000'); pg.addColorStop(.5, col(n)); pg.addColorStop(1, '#000a'); h.fillStyle = pg; h.beginPath(); h.arc(0, 0, R * .5, a0, a1); h.arc(0, 0, R * .405, a1, a0, true); h.closePath(); h.fill();
      h.save(); h.rotate(i * seg); h.translate(R * .558, 0); h.rotate(Math.PI / 2); h.fillStyle = '#fff'; h.font = `700 ${Math.round(R * (N > 37 ? .058 : .062))}px Oswald, "Arial Narrow", sans-serif`; h.textAlign = 'center'; h.textBaseline = 'middle'; h.fillText(rLabel(n), 0, 0); h.restore(); }
    h.strokeStyle = '#e9c770'; h.lineWidth = R * .006; for (let i = 0; i < N; i++) { const a = i * seg - seg / 2; h.beginPath(); h.moveTo(Math.cos(a) * R * .5, Math.sin(a) * R * .5); h.lineTo(Math.cos(a) * R * .615, Math.sin(a) * R * .615); h.stroke(); }
    h.strokeStyle = '#d8dde3'; h.lineWidth = R * .011; for (let i = 0; i < N; i++) { const a = i * seg - seg / 2; h.beginPath(); h.moveTo(Math.cos(a) * R * .405, Math.sin(a) * R * .405); h.lineTo(Math.cos(a) * R * .5, Math.sin(a) * R * .5); h.stroke(); }
    h.strokeStyle = '#e9c770'; h.lineWidth = R * .01; h.beginPath(); h.arc(0, 0, R * .5, 0, 7); h.stroke(); h.beginPath(); h.arc(0, 0, R * .405, 0, 7); h.stroke();
    let cg = h.createRadialGradient(-R * .1, -R * .1, R * .05, 0, 0, R * .4); cg.addColorStop(0, '#a0602b'); cg.addColorStop(.6, '#6b3815'); cg.addColorStop(1, '#3a1c08'); h.fillStyle = cg; h.beginPath(); h.arc(0, 0, R * .4, 0, 7); h.fill();
    h.strokeStyle = '#e9c77088'; h.lineWidth = R * .006; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; h.beginPath(); h.moveTo(Math.cos(a) * R * .14, Math.sin(a) * R * .14); h.lineTo(Math.cos(a) * R * .39, Math.sin(a) * R * .39); h.stroke(); }
    const chrome = (x0, y0, r) => { const q = h.createRadialGradient(x0 - r * .3, y0 - r * .3, r * .1, x0, y0, r); q.addColorStop(0, '#ffffff'); q.addColorStop(.4, '#e7c66d'); q.addColorStop(1, '#7a5a17'); return q; };
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; h.save(); h.rotate(a); const lg = h.createLinearGradient(0, -R * .02, 0, R * .02); lg.addColorStop(0, '#fff3c4'); lg.addColorStop(.5, '#d4a83c'); lg.addColorStop(1, '#6e4f12'); h.fillStyle = lg; h.fillRect(0, -R * .017, R * .27, R * .034); h.fillStyle = chrome(R * .28, 0, R * .035); h.beginPath(); h.arc(R * .28, 0, R * .035, 0, 7); h.fill(); h.restore(); }
    h.fillStyle = chrome(0, 0, R * .1); h.beginPath(); h.arc(0, 0, R * .1, 0, 7); h.fill(); h.fillStyle = chrome(0, 0, R * .045); h.beginPath(); h.arc(0, 0, R * .045, 0, 7); h.fill();
    this.cache = { st, ro, D, R };
  }
  now() { return Date.now() - this.offset; }
  wheelAngle(t) { return (t / 1000 * this.WSPD) % (Math.PI * 2); }
  pocketIndex(n) { return this.order.indexOf(n); }
  // ball position at time t for a spin: absolute angle, radius (fraction of R), progress
  ballAt(sp, t) {
    if (!sp._p) { const rnd = mulberry(sp.seed || 1), T = (sp.endAt - sp.at) / 1000, Tl = Math.max(3, T - 1.5), p = 2.25, b0 = rnd() * Math.PI * 2, phi0 = b0 - this.wheelAngle(sp.at), aEnd = this.pocketIndex(sp.n) * this.seg;
      const want = (15 + rnd() * 3) * Tl / p; const m = Math.round((phi0 - aEnd - want) / (Math.PI * 2)); const A = phi0 - (aEnd + m * Math.PI * 2);
      sp._p = { T, Tl, p, A, aEnd: aEnd + m * Math.PI * 2, k: 2 + Math.floor(rnd() * 3), bamp: (.6 + rnd() * 1.4) * this.seg * (rnd() < .5 ? -1 : 1), drop: .56 + rnd() * .06 }; }
    const P = sp._p, s = (t - sp.at) / 1000, u = Math.min(1, Math.max(0, s / P.Tl)); let phi = P.aEnd + P.A * Math.pow(1 - u, P.p), r;
    const d0 = P.drop, d1 = d0 + .12, d2 = d1 + .1;
    if (u < d0) r = .81 + Math.sin(s * 9) * .004;
    else if (u < d1) { const v = (u - d0) / (d1 - d0); r = .81 - .15 * v * v; }
    else if (u < d2) { const v = (u - d1) / (d2 - d1); r = .66 + .045 * Math.sin(Math.PI * Math.min(1, v * 2.2)) * (1 - v) - .2 * v; }
    else { const v = (u - d2) / (1 - d2), w = Math.sin(Math.PI * P.k * v); r = .455 + .045 * Math.abs(w) * Math.pow(1 - v, 1.4); phi += P.bamp * w * Math.pow(1 - v, 2); }
    if (u >= 1) { r = .455; phi = P.aEnd; }
    const relSpeed = P.A * P.p / P.Tl * Math.pow(1 - u, P.p - 1);
    return { beta: this.wheelAngle(t) + phi, phi, r, u, s, speed: relSpeed, phase: u < d0 ? 'track' : u < d2 ? 'drop' : u < 1 ? 'bounce' : 'rest' };
  }
  start(sp, offset) { if (offset != null) this.offset = offset; if (!sp) return; if (this.spin && this.spin.seq === sp.seq && this.spin.at === sp.at) return; this.spin = { ...sp }; this.rest = null; this.glow = null; this.last = { pocket: -1, u: 0, ph: '' }; }
  settle(n, glow) { this.spin = null; this.rest = n == null ? null : n; this.glow = glow ? n : null; }
  draw() {
    const c = this.ctx; if (!this.D) return; if (!this.cache || this.cache.D !== Math.round(this.D)) this.build(); if (!this.cache) return; const { st, ro, D, R } = this.cache, t = this.now(), tilt = this.tilt, cx = this.cx, cy = this.cy;
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    const depth = D * .07; c.save(); c.translate(cx, cy + depth); c.scale(1, tilt); const sg = c.createRadialGradient(0, 0, R * .9, 0, 0, R * 1.04); sg.addColorStop(0, '#2a1407'); sg.addColorStop(1, '#0000'); c.fillStyle = sg; c.beginPath(); c.arc(0, 0, R * 1.04, 0, 7); c.fill(); c.restore();
    c.save(); c.translate(cx, cy); c.scale(1, tilt); c.fillStyle = '#1e0d03'; for (let i = depth; i > 0; i -= Math.max(1, depth / 10)) { c.beginPath(); c.arc(0, i / tilt, R, 0, Math.PI); c.fill(); }
    c.drawImage(st, -R, -R); c.save(); c.rotate(this.wheelAngle(t)); c.drawImage(ro, -R, -R);
    const gl = this.glow != null ? this.glow : null; if (gl != null) { const i = this.pocketIndex(gl), a0 = i * this.seg - this.seg / 2, pulse = .55 + .45 * Math.sin(t / 180); c.fillStyle = `rgba(255,226,120,${.35 * pulse})`; c.beginPath(); c.arc(0, 0, R * .625, a0, a0 + this.seg); c.arc(0, 0, R * .4, a0 + this.seg, a0, true); c.closePath(); c.fill(); c.strokeStyle = `rgba(255,240,170,${.9 * pulse})`; c.lineWidth = R * .012; c.stroke(); }
    c.restore(); c.restore();
    let ball = null;
    if (this.spin) { const b = this.ballAt(this.spin, t); ball = b; this.events(b); if (b.u >= 1 && t > this.spin.endAt + 200) { const n = this.spin.n; this.settle(n, true); } }
    else if (this.rest != null) { const i = this.pocketIndex(this.rest); if (i >= 0) ball = { beta: this.wheelAngle(t) + i * this.seg, r: .455 }; }
    if (ball) { const bx = cx + Math.cos(ball.beta) * ball.r * R, by = cy + Math.sin(ball.beta) * ball.r * R * tilt, br = R * .03;
      c.fillStyle = '#0007'; c.beginPath(); c.ellipse(bx + br * .35, by + br * .45, br * 1.05, br * .7, 0, 0, 7); c.fill();
      const bg = c.createRadialGradient(bx - br * .35, by - br * .4, br * .1, bx, by, br); bg.addColorStop(0, '#ffffff'); bg.addColorStop(.55, '#ecebe6'); bg.addColorStop(1, '#8d8b84'); c.fillStyle = bg; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill(); }
  }
  events(b) { const L = this.last; if (b.phase !== L.ph) { if (b.phase === 'drop') this.onEvent('drop'); if (b.phase === 'bounce') this.onEvent('diamond'); if (b.phase === 'rest') this.onEvent('land'); L.ph = b.phase; }
    if (b.phase === 'track' || b.phase === 'drop') this.onEvent('roll', Math.min(1, Math.abs(b.speed) / 16)); else this.onEvent('roll', 0);
    if (b.phase === 'bounce' || b.phase === 'drop' && b.r < .55) { const pi = Math.floor((((b.phi % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) + this.seg / 2) / this.seg); if (pi !== L.pocket && L.pocket >= 0) this.onEvent('fret', 1 - b.u * .6); L.pocket = pi; } }
  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); }
}

// ---- racetrack (single-zero call bets + neighbours) as SVG ----
function racetrackSVG(wheel, w = 360, h = 150) {
  const W = R_WHEEL[wheel], N = W.length, r = h / 2 - 4, L = w - 2 * r - 8, per = 2 * L + 2 * Math.PI * r, cx0 = 4 + r, cx1 = 4 + r + L, cy = h / 2;
  const at = s => { let d = s * per; if (d < L) return { x: cx0 + d, y: cy + r }; d -= L; if (d < Math.PI * r) { const a = Math.PI / 2 - d / r; return { x: cx1 + Math.cos(a) * r, y: cy + Math.sin(a) * r }; } d -= Math.PI * r; if (d < L) return { x: cx1 - d, y: cy - r }; d -= L; const a = -Math.PI / 2 - d / r; return { x: cx0 + Math.cos(a) * r, y: cy + Math.sin(a) * r }; };
  const zi = W.indexOf(0), cr = Math.min(per / N / 2 - .8, 24);
  let o = `<svg class=rtrack viewBox="0 0 ${w} ${h}" width="100%"><rect x="${4 + r * .55}" y="${cy - r * .45}" width="${w - 8 - r * 1.1}" height="${r * .9}" rx="${r * .45}" fill="#0b2a17" stroke="#ffd75a55"/>`;
  for (let i = 0; i < N; i++) { const n = W[(zi + i - Math.round(N / 4) + N * 2) % N], p = at(((i + .5) / N + .0) % 1), col = rColor(n) === 'red' ? '#c0141e' : rColor(n) === 'green' ? '#0e8a3e' : '#161616';
    o += `<g class=rtn data-n="${n}"><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${cr.toFixed(1)}" fill="${col}" stroke="#e9c770" stroke-width="1"/><text x="${p.x.toFixed(1)}" y="${(p.y + cr * .38).toFixed(1)}" text-anchor=middle font-size="${(cr * 1.05).toFixed(1)}" fill="#fff" font-family="Oswald,sans-serif" font-weight=700>${rLabel(n)}</text></g>`; }
  return o + '</svg>';
}

// ---- payouts table for the rules ----
function rulesHTML(wheel) { const us = wheel === 'us', rows = [['Straight up (1 number)', '35 to 1'], ['Split (2)', '17 to 1'], ['Street (3)', '11 to 1'], ['Trio (0 + 2 numbers)', '11 to 1'], ['Corner (4)', '8 to 1'], [us ? 'Top Line 0/00/1/2/3 (5)' : 'First Four 0/1/2/3', us ? '6 to 1' : '8 to 1'], ['Six Line (6)', '5 to 1'], ['Dozen / Column (12)', '2 to 1'], ['Red/Black · Odd/Even · 1-18/19-36', '1 to 1']];
  return `<p>Bet on where the ball lands. Tap a number for a straight-up bet. Tap the <b>line between two numbers</b> for a split, a <b>corner</b> where four meet for a corner bet, the <b>outside edge of a row</b> for a street, and between two rows on that edge for a six line. Outside boxes cover dozens, columns and the even-money bets.</p>
  <table class=rpay>${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>
  <p>Inside bets (numbers, splits, streets, corners, lines) need the table minimum in total; each outside bet needs the minimum by itself. ${us ? 'This is a double-zero wheel (0 and 00): house edge 5.26%.' : 'This is a single-zero wheel: house edge 2.7%.'} Zero loses the even-money bets${us ? '' : ' (unless the host turned on La Partage - then you get half back)'}.</p>
  <p><b>Racetrack:</b> tap a number on the oval to bet it with its neighbours on the wheel.${us ? '' : ' Voisins du Zéro (9 chips), Tiers (6), Orphelins (5) and Jeu Zéro (4) cover whole sections of the wheel.'}</p><p style="opacity:.75">Play money only - just for fun.</p>`; }


// ---- round 2: craps-style payout animation (flying chips, bankroll count-up, +$ pop, glow) shared by phone and host ----
const RFx = {
  timers: [],
  later(fn, ms) { const t = setTimeout(fn, ms); this.timers.push(t); return t; },
  clearAll() { this.timers.forEach(clearTimeout); this.timers = []; document.querySelectorAll('.fxchip,.fxpop,.fxburst,.fxdealer').forEach(e => e.remove()); },
  center(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },
  chip(html, x0, y0, x1, y1, ms, delay = 0, o = {}) {
    const c = document.createElement('div'); c.className = 'fxchip' + (o.cls ? ' ' + o.cls : ''); c.innerHTML = html; c.style.left = x0 - 16 + 'px'; c.style.top = y0 - 16 + 'px'; c.style.opacity = '0'; document.body.appendChild(c);
    const mx = (x0 + x1) / 2 + (Math.random() - .5) * 40, my = Math.min(y0, y1) - 40 - Math.random() * 40, rot = Math.random() * 540 - 270;
    const run = () => { c.style.opacity = '1'; const a = c.animate([
      { transform: 'translate(0,0) scale(.7) rotate(0deg)', opacity: .9 },
      { transform: 'translate(' + (mx - x0) + 'px,' + (my - y0) + 'px) scale(1.15) rotate(' + (rot / 2) + 'deg)', opacity: 1, offset: .5 },
      { transform: 'translate(' + (x1 - x0) + 'px,' + (y1 - y0) + 'px) scale(' + (o.endScale || .55) + ') rotate(' + rot + 'deg)', opacity: .95 }], { duration: ms, easing: 'cubic-bezier(.3,.6,.3,1)', fill: 'forwards' });
      a.onfinish = () => { c.style.transition = 'opacity .2s'; c.style.opacity = '0'; setTimeout(() => c.remove(), 220); o.onLand && o.onLand(); }; };
    if (delay) this.later(run, delay); else run();
    return c;
  },
  stream(a, b, amount, o = {}) { const chips = breakChips(Math.max(100, amount)).slice(0, o.max || 7), n = Math.max(3, chips.length), dur = o.ms || 750; let landed = 0;
    for (let i = 0; i < n; i++) this.chip(chipHTML(chips[i % chips.length] || CHIPS[0]), a.x + (i % 3 - 1) * 6, a.y - i * 3, b.x + (Math.random() - .5) * 16, b.y + (Math.random() - .5) * 10, dur, (o.delay || 0) + i * 70, { cls: o.cls, onLand: () => { if (landed++ === 0) { if (o.sound !== false) RouletteAudio.play('chips', { vol: .5, rate: .9 + Math.random() * .2 }); o.onFirstLand && o.onFirstLand(); } } });
    return (o.delay || 0) + (n - 1) * 70 + dur; },
  burst(x, y, text, big) { const d = document.createElement('div'); d.className = 'fxburst' + (big ? ' big' : ''); d.style.left = x + 'px'; d.style.top = y + 'px';
    d.innerHTML = '<span class=fl></span><span class=ring></span><span class=ring></span>' + (text ? '<span class=amt>' + text + '</span>' : ''); document.body.appendChild(d); this.later(() => d.remove(), 4200); return d; },
  pop(el, text, cls = '') { if (!el) return; const p = this.center(el), d = document.createElement('div'); d.className = 'fxpop ' + cls; d.textContent = text; d.style.left = p.x + 'px'; d.style.top = p.y + 'px'; document.body.appendChild(d); this.later(() => d.remove(), 2600); return d; },
  glow(el, cls = 'fxglow') { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); this.later(() => el.classList.remove(cls), 2200); },
  dealerTag(x, y) { const d = document.createElement('div'); d.className = 'fxdealer'; d.textContent = 'DEALER'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); this.later(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 400); }, 2600); },
  count(el, from, to, ms, done) { if (!el) return; const t0 = performance.now(); let last = 0; el.classList.add('counting');
    const set = v => { if (el.firstChild && el.firstChild.nodeType === 3) el.firstChild.nodeValue = money(Math.round(v)); else el.textContent = money(Math.round(v)); };
    const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); set(from + (to - from) * e);
      if (t - last > 110 && k < 1) { last = t; RouletteAudio.play('click', { vol: .2 }); }
      if (k < 1) requestAnimationFrame(step); else { el.classList.remove('counting'); done && done(); } }; requestAnimationFrame(step); },
};

// ---- Add to Home Screen (player + host). Hides in standalone. Android uses beforeinstallprompt; iOS gets Share steps.
window.RouletteInstall = (() => {
  const V = (document.querySelector('meta[name=roulette-v]') || {}).content || '1';
  const isHost = /^\/host\/roulette\/?$/.test(location.pathname);
  const icon = (isHost ? '/icon-roulette-host-512.png' : '/icon-roulette-player-512.png') + '?v=' + V;
  const file = isHost ? 'roulette-host-icon.png' : 'roulette-player-icon.png';
  const href = location.origin + (isHost ? '/host/roulette' : '/roulette');
  const title = isHost ? 'Roulette Host' : 'Tricity Roulette';
  let deferred = null;
  const KEY = 'roulette-a2hs-dismissed-' + (isHost ? 'host' : 'player');
  let autoTimer = 0, openedAuto = false;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; const b = document.getElementById('a2hsGo'); if (b) { b.hidden = false; b.textContent = '📲 Add to Home Screen'; } });
  addEventListener('appinstalled', () => { deferred = null; remember(); close(false); });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const iOS = () => /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const chromeIOS = () => iOS() && /CriOS/.test(navigator.userAgent);
  function sync() { document.querySelectorAll('.a2hsBtn').forEach(el => el.classList.toggle('hidden', standalone())); }
  function dismissed() { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } }
  function remember() { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} }
  function onStartScreen() {
    if (isHost) { const login = document.getElementById('login'), tbl = document.getElementById('tbl'); return !!(login && !login.classList.contains('hidden') && (!tbl || tbl.classList.contains('hidden'))); }
    const join = document.getElementById('joinS'), game = document.getElementById('game');
    return !!(join && !join.classList.contains('hidden') && (!game || game.classList.contains('hidden')));
  }
  function steps() {
    if (iOS()) return chromeIOS()
      ? `<ol><li>Tap the <b>⋮</b> menu in the top right.</li><li>Tap <b>Share</b> ⬆︎.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
      : `<ol><li>Tap the <b>Share</b> button ⬆︎ at the top or bottom of the screen.</li><li>Scroll and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>`;
    return `<ol><li>Tap the <b>⋮</b> menu in Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Add</b> or <b>Install</b>.</li></ol>`;
  }
  function close(persist) { const m = document.getElementById('a2hsModal'); if (m) m.remove(); openedAuto = false; if (persist !== false) remember(); }
  async function install() { if (!deferred) return; const ev = deferred; deferred = null; ev.prompt(); try { await ev.userChoice; } catch (e) {} remember(); close(false); }
  function copyLink() {
    const note = document.getElementById('a2hsNote');
    const done = () => { if (note) note.textContent = 'Link copied'; if (window.toast) toast('Link copied', 'ok'); };
    const fallback = () => { try { const t = document.createElement('textarea'); t.value = href; t.setAttribute('readonly',''); t.style.cssText='position:fixed;left:-9999px'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch (e) { if (note) note.textContent = href; } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(href).then(done).catch(fallback);
    else fallback(); }
  async function downloadIcon() {
    try { const r = await fetch(icon); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = file; document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { window.open(icon, '_blank'); } }
  function open(opts) {
    if (standalone()) return;
    const auto = !!(opts && opts.auto);
    if (auto && (dismissed() || !onStartScreen())) return;
    close(false);
    openedAuto = auto;
    const m = document.createElement('div'); m.id = 'a2hsModal'; m.className = 'modal'; m.onclick = e => { if (e.target === m) close(); };
    m.innerHTML = `<div class="card a2hsCard" style="width:min(420px,94vw);text-align:center">
      <div style="font-size:22px;font-weight:700">📲 Add ${esc(title)} to your Home Screen</div>
      <p style="opacity:.8;margin:8px 0 12px">Opens straight into the ${isHost ? 'host table' : 'player join screen'}.</p>
      <img class=a2hsPreview src="${esc(icon)}" alt="${esc(title)} icon" width=128 height=128>
      <button id=a2hsGo class=gold style="width:100%;margin-top:14px;font-size:18px" ${deferred ? '' : 'hidden'} onclick="RouletteInstall.install()">📲 Add to Home Screen</button>
      <div class=a2hsSteps>${steps()}${iOS() ? '<p style="opacity:.8;font-size:14px">Or tap and hold the icon above, then <b>Save Image</b>, and use <b>Download icon</b> below.</p>' : ''}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class=dark style="flex:1" onclick="RouletteInstall.downloadIcon()">⬇️ Download icon</button>
        <button id=a2hsCopy class=dark style="flex:1" onclick="RouletteInstall.copyLink()">📋 Copy link</button>
      </div>
      <div id=a2hsNote style="min-height:1.2em;margin-top:8px;color:#7dffa6;font-size:14px"></div>
      <button class=dark style="width:100%;margin-top:8px" onclick="RouletteInstall.close()">Close</button>
    </div>`;
    document.body.appendChild(m);
  }
  function maybeAuto() {
    if (standalone() || dismissed() || !onStartScreen()) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (standalone() || dismissed() || !onStartScreen() || document.getElementById('a2hsModal')) return;
      open({ auto: true });
    }, 600);
  }
  function onScreen(id) {
    const start = isHost ? id === 'login' : id === 'joinS';
    if (!start) {
      clearTimeout(autoTimer);
      if (openedAuto && document.getElementById('a2hsModal')) close(false);
    } else maybeAuto();
  }
  const boot = () => { sync(); maybeAuto(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return { open, close, install, copyLink, downloadIcon, standalone, sync, maybeAuto, onScreen, dismissed, remember, KEY };
})();

// ---- dealer voice (host + phones): place your bets, last bets, no more bets, the number, then winners / no winners
const DV = { init: false };
function dvTick(x, A) { if (!A || !x || x.stage === 'lobby' || x.stage === 'gameover') return; const t = Date.now() - (DV.offset || 0), say = (k, o) => A.voice.say(k, o);
  const openKey = x.spinNo + ':' + x.betReadyAt, spinKey = x.spin ? x.spin.seq : null, resKey = x.last ? x.last.spin : null;
  if (!DV.init) { DV.init = true; DV.open = openKey; DV.spin = spinKey; DV.res = resKey; DV.lastb = openKey; return; }
  if (x.paused) return;
  if (x.stage === 'spinning' && spinKey && DV.spin !== spinKey) { DV.spin = spinKey; A.voice.clear(); say('noMoreBets', { maxWait: 1800, delay: 600 }); }
  if (x.stage === 'betting' && resKey && DV.res !== resKey) { DV.res = resKey; A.voice.clear(); const n = x.last.n; say('n' + (n === 37 ? '00' : n), { maxWait: 3500 });
    const res = Object.values(x.last.res || {}); const straight = res.some(r => r.straight), any = res.some(r => r.net > 0); if (straight) say('bigWin', { maxWait: 6000 }); else if (any) { if (Math.random() < .7) say('winners', { maxWait: 6000 }); } else if (res.length && Math.random() < .5) say('noWin', { maxWait: 6000 }); }
  if (x.stage === 'betting' && t >= x.betReadyAt - 100 && DV.open !== openKey) { DV.open = openKey; say('placeBets', { maxWait: 2500 }); }
  if (x.stage === 'betting' && x.betDeadline && x.betDeadline - t < 6500 && x.betDeadline - t > 2500 && DV.lastb !== openKey) { DV.lastb = openKey; say('lastBets', { maxWait: 1500 }); } }
