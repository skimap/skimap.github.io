// The short film on everything else: one ski day, 43 bars, 1 min 56 s. Its times are its own; `parts` says which bars come from the long film (cut.js).
(() => {
  const { C, clamp, mix, io, out, span, fir, snow, rnd } = window.WORLD, W = 1080, H = 1920;
  const line = (y, s) => x => y + (x - 540) * s, B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat;
  window.CUT = {
    length: 43, end: 156.6, bars: true, arrive: true, windows: ['huts'], from: { town: 'dive', friends: 'huts' },
    until: { t7: B(8), u18: B(18), v3: B(22, 0.4), u5: B(41), w3: B(41), u14: B(46), w4: B(46), u29: B(54, -0.4) },
    // how much of the day has gone by, for its line at the top, and how much of that line can be seen
    day: () => [clamp((window.CUT.now - B(8, 2)) / (B(39) - B(8, 2))), 1 - span(window.CUT.now, B(39, 3), B(40, 0.6))],
    parts: [{ at: 0, long: 0 }, { at: 8, long: 18 }, { at: 12, scene: 'link', rest: 22 }, { at: 14, long: 24 }, { at: 31, scene: 'hut', rest: 41 }, { at: 35, long: 41 }, { at: 40, long: 54 }, { at: 41.5, long: 56.5 }],
    tune: { link: [54, 55], hut: [27, 28, 53, 20] }, taps: [[33, 1], [33, 3.2]], // bars of the tune (score.py), and touches
    clips: { huts: [B(32) - 0.05, 9.5] }, longer: { dive: 9.6 }, text: { home: 'Keresd meg a síterepedet!' }, touches: [['huts', B(33, 1), 0], ['huts', B(33, 3.2), 1]],
    scenes({ tl, back, front, show, slit, shrink, ridges, rider, stroke, sayAt, cam, at, touch, ALL }) {
      // ---- 1: the ski area's page as a link: the picture of the map closes into the card, and each friend gets one
      const CARD = [90, 650, 900, 472], y1 = t => line(1650 + 900 * (1 - span(t, B(12, 0.6), B(12, 2.2), out)) + 900 * span(t, B(13, 2.8), B(14), k => clamp(k) ** 2), 0.2), WHO = [[250, 'rose'], [555, 'green'], [860, 'plum']];
      const link = t => {
        const k = 1 - span(t, B(12), B(12) + 0.85), y = y1(t), run = 160 * (t - B(12));
        if (k > 0 || t < B(12) + 1.1) { const [x, yy, w, h, r] = [CARD[0], CARD[1], CARD[2], CARD[3], 44].map((v, i) => mix(v, [0, 530, W, H - 530, 60][i], k)); show('town', `M${x + r},${yy}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${2 * r - w}a${r},${r} 0 0 1 ${-r},${-r}v${2 * r - h}a${r},${r} 0 0 1 ${r},${-r}Z`); }
        ridges(y, run, 1); snow(back, H, y, 0, run, 1); for (const [x, h] of [[70, 190], [1010, 220]]) fir(back, x, y(x) - 4, h, 1);
        stroke(front, y, -10, W + 10, C.blue, 18);
        WHO.forEach(([x, coat], i) => rider(front, x + 6 * Math.sin(t * 1.3 + i), y, 9, Math.atan(0.2), { s: 1.15, coat, sway: Math.sin(t * 3 + i) }, false));
      };
      tl.fromTo('#town .fit', { y: 0 }, { y: -215, duration: 0.85, ease: 'power3.inOut' }, B(12)); // the slopes stay in the picture
      tl.set('#card', { rotation: 0, scale: 1 }, 0).fromTo('#card', { opacity: 0 }, { opacity: 1, duration: 0.25, ease: 'none' }, B(12) + 0.8).to('#card', { rotation: -3, duration: 0.6, ease: 'power2.inOut' }, B(12) + 1.05).to('#card', { opacity: 0, duration: 0.01 }, B(13, 1) + 0.02);
      WHO.forEach(([x], i) => tl.fromTo(`#c${i}`, { opacity: 0, x: 0, y: 0, scale: 1, rotation: -3 }, { opacity: 1, duration: 0.01 }, B(13, 1))
        .to(`#c${i}`, { x: x + 20 - 540, y: 1650 + (x - 540) * 0.2 - 345 - 995, scale: 0.27, rotation: [-6, 3, -2][i], duration: 0.8, ease: 'power2.inOut' }, B(13, 1) + 0.09 * i)
        .to(`#c${i}`, { y: '+=900', duration: 1.2 * 0.675, ease: 'power2.in' }, B(13, 2.8)).to(`#c${i}`, { opacity: 0, duration: 0.02 }, B(14)));

      // ---- 2: noon. A hut beside the slope, and the skier brakes
      const yh = line(1290, 0.2), HUT = 610;
      const cabin = (x, a) => {
        const g = back, b = yh(x + 290), rr = (px, py, w, h, r, c) => { g.beginPath(); g.roundRect(px, py, w, h, r); g.fillStyle = c; g.fill(); }; g.save(); g.globalAlpha = a;
        rr(x + 210, b - 420, 40, 120, 4, '#6d5a4d'); rr(x, b - 250, 290, 330, 6, '#a8764a'); for (let i = 1; i < 8; i++) { g.fillStyle = 'rgba(70,40,20,0.22)'; g.fillRect(x, b - 250 + i * 42, 290, 5); }
        rr(x + 40, b - 190, 86, 78, 6, '#ffe2a0'); g.fillStyle = '#5e3f28'; g.fillRect(x + 80, b - 190, 6, 78); rr(x + 176, b - 180, 78, 240, 6, '#5e3f28');
        g.beginPath(); g.moveTo(x - 46, b - 236); g.lineTo(x + 145, b - 400); g.lineTo(x + 336, b - 236); g.closePath(); g.fillStyle = '#5e3f28'; g.fill();
        g.beginPath(); g.moveTo(x - 58, b - 240); g.lineTo(x + 145, b - 416); g.lineTo(x + 348, b - 240); g.lineWidth = 34; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 3; g.strokeStyle = 'rgba(120,145,185,0.35)'; g.beginPath(); g.moveTo(x - 58, b - 222); g.lineTo(x + 145, b - 398); g.lineTo(x + 348, b - 222); g.stroke();
        g.restore(); return [x + 232, b - 440];
      };
      const hut = t => {
        if (t >= B(32) + 0.9) return show('huts', ALL);
        const s = t - B(31), c = 1 - span(s, 0, 0.85), o = span(t, B(32), B(32) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4)), left = 760 * (1 - clamp(s / 2.1)) ** 2, far = 760 - left; // it slows down, and stands
        ridges(yh, far, a); for (const [x, h] of [[-330, 210], [-130, 240], [350, 180], [990, 200]]) fir(back, x + left * 0.9 + (x < 0 ? 260 : 0), yh(x + left * 0.9 + (x < 0 ? 260 : 0)) - 4, h, a);
        const [sx, sy] = cabin(HUT + left, a);
        for (let i = 0; i < 5; i++) { const q = (s * 0.42 + i / 5) % 1; back.globalAlpha = a * 0.5 * (1 - q) * Math.min(1, q * 6); back.beginPath(); back.arc(sx + 60 * q + 12 * Math.sin(q * 7 + i), sy - 230 * q, 16 + 34 * q, 0, 7); back.fillStyle = '#a9b8d2'; back.fill(); } back.globalAlpha = 1;
        back.save(); back.globalAlpha = a; back.fillStyle = '#eef3fb'; back.beginPath(); back.moveTo(-10, yh(-10)); back.lineTo(W + 10, yh(W + 10)); back.lineTo(W + 10, H); back.lineTo(-10, H); back.fill(); back.restore(); // the hut stands in the snow
        snow(back, H, yh, 0, far, a); stroke(front, yh, -10, W + 10, C.blue, 18, a);
        const x = mix(-170, 330, out((s - 0.25) / 1.7)), brake = span(s, 1.15, 1.6) * (1 - span(s, 2.0, 2.4));
        if (brake > 0) for (let i = 0; i < 22; i++) { const life = (t * 2.1 + rnd(i)) % 1; front.globalAlpha = a * brake * (1 - life); front.fillStyle = '#a9c0e2'; front.beginPath(); front.arc(x + 90 + 190 * life * (0.4 + rnd(i + 9)), yh(x + 90) - 12 - 120 * life * (0.3 + rnd(i + 20)) + 130 * life * life, 4 + 8 * rnd(i + 2) * (1 - life), 0, 7); front.fill(); } front.globalAlpha = 1;
        rider(front, x, yh, 9, Math.atan(0.2), { s: 1.75, coat: 'sky', p: 0.5 * brake, sway: Math.sin(t * 3) * (1 - span(s, 1.2, 2)), alpha: a });
        show('sunny', c > 0 ? slit(yh, c) : ''); show('huts', o > 0 ? slit(yh, o) : '');
      };
      cam('huts', [B(32) - 0.05, 0, at(430, 1, 0)], [B(33, 1.35), 0.6, at(746, 1, 0)], [B(33, 3.5), 0.9, at(478, 1, 0)]);
      window.CUT_TOUCHES?.forEach(touch);

      sayAt('b1', B(12, 0.6), B(14, 0.1)); sayAt('b2', B(31, 0.5), B(32, 0.2)); sayAt('b3', B(32, 0.3), B(33, 0.2)); sayAt('b4', B(33, 0.2), B(35, 0.4));
      tl.fromTo('#w5', { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'none' }, B(31, 0.5)).to('#w5', { opacity: 0, duration: 0.2, ease: 'none' }, B(35, 0.3) - 0.2);
      return { link, hut };
    },
  };
})();
