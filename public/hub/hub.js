(function(){
  'use strict';
  const cv = document.getElementById('sparkle');
  if (cv) {
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, dots = [];
    const resize = () => {
      W = cv.width = window.innerWidth;
      H = cv.height = window.innerHeight;
      const n = Math.min(48, Math.max(20, Math.round((W * H) / 24000)));
      dots = Array.from({ length: n }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.7 + Math.random() * 1.6,
        vy: -0.12 - Math.random() * 0.28,
        a: Math.random() * Math.PI * 2,
        va: 0.012 + Math.random() * 0.025,
        gold: Math.random() > 0.35
      }));
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });
    const tick = () => {
      ctx.clearRect(0, 0, W, H);
      for (const d of dots) {
        d.y += d.vy;
        d.a += d.va;
        if (d.y < -8) { d.y = H + 8; d.x = Math.random() * W; }
        const alpha = 0.16 + 0.52 * (0.5 + 0.5 * Math.sin(d.a));
        ctx.fillStyle = d.gold ? 'rgba(255,222,122,' + alpha.toFixed(2) + ')' : 'rgba(196,156,255,' + alpha.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      requestAnimationFrame(tick);
    }
  }

  for (const a of document.querySelectorAll('.doorCard')) {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      document.body.classList.add('entering');
      setTimeout(() => { window.location.href = href; }, 220);
    });
  }
})();
