// What film.js and film2.js share: windows into the app, the slope they begin and end on, words, cameras, touches.
// KIT(timeline) needs the canvases #back and #front; world.js comes first.
window.KIT = tl => {
  const { C, clamp, mix, fir, skier, snow, rnd } = window.WORLD;
  const W = 1080, H = 1920, TOP = 600;
  const el = id => document.getElementById(id), back = el('back').getContext('2d'), front = el('front').getContext('2d');

  // ---- windows into the app: bands between two edges, each edge a function of x
  // The picture stands on a rounded card; LIP is the room its shadow needs above TOP.
  const STEP = 30, LIP = 70, lid = v => Math.min(H, v <= TOP ? TOP - LIP : v).toFixed(1);
  const band = (top, bot, x0 = 0, x1 = W) => {
    const up = [], down = [];
    for (let x = x0; x < x1 + STEP; x += STEP) { const q = Math.min(x, x1); up.push(`${q.toFixed(1)},${lid(top(q))}`); down.push(`${q.toFixed(1)},${lid(bot(q))}`); }
    return `M${up.join('L')}L${down.reverse().join('L')}Z`;
  };
  const ALL = band(() => TOP, () => H);
  const show = (id, path) => { el(id).style.clipPath = path ? `path("${path}")` : 'inset(100% 0 0 0)'; };
  const stroke = (g, y, x0, x1, c, w, a = 1) => { if (a <= 0 || x1 <= x0) return; g.save(); g.globalAlpha *= a; g.beginPath(); g.moveTo(x0, y(x0)); for (let x = x0 + 12; x < x1; x += 12) g.lineTo(x, y(x)); g.lineTo(x1, y(x1)); g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = c; g.stroke(); g.restore(); };
  /** The window as a line that is k open: 0 is the slope, 1 the whole picture. */
  const slit = (y, k) => band(x => y(x) - 7 - 1000 * k, x => y(x) + 7 + 1100 * k);
  /** The window on its way between the whole picture (k = 1) and the icon on the drawn phone (k = 0). */
  const ICON = [541, 1061, 150, 36], shrink = k => {
    const [x, y, w, h, r] = [[ICON[0], 0], [ICON[1], TOP - LIP], [ICON[2], W], [ICON[2], H - TOP + LIP], [ICON[3], 60]].map(([a, b]) => mix(a, b, k)), c = `a${r},${r} 0 0 1 `;
    return `M${x + r},${y}h${w - 2 * r}${c}${r},${r}v${h - 2 * r}${c}${-r},${r}h${2 * r - w}${c}${-r},${-r}v${2 * r - h}${c}${r},${-r}Z`;
  };
  /** A slope that sweeps over the picture and leaves the next place behind it. `up`: from below, else from above. */
  const sweep = (t, from, was, is, who, c, up = true) => {
    const k = clamp((t - from) / 1.25), y = x => (up ? mix(2290, 330, k) : mix(330, 2290, k)) + (x - 540) * 0.25;
    if (was) show(was, up ? band(() => TOP, y) : band(y, () => H)); show(is, up ? band(y, () => H) : band(() => TOP, y));
    if (!was) for (const g of [back, front]) { g.save(); g.beginPath(); g.moveTo(-10, y(-10)); g.lineTo(W + 10, y(W + 10)); g.lineTo(W + 10, up ? H : 0); g.lineTo(-10, up ? H : 0); g.clip(); g.clearRect(0, 0, W, H); g.restore(); } // a drawn place goes with the slope, beside the card too
    front.save(); front.beginPath(); front.rect(0, TOP, W, H); front.clip(); stroke(front, y, -10, W + 10, c, 18); front.restore();
    who.forEach(([dx, s, coat]) => { const x = mix(-60, 1560, k) + dx; skier(front, x, y(x) - 9, Math.atan(0.25), { s, coat, sway: Math.sin(t * 5 + dx) }); });
  };
  /** Firs and snow of a slope; `run` is how far it has gone by. */
  const firs = (y, run, a) => { for (let i = 0; i < 8; i++) { const x = ((i * 260 + 90 * rnd(i) - run * 0.45) % 2080 + 2080) % 2080 - 200; fir(back, x, y(x) - 6, 150 + 90 * rnd(i + 3), a * 0.8); } snow(back, H, y, 0, run, a); };
  /** Two rows of far mountains behind the slope y; they go by much slower than it does. */
  const ridges = (y, run, a) => [[-170, 300, 3, '#e9f0f9', 0.05], [-40, 270, 21, '#dce7f5', 0.11]].forEach(([low, high, seed, c, pace]) => {
    const WIDE = 290, shift = run * pace, first = Math.floor(shift / WIDE), base = y(540) + low;
    back.save(); back.globalAlpha *= a; back.beginPath(); back.moveTo(-WIDE, H);
    for (let i = -1; i < 6; i++) { const x = i * WIDE - (shift - first * WIDE), k = seed + 2 * (i + first); back.lineTo(x, base - high * (0.35 + 0.65 * rnd(k))); back.lineTo(x + 130, base - high * 0.5 * rnd(k + 1)); }
    back.lineTo(W + WIDE, H); back.closePath(); back.fillStyle = c; back.fill(); back.restore();
  });
  /** A skier on the slope y, with a shadow on the snow and, if wanted, the two tracks of the skis. */
  const rider = (g, x, y, lift, ang, o, tracks = true) => {
    const s = o.s ?? 1, a = o.alpha ?? 1;
    if (tracks) for (const d of [15, 23]) stroke(back, z => y(z) + d * s, -10, Math.min(W + 10, x - 50 * s), '#a9c0e2', 5, 0.8 * a);
    back.save(); back.globalAlpha *= 0.9 * a; back.translate(x - 12 * s, y(x - 12 * s) + 26 * s); back.rotate(ang); back.scale(s, 0.16 * s);
    const g0 = back.createRadialGradient(0, 0, 6, 0, 0, 130); g0.addColorStop(0, 'rgba(70,100,150,0.55)'); g0.addColorStop(1, 'rgba(70,100,150,0)');
    back.fillStyle = g0; back.beginPath(); back.arc(0, 0, 130, 0, 7); back.fill(); back.restore();
    skier(g, x, y(x) - lift, ang, o);
  };
  /** The slope of the long film's first picture, with its marker. The last scene ends on it. */
  const hill = (y, run, a, sign) => {
    ridges(y, run, a); firs(y, run, a);
    const px = 800 - run; // the marker of the piste goes by
    if (px > -80 && sign) { back.fillStyle = C.ink; back.fillRect(px - 6, y(px) - 250, 12, 250); back.beginPath(); back.arc(px, y(px) - 262, 62, 0, 7); back.fillStyle = C.blue; back.fill(); back.fillStyle = '#fff'; back.font = '760 74px Film'; back.textAlign = 'center'; back.fillText('1', px - 2, y(px) - 236); }
  };

  // ---- words. `still`: words that stand in the first picture and come again at the end of a loop
  const sayAt = (id, from, to, still) => {
    const r = `#${id} .row > span, #${id} .num, #${id} .label`;
    tl.set(`#${id}`, { visibility: 'visible' }, from);
    if (from > 0) tl.fromTo(r.replace(`#${id} .label`, `#${id} .label:not(#t11b)`), { yPercent: 112, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.55, ease: 'expo.out', stagger: 0.07, immediateRender: !still }, from);
    if (to) tl.to(r, { yPercent: -60, opacity: 0, duration: 0.26, ease: 'power2.in', stagger: 0.03 }, to - 0.32);
  };

  // ---- cameras: `at(row, size, left)`, rows and columns of the app's picture, 1080 wide
  const at = (top, s, left) => ({ scale: s, x: -left * s, y: -top * s });
  const cam = (id, ...steps) => steps.forEach(([when, sec, to], i) => (i ? tl.to(`#${id} .cam`, { ...to, duration: sec, ease: 'power2.inOut' }, when) : tl.fromTo(`#${id} .cam`, to, { ...to, duration: 0.05 }, when)));

  // ---- a light on the lines of the app that the words speak of: the rest fades. In the app's own pixels.
  const light = (id, from, to, [x, y, w, h], round = 34) => {
    const d = document.createElement('div'); d.className = 'light'; Object.assign(d.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${round}px` });
    el(id).querySelector('.cam').append(d);
    tl.fromTo(d, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, from); if (to) tl.to(d, { opacity: 0, duration: 0.25, ease: 'none' }, to - 0.25);
  };

  // ---- where the screen is touched: a small, soft dot, and one faint ring. No finger, no hand; quiet, on the owner's wish.
  // The places and the moments are the takes' own (prepare.mjs writes them): [window, second, x, y (, x and y at the end, seconds of a drag)]
  const touch = ([id, when, x, y, x1, y1, sec]) => {
    const dot = document.createElement('div'); dot.className = 'touch'; dot.innerHTML = '<i></i><b></b>'; dot.style.left = `${x}px`; dot.style.top = `${y}px`;
    el(id).querySelector('.cam').append(dot);
    const [ring, knob] = dot.children, off = when + (sec || 0);
    tl.fromTo(knob, { opacity: 0, scale: 1.3 }, { opacity: 1, scale: 1, duration: 0.42, ease: 'power2.out' }, when - 0.5).to(knob, { scale: 0.82, duration: 0.09, ease: 'power2.in' }, when - 0.08);
    if (sec) tl.to(dot, { x: x1 - x, y: y1 - y, duration: sec, ease: u => u * u * (3 - 2 * u) }, when); // as `drag` in ../shots.mjs moves the finger
    tl.to(knob, { scale: 1.05, opacity: 0, duration: 0.3, ease: 'power1.out' }, off + 0.12).fromTo(ring, { opacity: 0, scale: 0.7 }, { opacity: 0, scale: 0.7, duration: 0.01 }, 0)
      .to(ring, { opacity: 0.6, duration: 0.03 }, when).to(ring, { scale: 1.75, duration: 0.5, ease: 'power2.out' }, when).to(ring, { opacity: 0, duration: 0.38, ease: 'power1.in' }, when + 0.12);
  };
  return { tl, W, H, TOP, ALL, el, back, front, band, show, stroke, slit, shrink, ICON, sweep, firs, hill, ridges, rider, light, sayAt, at, cam, touch };
};
