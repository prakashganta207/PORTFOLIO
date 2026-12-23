/* Page background. Pick one with <canvas id="pageBg" data-bg="grid">:
     grid    dots that light up near the cursor, with small signals running along them
     chars   faint code characters that drift and fade
     traces  slow monitoring lines
     none    plain
   When the demo system breaks, a red wave spreads across the page from the box
   that failed; a green one follows when it recovers. No libraries. */
(() => {
  const canvas = document.getElementById('pageBg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GREEN = [124, 242, 156], RED = [255, 107, 107], GREY = [150, 172, 162];
  const CHARS = '01{}[]<>/=+*#:;$_|';
  const hash = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };

  let mode = canvas.dataset.bg || 'grid', W = 0, H = 0, t = 0, paused = false, raf = 0, last = 0;
  let waves = [], signals = [], nextSignal = 1;
  const mouse = { x: -999, y: -999, a: 0, on: 0 };

  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // How strongly the passing waves and the cursor light up one point
  const hit = { a: 0, c: GREEN };
  function light(x, y, reach) {
    let a = 0, c = GREEN;
    const m = Math.hypot(x - mouse.x, y - mouse.y);
    if (m < reach) a = (1 - m / reach) ** 2 * mouse.a;
    for (const w of waves) {
      const off = Math.abs(Math.hypot(x - w.x, y - w.y) - w.r);
      if (off < 120) { const s = (1 - off / 120) * w.a; if (s > a) { a = s; c = w.c; } }
    }
    hit.a = a; hit.c = c;
  }
  const ink = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

  const draw = {
    none() {},

    grid() {
      const g = 30, cols = Math.ceil(W / g) + 1, rows = Math.ceil(H / g) + 1;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = c * g, y = r * g;
        light(x, y, 190);
        const s = 1.8 + hit.a * 2.4;
        ctx.fillStyle = ink(hit.a > 0.04 ? hit.c : GREY, 0.24 + hit.a * 0.76);
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      for (const s of signals) {
        const head = s.d * g, x = s.x * g + (s.v ? 0 : head * s.s), y = s.y * g + (s.v ? head * s.s : 0);
        const len = Math.min(head, 95), fade = Math.min(1, (s.len - s.d) / 3);
        const x2 = x - (s.v ? 0 : len * s.s), y2 = y - (s.v ? len * s.s : 0);
        const grad = ctx.createLinearGradient(x, y, x2 + 0.01, y2);
        grad.addColorStop(0, ink(GREEN, 0.5 * fade)); grad.addColorStop(1, ink(GREEN, 0));
        ctx.strokeStyle = grad; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      }
    },

    chars() {
      const gx = 30, gy = 34, cols = Math.ceil(W / gx) + 1, rows = Math.ceil(H / gy) + 2;
      ctx.font = '500 14px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let c = 0; c < cols; c++) {
        const speed = 5 + hash(c, 3) * 12, shift = t * speed, row0 = Math.floor(shift / gy);
        for (let r = -1; r < rows; r++) {
          const id = r - row0, n = hash(c, id);
          const x = c * gx, y = r * gy + (shift % gy);
          light(x, y, 170);
          const glow = Math.max(0, Math.sin(t * (0.25 + n * 0.4) + n * 40)) * (n > 0.45 ? 0.24 : 0);
          const a = glow + hit.a * 0.55;
          if (a < 0.02) continue;
          ctx.fillStyle = ink(hit.a > 0.04 ? hit.c : GREY, a);
          ctx.fillText(CHARS[Math.floor(hash(id, c + Math.floor(t * 0.3 + n * 9)) * CHARS.length)], x, y);
        }
      }
    },

    traces() {
      const n = Math.max(6, Math.round(H / 95)), step = 9;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < n; i++) {
        const base = (i + 0.5) * (H / n), k = hash(i, 7);
        let px = 0, py = base;
        for (let x = 0; x <= W + step; x += step) {
          light(x, base, 170);
          const beat = Math.pow(Math.max(0, Math.sin(x * 0.006 - t * (0.5 + k * 0.4) + k * 20)), 26);
          let y = base + Math.sin(x * 0.011 + t * 0.5 + k * 9) * 5 + Math.sin(x * 0.027 - t * 0.35 + k * 5) * 3;
          y -= beat * 26 * Math.sin(x * 0.11);
          y -= hit.a * 30 * Math.sin(x * 0.09 + t * 5);
          if (x) {
            ctx.strokeStyle = ink(hit.a > 0.04 ? hit.c : GREEN, 0.11 + beat * 0.2 + hit.a * 0.45);
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
          }
          px = x; py = y;
        }
      }
    },
  };

  function frame() { ctx.clearRect(0, 0, W, H); draw[mode](); }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 30) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
    mouse.a += (mouse.on - mouse.a) * 0.12;
    for (const w of waves) { w.r += dt * 620; w.a = w.p * Math.max(0, 1 - w.r / w.max); }
    waves = waves.filter((w) => w.a > 0.01);
    if (mode === 'grid') {
      if (t > nextSignal) {
        nextSignal = t + 0.5 + Math.random() * 1.1;
        const v = Math.random() < 0.4;
        signals.push({ v, s: Math.random() < 0.5 ? 1 : -1, x: Math.floor(Math.random() * W / 30), y: Math.floor(Math.random() * H / 30), d: 0, len: 9 + Math.random() * 12 });
      }
      for (const s of signals) s.d += dt * 8;
      signals = signals.filter((s) => s.d < s.len);
    }
    frame();
  }
  function sync() {
    const go = !paused && !still && mode !== 'none';
    if (go && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    if (!go) { cancelAnimationFrame(raf); raf = 0; frame(); }
  }

  size(); t = 20; nextSignal = 20.5;
  addEventListener('resize', () => { size(); frame(); });
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.on = 0.8; } }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { mouse.on = 0; });
  addEventListener('system:change', (e) => {
    const d = e.detail, bad = d.state === 'down';
    waves.push({ x: d.x, y: d.y, r: 10, a: 0, p: bad ? 1 : 0.6, max: Math.max(W, H) * (bad ? 0.95 : 0.7), c: bad ? RED : GREEN });
  });
  addEventListener('system:pause', (e) => { paused = e.detail; sync(); });
  window.setPageBackground = (m) => { if (draw[m]) { mode = m; signals = []; sync(); if (raf) frame(); } };
  sync();
})();
