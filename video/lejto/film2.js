// Scenes 4 to 13, written in the film's own seconds: B(k) is the start of bar k of the music.
// film.js draws scenes 1 to 3 and the way with a child, and hands over what is needed here in window.FILM.
(() => {
  const { C, clamp, mix, io, out, span, skier, fir, snow, rnd } = window.WORLD;
  const { hill, ridges, rider, light, line1, END, tl, ALL, el, back, front, band, show, stroke, slit, shrink, ICON, sweep, sayAt, at, cam, touch, W, H, TOP } = window.FILM;
  const B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat;
  const SUN = '#f2a93b', SHADE = '#2f5fa8', MISS = '#8496b3'; // the app's own colours for sun and shade (legend.ts)
  const line = (y, s) => x => y + (x - 540) * s;
  const angle = Math.atan;
  const box = (x, y, w, h) => `M${x},${y}h${w}v${h}h${-w}Z`;
  const mark = (g, x, y, k) => { // "here I am": a dot with a ring that goes out
    if (k <= 0) return; g.save(); g.globalAlpha = k; g.beginPath(); g.arc(x, y, 34 + 10 * k, 0, 7); g.fillStyle = 'rgba(31,111,224,0.2)'; g.fill();
    g.beginPath(); g.arc(x, y, 21, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(x, y, 15, 0, 7); g.fillStyle = C.blue; g.fill(); g.restore();
  };


  // ---- 4: twenty-five slopes, eight of them without a recording
  const RUNS = 25, NONE = [3, 6, 8, 11, 14, 17, 20, 23], ONE = 11; // which of the strokes: free, only their number is told
  const cell = i => { const col = i % 2, row = i >> 1; return { x0: col * 540, x1: i === RUNS - 1 ? W : col * 540 + 540, top: TOP + row * 101.6, sx: 120 + col * 450, y: 660 + row * 94 }; };
  const run = i => x => cell(i).y + (x - cell(i).sx) * 0.12, LEN = 390;
  const y4 = line(1200, 0.2);
  const cells = c => c > 0 ? Array.from({ length: RUNS }, (_, i) => { const q = cell(i); return band(x => mix(run(i)(x) - 6, q.top, c), x => mix(run(i)(x) + 6, q.top + 102, c), mix(q.sx, q.x0, c), mix(q.sx + LEN, q.x1, c)); }).join('') : '';
  /** All of them; k(n) says how far the n-th recorded one is drawn, `few` how much the missing ones stand out, `gone` how far all but one are away. */
  const slopes = (a, k, few, gone) => {
    let n = 0;
    for (let i = 0; i < RUNS; i++) {
      const q = cell(i), b = a * (1 - clamp(gone * 3));
      if (NONE.includes(i)) { if (i !== ONE) dash(run(i), q.sx, q.sx + LEN, 12, b * mix(0.4, 1, few)); }
      else { stroke(front, run(i), q.sx, q.sx + LEN, '#c9d6ea', 12, b * mix(1, 0.7, few)); stroke(front, run(i), q.sx, q.sx + LEN * k(n++), C.blue, 12, b * mix(1, 0.13, few)); }
    }
  };
  const dash = (y, x0, x1, w, a) => { front.save(); front.setLineDash([w * 1.7, w * 1.9]); stroke(front, y, x0, x1, C.ink, w, a); front.restore(); };
  const four = t => {
    if (t < B(12) + 1.25) return sweep(t, B(12), 'area', 'resort', [[0, 1.5, 'sky']], C.blue, false);
    if (t < B(14)) return show('resort', ALL);
    const c = 1 - span(t, B(14), B(14) + 0.85), big = span(t, B(16), B(16) + 0.8), q = cell(ONE), few = span(t, B(15), B(15) + 0.4);
    show('resort', cells(c));
    slopes(1 - clamp(c * 4), n => span(t, B(14) + 0.75 + n * 0.055, B(14) + 1.0 + n * 0.055), few, big);
    if (big > 0) { // the first of them is skied: from here on the film follows one day
      const go = t - B(16, 1), pace = 230 * go, x = mix(-270, 330, out(go / 1.5)) + 60 * Math.max(0, go);
      ridges(y4, pace, big); snow(back, H, y4, 0, pace, big);
      dash(z => mix(run(ONE)(z), y4(z), big), mix(q.sx, -10, big), mix(q.sx + LEN, W + 10, big), mix(12, 18, big), 1);
      if (go > 0) { stroke(front, y4, -10, x - 20, C.blue, 18, 1); rider(front, x, y4, 9, angle(0.2), { s: 1.75, phone: true, sway: Math.sin(t * 3) }, false); }
    } else dash(run(ONE), q.sx, q.sx + LEN, 12, (1 - clamp(c * 4)) * mix(0.4, 1, few));
    if (t >= B(17)) sweep(t, B(17), null, 'town', [], C.blue, false);
  };

  // ---- 6, the evening before: the picture of the town closes into an icon on a phone. First the home screen, then the saved map:
  // on an iPhone the app on the home screen does not see what was saved in Safari
  const TILE = i => [253 + (i % 4) * 154, 890 + (i >> 2) * 190, 112, 112], ROW = 1; // the four tiles that become the bars of the signal; the icon stands on the third
  const phone = (a, row) => {
    if (a <= 0) return; const g = back; g.save(); g.globalAlpha = a; g.beginPath(); g.roundRect(190, 760, 700, 1300, 90); g.fillStyle = '#fff'; g.shadowColor = 'rgba(27,44,85,0.16)'; g.shadowBlur = 60; g.fill(); g.shadowColor = 'transparent'; g.lineWidth = 10; g.strokeStyle = '#c9d6ea'; g.stroke();
    g.beginPath(); g.roundRect(455, 792, 170, 36, 18); g.fillStyle = '#dfe6f1'; g.fill();
    for (let i = 0; i < 20; i++) if (i !== 6 && (row || i >> 2 !== ROW)) { g.beginPath(); g.roundRect(...TILE(i), 28); g.fillStyle = '#e3e9f3'; g.fill(); }
    g.fillStyle = C.ink; g.font = '620 34px Film'; g.textAlign = 'center'; g.fillText('siterkep', ICON[0] + 75, ICON[1] + 192); g.restore();
  };
  // ---- 7: the tiles grow into the bars of the signal, and they go out
  const POLE = i => [190 + i * 182, 1660 - (190 + i * 190), 128, 190 + i * 190];
  const poles = k => [0, 1, 2, 3].map(i => box(...[i * 270, TOP, 271, H - TOP].map((v, j) => mix(v, POLE(i)[j], k)))).join('');
  const evening = t => {
    if (t < B(21)) return show('town', ALL);
    const c = 1 - span(t, B(21), B(21) + 0.9), up = span(t, B(23), B(23) + 0.7), o = span(t, B(24), B(24) + 0.85);
    phone(span(t, B(21) + 0.3, B(21) + 0.9) * (1 - clamp(up * 2)), up === 0);
    if (c > 0) show('town', shrink(c)); if (o > 0) show('offline', o < 1 ? poles(1 - o) : ALL);
    if (t >= B(23) && o < 1) for (let i = 0; i < 4; i++) {
      const [x, y, w, h] = POLE(i).map((v, j) => mix(TILE(ROW * 4 + i)[j], v + [5, 5, -10, -10][j], up)), off = span(t, B(23, 1.5 + (3 - i) * 0.5), B(23, 1.5 + (3 - i) * 0.5) + 0.18);
      front.save(); front.beginPath(); front.roundRect(x, y, w, h, 28 * (1 - up));
      front.globalAlpha = 1 - off; front.fillStyle = '#e3e9f3'; front.fill(); front.globalAlpha = up * (1 - off); front.fillStyle = C.ink; front.fill();
      front.globalAlpha = off * (1 - clamp(o * 4)); front.setLineDash([22, 18]); front.lineWidth = 7; front.strokeStyle = MISS; front.stroke(); front.restore();
    }
  };

  // ---- 9: the sun comes over the slope
  const y5 = line(1110, 0.24);
  const nine = t => {
    const c = 1 - span(t, B(34), B(34) + 0.85), o = span(t, B(35), B(35) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4));
    if (t < B(35) + 0.9) {
      const up = span(t, B(34, 0.6), B(35), out), sx = 790, sy = y5(sx) + mix(190, -190, up);
      ridges(y5, (t - B(34)) * 60, a);
      back.save(); back.globalAlpha = a;
      for (const [r, k] of [[330, 0.12], [230, 0.2]]) { back.beginPath(); back.arc(sx, sy, r * mix(0.6, 1, up), 0, 7); back.fillStyle = SUN; back.globalAlpha = a * k; back.fill(); }
      back.globalAlpha = a; back.beginPath(); back.arc(sx, sy, 128, 0, 7); back.fillStyle = '#ffb938'; back.fill(); back.restore();
      for (const [x, h, i] of [[110, 210, 0], [250, 160, 1], [960, 190, 2]]) fir(back, x, y5(x) - 4, h, a);
      snow(back, H, y5, 0, (t - B(34)) * 60, a);
      const lit = mix(-40, 470, span(t, B(34, 1.6), B(35, 0.6)));
      if (lit > 0) { back.save(); back.globalAlpha = a; back.beginPath(); back.moveTo(0, y5(0)); back.lineTo(lit, y5(lit)); back.lineTo(lit - 80, y5(lit) + 330); back.lineTo(0, y5(0) + 330); back.closePath(); const g = back.createLinearGradient(0, y5(0), 0.23 * 300, y5(0) + 300); g.addColorStop(0, 'rgba(242,169,59,0.42)'); g.addColorStop(1, 'rgba(242,169,59,0)'); back.fillStyle = g; back.fill(); back.restore(); }
      stroke(front, y5, Math.max(-10, lit), W + 10, SHADE, 18, a); if (lit > 0) stroke(front, y5, -10, lit, SUN, 18, a);
      const x = mix(-150, 560, out((t - B(34, 0.8)) / 2.6)); if (t > B(34, 0.8)) rider(front, x, y5, 9, angle(0.24), { s: 1.6, coat: 'plum', sway: Math.sin(t * 3), alpha: 1 - clamp(o * 4) });
      show('ride', c > 0 ? slit(y5, c) : ''); show('sun', o > 0 ? slit(y5, o) : '');
    } else if (t < B(38)) show('sun', ALL);
    else if (t < B(38) + 1.25) sweep(t, B(38), 'sun', 'sunny', [[0, 1.5, 'plum']], SUN);
    else show('sunny', ALL);
  };

  // ---- 10 and 11: friends; the app closes, and the dot goes out. On the same slope the day ends: its line becomes a file, and the file goes into the app
  const y7 = line(1230, 0.2), PAGE = { x: 620, y: 760, w: 380, h: 500 };
  // a day's line: three times down in turns, and up again on a lift. DAY is how it lies on the sheet, TOPLINE how it runs over the headings
  const STEPS = Array.from({ length: 121 }, (_, i) => { const d = Math.min(2, Math.floor(i / 40.4)), k = (i - d * 40.4) / 40.4; return { d, k, i, down: Math.min(1, k / 0.68), up: k <= 0.68 || d === 2 ? 0 : (k - 0.68) / 0.32 }; });
  const DAY = STEPS.map(({ d, down, up }) => { const x0 = 0.2 + d * 0.21; return up ? [x0 + 0.17 + 0.04 * up, 0.66 - 0.45 * up] : [x0 + 0.17 * down + 0.045 * Math.sin(down * 15), 0.21 + 0.45 * down]; });
  const TOPLINE = STEPS.map(({ i, down, up }) => [500 + 440 * i / 120, 148 + 56 * (up ? 1 - up : down) + (up ? 0 : 4 * Math.sin(down * 22))]);
  const trace = (g, pts, w, c, a) => { if (a <= 0 || pts.length < 2) return; g.save(); g.globalAlpha = a; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = c; g.beginPath(); pts.forEach(p => g.lineTo(...p)); g.stroke(); g.restore(); };
  /** The line of the day over the headings: it grows from the first evening on, and leaves for the sheet in the last one. */
  const dayline = t => {
    const a = span(t, B(17, 1.6), B(18)), lift = span(t, B(45, 1.2), B(46, 2.4));
    if (a <= 0 || lift >= 1) return;
    const p = clamp((t - B(17, 2)) / (B(45, 0.6) - B(17, 2))) * 120, n = Math.floor(p), mark = n < 120 ? [0, 1].map(k => mix(TOPLINE[n][k], TOPLINE[n + 1][k], p - n)) : TOPLINE[120];
    trace(front, TOPLINE, 7, '#b4c2da', a * (1 - clamp(lift * 4)));
    if (lift <= 0) trace(front, [...TOPLINE.slice(0, n + 1), mark], 9, C.blue, a);
    else trace(front, DAY.map(([u, v], i) => { const k = io(clamp(lift * 1.5 - 0.5 * (1 - i / 120))); return [mix(TOPLINE[i][0], PAGE.x + u * PAGE.w, k) + 110 * Math.sin(Math.PI * k), mix(TOPLINE[i][1], PAGE.y + v * PAGE.h, k)]; }), mix(9, 11, lift), C.blue, 1);
    if (lift < 0.2) { front.save(); front.globalAlpha = a * (1 - clamp(lift * 6)); front.beginPath(); front.arc(...mark, 14, 0, 7); front.fillStyle = '#fff'; front.fill(); front.beginPath(); front.arc(...mark, 10, 0, 7); front.fillStyle = C.blue; front.fill(); front.restore(); }
  };
  const ten = t => {
    if (t < B(40) + 1.25) return sweep(t, B(40), 'sunny', 'friends', [[0, 1.5, 'rose'], [-330, 1.5, 'green']], C.blue);
    if (t < B(44)) return show('friends', ALL);
    if (t < B(47) + 0.9) {
      const c = 1 - span(t, B(44), B(44) + 0.9), o = span(t, B(47), B(47) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4)), end = Math.max(0, Math.min(2, t - B(45)));
      const far = 130 * (Math.min(t, B(45)) - B(44) + end - end * end / 4); // the slope goes by, and stands still two seconds into the evening
      ridges(y7, far, a); snow(back, H, y7, 0, far, a);
      for (let i = 0; i < 5; i++) { const x = (((i * 290 - far * 0.46) % 1450) + 1450) % 1450 - 150; fir(back, x, y7(x) - 4, 150 + 80 * rnd(i), a * (1 - span(t, B(45), B(45, 1.5)))); }
      stroke(front, y7, -10, W + 10, C.blue, 18, a);
      const x = mix(300, 560, out((t - B(44)) / 2.7)) - 260 * span(t, B(45), B(45, 2.4));
      rider(front, x, y7, 9, angle(0.2), { s: 1.75, phone: t > B(44, 3), sway: Math.sin(t * 3) * (1 - end / 2), alpha: span(t, B(44) + 0.45, B(44) + 0.8) * (1 - clamp(o * 4)) });
      mark(front, x + 14, y7(x) - 400, span(t, B(44) + 0.5, B(44) + 0.75) * (1 - span(t, B(44, 1.8), B(44, 2.2))));
      const p = span(t, B(45, 0.9), B(45, 1.9), out); if (p > 0) paper(PAGE.x, mix(PAGE.y + 90, PAGE.y, p), 1, p * a, t > B(46, 2.4));
      show('friends', c > 0 ? slit(y7, c) : ''); show('add', o > 0 ? slit(y7, o) : '');
    } else show('add', ALL);
    const go = span(t, B(47, 1), B(47, 3)), gone = 1 - span(t, B(47, 3), B(47, 3) + 0.2); // it lands on the button
    if (t >= B(47) && gone > 0) paper(mix(PAGE.x, 540 - PAGE.w * 0.12, go), mix(PAGE.y, 951 - PAGE.h * 0.12, go) - 60 * Math.sin(Math.PI * go), mix(1, 0.24, go), gone, 1);
  };
  function paper(x, y, s, a, track) {
    const g = front, { w, h } = PAGE, f = 86; g.save(); g.translate(x, y); g.scale(s, s); g.globalAlpha = a; g.shadowColor = 'rgba(27,44,85,0.22)'; g.shadowBlur = 50; g.shadowOffsetY = 14;
    g.beginPath(); g.moveTo(16, 0); g.lineTo(w - f, 0); g.lineTo(w, f); g.lineTo(w, h - 16); g.quadraticCurveTo(w, h, w - 16, h); g.lineTo(16, h); g.quadraticCurveTo(0, h, 0, h - 16); g.lineTo(0, 16); g.quadraticCurveTo(0, 0, 16, 0); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent';
    g.beginPath(); g.moveTo(w - f, 0); g.lineTo(w - f, f); g.lineTo(w, f); g.closePath(); g.fillStyle = '#d6e1f1'; g.fill();
    g.fillStyle = C.ink; g.font = '740 76px Film'; g.textAlign = 'left'; g.fillText('GPX', 40, h - 44);
    if (track) { g.beginPath(); DAY.forEach(([u, v], i) => (i ? g.lineTo(u * w, v * h) : g.moveTo(u * w, v * h))); g.lineWidth = 11; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C.blue; g.stroke(); }
    g.restore();
  }

  // ---- 12: the next day: the slopes again, and one of the missing ones gets its colours; 13: it is the first slope of the film, and the name stays
  const y10 = line1(0), PARTS = [[0, 0.46, C.blue], [0.46, 0.72, C.red], [0.72, 1, C.blue]]; // the colours are an example, like the slope
  const last = t => {
    const c = 1 - span(t, B(51), B(51) + 0.85), big = span(t, B(53), B(53) + 0.8), q = cell(ONE), a = 1 - clamp(c * 4);
    show('add', cells(c));
    if (big < 1) {
      slopes(a, () => 1, 1, big);
      const go = clamp((t - B(51, 1.4)) / 1.7), end = q.sx + LEN * go, y = x => mix(run(ONE)(x), y10(x), big), wide = mix(20, 18, big), glow = span(t, B(51, 3.8), B(52, 0.6)) * (1 - big);
      if (go < 1) dash(run(ONE), q.sx, q.sx + LEN, 12, a);
      front.save(); front.shadowColor = `rgba(31,111,224,${0.6 * glow})`; front.shadowBlur = 44 * glow;
      if (go > 0) for (const [from, to, col] of PARTS) { const x0 = mix(q.sx + LEN * from, -10 + (W + 20) * from, big), x1 = mix(Math.min(end, q.sx + LEN * to), -10 + (W + 20) * to, big); if (x1 > x0) { stroke(front, y, x0, x1, col, wide); if (col === C.red) stroke(front, y, x0, x1, C.blue, wide, big); } }
      front.restore();
      if (go > 0 && go < 1) skier(front, end, run(ONE)(end) - 9, angle(0.12), { s: 0.62, phone: true, sway: Math.sin(t * 6), alpha: clamp(go * 8) * clamp((1 - go) * 8) });
    }
    if (big > 0) {
      const to = t - END, go = clamp(to + 2), far = to < -1 ? -450 + 150 * go * go : 300 * to; // two seconds before the end it sets off, and is at the speed and the place of the first picture
      hill(y10, far, big, true); if (big === 1) stroke(front, y10, -10, W + 10, C.blue, 18);
      rider(front, mix(-270, 400, out((t - B(53, 0.6)) / 2.4)), y10, 9 - Math.sin(to * 9) * 2.2 * go, angle(0.18), { s: 1.75, sway: Math.sin(to * 3) * mix(0.4, 1, go) });
    }
  };

  const IDS = ['resort', 'town', 'offline', 'ride', 'sun', 'sunny', 'friends', 'add'];
  window.FILM.later = t => {
    IDS.forEach(i => show(i, ''));
    if (t < B(12)) return;
    if (t < B(17) + 1.25) four(t); else if (t < B(27)) evening(t); else if (t < B(27) + 1.25) sweep(t, B(27), 'offline', 'route', [[0, 1.6, 'sun'], [-265, 0.95, 'rose']], C.blue); else if (t < B(32)) show('route', ALL);
    else if (t < B(34)) t < B(32) + 1.25 ? sweep(t, B(32), 'route', 'ride', [[0, 1.6, 'sun'], [-265, 0.95, 'rose']], C.blue) : show('ride', ALL);
    else if (t < B(40)) nine(t); else if (t < B(51)) ten(t); else last(t);
    if (t >= B(32) + 1.25) show('route', '');
    dayline(t);
  };

  // ---- words
  const lines = [['u15', B(12, 0.9), B(14, 0.3)], ['u16', B(14, 0.4), B(15)], ['u17', B(15), B(16)], ['u18', B(16, 0.3), B(17, 0.4)],
    ['v1', B(17, 0.9), B(18, 1)], ['v2', B(18, 1), B(20)], ['v3', B(20), B(21, 0.1)],
    ['u28', B(21, 0.4), B(23)], ['u8', B(23, 0.1), B(24, 0.2)], ['u9', B(24, 0.6), B(25, 3)], ['u10', B(25, 3), B(27)],
    ['u6', B(32, 0.6), B(33)], ['u7', B(33), B(34)],
    ['u1', B(34, 0.5), B(35)], ['n1', B(35, 0.8), B(38)], ['u2', B(35, 0.6), B(36, 2)], ['u3', B(36, 2), B(38)], ['u4', B(38, 0.6), B(39, 0.3)], ['u5', B(39, 0.3), B(40, 0.4)],
    ['n2', B(40, 1), B(44)], ['u11', B(40, 0.8), B(41)], ['u12', B(41), B(42)], ['u13', B(42), B(44)], ['u14', B(44, 0.5), B(45, 0.3)],
    ['u19', B(45, 0.3), B(47)], ['u20', B(47, 0.3), B(49)], ['u21', B(49), B(51)], ['u29', B(51, 0.4), B(53, 0.2)], ['u27', B(53, 0.8), END - 1]];
  lines.forEach(w => sayAt(...w));
  tl.fromTo('#home', { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, B(54)).to('#home', { opacity: 0, duration: 0.26, ease: 'power2.in' }, END - 1.32);
  tl.to('#brand', { opacity: 0, duration: 0.26, ease: 'power2.in' }, B(53)).to('#brand', { opacity: 1, duration: 0.4, ease: 'none' }, END - 0.85); // the last card says it large
  sayAt('t1', END - 0.85, 0, true); // the first words again, in their place when the film starts over
  // the time of the day, and its light
  [['#w1', B(17, 0.9), B(27, 0.2)], ['#w2', B(27, 0.6), B(34, 0.3)], ['#w3', B(34, 0.6), B(40, 0.3)], ['#w4', B(40, 0.8), B(45, 0.1)]].forEach(([w, a, b]) => tl.fromTo(w, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'none' }, a).to(w, { opacity: 0, duration: 0.2, ease: 'none' }, b - 0.2));
  [['#dusk', B(17), B(27)], ['#dawn', B(27), B(34)], ['#noon', B(34), B(40)], ['#gold', B(40), B(45)], ['#sunset', B(45), B(51)], ['#next', B(51), B(53)]].forEach(([w, a, b]) => tl.fromTo(w, { opacity: 0 }, { opacity: 1, duration: 1.1, ease: 'none' }, a).to(w, { opacity: 0, duration: 1.1, ease: 'none' }, b));
  tl.fromTo('#icon', { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.8)' }, B(21) + 0.7).to('#icon', { opacity: 0, duration: 0.2, ease: 'none' }, B(23));

  // ---- cameras
  // The card shows 1414 rows of the app's picture, which has 1920: with size 1 a camera stops at row 506.
  cam('resort', [B(12) - 0.05, 0, at(620, 1, 0)], [B(12, 1.9), 3.2, at(640, 1.03, 16)]);
  cam('town', [B(17) - 0.05, 0, at(0, 1, 0)], [B(19, 1.4), 0.7, at(60, 1.24, 14)], [B(20) + 0.3, 1.6, at(330, 1, 0)]);
  cam('offline', [B(24) - 0.05, 0, at(506, 1, 0)], [B(25, 2.8), 0.7, at(175, 1.3, 0)], [B(26, 2), 1.2, at(200, 1, 0)]);
  cam('ride', [B(32) - 0.05, 0, at(506, 1, 0)]);
  cam('sun', [B(34), 0, at(650, 1, 0)]);
  cam('sunny', [B(38) - 0.05, 0, at(505, 1, 0)], [B(39) - 0.15, 0.8, at(570, 1, 0)]);
  cam('friends', [B(40) - 0.05, 0, at(190, 1, 0)], [B(41) + 0.95, 0.55, at(506, 1, 0)], [B(42) - 0.05, 0.8, at(225, 1, 0)], [B(43) - 0.1, 0.9, at(440, 1, 0)], [B(43, 1.3), 0.7, at(740, 1.24, 24)]);
  cam('add', [B(47) - 0.05, 0, at(0, 1, 0)], [B(49) - 0.02, 0.02, at(372, 1, 0)], [B(49, 3) + 0.25, 0.02, at(30, 1, 0)], [B(50, 0.8), 0.7, at(150, 1.03, 16)]);
  window.TOUCHES.forEach(touch);
  light('resort', B(12, 2.4), 0, [28, 1626, 1024, 84]);
  light('town', B(19, 1.7), B(20), [62, 232, 800, 184]);
  light('ride', B(33, 1.2), B(34), [20, 1380, 1040, 348], 60);
  light('sunny', B(39, 2), 0, [24, 1464, 1032, 146]);
  light('friends', B(40) + 1.3, B(41) + 0.15, [906, 311, 188, 188], 94); light('friends', B(43, 1.7), 0, [46, 1522, 800, 96]);
  light('add', B(50, 1.1), 0, [18, 246, 1044, 404]);
})();
