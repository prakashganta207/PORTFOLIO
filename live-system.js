/* Live system map
   Loose characters fly in and form a small AI system. Parts of it fail, get
   noticed, restart and recover, either on their own or when a visitor clicks a
   box. It is a simulation: nothing here talks to a real server. No libraries. */
(() => {
  const canvas = document.getElementById('liveSystem');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const logEl = document.getElementById('sysLog');
  const breakBtn = document.getElementById('sysBreak');
  const pauseBtn = document.getElementById('sysPause');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Things you can change ---- */
  const BOXES = {               // position and size are in characters
    app:     { x: 1,  y: 7,  w: 11, alert: "users can't connect" },
    agent:   { x: 17, y: 7,  w: 13, alert: 'app gets no replies' },
    search: { x: 36, y: 1,  w: 15, alert: 'nothing can be found' },
    llm:     { x: 36, y: 7,  w: 15, alert: "agent can't answer" },
    monitor:  { x: 36, y: 13, w: 15, alert: 'running blind' },
  };
  const NEEDS = { app: ['agent'], agent: ['search', 'llm'] };  // who slows down when something fails
  const NOTICE = 1.0, RESTART = 2.2, RECOVER = 3.8;             // seconds after a failure
  const FIRST_FAILURE = 9, BETWEEN = 14;                         // seconds between automatic failures

  const COLS = 52, ROWS = 18, BOX_H = 4;
  const GREEN = '124,242,156', RED = '255,107,107', AMBER = '255,209,102', INK = '238,241,245', GREY = '154,164,178';
  const NOISE = '.:-=+*#%/<>';
  const names = Object.keys(BOXES);
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---- Wires between the boxes ---- */
  const run = (x0, x1, y) => Array.from({ length: Math.abs(x1 - x0) + 1 }, (_, i) => [x0 + Math.sign(x1 - x0) * i, y]);
  const drop = (x, y0, y1) => Array.from({ length: Math.abs(y1 - y0) + 1 }, (_, i) => [x, y0 + Math.sign(y1 - y0) * i]);
  const wire = {
    agent: run(12, 16, 8),
    llm: run(30, 35, 8),
    search: [...run(30, 31, 8), ...drop(32, 8, 2), ...run(33, 35, 2)],
    monitor: [...run(30, 31, 8), ...drop(32, 8, 14), ...run(33, 35, 14)],
  };
  const back = (w) => [...w].reverse();
  // One question travelling through the system and back
  const TRIP = [
    { to: 'agent', path: wire.agent }, { to: 'search', path: wire.search }, { to: 'agent', path: back(wire.search) },
    { to: 'llm', path: wire.llm }, { to: 'agent', path: back(wire.llm) }, { to: 'app', path: back(wire.agent) },
  ];
  const TRACE = [{ to: 'monitor', path: wire.monitor }];

  /* ---- State ---- */
  const cells = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    cells.push({ x, y, box: null, ch: ' ', col: GREY, a: 1, ox: 0, oy: 0, tx: 0, ty: 0, k: rand(0.07, 0.16), wait: 0, n: Math.random() });
  }
  const at = (x, y) => cells[y * COLS + x];
  for (const n of names) {
    const b = BOXES[n];
    b.state = 'ok'; b.since = 0;
    for (let y = b.y; y < b.y + BOX_H; y++) for (let x = b.x; x < b.x + b.w; x++) {
      const c = at(x, y);
      c.box = n;
      c.edge = y === b.y || y === b.y + BOX_H - 1 || x === b.x || x === b.x + b.w - 1;
    }
  }
  let W = 0, H = 0, cw = 0, ch = 0, dpr = 1;
  let t = 0, nextFail = FIRST_FAILURE, nextSend = 3, packets = [], hover = null, paused = false, lastBroken = '';
  const history = Array(28).fill(0.25);
  let nextSample = 0, load = 0.25;

  /* ---- Log under the picture ---- */
  const lines = [];
  function log(text, cls) {
    lines.push([new Date().toTimeString().slice(0, 8), text, cls]);
    if (lines.length > 4) lines.shift();
    logEl.replaceChildren(...lines.map(([time, msg, c]) => {
      const row = document.createElement('span'), a = document.createElement('span'), m = document.createElement('span');
      row.className = 'log-row'; a.className = 'log-time'; m.className = c || '';
      a.textContent = time + ' '; m.textContent = msg;
      row.append(a, m);
      return row;
    }));
  }

  /* ---- Failing and recovering ---- */
  // Tell the page background, so it can react too (background.js)
  function announce(n) {
    if (still) return;
    const b = BOXES[n], r = canvas.getBoundingClientRect();
    dispatchEvent(new CustomEvent('system:change', { detail: {
      state: b.state, x: r.left + (b.x + b.w / 2) * cw, y: r.top + (b.y + BOX_H / 2) * ch } }));
  }
  const busy = () => names.some((n) => BOXES[n].state !== 'ok');
  function fail(n) {
    const b = BOXES[n];
    if (b.state !== 'ok') return;
    b.state = 'down'; b.since = t; b.told = false; lastBroken = n;
    log(n + ' stopped responding', 'log-bad');
    announce(n);
    if (!still) {
      const mx = b.x + b.w / 2, my = b.y + BOX_H / 2;
      for (const c of cells) if (c.box === n && c.edge) {      // the frame shatters, the label stays readable
        const a = Math.atan2(c.y - my, (c.x - mx) * 0.6) + rand(-0.5, 0.5), d = rand(1, 4.2) * cw;
        c.tx = Math.cos(a) * d; c.ty = Math.sin(a) * d; c.k = rand(0.14, 0.3); c.wait = 0;
      }
    }
  }
  function update(dt) {
    t += dt;
    for (const n of names) {
      const b = BOXES[n], age = t - b.since;
      if (b.state === 'down' && !b.told && age > NOTICE) { b.told = true; log('alert: ' + b.alert, 'log-bad'); }
      if (b.state === 'down' && age > RESTART) {
        b.state = 'restarting'; log('restarting ' + n, 'log-warn');
        for (const c of cells) if (c.box === n) { c.tx = c.ty = 0; c.k = rand(0.07, 0.16); }
      }
      if (b.state === 'restarting' && age > RECOVER) {
        b.state = 'ok'; log(`${n} recovered in ${age.toFixed(1)}s`, 'log-good');
        nextFail = t + BETWEEN;
        announce(n);
      }
    }
    if (!still && t > nextFail && !busy()) {
      const pool = names.filter((n) => n !== lastBroken);
      fail(pool[Math.floor(Math.random() * pool.length)]);
    }
  }
  function status(n) {
    const s = BOXES[n].state;
    if (s !== 'ok') return s;
    const hurt = (m) => (NEEDS[m] || []).some((d) => BOXES[d].state !== 'ok' || hurt(d));
    return hurt(n) ? 'waiting' : 'ok';
  }
  const colour = { ok: GREEN, waiting: AMBER, restarting: AMBER, down: RED };

  /* ---- Messages moving along the wires ---- */
  function movePackets(dt) {
    if (t > nextSend) {
      nextSend = t + 0.85;
      if (BOXES.app.state === 'ok') packets.push({ legs: TRIP, leg: 0, i: 0, hold: 0 });
    }
    for (const p of packets) {
      if (p.dead) { p.dead -= dt; continue; }
      if (p.hold > 0) { p.hold -= dt; continue; }
      const leg = p.legs[p.leg];
      p.i += dt * 17;
      if (p.i >= leg.path.length - 1) {
        p.i = leg.path.length - 1;
        if (BOXES[leg.to].state !== 'ok') { p.dead = 0.7; continue; }   // lost: nobody there
        if (p.leg === 0 && p.legs === TRIP) packets.push({ legs: TRACE, leg: 0, i: 0, hold: 0.12 });
        if (++p.leg >= p.legs.length) { p.done = true; continue; }
        p.i = 0; p.hold = 0.16;
      }
    }
    packets = packets.filter((p) => !p.done && !(p.dead !== undefined && p.dead <= 0));
    if (t > nextSample) {
      nextSample = t + 0.16;
      const app = status('app');
      const goal = app === 'ok' ? 0.25 : app === 'waiting' ? 0.95 : 1;
      load += (goal - load) * 0.3;
      history.push(Math.min(1, Math.max(0.05, load + rand(-0.12, 0.12)))); history.shift();
    }
  }

  /* ---- Build the picture as a grid of characters ---- */
  function put(x, y, text, col, a = 1) {
    for (let i = 0; i < text.length; i++) {
      const c = at(x + i, y);
      if (c) { c.ch = text[i]; c.col = col; c.a = a; }
    }
  }
  function compose() {
    const tick = Math.floor(t * 3);
    for (const c of cells) {
      const quiet = c.box || (c.x < 30 && (c.y < 6 || c.y > 11));
      const v = Math.abs(Math.sin(c.n * 900 + (c.n > 0.93 ? tick : 0)));
      c.ch = !quiet && v > 0.72 ? '.' : ' '; c.col = GREY; c.a = 0.28;
    }
    // Response time chart
    const bad = status('app') !== 'ok';
    put(1, 1, 'response time', GREY);
    history.forEach((v, i) => {
      const h = v * 3;
      for (let r = 0; r < 3; r++) {
        const s = h - r;
        if (s > 0.08) put(1 + i, 4 - r, s > 0.66 ? '|' : s > 0.33 ? ':' : '.', v > 0.6 ? AMBER : GREEN, 0.45 + 0.55 * (i / 27));
      }
    });
    // Wires
    const w = 0.55;
    for (const [x, y] of [...wire.agent, ...wire.llm]) put(x, y, '─', GREY, w);
    for (const n of ['search', 'monitor']) for (const [x, y] of wire[n]) put(x, y, x === 32 ? '│' : '─', GREY, w);
    put(32, 2, '┌', GREY, w); put(32, 14, '└', GREY, w); put(32, 8, '┼', GREY, w);
    // Boxes
    for (const n of names) {
      const b = BOXES[n], s = status(n), col = colour[s], lit = hover === n ? 1 : 0.8, r = b.x + b.w - 1, e = b.y + BOX_H - 1;
      put(b.x, b.y, '┌' + '─'.repeat(b.w - 2) + '┐', col, lit);
      put(b.x, e, '└' + '─'.repeat(b.w - 2) + '┘', col, lit);
      for (let y = b.y + 1; y < e; y++) { put(b.x, y, '│', col, lit); put(r, y, '│', col, lit); }
      put(b.x + 2, b.y + 1, n, INK);
      const dots = s === 'restarting' ? '.'.repeat(1 + (Math.floor(t * 4) % 3)) : '';
      put(b.x + 2, b.y + 2, (s === 'restarting' && b.w < 14 ? 'restart' : s) + (b.w >= 14 || s !== 'restarting' ? dots : ''), col);
    }
    // Messages
    for (const p of packets) {
      if (p.hold > 0) continue;
      const [x, y] = p.legs[p.leg].path[Math.floor(p.i)];
      put(x, y, p.dead ? 'x' : p.legs === TRACE ? '*' : 'o', p.dead ? RED : p.legs === TRACE ? GREY : INK);
    }
    // Summary
    const hit = names.find((n) => BOXES[n].state !== 'ok');
    const line = !hit ? 'all systems ok' : BOXES[hit].state === 'down' ? hit + ' is down' : 'bringing ' + hit + ' back';
    put(1, 14, line, hit ? colour[BOXES[hit].state] : GREEN);
    put(1, 15, matchMedia('(pointer: coarse)').matches ? 'tap a box to break it' : 'click a box to break it', GREY);
  }

  function draw(dt) {
    compose();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.font = `500 ${(cw / 0.6).toFixed(2)}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const step = Math.min(3, dt * 30);
    for (const c of cells) {
      if (c.wait > 0) c.wait -= dt;
      else { const k = 1 - Math.pow(1 - c.k, step); c.ox += (c.tx - c.ox) * k; c.oy += (c.ty - c.oy) * k; }
      const far = Math.abs(c.ox) + Math.abs(c.oy), flying = !c.tx && !c.ty && far > cw * 2;
      if (c.ch === ' ' && !flying) continue;
      let g = c.ch, jx = 0, jy = 0;
      if (flying && Math.random() < 0.55) g = NOISE[Math.floor(Math.random() * NOISE.length)];
      if (c.tx || c.ty) { jx = rand(-0.7, 0.7); jy = rand(-0.7, 0.7); }
      if (g === ' ') continue;
      ctx.fillStyle = `rgba(${c.col},${flying ? Math.max(0.35, c.a * 0.7) : c.a})`;
      ctx.fillText(g, (c.x + 0.5) * cw + c.ox + jx, (c.y + 0.5) * ch + c.oy + jy);
    }
  }

  function layout() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    W = r.width; H = r.height; cw = W / COLS; ch = H / ROWS;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }

  /* ---- Run ---- */
  layout();
  if (!still) for (const c of cells) {
    c.ox = rand(0, W) - (c.x + 0.5) * cw; c.oy = rand(0, H) - (c.y + 0.5) * ch; c.wait = rand(0.2, 1.7);
  }
  log('demo system started');
  log('all systems ok', 'log-good');

  let raf = 0, last = 0, seen = true;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 30) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    update(dt); movePackets(dt); draw(dt);
  }
  function sync() {
    const go = seen && !paused && !still;
    if (go && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  function setPaused(v) { paused = v; pauseBtn.textContent = v ? 'Play' : 'Pause'; sync(); dispatchEvent(new CustomEvent('system:pause', { detail: v })); }

  function breakBox(n) {
    if (paused) setPaused(false);
    fail(n);
    if (still) {                 // motion turned off: change the words and colours only
      draw(0);
      const began = performance.now();
      const id = setInterval(() => {
        update(0.2); draw(0);
        if (!busy() || performance.now() - began > 15000) clearInterval(id);
      }, 200);
    }
  }
  const boxAt = (e) => {
    const r = canvas.getBoundingClientRect();
    const c = at(Math.min(COLS - 1, Math.max(0, Math.floor((e.clientX - r.left) / cw))), Math.min(ROWS - 1, Math.max(0, Math.floor((e.clientY - r.top) / ch))));
    return c ? c.box : null;
  };
  canvas.addEventListener('pointermove', (e) => { hover = boxAt(e); canvas.style.cursor = hover ? 'pointer' : 'default'; });
  canvas.addEventListener('pointerleave', () => { hover = null; });
  canvas.addEventListener('click', (e) => { const n = boxAt(e); if (n) breakBox(n); });
  breakBtn.addEventListener('click', () => {
    const pool = names.filter((n) => BOXES[n].state === 'ok' && n !== lastBroken);
    if (pool.length) breakBox(pool[Math.floor(Math.random() * pool.length)]);
  });
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  if (still) pauseBtn.hidden = true;

  const sizeWatch = new ResizeObserver(() => { layout(); draw(0); });
  sizeWatch.observe(canvas);
  const onScreen = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); });
  onScreen.observe(canvas);
  if (document.fonts) document.fonts.load('500 14px "JetBrains Mono"').then(() => draw(0)).catch(() => {});
  sync();
})();
