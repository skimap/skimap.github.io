// The timeline: what the slopes do, what the app's picture does, what the words do. film.t is the film's own second.
(() => {
  const { C, clamp, mix, io, out, span, colour, skier, fir, snow, rnd } = window.WORLD;
  const W = 1080, H = 1920, TOP = 600, film = { t: 0 };
  // The scenes are written in the storyboard's seconds; BARS sets their changes on the bars of the music (score.py).
  const BARS = [[0, 0], [3.15, 3.15], [5.85, 5.85], [8.6, 8.55], [11.25, 11.25], [12.1, 12.1], [13.4, 13.95], [16.1, 16.65], [18.6, 19.35], [21.5, 22.05], [24.25, 24.75], [27.2, 27.45], [30.35, 30.15], [31.7, 32.17], [32.5, 32.85], [37.5, 38.25]];
  const warp = (from, to) => v => { const i = Math.min(BARS.length - 2, Math.max(0, BARS.findIndex(b => b[from] > v) - 1 + (v >= BARS[BARS.length - 1][from] ? BARS.length : 0))), a = BARS[i], b = BARS[i + 1]; return a[to] + (v - a[from]) * (b[to] - a[to]) / (b[from] - a[from]); };
  const onBar = warp(0, 1), told = warp(1, 0);
  const el = id => document.getElementById(id), back = el('back').getContext('2d'), front = el('front').getContext('2d');

  // ---- windows into the app: bands between two edges, each edge a function of x
  const STEP = 30;
  const band = (top, bot, x0 = 0, x1 = W) => {
    const up = [], down = [];
    for (let x = x0; x < x1 + STEP; x += STEP) { const q = Math.min(x, x1); up.push(`${q.toFixed(1)},${Math.min(H, Math.max(TOP, top(q))).toFixed(1)}`); down.push(`${q.toFixed(1)},${Math.min(H, Math.max(TOP, bot(q))).toFixed(1)}`); }
    return `M${up.join('L')}L${down.reverse().join('L')}Z`;
  };
  const show = (id, path) => { el(id).style.clipPath = path ? `path("${path}")` : 'inset(100% 0 0 0)'; };
  const stroke = (g, y, x0, x1, c, w, a = 1) => { if (a <= 0 || x1 <= x0) return; g.save(); g.globalAlpha *= a; g.beginPath(); g.moveTo(x0, y(x0)); for (let x = x0 + 12; x < x1; x += 12) g.lineTo(x, y(x)); g.lineTo(x1, y(x1)); g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = c; g.stroke(); g.restore(); };

  // ---- 1: the blue slope that turns steep
  const pct1 = t => mix(18, 34, span(t, 3.15, 3.85));
  const run1 = t => 300 * t + 210 * Math.max(0, t - 3.4) ** 1.35;
  const line1 = t => x => 1290 + (x - 470) * pct1(t) / 100;
  // ---- 2: three slopes, three colours
  const THREE = [[760, 15, 'sky'], [1000, 32, 'green'], [1240, 52, 'plum']];
  const line2 = k => x => THREE[k][0] + x * THREE[k][1] / 100;
  const three = o => THREE.map((_, k) => band(x => mix(line2(k)(x) - 7, TOP + 440 * k, o), x => mix(line2(k)(x) + 7, TOP + 440 * (k + 1) + 1, o), 0, mix(520, W, o))).join('');
  // ---- 3: a day leaves a line, many days leave a map
  const y3 = t => mix(1180, 830, span(t, 21.2, 22.3)), line3 = t => x => y3(t) + (x - 540) * 0.2;
  const LANES = 16, lane = (i, t) => x => line3(t)(x) + 34 + i * 62 + (9 + 6 * rnd(i)) * Math.sin(x / (70 + 50 * rnd(i + 40)) + 6 * rnd(i + 7));
  const laneAt = i => 21.55 + i * 0.12, LANE = 0.95;
  const head = (i, t) => mix(-120, W + 160, clamp((t - laneAt(i)) / LANE));
  const x3 = t => t < 21.3 ? mix(-170, 560, out((t - 19.35) / 1.95)) : 560 + 700 * ((t - 21.3) / 1.0) ** 1.6;

  const draw = () => {
    const t = told(film.t);
    back.clearRect(0, 0, W, H); front.clearRect(0, 0, W, H);

    // 1
    const o1 = span(t, 5.85, 6.95);
    if (t < 6.95) {
      const y = line1(t), run = run1(t), a = 1 - clamp(o1 * 3), col = colour(pct1(t));
      for (let i = 0; i < 8; i++) { const x = ((i * 260 + 90 * rnd(i) - run * 0.45) % 2080 + 2080) % 2080 - 200; fir(back, x, y(x) - 6, 150 + 90 * rnd(i + 3), a * 0.8); }
      snow(back, H, y, 0, run, a);
      const px = 800 - run; // the marker of the piste goes by
      if (px > -80 && t < 5) { back.fillStyle = C.ink; back.fillRect(px - 6, y(px) - 250, 12, 250); back.beginPath(); back.arc(px, y(px) - 262, 62, 0, 7); back.fillStyle = C.blue; back.fill(); back.fillStyle = '#fff'; back.font = '760 74px Film'; back.textAlign = 'center'; back.fillText('1', px - 2, y(px) - 236); }
      stroke(front, y, -10, W + 10, col, 18, 1 - clamp(o1 * 5));
      const p = span(t, 3.3, 3.75), go = Math.max(0, t - 5.5), x = 400 - 40 * p + 60 * go + 1500 * go ** 2.4, ang = Math.atan(pct1(t) / 100);
      if (p > 0) for (let i = 0; i < 26; i++) { // snow thrown up by the edges
        const life = (t * 1.9 + rnd(i)) % 1, dx = x - 60 - 210 * life * (0.4 + rnd(i + 9)), dy = -120 * life * (0.3 + rnd(i + 20)) + 150 * life * life;
        front.globalAlpha = p * (1 - life) * (1 - clamp(go * 2)); front.fillStyle = '#a9c0e2'; front.beginPath(); front.arc(dx, y(dx) - 14 + dy, 5 + 9 * rnd(i + 2) * (1 - life), 0, 7); front.fill();
      }
      front.globalAlpha = 1;
      skier(front, x, y(x) - 9 + Math.sin(t * 9) * 2.2 * (1 - p), ang, { p, s: 1.75, sway: Math.sin(t * 3) + p * Math.sin(t * 11) * 0.3 });
      show('near', o1 > 0 ? band(x => y(x) - 9 - 900 * o1, x => y(x) + 9 + 1000 * o1) : '');
    }

    // 2: the app closes into three slopes, and opens again
    const c2 = 1 - span(t, 8.6, 9.5), o2 = span(t, 11.25, 12.1), open = Math.max(c2, o2);
    if (t >= 6.95 && t < 8.6) show('near', band(() => TOP, () => H));
    else if (t >= 8.6 && t < 9.5) show('near', three(c2));
    else if (t >= 9.5) show('near', '');
    if (t >= 8.6 && t < 12.1) THREE.forEach(([, pct, coat], k) => {
      const y = line2(k), a = 1 - clamp(open * 6), end = mix(520, W, open), far = 520;
      if (open < 0.4) snow(back, H, y, 0, (t - 9) * 160, a, 0, far, y(far) + 34);
      stroke(front, y, 0, end, colour(pct), 16, a);
      const s = t - 9.4 - k * 0.3375, p = [0, 0.35, 1][k];
      if (s > 0) { const x = mix(-150, 190, out(s / 0.8)) + 26 * s; skier(front, x, y(x) - 8, Math.atan(pct / 100), { p, s: 1.02, coat, sway: Math.sin(t * 4 + k), alpha: a }); }
    });
    // the dive, then the app closes into one slope
    const c3 = 1 - span(t, 18.6, 19.5);
    if (t >= 11.25 && t < 12.1) show('dive', three(o2));
    else if (t >= 12.1 && t < 18.6) show('dive', band(() => TOP, () => H));
    else if (t >= 18.6 && t < 19.5) show('dive', band(x => line3(t)(x) - 6 - 900 * c3, x => line3(t)(x) + 6 + 1000 * c3));
    else show('dive', '');

    // 3
    const o3 = span(t, 24.25, 25.25), sweep = clamp((t - 27.2) / 1.4);
    if (t >= 18.6 && t < 25.3) {
      const y = line3(t), a = (1 - clamp(c3 * 4)) * (1 - clamp(o3 * 4));
      snow(back, H, y, 0, (t - 19) * 40, a);
      stroke(back, y, -10, W + 10, C.edge, 8, a);
      const x = x3(t);
      if (t >= 19.35) stroke(front, z => y(z) + 5 * Math.sin(z / 60), -10, Math.min(W + 10, x - 30), C.blue, 16, a);
      if (t >= 19.35 && x < W + 250) {
        skier(front, x, y(x) - 8, Math.atan(0.2), { s: 1.75, phone: true, sway: Math.sin(t * 3) });
        const q = span(t, 20.15, 20.5) * (1 - span(t, 21.25, 21.5));
        if (q > 0) { const tx = x - 36, ty = y(x) - 230; front.globalAlpha = q; front.strokeStyle = C.ink; front.lineWidth = 5; front.beginPath(); front.moveTo(tx, ty); front.lineTo(tx - 90 * q, ty - 205 * q); front.stroke(); front.fillStyle = C.ink; front.font = '680 46px Film'; front.textAlign = 'center'; front.fillText('telefon a zsebben', tx - 105, ty - 228); front.globalAlpha = 1; }
      }
      for (let i = 0; i < LANES; i++) {
        if (t < laneAt(i)) continue;
        const e = head(i, t), yl = lane(i, t), red = 180 + 700 * rnd(i + 60), len = i % 3 ? 90 + 150 * rnd(i + 80) : 0;
        stroke(front, yl, -10, Math.min(W + 10, e), rnd(i + 90) > 0.5 ? C.blue : '#4d92ee', 11, a);
        if (len && e > red) stroke(front, yl, red, Math.min(e, red + len), i % 5 === 1 ? C.black : C.red, 11, a);
        if (i % 3 === 0 && e < W + 150) skier(front, e, yl(clamp(e, 0, W)) + (e - clamp(e, 0, W)) * 0.2 - 5, Math.atan(0.2), { s: 0.72, coat: ['rose', 'sky', 'green', 'plum', 'sun', 'rose'][i / 3], sway: Math.sin(t * 5 + i) });
      }
    }
    if (t >= 24.25 && t < 25.25) show('area', Array.from({ length: LANES }, (_, i) => band(x => mix(lane(i, t)(x) - 5.5, TOP + i * 82.5, o3), x => mix(lane(i, t)(x) + 5.5, TOP + (i + 1) * 82.5 + 1, o3))).join(''));
    else if (t < 27.2 || t >= 28.6) show('area', t >= 25.25 && t < 27.2 ? band(() => TOP, () => H) : '');
    // 4: a slope sweeps over the map, a grown-up and a child on it; below it is the next place
    const edge = x => mix(2280, 330, sweep) + (x - 540) * 0.25;
    if (t >= 27.2 && t < 28.6) {
      show('area', band(() => TOP, edge)); show('route', band(edge, () => H));
      front.save(); front.beginPath(); front.rect(0, TOP, W, H); front.clip(); stroke(front, edge, -10, W + 10, C.blue, 18); front.restore();
      [[0, 1.6, 'sun'], [-265, 0.95, 'rose']].forEach(([dx, s, coat]) => { const x = mix(-60, 1500, sweep) + dx; skier(front, x, edge(x) - 9, Math.atan(0.25), { s, coat, sway: Math.sin(t * 5 + dx) }); });
    } else show('route', t >= 28.6 ? band(() => TOP, () => H) : '');
    window.FILM?.later?.(film.t);
    el('area').firstElementChild.style.transform = cam(190, 1 + 0.05 * span(t, 24.3, 28.6, k => clamp(k)));
  };
  /** The app's row `top` at the top of the window, at this size, from the app's column `left` on. */
  const cam = (top, s) => `translate(${-(s - 1) * 540}px, ${TOP - top * s}px) scale(${s})`;
  const at = (top, s, left) => ({ scale: s, x: -left * s, y: -top * s });

  const tl = gsap.timeline({ paused: true });
  const END = +el('root').dataset.duration;
  tl.to(film, { t: END, duration: END, ease: 'none', onUpdate: draw }, 0);
  const words = (id, a, b) => sayAt(id, onBar(a), b && onBar(b));
  const sayAt = (id, from, to) => {
    const r = `#${id} .row > span, #${id} .num, #${id} .label`;
    tl.set(`#${id}`, { visibility: 'visible' }, from);
    if (from > 0) tl.fromTo(r.replace(`#${id} .label`, `#${id} .label:not(#t11b)`), { yPercent: 112, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.55, ease: 'expo.out', stagger: 0.07 }, from);
    if (to) tl.to(r, { yPercent: -60, opacity: 0, duration: 0.26, ease: 'power2.in', stagger: 0.03 }, to - 0.32);
  };
  gsap.set('.say, .key', { visibility: 'hidden' }); gsap.set('#t1', { visibility: 'visible' });
  [['t1', 0, 3.4], ['t2', 3.45, 6.1], ['t3', 6.4, 8.75], ['t4', 9.05, 11.4], ['t5', 11.75, 13.75], ['t6', 13.8, 16.45], ['t7', 16.5, 18.8], ['t8', 19.2, 21.45], ['t9', 21.5, 24.45], ['t10', 24.75, 27.55], ['t11', 27.95, 30.6], ['t12', 30.65, 32.45], ['t13', 32.5, 37.5]].forEach(w => words(...w));
  tl.fromTo('#t11b', { opacity: 0 }, { opacity: 1, duration: 0.3 }, onBar(29.0)); gsap.set('#t11b', { opacity: 0 });
  ['k1', 'k2', 'k3'].forEach((k, i) => tl.set('#' + k, { visibility: 'visible' }, 9.5625 + i * 0.3375).fromTo('#' + k, { x: -40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.45, ease: 'power3.out' }, 9.5625 + i * 0.3375).to('#' + k, { opacity: 0, duration: 0.22 }, 11.1));
  // cameras: the near map drifts; the dive ends on the card; the route pulls back to the buttons
  tl.fromTo('#near .cam', { x: 0, y: TOP - 190, scale: 1 }, { x: -32, y: TOP - 228, scale: 1.06, duration: 3.6, ease: 'none' }, 5.9)
    .fromTo('#dive .cam', { x: 0, y: TOP - 190, scale: 1 }, { x: 0, y: TOP - 190, scale: 1, duration: 0.1 }, 11.2)
    .to('#dive .cam', { x: -30, y: TOP - 300, scale: 1.056, duration: 1.0, ease: 'power2.inOut' }, onBar(16.3))
    .fromTo('#route-cam', at(500, 1.7, 215), { ...at(500, 1.7, 215), duration: 0.1 }, 27.4)
    .to('#light', { opacity: 1, duration: 0.35, ease: 'none' }, onBar(29.0)).to('#light', { opacity: 0, duration: 0.3, ease: 'none' }, onBar(30.2))
    .to('#route-cam', { ...at(323.5, 1.6, 180), duration: 0.95, ease: 'power2.inOut' }, onBar(30.35))
    .to('#route-cam', { ...at(325.5, 1.57, 187), duration: 0.09, ease: 'power2.in' }, onBar(31.7) - 0.09)
    .to('#route-cam', { ...at(323.5, 1.28, 118), duration: 1.0, ease: 'power2.inOut' }, onBar(31.7) + 0.1);
  gsap.set('#facts-cam', at(1678, 1.25, 26));
  tl.fromTo('#facts', { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, onBar(28.95));
  window.FILM = { tl, el, back, front, band, show, stroke, sayAt, at, W, H, TOP };
  window.redraw = draw;
  draw();
  document.fonts.load('760 74px Film').then(() => window.redraw());
  window.__timelines = window.__timelines || {}; window.__timelines['main'] = tl;
})();
