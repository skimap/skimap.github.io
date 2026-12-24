// One short clip: window.CLIP (build.mjs writes it) says what comes when; each clip has a drawing of its own to begin and end on.
(() => {
  const { C, clamp, mix, span, skier, snow } = window.WORLD, { L, CLOSE, name, colour, windows, words, touches } = window.CLIP;
  const tl = gsap.timeline({ paused: true });
  const { W, H, el, back, front, show, stroke, slit, sweep, firs, sayAt, at, cam, touch, ALL } = window.KIT(tl);
  const y = x => 1240 + (x - 540) * 0.18, tilt = Math.atan(0.18), OPEN = windows[0].from;
  const who = (x, s, coat, t, more) => skier(front, x, y(x) - 9, tilt, { s, coat, sway: Math.sin(t * 4 + x), ...more });

  // `u` is the time from the loop's joint: below 0 at the end of the clip, above at its beginning. Both sides meet at 0.
  const SCENES = {
    sun: (u, a) => { // the sun comes up behind the slope, and its light runs down the line
      const lit = u < 0 ? 1 - span(u, -1.6, -0.1) : span(u, 0.5, 2.1), cx = 800, cy = y(cx) + 170 - 400 * lit;
      back.save(); back.globalAlpha = a; const g = back.createRadialGradient(cx, cy, 80, cx, cy, 330); g.addColorStop(0, 'rgba(242,169,59,0.34)'); g.addColorStop(1, 'rgba(242,169,59,0)');
      back.fillStyle = g; back.beginPath(); back.arc(cx, cy, 330, 0, 7); back.fill(); back.fillStyle = '#f2a93b'; back.beginPath(); back.arc(cx, cy, 96, 0, 7); back.fill();
      back.globalAlpha = 1; back.fillStyle = '#f6f8fb'; back.beginPath(); back.moveTo(0, y(0)); back.lineTo(W, y(W)); back.lineTo(W, H); back.lineTo(0, H); back.fill(); back.restore();
      firs(y, 90 * u, a);
      stroke(front, y, -10, W + 10, '#4c78b8', 18, a); if (lit > 0) stroke(front, y, -10, mix(-10, W + 10, lit), '#f2a93b', 18, a);
      who(330, 1.6, 'plum', u, { alpha: a });
    },
    friends: (u, a) => { // far from each other; at the end they have met, and part again
      const met = u < 0 ? 1 - span(u, -1.7, 0) : 0;
      firs(y, 150 * u, a); stroke(front, y, -10, W + 10, C.blue, 18, a);
      [[110, 330, 'plum'], [530, 540, 'sun'], [960, 750, 'green']].forEach(([x, near, coat]) => who(mix(x, near, met), 1.35, coat, u, { alpha: a }));
    },
    signal: (u, a) => { // four bars of signal go out one by one, and come back
      firs(y, 0, a);
      for (let i = 0; i < 4; i++) {
        const on = u < 0 ? span(u, -1.6 + 0.3 * i, -1.35 + 0.3 * i) : 1 - span(u, 0.6 + 0.35 * (3 - i), 0.85 + 0.35 * (3 - i)), x = 560 + i * 118, h = 110 + i * 85, low = y(x + 38) - 26;
        front.save(); front.globalAlpha = a; front.beginPath(); front.roundRect(x, low - h, 76, h, 18); front.fillStyle = '#dbe4f1'; front.fill(); front.globalAlpha = a * on; front.fillStyle = C.ink; front.fill(); front.restore();
      }
      stroke(front, y, -10, W + 10, C.blue, 18, a); who(290, 1.6, 'green', 0, { alpha: a });
    },
    day: (u, a) => { // solid where somebody has skied with a phone, dashed where nobody has
      const x = u < 0 ? mix(W + 20, 430, span(u, -1.6, 0)) : 430;
      firs(y, 260 * u, a);
      front.save(); front.setLineDash([46, 40]); front.lineDashOffset = 260 * u; front.lineCap = 'butt'; front.globalAlpha = a; front.beginPath(); front.moveTo(x, y(x)); front.lineTo(W + 80, y(W + 80)); front.lineWidth = 14; front.strokeStyle = '#8b94a5'; front.stroke(); front.restore();
      stroke(front, y, -10, x, C.blue, 18, a); who(430, 1.6, 'sun', u, { phone: true, alpha: a });
    },
  };

  const film = { t: 0 }, last = windows.length - 1;
  const draw = () => {
    const { t } = film; back.clearRect(0, 0, W, H); front.clearRect(0, 0, W, H); windows.forEach(w => show(w.id, ''));
    const k = t < CLOSE ? span(t, OPEN, OPEN + 0.9) : 1 - span(t, CLOSE, CLOSE + 0.9);
    if (k < 1) { SCENES[name](t < CLOSE ? t : t - L, 1 - clamp(k * 4)); if (k > 0) show(windows[t < CLOSE ? 0 : last].id, slit(y, k)); return; }
    const i = windows.findLastIndex(w => t >= w.from), w = windows[i];
    if (i > 0 && t < w.from + 1.25) sweep(t, w.from, windows[i - 1].id, w.id, w.who, colour); else show(w.id, ALL);
  };
  tl.to(film, { t: L, duration: L, ease: 'none', onUpdate: draw }, 0);
  gsap.set('.say', { visibility: 'hidden' }); gsap.set('#hook', { visibility: 'visible' });
  sayAt('hook', 0, OPEN + 0.35); words.forEach(([from, to], i) => sayAt(`w${i}`, from, to)); sayAt('end', CLOSE + 0.35, L - 0.95); sayAt('hook', L - 0.85, 0, true);
  tl.to('#site', { opacity: 0, duration: 0.25 }, CLOSE).to('#site', { opacity: 1, duration: 0.4 }, L - 0.7);
  windows.forEach(w => cam(w.id, ...w.cam.map(([when, sec, row]) => [when, sec, at(row, 1, 0)])));
  touches.forEach(touch);
  draw();
  document.fonts.load('760 74px Film').then(draw);
  window.__timelines = { main: tl };
})();
