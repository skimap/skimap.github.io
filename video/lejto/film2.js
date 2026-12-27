// Scenes 4 to 13, written in the film's own seconds: B(k) is the start of bar k of the music.
// film.js draws scenes 1 to 3 and the way with a child, and hands over what is needed here in window.FILM.
(() => {
  const { C, clamp, mix, io, out, span, skier, fir, snow, rnd } = window.WORLD;
  const { hill, ridges, rider, light, line1, END, film, tl, ALL, el, back, front, band, show, stroke, slit, shrink, ICON, sweep, sayAt, at, cam, touch, W, H, TOP } = window.FILM;
  const B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat;
  const SUN = '#f2a93b', SHADE = '#2f5fa8', MISS = '#8496b3'; // the app's own colours for sun and shade (legend.ts)
  const line = (y, s) => x => y + (x - 540) * s;
  const angle = Math.atan, CUT = window.CUT ?? {}, FROM = CUT.from ?? {}; // FROM: the window that stands there when a scene begins, where it is another one than in the long film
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
    if (t >= B(18) && FROM.town) return sweep(t, B(18), FROM.town, 'town', [[0, 1.5, 'sun']], C.blue, false);
    if (t < B(13) + 1.25) return sweep(t, B(13), FROM.resort ?? 'area', 'resort', [[0, 1.5, 'sky']], C.blue, false);
    if (t < B(15)) return show('resort', ALL);
    const c = 1 - span(t, B(15), B(15) + 0.85), big = span(t, B(17), B(17) + 0.8), q = cell(ONE), few = span(t, B(16), B(16) + 0.4);
    show('resort', cells(c));
    slopes(1 - clamp(c * 4), n => span(t, B(15) + 0.75 + n * 0.055, B(15) + 1.0 + n * 0.055), few, big);
    if (big > 0) { // the first of them is skied: from here on the film follows one day
      const go = t - B(17, 1), pace = 230 * go, x = mix(-270, 330, out(go / 1.5)) + 60 * Math.max(0, go);
      ridges(y4, pace, big); snow(back, H, y4, 0, pace, big);
      dash(z => mix(run(ONE)(z), y4(z), big), mix(q.sx, -10, big), mix(q.sx + LEN, W + 10, big), mix(12, 18, big), 1);
      if (go > 0) { stroke(front, y4, -10, x - 20, C.blue, 18, 1); rider(front, x, y4, 9, angle(0.2), { s: 1.75, phone: true, sway: Math.sin(t * 3) }, false); }
    } else dash(run(ONE), q.sx, q.sx + LEN, 12, (1 - clamp(c * 4)) * mix(0.4, 1, few));
    if (t >= B(18) && !CUT.steps) sweep(t, B(18), null, 'town', [], C.blue, false);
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
    if (t < B(22)) return show('town', ALL);
    const own = CUT.bars; // the bars of the signal grow out of the ground, where no phone stands before them
    const c = 1 - span(t, B(22), B(22) + 0.9), up = span(t, B(24), B(24) + 0.7), o = span(t, B(25), B(25) + 0.85);
    if (!own) phone(span(t, B(22) + 0.3, B(22) + 0.9) * (1 - clamp(up * 2)), up === 0);
    if (c > 0 && !own) show('town', shrink(c)); if (o > 0) show('offline', o < 1 ? poles(1 - o) : ALL);
    if (t >= B(24) && o < 1) for (let i = 0; i < 4; i++) {
      const grow = own ? span(t, B(24) + 0.09 * i, B(24) + 0.5 + 0.09 * i, out) : up, [x, y, w, h] = POLE(i).map((v, j) => mix(own ? [v, 1660, v, 1][j] : TILE(ROW * 4 + i)[j], v + [5, 5, -10, -10][j], grow)), off = span(t, B(24, 1.5 + (3 - i) * 0.5), B(24, 1.5 + (3 - i) * 0.5) + 0.18);
      front.save(); front.beginPath(); front.roundRect(x, y, w, h, own ? 0 : 28 * (1 - up));
      front.globalAlpha = 1 - off; front.fillStyle = '#e3e9f3'; if (!own) front.fill(); front.globalAlpha = (own ? 1 : up) * (1 - off); front.fillStyle = C.ink; front.fill();
      front.globalAlpha = off * (1 - clamp(o * 4)); front.setLineDash([22, 18]); front.lineWidth = 7; front.strokeStyle = MISS; front.stroke(); front.restore();
    }
  };

  // ---- 9: the sun comes over the slope
  const y5 = line(1110, 0.24);
  const nine = t => {
    const c = 1 - span(t, B(35), B(35) + 0.85), o = span(t, B(36), B(36) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4));
    if (t < B(36) + 0.9) {
      const up = span(t, B(35, 0.6), B(36), out), sx = 790, sy = y5(sx) + mix(190, -190, up);
      ridges(y5, (t - B(35)) * 60, a);
      back.save(); back.globalAlpha = a;
      for (const [r, k] of [[330, 0.12], [230, 0.2]]) { back.beginPath(); back.arc(sx, sy, r * mix(0.6, 1, up), 0, 7); back.fillStyle = SUN; back.globalAlpha = a * k; back.fill(); }
      back.globalAlpha = a; back.beginPath(); back.arc(sx, sy, 128, 0, 7); back.fillStyle = '#ffb938'; back.fill(); back.restore();
      for (const [x, h, i] of [[110, 210, 0], [250, 160, 1], [960, 190, 2]]) fir(back, x, y5(x) - 4, h, a);
      snow(back, H, y5, 0, (t - B(35)) * 60, a);
      const lit = mix(-40, 470, span(t, B(35, 1.6), B(36, 0.6)));
      if (lit > 0) { back.save(); back.globalAlpha = a; back.beginPath(); back.moveTo(0, y5(0)); back.lineTo(lit, y5(lit)); back.lineTo(lit - 80, y5(lit) + 330); back.lineTo(0, y5(0) + 330); back.closePath(); const g = back.createLinearGradient(0, y5(0), 0.23 * 300, y5(0) + 300); g.addColorStop(0, 'rgba(242,169,59,0.42)'); g.addColorStop(1, 'rgba(242,169,59,0)'); back.fillStyle = g; back.fill(); back.restore(); }
      stroke(front, y5, Math.max(-10, lit), W + 10, SHADE, 18, a); if (lit > 0) stroke(front, y5, -10, lit, SUN, 18, a);
      const x = mix(-150, 560, out((t - B(35, 0.8)) / 2.6)); if (t > B(35, 0.8)) rider(front, x, y5, 9, angle(0.24), { s: 1.6, coat: 'plum', sway: Math.sin(t * 3), alpha: 1 - clamp(o * 4) });
      show('ride', c > 0 ? slit(y5, c) : ''); show('sun', o > 0 ? slit(y5, o) : '');
    } else if (t < B(39)) show('sun', ALL);
    else if (t < B(39) + 1.25) sweep(t, B(39), 'sun', 'sunny', [[0, 1.5, 'plum']], SUN);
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
    const [part, seen] = CUT.day?.() ?? [clamp((t - B(18, 2)) / (B(46, 0.6) - B(18, 2))), 1], a = seen * span(t, B(18, 1.6), B(19)), lift = CUT.day ? 0 : span(t, B(46, 1.2), B(47, 2.4));
    if (a <= 0 || lift >= 1 || CUT.steps && lift <= 0) return;
    const from = CUT.steps ? TOPLINE.map((_, i) => [-10 + (W + 20) * i / 120, y7(-10 + (W + 20) * i / 120)]) : TOPLINE; // the shorter film has no line at the top: the line of the slope itself becomes the file
    const p = part * 120, n = Math.floor(p), mark = n < 120 ? [0, 1].map(k => mix(TOPLINE[n][k], TOPLINE[n + 1][k], p - n)) : TOPLINE[120];
    if (!CUT.steps) trace(front, TOPLINE, 7, '#b4c2da', a * (1 - clamp(lift * 4)));
    if (lift <= 0) trace(front, [...TOPLINE.slice(0, n + 1), mark], 9, C.blue, a);
    else trace(front, DAY.map(([u, v], i) => { const k = io(clamp(lift * 1.5 - 0.5 * (1 - i / 120))); return [mix(from[i][0], PAGE.x + u * PAGE.w, k) + 110 * Math.sin(Math.PI * k), mix(from[i][1], PAGE.y + v * PAGE.h, k)]; }), mix(9, 11, lift), C.blue, 1);
    if (lift < 0.2 && !CUT.steps) { front.save(); front.globalAlpha = a * (1 - clamp(lift * 6)); front.beginPath(); front.arc(...mark, 14, 0, 7); front.fillStyle = '#fff'; front.fill(); front.beginPath(); front.arc(...mark, 10, 0, 7); front.fillStyle = C.blue; front.fill(); front.restore(); }
  };
  const ten = t => {
    if (t < B(41) + 1.25) return sweep(t, B(41), FROM.friends ?? 'sunny', 'friends', [[0, 1.5, 'rose'], [-330, 1.5, 'green']], C.blue);
    if (t < B(45)) return show('friends', ALL);
    if (t < B(48) + 0.9) {
      const c = 1 - span(t, B(45), B(45) + 0.9), o = span(t, B(48), B(48) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4)), end = Math.max(0, Math.min(2, t - B(46)));
      const on = CUT.steps ? span(t, B(46), B(46, 2)) : 1, y = CUT.steps ? x => mix(y4(x), y7(x), on) : y7; // `steps`: straight on from the skier on the missing slope
      const far = CUT.steps ? 466 + 230 * (end - end * end / 4) + 152 * span(t, B(46), B(46, 2.4)) : 130 * (Math.min(t, B(46)) - B(45) + end - end * end / 4) + 260 * span(t, B(46), B(46, 2.4)); // the slope goes by, and stands still two seconds into the evening; it takes the skier along to the left
      ridges(y, far, a); snow(back, H, y, 0, far, a);
      for (let i = 0; i < 5 && !CUT.steps; i++) { const x = (((i * 290 - far * 0.46) % 1450) + 1450) % 1450 - 150; fir(back, x, y7(x) - 4, 150 + 80 * rnd(i), a * (1 - span(t, B(46), B(46, 1.5)))); }
      const x = CUT.steps ? mix(452, 300, span(t, B(46), B(46, 2.4))) : mix(300, 560, out((t - B(45)) / 2.7)) - 260 * span(t, B(46), B(46, 2.4));
      if (on < 1) dash(y, -10, W + 10, 18, 1 - on);
      stroke(front, y, -10, mix(x - 20, W + 10, on), C.blue, 18, a);
      rider(front, x, y, 9, angle(0.2), { s: 1.75, phone: t > B(45, 3) && !CUT.arrive, sway: Math.sin((CUT.steps ? t - B(46) + B(18) : t) * 3) * (1 - end / 2), alpha: span(t, B(45) + 0.45, B(45) + 0.8) * (1 - clamp(o * 4)) });
      mark(front, x + 14, y7(x) - 400, span(t, B(45) + 0.5, B(45) + 0.75) * (1 - span(t, B(45, 1.8), B(45, 2.2))));
      const p = span(t, B(46, 0.9), B(46, 1.9), out); if (p > 0) paper(PAGE.x, mix(PAGE.y + 90, PAGE.y, p), 1, p * a, t > B(47, 2.4));
      show('friends', c > 0 ? slit(y7, c) : ''); show('add', o > 0 ? slit(y7, o) : '');
    } else show('add', ALL);
    const go = span(t, B(48, 1), B(48, 3)), gone = 1 - span(t, B(48, 3), B(48, 3) + 0.2); // it lands on the button
    if (t >= B(48) && gone > 0) paper(mix(PAGE.x, 540 - PAGE.w * 0.12, go), mix(PAGE.y, 951 - PAGE.h * 0.12, go) - 60 * Math.sin(Math.PI * go), mix(1, 0.24, go), gone, 1);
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
    const c = 1 - span(t, B(52), B(52) + 0.85), big = span(t, B(54), B(54) + 0.8), q = cell(ONE), a = 1 - clamp(c * 4);
    if (CUT.arrive) return goOn(t, big);
    show('add', CUT.steps ? '' : cells(c));
    if (big < 1) {
      slopes(a, () => 1, 1, big);
      const go = clamp((t - B(52, 1.4)) / 1.7), end = q.sx + LEN * go, y = x => mix(run(ONE)(x), y10(x), big), wide = mix(20, 18, big), glow = span(t, B(52, 3.8), B(53, 0.6)) * (1 - big);
      if (go < 1) dash(run(ONE), q.sx, q.sx + LEN, 12, a);
      front.save(); front.shadowColor = `rgba(31,111,224,${0.6 * glow})`; front.shadowBlur = 44 * glow;
      if (go > 0) for (const [from, to, col] of PARTS) { const x0 = mix(q.sx + LEN * from, -10 + (W + 20) * from, big), x1 = mix(Math.min(end, q.sx + LEN * to), -10 + (W + 20) * to, big); if (x1 > x0) { stroke(front, y, x0, x1, col, wide); if (col === C.red) stroke(front, y, x0, x1, C.blue, wide, big); } }
      front.restore();
      if (go > 0 && go < 1) skier(front, end, run(ONE)(end) - 9, angle(0.12), { s: 0.62, phone: true, sway: Math.sin(t * 6), alpha: clamp(go * 8) * clamp((1 - go) * 8) });
    }
    if (big > 0) {
      const to = t - END, go = clamp(to + 2), far = to < -1 ? -450 + 150 * go * go : 300 * to; // two seconds before the end it sets off, and is at the speed and the place of the first picture
      const x = mix(-270, 400, out((t - B(54, 0.6)) / 2.4));
      hill(y10, far, big, !CUT.steps); if (big === 1) stroke(front, y10, -10, CUT.steps ? mix(W + 10, x - 20, span(t, END - 2.2, END - 1)) : W + 10, C.blue, 18); // the film on uploads begins on new snow
      rider(front, x, y10, 9 - Math.sin(to * 9) * 2.2 * go, angle(0.18), { s: 1.75, phone: !!CUT.steps, sway: Math.sin(to * SWAY) * mix(0.4, 1, go) });
    }
  };
  const SWAY = CUT.end ? 2 * Math.PI / 2.7 : 3; // the shorter films leave out a bar here
  /** The last slope, straight from the one with the closed app. */
  const goOn = (t, k) => {
    // the ground comes to rest in four seconds, and takes the skier along to their place in the first picture: it always moves faster than they do, so nobody goes back up
    const s = t - B(54), u = clamp(s / 3.9), glide = u * u * (3 - 2 * u), old = 351 + 130 * s, sway = clamp(s);
    const y = x => mix(y7(x), y10(x), k), to = t - END, go = clamp(to + 2), rest = 253 * (1 - u) ** 2 + 220 * (1 - glide), far = to < -1 ? -450 - rest + 150 * go * go : 300 * to;
    ridges(y, old, 1 - k); hill(y, far, k, true); snow(back, H, y, 0, old, 1 - k); // 351: how far that slope had gone by
    for (let i = 0; i < 5; i++) { const x = (((i * 290 - old * 0.46) % 1450) + 1450) % 1450 - 150; fir(back, x, y(x) - 4, 150 + 80 * rnd(i), 1 - k); }
    stroke(front, y, -10, W + 10, C.blue, 18);
    rider(front, mix(560, 400, glide), y, 9 - Math.sin(to * 9) * 2.2 * go, angle(mix(0.2, 0.18, k)), { s: 1.75, sway: mix(Math.sin((B(46) + s) * 3), Math.sin(to * SWAY) * mix(0.4, 1, go), sway) });
  };

  Object.assign(window.FILM, { DAY, trace, dayline, line, B });
  const IDS = ['resort', 'town', 'offline', 'ride', 'sun', 'sunny', 'friends', 'add'];
  window.FILM.later = t => {
    IDS.forEach(i => show(i, ''));
    if (t < B(13)) return;
    if (t < B(18) + 1.25) four(t); else if (t < B(28)) evening(t); else if (t < B(28) + 1.25) sweep(t, B(28), 'offline', 'route', [[0, 1.6, 'sun'], [-265, 0.95, 'rose']], C.blue); else if (t < B(33)) show('route', ALL);
    else if (t < B(35)) t < B(33) + 1.25 ? sweep(t, B(33), 'route', 'ride', [[0, 1.6, 'sun'], [-265, 0.95, 'rose']], C.blue) : show('ride', ALL);
    else if (t < B(41)) nine(t); else if (t < B(52)) ten(t); else last(t);
    if (t >= B(33) + 1.25) show('route', '');
    dayline(t);
  };

  // ---- words
  const lines = [['u15', B(13, 0.9), B(15, 0.3)], ['u16', B(15, 0.4), B(16)], ['u17', B(16), B(17)], ['u18', B(17, 0.3), B(18, 0.4)],
    ['v1', B(18, 0.9), B(19, 1)], ['v2', B(19, 1), B(21)], ['v3', B(21), B(22, 0.1)],
    ['u28', B(22, 0.4), B(24)], ['u8', B(24, 0.1), B(25, 0.2)], ['u9', B(25, 0.6), B(26, 3)], ['u10', B(26, 3), B(28)],
    ['u6', B(33, 0.6), B(34)], ['u7', B(34), B(35)],
    ['u1', B(35, 0.5), B(36)], ['n1', B(36, 0.8), B(39)], ['u2', B(36, 0.6), B(37, 2)], ['u3', B(37, 2), B(39)], ['u4', B(39, 0.6), B(40, 0.3)], ['u5', B(40, 0.3), B(41, 0.4)],
    ['n2', B(41, 1), B(44, 3.6)], ['u11', B(41, 0.8), B(42)], ['u12', B(42), B(43)], ['u13', B(43), B(44, 3.6)], ['u14', B(45), B(46, 0.3)],
    ['u19', B(46, 0.3), B(48)], ['u20', B(48, 0.3), B(50)], ['u21', B(50), B(52)], ['u29', B(52, 0.4), B(54, 0.2)], ['u27', B(54, 0.8), END - 1]];
  lines.forEach(([id, a, b]) => sayAt(id, a, CUT.until?.[id] ?? b));
  tl.fromTo('#home', { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, B(55)).to('#home', { opacity: 0, duration: 0.26, ease: 'power2.in' }, END - 1.32);
  tl.to('#brand', { opacity: 0, duration: 0.26, ease: 'power2.in' }, B(54)).to('#brand', { opacity: 1, duration: 0.4, ease: 'none' }, END - 0.85); // the last card says it large
  if (!CUT.steps) sayAt('t1', END - 0.85, 0, true); // the first words again, in their place when the film starts over
  // the time of the day, and its light
  [['#w1', B(18, 0.9), B(28, 0.2)], ['#w2', B(28, 0.6), B(35, 0.3)], ['#w3', B(35, 0.6), B(41, 0.3)], ['#w4', B(41, 0.8), B(46, 0.1)]].forEach(([w, a, b]) => tl.fromTo(w, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'none' }, a).to(w, { opacity: 0, duration: 0.2, ease: 'none' }, (CUT.until?.[w.slice(1)] ?? b) - 0.2));
  [['#dusk', B(18), B(28)], ['#dawn', B(28), B(35)], ['#noon', B(35), B(41)], ['#gold', B(41), B(46)], ['#sunset', B(46), B(52)], ['#next', B(52), B(54)]].forEach(([w, a, b]) => tl.fromTo(w, { opacity: 0 }, { opacity: 1, duration: 1.1, ease: 'none' }, a).to(w, { opacity: 0, duration: 1.1, ease: 'none' }, b));
  tl.fromTo('#icon', { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.8)' }, B(22) + 0.7).to('#icon', { opacity: 0, duration: 0.2, ease: 'none' }, B(24));

  // ---- cameras
  // The card shows 1414 rows of the app's picture, which has 1920: with size 1 a camera stops at row 506.
  cam('resort', [B(13) - 0.05, 0, at(620, 1, 0)], [B(13, 1.9), 3.2, at(640, 1.03, 16)]);
  cam('town', [B(18) - 0.05, 0, at(0, 1, 0)], [B(20, 1.4), 0.7, at(60, 1.24, 14)], [B(21) + 0.3, 1.6, at(352, 1, 0)]);
  cam('offline', [B(25) - 0.05, 0, at(506, 1, 0)], [B(26, 2.8), 0.7, at(175, 1.3, 0)], [B(27, 2), 1.2, at(200, 1, 0)]);
  cam('ride', [B(33) - 0.05, 0, at(506, 1, 0)]);
  cam('sun', [B(35), 0, at(650, 1, 0)]);
  cam('sunny', [B(39) - 0.05, 0, at(505, 1, 0)], [B(40) - 0.15, 0.8, at(570, 1, 0)]);
  cam('friends', [B(41) - 0.05, 0, at(190, 1, 0)], [B(42) + 0.95, 0.55, at(506, 1, 0)], [B(43) - 0.05, 0.8, at(225, 1, 0)], [B(44) - 0.1, 0.9, at(440, 1, 0)], [B(44, 1.3), 0.7, at(740, 1.24, 24)]);
  cam('add', [B(48) - 0.05, 0, at(0, 1, 0)], [B(50) - 0.02, 0.02, at(372, 1, 0)], [B(50, 3) + 0.25, 0.02, at(30, 1, 0)], [B(51, 0.8), 0.7, at(150, 1.03, 16)]);
  window.TOUCHES.forEach(touch);
  light('resort', B(13, 2.4), 0, [28, 1626, 1024, 84]);
  light('town', B(20, 1.7), B(21), [62, 232, 800, 184]);
  light('ride', B(34, 1.2), B(35), [20, 1380, 1040, 348], 60);
  light('sunny', B(40, 2), 0, [24, 1464, 1032, 146]);
  light('friends', B(41) + 1.3, B(42) + 0.15, [906, 311, 188, 188], 94); light('friends', B(44, 1.7), 0, [46, 1522, 800, 96]);
  light('add', B(51, 1.1), 0, [18, 246, 1044, 404]);
})();
