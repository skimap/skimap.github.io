// What the long film and the four clips share: windows into the app, the slope they begin and end on, words, cameras, touches.
// KIT(timeline) needs the canvases #back and #front; world.js comes first.
window.KIT = tl => {
  const { C, clamp, mix, fir, skier, snow, rnd } = window.WORLD;
  const W = 1080, H = 1920, TOP = 600;
  const el = id => document.getElementById(id), back = el('back').getContext('2d'), front = el('front').getContext('2d');

  // ---- windows into the app: bands between two edges, each edge a function of x
  const STEP = 30;
  const band = (top, bot, x0 = 0, x1 = W) => {
    const up = [], down = [];
    for (let x = x0; x < x1 + STEP; x += STEP) { const q = Math.min(x, x1); up.push(`${q.toFixed(1)},${Math.min(H, Math.max(TOP, top(q))).toFixed(1)}`); down.push(`${q.toFixed(1)},${Math.min(H, Math.max(TOP, bot(q))).toFixed(1)}`); }
    return `M${up.join('L')}L${down.reverse().join('L')}Z`;
  };
  const ALL = band(() => TOP, () => H);
  const show = (id, path) => { el(id).style.clipPath = path ? `path("${path}")` : 'inset(100% 0 0 0)'; };
  const stroke = (g, y, x0, x1, c, w, a = 1) => { if (a <= 0 || x1 <= x0) return; g.save(); g.globalAlpha *= a; g.beginPath(); g.moveTo(x0, y(x0)); for (let x = x0 + 12; x < x1; x += 12) g.lineTo(x, y(x)); g.lineTo(x1, y(x1)); g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = c; g.stroke(); g.restore(); };
  /** The window as a line that is k open: 0 is the slope, 1 the whole picture. */
  const slit = (y, k) => band(x => y(x) - 7 - 1000 * k, x => y(x) + 7 + 1100 * k);
  /** A slope that sweeps over the picture and leaves the next place behind it. `up`: from below, else from above. */
  const sweep = (t, from, was, is, who, c, up = true) => {
    const k = clamp((t - from) / 1.25), y = x => (up ? mix(2290, 330, k) : mix(330, 2290, k)) + (x - 540) * 0.25;
    if (was) show(was, up ? band(() => TOP, y) : band(y, () => H)); show(is, up ? band(y, () => H) : band(() => TOP, y));
    front.save(); front.beginPath(); front.rect(0, TOP, W, H); front.clip(); stroke(front, y, -10, W + 10, c, 18); front.restore();
    who.forEach(([dx, s, coat]) => { const x = mix(-60, 1560, k) + dx; skier(front, x, y(x) - 9, Math.atan(0.25), { s, coat, sway: Math.sin(t * 5 + dx) }); });
  };
  /** Firs and snow of a slope; `run` is how far it has gone by. */
  const firs = (y, run, a) => { for (let i = 0; i < 8; i++) { const x = ((i * 260 + 90 * rnd(i) - run * 0.45) % 2080 + 2080) % 2080 - 200; fir(back, x, y(x) - 6, 150 + 90 * rnd(i + 3), a * 0.8); } snow(back, H, y, 0, run, a); };
  /** The slope of the long film's first picture, with its marker. The last scene ends on it. */
  const hill = (y, run, a, sign) => {
    firs(y, run, a);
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

  // ---- where the screen is touched: a small, soft dot, and one faint ring. No finger, no hand; quiet, on the owner's wish.
  // The places and the moments are the takes' own (prepare.mjs writes them): [window, second, x, y (, x and y at the end, seconds of a drag)]
  const touch = ([id, when, x, y, x1, y1, sec]) => {
    const dot = document.createElement('div'); dot.className = 'touch'; dot.innerHTML = '<i></i><b></b>'; dot.style.left = `${x}px`; dot.style.top = `${y}px`;
    el(id).querySelector('.cam').append(dot);
    const [ring, knob] = dot.children, off = when + (sec || 0);
    tl.fromTo(knob, { opacity: 0, scale: 1.3 }, { opacity: 1, scale: 1, duration: 0.42, ease: 'power2.out' }, when - 0.5).to(knob, { scale: 0.82, duration: 0.09, ease: 'power2.in' }, when - 0.08);
    if (sec) tl.to(dot, { x: x1 - x, y: y1 - y, duration: sec, ease: 'power1.out' }, when);
    tl.to(knob, { scale: 1.05, opacity: 0, duration: 0.3, ease: 'power1.out' }, off + 0.12).fromTo(ring, { opacity: 0, scale: 0.7 }, { opacity: 0, scale: 0.7, duration: 0.01 }, 0)
      .to(ring, { opacity: 0.6, duration: 0.03 }, when).to(ring, { scale: 1.75, duration: 0.5, ease: 'power2.out' }, when).to(ring, { opacity: 0, duration: 0.38, ease: 'power1.in' }, when + 0.12);
  };
  return { tl, W, H, TOP, ALL, el, back, front, band, show, stroke, slit, sweep, firs, hill, sayAt, at, cam, touch };
};
