// Boost's backdrop on every screen: mountain ridges and rising oxygen bubbles.
(() => {
  const c = document.createElement('canvas');
  c.id = 'air'; c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1;pointer-events:none';
  document.body.prepend(c);
  const g = c.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bubble = (anywhere) => ({ x: Math.random(), y: anywhere ? Math.random() : 1.08, r: 3 + Math.random() ** 3 * 22, v: .02 + Math.random() * .05, o2: Math.random() < .12, p: Math.random() * 7 });
  const bubbles = Array.from({ length: 46 }, () => bubble(true));
  let mx = 0, last = performance.now();
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; });
  // Sends a burst of bubbles from a point on screen.
  window.airBurst = (x, y) => { for (let i = 0; i < 36; i++) bubbles.push({ x: (x + (Math.random() - .5) * 90) / innerWidth, y: (y + Math.random() * 30) / innerHeight, r: 3 + Math.random() * 14, v: .12 + Math.random() * .3, o2: i % 6 === 0, p: Math.random() * 7, once: true }); };
  const RIDGES = [[.62, .16, '#2b4b8f55', 14], [.72, .12, '#1c356e88', 28], [.83, .1, '#0e1f47cc', 46]];
  const draw = (now) => {
    const dt = Math.min((now - last) / 1000, .05); last = now;
    const w = innerWidth, h = innerHeight, q = devicePixelRatio || 1;
    if (c.width !== Math.round(w * q) || c.height !== Math.round(h * q)) { c.width = w * q; c.height = h * q; }
    g.setTransform(q, 0, 0, q, 0, 0); g.clearRect(0, 0, w, h);
    RIDGES.forEach(([base, tall, color, depth], n) => {
      const off = -mx * depth;
      g.beginPath(); g.moveTo(-60 + off, h);
      for (let i = 0; i <= 8; i++) g.lineTo(-60 + off + (i * (w + 120)) / 8, h * (base - (i % 2 ? tall * (.55 + ((i * 7 + n * 3) % 5) / 9) : 0)));
      g.lineTo(w + 60 + off, h); g.fillStyle = color; g.fill();
    });
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.y -= b.v * dt; b.p += dt;
      if (b.y < -.08) { if (b.once) { bubbles.splice(i, 1); continue; } Object.assign(b, bubble(false)); }
      const x = b.x * w + Math.sin(b.p) * 9, y = b.y * h;
      g.beginPath(); g.arc(x, y, b.r, 0, 7); g.strokeStyle = '#bfe3ff55'; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#9fd4ff14'; g.fill();
      g.beginPath(); g.arc(x - b.r * .35, y - b.r * .35, b.r * .18, 0, 7); g.fillStyle = '#ffffff99'; g.fill();
      if (b.o2 && b.r > 9) { g.fillStyle = '#dff1ffaa'; g.font = `700 ${Math.round(b.r * .75)}px Inter, sans-serif`; g.textAlign = 'center'; g.fillText('O₂', x, y + b.r * .28); }
    }
    if (!still) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
})();
