// MITSUBISHI MADNESS - t157u: BOOST GAUGE -> 3rd FLAG. When a CHARGED boost gauge + 2 flags fires, the gauge from the top display grows, detaches, floats over the
// reels, flies to an empty reel position and morphs (flash, shockwave, sparks) into the THIRD checkered flag. ~4.5 s of building excitement.
// MadBoostFly.run({ from:{x,y,r}, to:{x,y,w,h}, ms, hooks:{start,detach,fly,morph,done} }) -> Promise (client px). Phases: charge .00-.17, rise .17-.52, hold .52-.62, fly .62-.84, morph .84-1.
(function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2, eo = u => 1 - Math.pow(1 - u, 3), rnd = (a, b) => a + Math.random() * (b - a);
  let FLI = null; function flagImg() { if (!FLI) { FLI = new Image(); FLI.src = '/madness/art/FL@2x.webp?v=5'; } return FLI; }
  function sprite(g, x, y, R, now, rot, glow) { // the BOOST gauge at 100%: chrome ring, redline ticks, burning arc, needle on FULL
    g.save(); g.translate(x, y); g.rotate(rot); g.shadowColor = '#ff7a00'; g.shadowBlur = 16 + glow * 40;
    const face = g.createRadialGradient(-R * .3, -R * .3, 2, 0, 0, R); face.addColorStop(0, '#3a3e4c'); face.addColorStop(1, '#07080c'); g.fillStyle = face; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    const ring = g.createLinearGradient(-R, -R, R, R); ring.addColorStop(0, '#fff'); ring.addColorStop(.5, '#6a7080'); ring.addColorStop(1, '#e0e4ea'); g.strokeStyle = ring; g.lineWidth = R * .12; g.stroke(); g.shadowBlur = 0;
    const a0 = Math.PI * .75, a1 = Math.PI * 2.25; for (let i = 0; i <= 10; i++) { const a = a0 + (a1 - a0) * i / 10; g.strokeStyle = i >= 8 ? '#ff2030' : '#cfd6e4'; g.lineWidth = Math.max(1, R * (i % 5 ? .02 : .04)); g.beginPath(); g.moveTo(Math.cos(a) * R * .72, Math.sin(a) * R * .72); g.lineTo(Math.cos(a) * R * .86, Math.sin(a) * R * .86); g.stroke(); }
    g.strokeStyle = `rgba(255,${100 + 100 * Math.sin(now / 70)},40,1)`; g.lineWidth = R * .1; g.shadowColor = '#ff7a00'; g.shadowBlur = 12 + glow * 30; g.beginPath(); g.arc(0, 0, R * .6, a0, a1); g.stroke(); g.shadowBlur = 0;
    const na = a1 + Math.sin(now / 30) * .03 * (1 + glow); g.strokeStyle = '#ff2030'; g.lineWidth = R * .06; g.lineCap = 'round'; g.beginPath(); g.moveTo(-Math.cos(na) * R * .15, -Math.sin(na) * R * .15); g.lineTo(Math.cos(na) * R * .78, Math.sin(na) * R * .78); g.stroke();
    g.fillStyle = '#ccd'; g.beginPath(); g.arc(0, 0, R * .1, 0, 7); g.fill(); g.rotate(-rot); g.fillStyle = '#ff4a3a'; g.font = `400 ${Math.round(R * .27)}px Russo,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FULL!', 0, R * .42);
    g.fillStyle = '#b8c0d4'; g.font = `800 italic ${Math.round(R * .2)}px Barlow,sans-serif`; g.fillText('BOOST', 0, -R * .32); g.restore(); }
  function run(o) { return new Promise(res => {
    const cv = document.createElement('canvas'); cv.id = 'boostFly'; const W = innerWidth, H = innerHeight, d = Math.min(2, devicePixelRatio || 1); cv.width = W * d; cv.height = H * d; document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(d, d);
    const F = o.from, T = o.to, tr = Math.max(T.w, T.h) * .62, frame = o.frame || { cx: W / 2, top: H * .45, w: W * .9 }, RB = clamp(frame.w * .27, 70, 150);
    const P0 = { x: F.x, y: F.y }, Pm = { x: frame.cx, y: Math.max(RB + 8, frame.top - RB * .55) }, P2 = { x: T.x, y: T.y }, Pc = { x: (Pm.x + P2.x) / 2 + (P2.x < Pm.x ? -1 : 1) * W * .12, y: Math.min(Pm.y, P2.y) - H * .08 };
    const parts = [], rings = []; const t0 = performance.now(), ms = o.ms; let morphed = false, detached = false, flew = false, flash = 0, done = false; const log = window.__boostFly = { phase: 'charge', u: 0, x: P0.x, y: P0.y, r: F.r, marks: [], target: [T.x, T.y] };
    const mark = k => { log.marks.push([k, Math.round(performance.now() - t0)]); }; mark('start'); try { o.hooks.start && o.hooks.start(); } catch (e) {}
    const spark = (x, y, n, c, sp) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), v = rnd(.6, 1) * sp; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * .15, life: 1, dec: rnd(.014, .03), s: rnd(2, 5), c: c || (Math.random() < .5 ? '#ffd84a' : '#ff7a00') }); } };
    let last = t0;
    const frameFn = now => { const dt = Math.min(50, now - last); last = now; const u = clamp((now - t0) / ms, 0, 1); g.clearRect(0, 0, W, H);
      let x, y, R, rot = 0, glow = 0, ph;
      if (u < .17) { ph = 'charge'; const k = u / .17; x = P0.x + rnd(-1, 1) * (1 + k * 3); y = P0.y + rnd(-1, 1) * (1 + k * 3); R = F.r * (1 + .28 * ease(k)); glow = k; if (Math.random() < .3 + k * .5) spark(x, y, 1 + (k * 3 | 0), null, 3); }
      else if (u < .52) { ph = 'rise'; if (!detached) { detached = true; mark('detach'); try { o.hooks.detach && o.hooks.detach(); } catch (e) {} } const k = ease((u - .17) / .35); x = P0.x + (Pm.x - P0.x) * k + Math.sin(k * 12) * (1 - k) * 8; y = P0.y + (Pm.y - P0.y) * k - Math.sin(k * Math.PI) * RB * .5; R = F.r * 1.28 + (RB - F.r * 1.28) * k; rot = Math.sin(k * 9) * .12; glow = 1; spark(x, y + R * .7, 2, '#ff9a3a', 3.4); if (Math.random() < .5) spark(x, y, 1, '#fff', 4); }
      else if (u < .62) { ph = 'hold'; const k = (u - .52) / .1; x = Pm.x + rnd(-1, 1) * 3 * k; y = Pm.y + rnd(-1, 1) * 3 * k; R = RB * (1 + .08 * Math.sin(k * 40)) * (1 + .06 * k); glow = 1.5; if (Math.random() < .8) spark(x, y, 2, '#ffe9a0', 5); }
      else if (u < .84) { ph = 'fly'; if (!flew) { flew = true; mark('fly'); try { o.hooks.fly && o.hooks.fly(); } catch (e) {} } const k = ease((u - .62) / .22), a = 1 - k; x = a * a * Pm.x + 2 * a * k * Pc.x + k * k * P2.x; y = a * a * Pm.y + 2 * a * k * Pc.y + k * k * P2.y; R = RB * (1 - k) + tr * k; rot = k * 6.28 * 1.5; glow = 1.5; spark(x, y, 3, k > .5 ? '#fff' : '#ff9a3a', 4); }
      else { ph = 'morph'; const k = (u - .84) / .16; x = P2.x; y = P2.y; if (!morphed) { morphed = true; mark('morph'); flash = 1; rings.push({ x, y, t: now, r0: tr }, { x, y, t: now + 90, r0: tr * .6 }); spark(x, y, 46, null, 7); spark(x, y, 18, '#fff', 9); try { o.hooks.morph && o.hooks.morph(); } catch (e) {} }
        R = tr * clamp(1 - k * 3.2, 0, 1); glow = 2; }
      log.phase = ph; log.u = +u.toFixed(3); log.x = Math.round(x); log.y = Math.round(y); log.r = Math.round(R);
      // dim the room while it builds (not over the morph)
      if (ph !== 'morph') { const dim = ph === 'charge' ? u / .17 * .25 : .3; g.fillStyle = `rgba(0,0,0,${dim})`; g.fillRect(0, 0, W, H); }
      // flame / light trail
      if (ph === 'rise' || ph === 'fly') { const gr = g.createRadialGradient(x, y, R * .3, x, y, R * 2.2); gr.addColorStop(0, 'rgba(255,170,40,.55)'); gr.addColorStop(1, 'rgba(255,60,0,0)'); g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.beginPath(); g.arc(x, y, R * 2.2, 0, 7); g.fill(); g.restore(); }
      if (R > 1) sprite(g, x, y, R, now, rot, glow);
      // shockwave rings + the flag popping into the cell
      for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i], k = (now - r.t) / 700; if (k < 0) continue; if (k >= 1) { rings.splice(i, 1); continue; } g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = `rgba(255,220,120,${1 - k})`; g.lineWidth = 6 * (1 - k) + 1; g.beginPath(); g.arc(r.x, r.y, r.r0 + k * Math.max(W, H) * .22, 0, 7); g.stroke(); g.restore(); }
      if (ph === 'morph') { const k = (u - .84) / .16, s = (k < .4 ? .3 + 1.5 * eo(k / .4) : 1.8 - .65 * ease((k - .4) / .6)) * Math.max(T.w, T.h) / 100 * 1.04, im = flagImg(); if (im.complete && im.naturalWidth) { const w = T.w * (s * 100 / Math.max(T.w, T.h)) * .96; g.save(); g.shadowColor = '#ffd84a'; g.shadowBlur = 24; g.drawImage(im, T.x - w / 2, T.y - w / 2, w, w); g.restore(); } else { g.fillStyle = '#fff'; g.beginPath(); g.arc(T.x, T.y, tr * s * .5, 0, 7); g.fill(); } }
      // particles
      g.save(); g.globalCompositeOperation = 'lighter'; for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.x += p.vx * dt / 16; p.y += p.vy * dt / 16; p.vy += .06 * dt / 16; p.life -= p.dec * dt / 16; if (p.life <= 0) { parts.splice(i, 1); continue; } g.globalAlpha = p.life; g.fillStyle = p.c; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); } g.restore();
      if (flash > 0) { g.fillStyle = `rgba(255,255,255,${flash * .85})`; g.fillRect(0, 0, W, H); flash = Math.max(0, flash - dt / 260); }
      if (u >= 1 && !done) { done = true; mark('done'); log.phase = 'done'; setTimeout(() => { try { cv.remove(); } catch (e) {} try { o.hooks.done && o.hooks.done(); } catch (e) {} res(); }, 120); return; }
      if (!done) requestAnimationFrame(frameFn); };
    requestAnimationFrame(frameFn); }); }
  window.MadBoostFly = { run };
})();
