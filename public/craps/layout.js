// Tricity Craps - the printed felt layout. One description, two arrangements (landscape for TVs/iPads/3D, portrait for phones).
// window.CrapsLayout.get(portrait) -> { W, H, spots: {id: {x,y,w,h}}, taps: [ids] };  .draw(canvas, portrait, scale)
(function () {
  const POINTS = [4, 5, 6, 8, 9, 10], NUMTXT = { 4: '4', 5: '5', 6: 'SIX', 8: '8', 9: 'NINE', 10: '10' };
  function landscape() {
    const s = {}, W = 2048, H = 1024;
    s.dc = { x: 40, y: 60, w: 150, h: 230 };
    POINTS.forEach((n, i) => { const x = 200 + i * 207, y = 60; s['p' + n] = { x, y, w: 203, h: 230 }; s['c' + n] = { x: x + 6, y: y + 6, w: 95, h: 52 }; s['d' + n] = { x: x + 102, y: y + 6, w: 95, h: 52 }; s['pp' + n] = { x: x + 8, y: y + 172, w: 187, h: 52 }; });
    s.passL = { x: 40, y: 300, w: 150, h: 520 }; s.pass = { x: 40, y: 820, w: 1400, h: 170 }; s.po = { x: 1060, y: 836, w: 368, h: 140 };
    s.come = { x: 200, y: 300, w: 1240, h: 220 }; s.field = { x: 200, y: 530, w: 1240, h: 180 }; s.dp = { x: 200, y: 720, w: 1240, h: 90 }; s.dpo = { x: 1120, y: 726, w: 312, h: 78 };
    s.any7 = { x: 1480, y: 60, w: 528, h: 90 };
    [['h6', 0, 0], ['h10', 1, 0], ['h8', 0, 1], ['h4', 1, 1]].forEach(([id, c, r]) => s[id] = { x: 1480 + c * 264, y: 160 + r * 160, w: 260, h: 154 });
    ['y2', 'y3', 'y12', 'y11'].forEach((id, i) => s[id] = { x: 1480 + i * 132, y: 488, w: 128, h: 150 });
    s.horn = { x: 1480, y: 648, w: 528, h: 92 }; s.craps = { x: 1480, y: 750, w: 528, h: 92 }; s.deco = { x: 1480, y: 852, w: 528, h: 138 };
    s.puckOff = { x: 70, y: 70, w: 90, h: 90 };
    return { W, H, s };
  }
  function portrait() {
    const s = {}, W = 1000, H = 1560;
    POINTS.forEach((n, i) => { const x = 10 + i * 163.3, y = 20; s['p' + n] = { x, y, w: 160, h: 210 }; s['c' + n] = { x: x + 4, y: y + 4, w: 74, h: 50 }; s['d' + n] = { x: x + 82, y: y + 4, w: 74, h: 50 }; s['pp' + n] = { x: x + 6, y: y + 154, w: 148, h: 50 }; });
    s.dc = { x: 10, y: 240, w: 980, h: 70 }; s.come = { x: 10, y: 320, w: 980, h: 200 }; s.field = { x: 10, y: 530, w: 980, h: 170 };
    s.dp = { x: 10, y: 710, w: 980, h: 80 }; s.dpo = { x: 700, y: 716, w: 284, h: 68 }; s.pass = { x: 10, y: 800, w: 980, h: 140 }; s.po = { x: 660, y: 810, w: 320, h: 120 };
    s.any7 = { x: 10, y: 958, w: 980, h: 82 };
    ['h4', 'h6', 'h8', 'h10'].forEach((id, i) => s[id] = { x: 10 + i * 245, y: 1050, w: 240, h: 150 });
    ['y2', 'y3', 'y12', 'y11'].forEach((id, i) => s[id] = { x: 10 + i * 245, y: 1210, w: 240, h: 140 });
    s.horn = { x: 10, y: 1360, w: 485, h: 90 }; s.craps = { x: 505, y: 1360, w: 485, h: 90 }; s.deco = { x: 10, y: 1460, w: 980, h: 90 };
    s.puckOff = { x: 900, y: 244, w: 62, h: 62 };
    return { W, H, s };
  }
  const cache = {};
  function get(p) { const k = p ? 'p' : 'l'; if (!cache[k]) { const L = p ? portrait() : landscape(); L.taps = ['pass', 'passL', 'po', 'dp', 'dpo', 'come', 'dc', 'field', ...POINTS.map(n => 'p' + n), 'h4', 'h6', 'h8', 'h10', 'any7', 'craps', 'y2', 'y3', 'y11', 'y12', 'horn'].filter(id => L.s[id]); L.portrait = !!p; cache[k] = L; } return cache[k]; }

  // ---- drawing ----
  const INK = '#f6efd9', RED = '#e0262c', YEL = '#ffd23c', SERIF = '"Playfair Display", Georgia, "Times New Roman", serif', SANS = 'Oswald, "Arial Narrow", Arial, sans-serif';
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function box(c, b, r = 10, lw = 5) { rr(c, b.x, b.y, b.w, b.h, r); c.lineWidth = lw; c.strokeStyle = INK; c.stroke(); }
  function text(c, t, x, y, size, color = INK, font = SERIF, weight = 900, rot = 0, track = 0) { c.save(); c.translate(x, y); if (rot) c.rotate(rot); c.font = `${weight} ${size}px ${font}`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (track) { const chars = [...t], ws = chars.map(ch => c.measureText(ch).width), tot = ws.reduce((a, b) => a + b, 0) + track * (chars.length - 1); let px = -tot / 2; chars.forEach((ch, i) => { c.fillText(ch, px + ws[i] / 2, 0); px += ws[i] + track; }); } else c.fillText(t, 0, 0); c.restore(); }
  function fit(c, t, maxW, size, font = SERIF, weight = 900) { c.font = `${weight} ${size}px ${font}`; const w = c.measureText(t).width; return w > maxW ? size * maxW / w : size; }
  function die(c, x, y, s, v, col = '#f7f3ea', pip = '#b3121a') { c.save(); rr(c, x - s / 2, y - s / 2, s, s, s * .18); c.fillStyle = col; c.shadowColor = '#0008'; c.shadowBlur = s * .15; c.shadowOffsetY = s * .05; c.fill(); c.shadowColor = 'transparent'; c.fillStyle = pip;
    const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[v];
    for (const [a, b] of P) { c.beginPath(); c.arc(x + a * s * .27, y + b * s * .27, s * .1, 0, 7); c.fill(); } c.restore(); }
  function pair(c, x, y, s, a, b) { die(c, x - s * .58, y, s, a); die(c, x + s * .58, y, s, b); }
  function feltBase(c, W, H) {
    const g = c.createRadialGradient(W * .5, H * .45, H * .1, W * .5, H * .5, W * .75); g.addColorStop(0, '#13874a'); g.addColorStop(.6, '#0d6a39'); g.addColorStop(1, '#08482a'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    try { const n = c.createImageData(256, 256), d = n.data; for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 18; } const t = document.createElement('canvas'); t.width = t.height = 256; t.getContext('2d').putImageData(n, 0, 0);
      c.save(); c.globalCompositeOperation = 'overlay'; c.fillStyle = c.createPattern(t, 'repeat'); c.fillRect(0, 0, W, H); c.restore(); } catch (e) {}
  }
  function draw(cv, portraitMode, scale = 1, pad) {
    const L = get(portraitMode), c = cv.getContext('2d'), px = pad ? pad.x : 0, py = pad ? pad.y : 0, TW = pad ? pad.w : L.W, TH = pad ? pad.h : L.H;
    cv.width = Math.round(TW * scale); cv.height = Math.round(TH * scale); c.setTransform(scale, 0, 0, scale, 0, 0);
    feltBase(c, TW, TH); c.translate(px, py); const s = L.s, P = portraitMode;
    c.save(); c.globalAlpha = .93; c.shadowColor = '#00000055'; c.shadowBlur = 2; c.lineJoin = 'round';
    // number boxes
    for (const n of POINTS) { const b = s['p' + n]; box(c, b, 6); const big = n === 6 || n === 9; text(c, NUMTXT[n], b.x + b.w / 2, b.y + b.h * .53, fit(c, NUMTXT[n], b.w * .86, big ? b.h * .36 : b.h * .5), n === 6 || n === 8 ? RED : INK);
      c.setLineDash([6, 8]); c.lineWidth = 2; c.strokeStyle = INK + '99'; c.beginPath(); c.moveTo(b.x + 8, b.y + (P ? 56 : 60)); c.lineTo(b.x + b.w - 8, b.y + (P ? 56 : 60)); c.moveTo(b.x + 8, b.y + b.h - (P ? 58 : 60)); c.lineTo(b.x + b.w - 8, b.y + b.h - (P ? 58 : 60)); c.stroke(); c.setLineDash([]);
      text(c, ({ 4: 'PAYS 9:5', 5: 'PAYS 7:5', 6: 'PAYS 7:6', 8: 'PAYS 7:6', 9: 'PAYS 7:5', 10: 'PAYS 9:5' })[n], b.x + b.w / 2, b.y + b.h - (P ? 30 : 32), P ? 20 : 22, INK + 'cc', SANS, 600); }
    // don't come bar
    { const b = s.dc; box(c, b, 8); if (P) { text(c, "DON'T COME BAR", b.x + b.w * .42, b.y + b.h / 2, 44, INK, SERIF, 900, 0, 2); die(c, b.x + b.w * .8, b.y + b.h / 2, 40, 6); die(c, b.x + b.w * .8 + 46, b.y + b.h / 2, 40, 6); }
      else { text(c, "DON'T", b.x + b.w / 2, b.y + 52, 34); text(c, 'COME', b.x + b.w / 2, b.y + 92, 34); text(c, 'BAR', b.x + b.w / 2, b.y + 132, 30); pair(c, b.x + b.w / 2, b.y + 185, 34, 6, 6); } }
    // come
    { const b = s.come; box(c, b, 12); text(c, 'COME', b.x + b.w / 2, b.y + b.h / 2 + 6, fit(c, 'COME', b.w * .5, b.h * .72), RED, SERIF, 900, 0, 12); }
    // field
    { const b = s.field; box(c, b, 12); text(c, 'FIELD', b.x + b.w / 2, b.y + b.h - (P ? 34 : 38), P ? 52 : 58, INK, SERIF, 900, 0, 14);
      const nums = ['2', '3', '4', '9', '10', '11', '12'], y = b.y + (P ? 62 : 66), span = b.w * .84, x0 = b.x + b.w * .08;
      nums.forEach((t, i) => { const x = x0 + span * i / 6; if (t === '2' || t === '12') { c.beginPath(); c.arc(x, y, P ? 44 : 48, 0, 7); c.lineWidth = 4; c.strokeStyle = YEL; c.stroke(); text(c, t, x, y - 6, P ? 50 : 56, YEL); text(c, t === '2' ? 'DOUBLE' : 'TRIPLE', x, y + (P ? 26 : 28), 15, YEL, SANS, 700); } else { text(c, t, x, y, P ? 56 : 64, YEL); if (i < 6 && nums[i + 1] !== '12') text(c, '•', x + span / 12, y, 30, YEL); } });
      text(c, P ? '2 PAYS DOUBLE · 12 PAYS TRIPLE' : '', b.x + b.w / 2, b.y + b.h + 2, 1); }
    // don't pass bar
    { const b = s.dp; box(c, b, 10); text(c, "DON'T PASS BAR", b.x + (P ? b.w * .36 : b.w * .4), b.y + b.h / 2 + 2, P ? 44 : 50, INK, SERIF, 900, 0, 3); pair(c, b.x + (P ? b.w * .72 : b.w * .76) - (P ? 70 : 90), b.y + b.h / 2, P ? 40 : 46, 6, 6);
      c.setLineDash([6, 8]); rr(c, s.dpo.x, s.dpo.y, s.dpo.w, s.dpo.h, 10); c.lineWidth = 2; c.strokeStyle = INK + '88'; c.stroke(); c.setLineDash([]); text(c, 'LAY ODDS', s.dpo.x + s.dpo.w / 2, s.dpo.y + s.dpo.h / 2, P ? 24 : 26, INK + 'aa', SANS, 600, 0, 3); }
    // pass line (L shape in landscape)
    { const b = s.pass; if (!P) { const l = s.passL; c.beginPath(); c.moveTo(l.x + 10, l.y); c.lineTo(l.x + l.w, l.y); c.lineTo(l.x + l.w, b.y); c.lineTo(b.x + b.w, b.y); c.lineTo(b.x + b.w, b.y + b.h); c.lineTo(l.x + 10, b.y + b.h); c.arcTo(l.x, b.y + b.h, l.x, b.y + b.h - 10, 10); c.lineTo(l.x, l.y + 10); c.arcTo(l.x, l.y, l.x + 10, l.y, 10); c.closePath(); c.lineWidth = 5; c.strokeStyle = INK; c.stroke();
        text(c, 'PASS LINE', l.x + l.w / 2, l.y + (b.y - l.y) / 2, 64, INK, SERIF, 900, -Math.PI / 2, 10); text(c, 'PASS LINE', b.x + 160 + (s.po.x - b.x - 160) / 2, b.y + b.h / 2 + 4, 92, INK, SERIF, 900, 0, 16); }
      else { box(c, b, 12); text(c, 'PASS LINE', b.x + (s.po.x - b.x) / 2, b.y + b.h / 2 + 4, 76, INK, SERIF, 900, 0, 10); }
      c.setLineDash([8, 10]); rr(c, s.po.x, s.po.y, s.po.w, s.po.h, 14); c.lineWidth = 3; c.strokeStyle = INK + '99'; c.stroke(); c.setLineDash([]); text(c, 'ODDS', s.po.x + s.po.w / 2, s.po.y + s.po.h / 2 - 12, 40, INK + 'bb', SANS, 700, 0, 8); text(c, 'TRUE ODDS · NO HOUSE EDGE', s.po.x + s.po.w / 2, s.po.y + s.po.h / 2 + 30, 17, INK + 'aa', SANS, 600, 0, 1); }
    // props
    { const b = s.any7; box(c, b, 10); text(c, 'SEVEN', b.x + b.w / 2, b.y + b.h / 2 + 2, 54, RED, SERIF, 900, 0, 12); text(c, '4 TO 1', b.x + b.w - 70, b.y + b.h / 2, 24, INK, SANS, 700); text(c, '4 TO 1', b.x + 70, b.y + b.h / 2, 24, INK, SANS, 700); }
    for (const [id, a, pay] of [['h6', 3, '9 TO 1'], ['h10', 5, '7 TO 1'], ['h8', 4, '9 TO 1'], ['h4', 2, '7 TO 1']]) { const b = s[id]; box(c, b, 10); pair(c, b.x + b.w / 2, b.y + b.h * .42, Math.min(56, b.w * .22), a, a); text(c, pay, b.x + b.w / 2, b.y + b.h * .8, 26, INK, SANS, 700, 0, 2); text(c, 'HARD ' + a * 2, b.x + b.w / 2, b.y + 20, 18, YEL, SANS, 700, 0, 2); }
    for (const [id, a, bb, pay] of [['y2', 1, 1, '30:1'], ['y3', 1, 2, '15:1'], ['y12', 6, 6, '30:1'], ['y11', 5, 6, '15:1']]) { const b = s[id], ds = Math.min(44, b.w * .3); box(c, b, 10); pair(c, b.x + b.w / 2, b.y + b.h * .42, ds, a, bb); text(c, pay, b.x + b.w / 2, b.y + b.h * .8, 24, INK, SANS, 700); }
    { const b = s.horn; box(c, b, 10); text(c, 'HORN', b.x + b.w / 2, b.y + b.h / 2 + 2, 44, YEL, SERIF, 900, 0, 10); text(c, '2·3·11·12', b.x + b.w - 74, b.y + b.h / 2, 20, INK, SANS, 600); }
    { const b = s.craps; box(c, b, 10); text(c, 'ANY CRAPS', b.x + b.w / 2, b.y + b.h / 2 + 2, P ? 40 : 46, RED, SERIF, 900, 0, 6); text(c, '7 TO 1', b.x + b.w - 56, b.y + b.h / 2, 20, INK, SANS, 700); text(c, '7 TO 1', b.x + 56, b.y + b.h / 2, 20, INK, SANS, 700); }
    { const b = s.deco; text(c, '★ TRICITY CRAPS ★', b.x + b.w / 2, b.y + b.h * .42, P ? 40 : 44, YEL + 'dd', SERIF, 900, 0, 4); text(c, 'DICE MUST HIT THE BACK WALL · PLAY MONEY ONLY', b.x + b.w / 2, b.y + b.h * .78, P ? 18 : 17, INK + 'aa', SANS, 600, 0, 2); }
    c.restore(); return L;
  }
  // where chip stacks go for a given bet spot
  function chipAnchor(L, spot) { const s = L.s; let m; if ((m = /^co(\d+)$/.exec(spot))) return s['c' + m[1]]; if ((m = /^do(\d+)$/.exec(spot))) return s['d' + m[1]]; if ((m = /^p(\d+)$/.exec(spot))) return s['pp' + m[1]]; return s[spot] || null; }
  window.CrapsLayout = { get, draw, chipAnchor, die, POINTS };
})();
