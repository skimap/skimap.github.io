// The timeline: what the slopes do, what the app's picture does, what the words do. film.t is the film's own second.
(() => {
  const { C, clamp, mix, io, out, span, colour, skier, snow, rnd } = window.WORLD;
  const CUT = window.CUT ?? {}; // what one of the shorter films does otherwise (cut.js)
  const tl = gsap.timeline({ paused: true }), kit = window.KIT(tl), { W, H, TOP, el, back, front, band, show, stroke, hill, ridges, rider, light, sayAt, at } = kit, film = { t: 0 };
  // The scenes are written in the storyboard's seconds; BARS sets their changes on the bars of the music (score.py).
  const BARS = [[0, 0], [3.15, 3.15], [5.85, 5.85], [8.6, 8.55], [10.3, 10.25], [11.25, 13.95], [12.1, 14.8], [16.1, 16.65], [17, 17.6], [18.6, 22.05], [19.5, 22.89], [21.5, 27.45], [24.25, 32.85],
    [27.2, 35.55], [27.21, 86.85], // between these two: what is missing, and the evening before (film2.js)
    [28.7, 88.35], [30.35, 92.25], [31.7, 94.27], [32.5, 94.95], [37.5, 100.35]];
  const warp = (from, to) => v => { const i = Math.min(BARS.length - 2, Math.max(0, BARS.findIndex(b => b[from] > v) - 1 + (v >= BARS[BARS.length - 1][from] ? BARS.length : 0))), a = BARS[i], b = BARS[i + 1]; return a[to] + (v - a[from]) * (b[to] - a[to]) / (b[from] - a[from]); };
  const onBar = warp(0, 1), told = warp(1, 0);

  // ---- 1: the blue slope that turns steep
  const pct1 = t => mix(18, 35, span(t, 3.15, 3.85));
  const run1 = t => 300 * t + 210 * Math.max(0, t - 3.4) ** 1.35;
  const line1 = t => x => 1290 + (x - 470) * pct1(t) / 100;
  // ---- 2: three slopes, three colours
  const THREE = [[760, 15, 'sky'], [1000, 32, 'green'], [1240, 52, 'plum']];
  const line2 = k => x => THREE[k][0] + x * THREE[k][1] / 100;
  const three = o => THREE.map((_, k) => band(x => mix(line2(k)(x) - 7, TOP + 440 * k, o), x => mix(line2(k)(x) + 7, TOP + 440 * (k + 1) + 1, o), 0, mix(520, W, o))).join('');
  // ---- 3: a day leaves a line, many days leave a map
  const line3 = x => 1180 + (x - 540) * 0.2;
  const own3 = () => 18.6 + (film.t - 22.05) * 1.074; // this scene is a bar longer than in the storyboard, and has its own even clock
  const LEAVE = 24.2, x3 = t => mix(-170, 560, out((t - 19.35) / 1.95)) + 12 * Math.max(0, t - 21.3) + 700 * Math.max(0, t - LEAVE) ** 1.6;
  // The real recorded runs of this ski area (runs.mjs), in the pixels of the picture that follows: the map opens exactly over them.
  // COUNT is the number of all recorded runs of the map (../FACTS.md), rounded down: it changes every night, and "4 900+" stays true.
  const COUNT = 4900, AREA = 190, onCard = (x, y) => [36 + 0.93333 * x, TOP + 0.93333 * (y - AREA)];
  const RUNS = window.RUNS.map(run => run.map(flat => Array.from({ length: flat.length / 2 }, (_, i) => onCard(flat[2 * i], flat[2 * i + 1]))))
    .map((run, i) => [rnd(i + 200), run]).sort((a, b) => a[0] - b[0]).map(r => r[1]);
  const FROM = 27.85, ALL_IN = 31.9, GROW = 0.55; // the film's own seconds
  const share = t => clamp((t - FROM) / (ALL_IN - FROM)) ** 2; // slowly at first, then more and more
  const FULL = RUNS.flat().filter(l => l.every(([x, y]) => x > 60 && x < 1020 && y > 660)).sort((a, b) => b.length - a.length);
  const LEFT = CUT.left ?? [[x => line3(x) + 5 * Math.sin(x / 60), W + 10]]; // the lines the skiers left, and how far: each becomes one of the longest runs
  const recorded = t => {
    back.save(); back.beginPath(); back.rect(36, TOP, 1008, H - TOP); back.clip(); back.strokeStyle = C.blue; back.lineWidth = 4; back.lineCap = back.lineJoin = 'round'; back.globalAlpha = 0.8;
    RUNS.forEach((run, i) => {
      const k = clamp((t - FROM - (ALL_IN - FROM - GROW) * Math.sqrt(i / RUNS.length)) / GROW); if (k <= 0) return;
      for (const l of run) { const n = Math.max(2, Math.ceil(l.length * k)); back.beginPath(); for (let j = 0; j < Math.min(n, l.length); j++) back.lineTo(l[j][0], l[j][1]); back.stroke(); }
    });
    const g = back.createLinearGradient(0, TOP, 0, TOP + 90); g.addColorStop(0, '#f6f8fb'); g.addColorStop(1, 'rgba(246,248,251,0)'); back.globalAlpha = 1; back.fillStyle = g; back.fillRect(36, TOP, 1008, 90); back.restore();
  };

  const draw = () => {
    const t = told(film.t);
    el('count').textContent = Math.max(1, Math.round(COUNT * share(film.t))).toLocaleString('hu-HU').replace(/\s/g, '').replace(/(\d)(\d{3})$/, '$1\u00a0$2') + (share(film.t) === 1 ? '+' : '');
    back.clearRect(0, 0, W, H); front.clearRect(0, 0, W, H);

    // 1
    const o1 = span(t, 5.85, 6.95);
    if (t < 6.95) {
      const y = line1(t), run = run1(t), a = 1 - clamp(o1 * 3), col = colour(pct1(t));
      hill(y, run, a, t < 5);
      stroke(front, y, -10, W + 10, col, 18, 1 - clamp(o1 * 5));
      const p = span(t, 3.3, 3.75), go = Math.max(0, t - 5.5), x = 400 - 40 * p + 60 * go + 1500 * go ** 2.4, ang = Math.atan(pct1(t) / 100);
      if (p > 0) for (let i = 0; i < 26; i++) { // snow thrown up by the edges
        const life = (t * 1.9 + rnd(i)) % 1, dx = x - 60 - 210 * life * (0.4 + rnd(i + 9)), dy = -120 * life * (0.3 + rnd(i + 20)) + 150 * life * life;
        front.globalAlpha = p * (1 - life) * (1 - clamp(go * 2)); front.fillStyle = '#a9c0e2'; front.beginPath(); front.arc(dx, y(dx) - 14 + dy, 5 + 9 * rnd(i + 2) * (1 - life), 0, 7); front.fill();
      }
      front.globalAlpha = 1;
      rider(front, x, y, 9 - Math.sin(t * 9) * 2.2 * (1 - p), ang, { p, s: 1.75, sway: Math.sin(t * 3) + p * Math.sin(t * 11) * 0.3, alpha: 1 });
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
      if (s > 0) { const x = mix(-150, 190, out(s / 0.8)) + 26 * s; rider(front, x, y, 8, Math.atan(pct / 100), { p, s: 1.02, coat, sway: Math.sin(t * 4 + k), alpha: a }, false); }
    });
    // the dive, then the app closes into one slope
    const c3 = 1 - span(t, 18.6, 19.5);
    if (t >= 11.25 && t < 12.1) show('dive', three(o2));
    else if (t >= 12.1 && t < 18.6) show('dive', band(() => TOP, () => H));
    else if (t >= 18.6 && t < 19.5) show('dive', band(x => line3(x) - 6 - 900 * c3, x => line3(x) + 6 + 1000 * c3));
    else show('dive', '');

    // 3
    const o3 = span(film.t, 32.85, 33.85), over = 1 - span(film.t, 27.45, 28.05);
    if (t >= 18.6 && film.t < 28.05 && !CUT.left) {
      const y = line3, a = (1 - clamp(c3 * 4)) * over, s = own3(), x = x3(s);
      ridges(y, (s - 19) * 40, a);
      snow(back, H, y, 0, (s - 19) * 40, a);
      stroke(back, y, -10, W + 10, C.edge, 8, a);
      if (s >= 19.35 && over === 1) stroke(front, z => y(z) + 5 * Math.sin(z / 60), -10, Math.min(W + 10, x - 30), C.blue, 16, 1);
      if (s >= 19.35 && x < W + 250) {
        rider(front, x, y, 8, Math.atan(0.2), { s: 1.75, phone: true, sway: Math.sin(s * 3), alpha: over }, false);
        const q = span(s, 20.15, 20.5) * (1 - span(s, 23.9, 24.1));
        if (q > 0) { const tx = x - 36, ty = y(x) - 230; front.globalAlpha = q; front.strokeStyle = C.ink; front.lineWidth = 5; front.beginPath(); front.moveTo(tx, ty); front.lineTo(tx - 90 * q, ty - 205 * q); front.stroke(); front.fillStyle = C.ink; front.font = '680 50px Film'; front.textAlign = 'center'; front.fillText('telefon a zsebben', tx - 105, ty - 228); front.globalAlpha = 1; }
      }
    }
    if (film.t >= 27.45 && film.t < 33.9) {
      const k = span(film.t, 27.45, 28.3); // the line this skier left is one of them
      front.save(); front.globalAlpha = 1 - span(film.t, 28.6, 29.1); front.strokeStyle = C.blue; front.lineWidth = mix(16, 5, k); front.lineCap = front.lineJoin = 'round'; 
      LEFT.forEach(([y, end], n) => { const run = FULL[n]; front.beginPath(); run.forEach(([lx, ly], i) => { const z = -10 + (end + 10) * i / (run.length - 1); front.lineTo(mix(z, lx, k), mix(y(z), ly, k)); }); front.stroke(); }); front.restore();
      recorded(film.t);
    }
    show('area', t >= 24.25 && t < 27.2 ? (o3 < 1 ? kit.slit(line3, o3) : band(() => TOP, () => H)) : '');
    show('town', '');
    // 4: it opens from the icon (film2.js)
    show('route', t >= 27.21 ? band(() => TOP, () => H) : '');
    window.FILM?.later?.(film.t);
    el('area').querySelector('.cam').style.transform = cam(AREA, 1 + 0.05 * span(film.t, 33.85, 36.9, k => clamp(k)));
  };
  /** The app's row `top` at the top of the window, at this size, from the app's column `left` on. */
  const cam = (top, s) => `translate(${-(s - 1) * 540}px, ${-top * s}px) scale(${s})`;

  const END = CUT.end ?? +el('root').dataset.duration;
  tl.to(film, { t: END, duration: END, ease: 'none', onUpdate: draw }, 0);
  const words = (id, a, b) => sayAt(id, onBar(a), CUT.until?.[id] ?? (b && onBar(b))); // `until`: gone earlier, for another scene follows
  gsap.set('.say, .key', { visibility: 'hidden' }); gsap.set('#t1', { visibility: 'visible' });
  [['t1', 0, 3.4], ['t2', 3.45, 6.1], ['t3', 6.2, 8.75], ['t4', 9.05, 11.4], ['t6', 11.55, 16.1], ['t7', 16.5, 18.8], ['t8', 19.2, 21.45], ['t9', 21.45, 24.35], ['t10', 24.45, 27.2], ['t11', 27.75, 30.6], ['t12', 30.65, 32.45], ['t13', 32.5, 37.5]].forEach(w => words(...w));
  tl.fromTo('#t11b', { opacity: 0 }, { opacity: 1, duration: 0.3 }, onBar(29.0)); gsap.set('#t11b', { opacity: 0 });
  ['k1', 'k2', 'k3'].forEach((k, i) => tl.set('#' + k, { visibility: 'visible' }, 9.5625 + i * 0.3375).fromTo('#' + k, { x: -40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.45, ease: 'power3.out' }, 9.5625 + i * 0.3375).to('#' + k, { opacity: 0, duration: 0.22 }, 13.8));
  // cameras: the near map drifts; the dive ends on the card; the route pulls back to the buttons
  tl.fromTo('#near .cam', { x: 0, y: -190, scale: 1 }, { x: -32, y: -228, scale: 1.06, duration: 3.6, ease: 'none' }, 5.9)
    .fromTo('#dive .cam', { x: 0, y: -190, scale: 1 }, { x: 0, y: -190, scale: 1, duration: 0.1 }, 13.9)
    .to('#dive .cam', { x: -30, y: -300, scale: 1.056, duration: 1.0, ease: 'power2.inOut' }, onBar(16.3))
    .to('#dive .cam', { ...at(905, 1.6, 10), duration: 0.8, ease: 'power2.inOut' }, 18.0).to('#dive .cam', { ...at(560, 1.04, 20), duration: 0.8, ease: 'power2.inOut' }, 19.65)
    .fromTo('#route-cam', at(745, 1.55, 300), { ...at(745, 1.55, 300), duration: 0.1 }, 86.8)
    .to('#light', { opacity: 1, duration: 0.35, ease: 'none' }, onBar(29.0)).to('#light', { opacity: 0, duration: 0.3, ease: 'none' }, onBar(30.2))
    .to('#route-cam', { ...at(440, 1.5, 230), duration: 0.95, ease: 'power2.inOut' }, onBar(30.35))
    .to('#route-cam', { ...at(442, 1.47, 237), duration: 0.09, ease: 'power2.in' }, onBar(31.7) - 0.09)
    .to('#route-cam', { ...at(645, 1.06, 30), duration: 1.0, ease: 'power2.inOut' }, onBar(31.7) + 0.1);
  light('dive', 18.4, 19.75, [48, 1000, 472, 292]); light('dive', 20.3, 0, [24, 1312, 1032, 352]); // the average, then marked blue and red on average
  tl.fromTo('#facts-cam', at(1702, 0.87, 0), { ...at(1862, 0.87, 0), duration: 0.01, immediateRender: true }, onBar(31.7) + 0.02); // the ways to choose from, then the one on blue
  tl.fromTo('#facts', { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, onBar(28.95));
  window.FILM = { ...kit, line1, END, film };
  window.redraw = draw;
  draw();
  document.fonts.load('760 74px Film').then(() => window.redraw());
  window.__timelines = window.__timelines || {}; window.__timelines['main'] = tl;
})();
