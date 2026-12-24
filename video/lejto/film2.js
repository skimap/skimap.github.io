// Scenes 5 to 10, written in the film's own seconds: B(k) is the start of bar k of the music.
// film.js draws scenes 1 to 4 and hands over what is needed here in window.FILM.
(() => {
  const { C, clamp, mix, io, out, span, skier, fir, snow, rnd } = window.WORLD;
  const { tl, el, back, front, band, show, stroke, sayAt, at, W, H, TOP } = window.FILM;
  const B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat;
  const SUN = '#f2a93b', SHADE = '#2f5fa8', MISS = '#8496b3'; // the app's own colours for sun and shade (legend.ts)
  const ALL = band(() => TOP, () => H), line = (y, s) => x => y + (x - 540) * s;
  const angle = Math.atan;
  /** The window as a line that is k open: 0 is the slope, 1 the whole picture. */
  const slit = (y, k) => band(x => y(x) - 7 - 1000 * k, x => y(x) + 7 + 1100 * k);
  /** A slope that sweeps over the picture and leaves the next place behind it. `up`: from below, else from above. */
  const sweep = (t, from, was, is, who, c, up = true) => {
    const k = clamp((t - from) / 1.25), y = x => (up ? mix(2290, 330, k) : mix(330, 2290, k)) + (x - 540) * 0.25;
    if (was) show(was, up ? band(() => TOP, y) : band(y, () => H)); show(is, up ? band(y, () => H) : band(() => TOP, y));
    front.save(); front.beginPath(); front.rect(0, TOP, W, H); front.clip(); stroke(front, y, -10, W + 10, c, 18); front.restore();
    who.forEach(([dx, s, coat]) => { const x = mix(-60, 1560, k) + dx; skier(front, x, y(x) - 9, angle(0.25), { s, coat, sway: Math.sin(t * 5 + dx) }); });
  };
  const box = (x, y, w, h) => `M${x},${y}h${w}v${h}h${-w}Z`;
  const mark = (g, x, y, k) => { // "here I am": a dot with a ring that goes out
    if (k <= 0) return; g.save(); g.globalAlpha = k; g.beginPath(); g.arc(x, y, 34 + 10 * k, 0, 7); g.fillStyle = 'rgba(31,111,224,0.2)'; g.fill();
    g.beginPath(); g.arc(x, y, 21, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(x, y, 15, 0, 7); g.fillStyle = C.blue; g.fill(); g.restore();
  };

  // ---- 5: the sun comes over the slope
  const y5 = line(1110, 0.24);
  // the two ways of the route card, one top and one bottom: every piece of a slope (its metres) in the sun or in the
  // shade, as the app's own code (routeSun.ts) finds it for 11:00 on 26 December. They start together and take the app's times.
  const WAYS = [
    { name: 'Nazionale Bassa', share: '≈25 %', sec: 273, coat: 'rose', y: 890, m: 's259 a770' },
    { name: 'Tublat', share: '≈95 %', sec: 308, coat: 'sun', y: 1430, m: 's70 a53 s864' }];
  const y2 = k => line(WAYS[k].y, 0.15), pair = c => [0, 1].map(k => band(x => mix(y2(k)(x) - 7, TOP + 660 * k, c), x => mix(y2(k)(x) + 7, TOP + 660 * (k + 1) + 1, c))).join('');
  const sunny = (t, a) => { // it stands over the second one only
    const g = back; g.save(); g.globalAlpha = a;
    const sx = 900, sy = 1310, up = span(t, B(19) + 0.5, B(20), out);
    for (const [q, k] of [[210, 0.14], [150, 0.22]]) { g.beginPath(); g.arc(sx, sy, q * up, 0, 7); g.fillStyle = SUN; g.globalAlpha = a * k; g.fill(); }
    g.globalAlpha = a; g.beginPath(); g.arc(sx, sy, 88 * up, 0, 7); g.fillStyle = '#ffb938'; g.fill(); g.restore();
  };
  const two = (t, a) => {
    const g = back;
    WAYS.forEach((w, k) => {
      const y = y2(k), parts = w.m.split(' ').map(q => [q[0].toLowerCase() === 's', +q.slice(1)]), all = parts.reduce((n, q) => n + q[1], 0);
      const go = clamp((t - B(19) - 0.75) / (3.7 * w.sec / 273)), x = mix(-150, W + 160, go);
      if (k) sunny(t, a);
      snow(back, H, y, 0, 40, a, 0, W, k ? H : 1250);
      stroke(back, y, -10, W + 10, '#c9d6ea', 18, a);
      let at = 0; for (const [sun, m] of parts) { const x0 = at / all * W, x1 = (at + m) / all * W; at += m; if (m && x > x0) stroke(back, y, at === m ? -10 : x0, Math.min(x, at >= all ? W + 10 : x1), sun ? SUN : SHADE, 18, a); }
      if (go > 0 && go < 1) skier(back, x, y(x) - 9, angle(0.15), { s: 1.12, coat: w.coat, sway: Math.sin(t * 4 + k), alpha: a });
      const n = span(t, k ? B(20) + 0.1 : B(19, 1.6), (k ? B(20) + 0.1 : B(19, 1.6)) + 0.4, out);
      if (n > 0) { g.save(); g.globalAlpha = a * n; g.textAlign = 'left'; g.fillStyle = k ? '#a86400' : SHADE; g.font = '760 132px Film'; g.letterSpacing = '-6px'; const by = WAYS[k].y + 205 + 24 * (1 - n); g.fillText(w.share, 120, by);
        g.letterSpacing = '-0.6px'; g.fillStyle = '#4a5263'; g.font = '650 42px Film'; g.fillText('napon (becslés)', 520, by - 54); g.fillText(w.name, 520, by - 2); g.restore(); }
    });
  };
  const five = t => {
    const c = 1 - span(t, B(14), B(14) + 0.85), o = span(t, B(15), B(15) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4));
    if (t < B(15) + 0.9) {
      const up = span(t, B(14, 0.6), B(15), out), sx = 790, sy = y5(sx) + mix(190, -190, up);
      back.save(); back.globalAlpha = a;
      for (const [r, k] of [[330, 0.12], [230, 0.2]]) { back.beginPath(); back.arc(sx, sy, r * mix(0.6, 1, up), 0, 7); back.fillStyle = SUN; back.globalAlpha = a * k; back.fill(); }
      back.globalAlpha = a; back.beginPath(); back.arc(sx, sy, 128, 0, 7); back.fillStyle = '#ffb938'; back.fill(); back.restore();
      for (const [x, h, i] of [[110, 210, 0], [250, 160, 1], [960, 190, 2]]) fir(back, x, y5(x) - 4, h, a);
      snow(back, H, y5, 0, (t - B(14)) * 60, a);
      const lit = mix(-40, 470, span(t, B(14, 1.6), B(15, 0.6)));
      if (lit > 0) { back.save(); back.globalAlpha = a; back.beginPath(); back.moveTo(0, y5(0)); back.lineTo(lit, y5(lit)); back.lineTo(lit - 80, y5(lit) + 330); back.lineTo(0, y5(0) + 330); back.closePath(); const g = back.createLinearGradient(0, y5(0), 0.23 * 300, y5(0) + 300); g.addColorStop(0, 'rgba(242,169,59,0.42)'); g.addColorStop(1, 'rgba(242,169,59,0)'); back.fillStyle = g; back.fill(); back.restore(); }
      stroke(front, y5, Math.max(-10, lit), W + 10, SHADE, 18, a); if (lit > 0) stroke(front, y5, -10, lit, SUN, 18, a);
      const x = mix(-150, 560, out((t - B(14, 0.8)) / 2.6)); if (t > B(14, 0.8)) skier(front, x, y5(x) - 9, angle(0.24), { s: 1.6, coat: 'plum', sway: Math.sin(t * 3), alpha: 1 - clamp(o * 4) });
      show('route', c > 0 ? slit(y5, c) : ''); show('sun', o > 0 ? slit(y5, o) : '');
    } else if (t < B(17)) show('sun', ALL);
    else if (t < B(17) + 1.25) sweep(t, B(17), 'sun', 'sunny', [[0, 1.5, 'plum']], SUN);
    else if (t < B(19)) show('sunny', ALL);
    else if (t < B(21)) { const c = 1 - span(t, B(19), B(19) + 0.9); two(t, 1 - clamp(c * 4)); show('sunny', c > 0 ? pair(c) : ''); }
    else if (t < B(21) + 1.25) two(t, 1), sweep(t, B(21), null, 'ride', [[0, 1.6, 'sun'], [-265, 0.95, 'rose']], C.blue, false);
    else if (t < B(23)) show('ride', ALL);
  };

  // ---- 6: the picture closes into the bars of the signal, and they go out
  const POLE = i => [190 + i * 182, 1660 - (190 + i * 190), 128, 190 + i * 190];
  const poles = k => [0, 1, 2, 3].map(i => box(...[i * 270, TOP, 271, H - TOP].map((v, j) => mix(v, POLE(i)[j], k)))).join('');
  const six = t => {
    const c = span(t, B(23), B(23) + 0.8), o = span(t, B(24), B(24) + 0.85);
    if (t < B(23) + 0.8) show('ride', poles(c));
    if (o > 0 && t < B(27)) show('offline', o < 1 ? poles(1 - o) : ALL);
    if (t < B(24) + 0.85) for (let i = 0; i < 4; i++) {
      const [x, y, w, h] = POLE(i), off = span(t, B(23, 1.5 + (3 - i) * 0.5), B(23, 1.5 + (3 - i) * 0.5) + 0.18);
      front.save(); front.beginPath(); front.rect(x + 5, y + 5, w - 10, h - 10);
      front.globalAlpha = span(t, B(23) + 0.45, B(23) + 0.8) * (1 - off); front.fillStyle = C.ink; front.fill();
      front.globalAlpha = off * (1 - clamp(o * 4)); front.setLineDash([22, 18]); front.lineWidth = 7; front.strokeStyle = MISS; front.stroke(); front.restore();
    }
    if (t >= B(27)) sweep(t, B(27), 'offline', 'friends', [[0, 1.5, 'rose'], [-330, 1.5, 'green']], C.blue);
  };

  // ---- 7: friends; the app closes, and the dot goes out
  const y7 = line(1230, 0.2);
  const seven = t => {
    if (t < B(31)) return show('friends', ALL);
    const c = 1 - span(t, B(31), B(31) + 0.9), o = span(t, B(32), B(32) + 0.9), a = (1 - clamp(c * 4)) * (1 - clamp(o * 4));
    snow(back, H, y7, 0, (t - B(31)) * 130, a);
    for (let i = 0; i < 5; i++) fir(back, (((i * 290 - (t - B(31)) * 60) % 1450) + 1450) % 1450 - 150, y7((((i * 290 - (t - B(31)) * 60) % 1450) + 1450) % 1450 - 150) - 4, 150 + 80 * rnd(i), a);
    stroke(front, y7, -10, W + 10, C.blue, 18, a);
    const x = mix(300, 560, out((t - B(31)) / 2.7));
    skier(front, x, y7(x) - 9, angle(0.2), { s: 1.75, sway: Math.sin(t * 3), alpha: span(t, B(31) + 0.45, B(31) + 0.8) * (1 - clamp(o * 4)) });
    mark(front, x + 14, y7(x) - 400, span(t, B(31) + 0.5, B(31) + 0.75) * (1 - span(t, B(31, 1.8), B(31, 2.2))));
    show('friends', c > 0 ? slit(y7, c) : ''); if (o > 0) show('resort', slit(y7, o));
  };

  // ---- 8: twenty-six slopes, nine of them without a recording
  const NONE = [3, 6, 8, 11, 14, 17, 19, 22, 25], ONE = 11; // which of the strokes: free, only their number is told
  const cell = i => { const col = i % 2, row = i >> 1; return { x0: col * 540, x1: col * 540 + 540, top: TOP + row * 101.6, sx: 120 + col * 450, y: 660 + row * 94 }; };
  const run = i => x => cell(i).y + (x - cell(i).sx) * 0.12, LEN = 390;
  const y8 = line(1200, 0.2);
  const eight = t => {
    if (t < B(33)) return show('resort', ALL);
    const c = 1 - span(t, B(33), B(33) + 0.85), few = span(t, B(34), B(34) + 0.4), big = span(t, B(35), B(35) + 0.8);
    show('resort', c > 0 ? Array.from({ length: 26 }, (_, i) => { const q = cell(i); return band(x => mix(run(i)(x) - 6, q.top, c), x => mix(run(i)(x) + 6, q.top + 102, c), mix(q.sx, q.x0, c), mix(q.sx + LEN, q.x1, c)); }).join('') : '');
    const dash = (y, x0, x1, w, a) => { front.save(); front.setLineDash([w * 1.7, w * 1.9]); stroke(front, y, x0, x1, C.ink, w, a); front.restore(); };
    let n = 0;
    for (let i = 0; i < 26; i++) {
      const q = cell(i), none = NONE.includes(i), a = (1 - clamp(c * 4)) * (i === ONE ? 1 : 1 - clamp(big * 3));
      if (none) {
        if (i === ONE && big > 0) dash(x => mix(run(i)(x), y8(x), big), mix(q.sx, -10, big), mix(q.sx + LEN, W + 10, big), mix(12, 18, big), 1);
        else dash(run(i), q.sx, q.sx + LEN, 12, a * mix(0.4, 1, few));
      } else { const k = span(t, B(33) + 0.75 + n * 0.055, B(33) + 1.0 + n * 0.055); n++; stroke(front, run(i), q.sx, q.sx + LEN, '#c9d6ea', 12, a * mix(1, 0.7, few)); stroke(front, run(i), q.sx, q.sx + LEN * k, C.blue, 12, a * mix(1, 0.13, few)); }
    }
    if (big > 0) nine(t, big);
  };

  // ---- 9: the first of them is skied; the line of the day becomes a file; the file goes into the app
  const PAGE = { x: 620, y: 760, w: 380, h: 500 };
  // a day's line: three times down in turns, and up again on a lift
  const DAY = Array.from({ length: 121 }, (_, i) => { const d = Math.min(2, Math.floor(i / 40.4)), k = (i - d * 40.4) / 40.4, down = Math.min(1, k / 0.68), x0 = 0.2 + d * 0.21; return k <= 0.68 || d === 2 ? [x0 + 0.17 * down + 0.045 * Math.sin(down * 15), 0.21 + 0.45 * down] : [x0 + 0.17 + 0.03 + 0.04 * (k - 0.68) / 0.32 - 0.03, 0.66 - 0.45 * (k - 0.68) / 0.32]; });
  const nine = (t, big = 1) => {
    const o = span(t, B(38), B(38) + 0.9), a = big * (1 - clamp(o * 4));
    if (t < B(38) + 0.9) snow(back, H, y8, 0, 260 * out((t - B(35)) / 3.4), a);
    const stop = mix(-270, 300, out((t - B(35, 0.9)) / 2.6));
    if (t < B(38) + 0.9) {
      const lift = span(t, B(36, 0.8), B(37, 2.4));
      stroke(front, y8, -10, Math.min(W + 10, stop - 20), C.blue, 18, a);
      skier(front, stop, y8(stop) - 9, angle(0.2), { s: 1.75, phone: true, sway: Math.sin(t * 3) * (1 - lift), alpha: a });
      // the sheet of paper, and the line of the day that flies over to it
      const p = span(t, B(36, 0.6), B(36, 1.6), out); if (p > 0) paper(PAGE.x, mix(PAGE.y + 90, PAGE.y, p), 1, p * a, 0);
      if (lift > 0) { front.save(); front.globalAlpha = a; front.lineWidth = 11; front.lineCap = front.lineJoin = 'round'; front.strokeStyle = C.blue; front.beginPath();
        DAY.forEach(([u, v], i) => { const k = io(clamp(lift * 1.7 - 0.7 * (1 - i / 120))), sx = mix(-10, stop - 20, i / 120), px = mix(sx, PAGE.x + u * PAGE.w, k), py = mix(y8(sx), PAGE.y + v * PAGE.h, k) - 120 * Math.sin(Math.PI * k); i ? front.lineTo(px, py) : front.moveTo(px, py); });
        front.stroke(); front.restore(); }
    }
    if (o > 0) {
      show('add', o < 1 ? slit(y8, o) : ALL);
      const go = span(t, B(38, 1), B(38, 3)), s = mix(1, 0.24, go), gone = 1 - span(t, B(38, 3), B(38, 3) + 0.2); // it lands on the button
      if (gone > 0) paper(mix(PAGE.x, 540 - PAGE.w * 0.12, go), mix(PAGE.y, 976 - PAGE.h * 0.12, go) - 60 * Math.sin(Math.PI * go), s, gone, 1);
    }
  };
  function paper(x, y, s, a, track) {
    const g = front, { w, h } = PAGE, f = 86; g.save(); g.translate(x, y); g.scale(s, s); g.globalAlpha = a; g.shadowColor = 'rgba(27,44,85,0.22)'; g.shadowBlur = 50; g.shadowOffsetY = 14;
    g.beginPath(); g.moveTo(16, 0); g.lineTo(w - f, 0); g.lineTo(w, f); g.lineTo(w, h - 16); g.quadraticCurveTo(w, h, w - 16, h); g.lineTo(16, h); g.quadraticCurveTo(0, h, 0, h - 16); g.lineTo(0, 16); g.quadraticCurveTo(0, 0, 16, 0); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent';
    g.beginPath(); g.moveTo(w - f, 0); g.lineTo(w - f, f); g.lineTo(w, f); g.closePath(); g.fillStyle = '#d6e1f1'; g.fill();
    g.fillStyle = C.ink; g.font = '740 76px Film'; g.textAlign = 'left'; g.fillText('GPX', 40, h - 44);
    if (track) { g.beginPath(); DAY.forEach(([u, v], i) => (i ? g.lineTo(u * w, v * h) : g.moveTo(u * w, v * h))); g.lineWidth = 11; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C.blue; g.stroke(); }
    g.restore();
  }

  // ---- 10: how it gets on the home screen, for those who want it; then one slope, and the name stays
  const yTop = line(1240, 0.18), y10 = line(1330, 0.18);
  const ten = t => {
    if (t < B(42) + 1.25) return sweep(t, B(42), 'add', 'areas', [[0, 1.6, 'sun']], C.blue);
    if (t < B(44)) return show('areas', ALL);
    if (t < B(47)) {
      const c = 1 - span(t, B(44), B(44) + 0.95), a = (1 - clamp(c * 4)) * (1 - span(t, B(45) - 0.1, B(45) + 0.25)), x = mix(-270, 250, out((t - B(44, 0.6)) / 1.8));
      if (a > 0) {
        for (const [fx, h] of [[905, 260], [1010, 190]]) fir(back, fx, yTop(fx) - 4, h, a);
        snow(back, H, yTop, 0, 0, a); stroke(front, yTop, -10, W + 10, C.blue, 18, a); skier(front, x, yTop(x) - 9, angle(0.18), { s: 1.75, alpha: a });
      }
      show('areas', c > 0 ? slit(yTop, c) : ''); // the three stops of an iPhone hang on one line, one under the other
      const o = span(t, B(47) - 0.3, B(47)), far = mix(STOP(0), STOP(2), span(t, B(45, 1.3), B(46, 0.4)));
      if (t > B(45)) { front.save(); front.globalAlpha = span(t, B(45, 0.6), B(45, 1.2)) * (1 - o); front.beginPath(); front.moveTo(205, STOP(0)); front.lineTo(205, far); front.lineWidth = 14; front.lineCap = 'round'; front.strokeStyle = C.blue; front.stroke(); front.restore();
        [share, plus].forEach((draw, k) => { const q = span(t, B(45, 0.6 + 1.7 * k), B(45, 1.2 + 1.7 * k)) * (1 - o); if (q > 0) tile(205, STOP(k), q, draw); }); }
      return;
    }
    if (t < B(47) + 0.9) return show('install', slit(line(1240, 0.18), span(t, B(47), B(47) + 0.9)));
    if (t < B(49)) return show('install', ALL);
    const c = 1 - span(t, B(49), B(49) + 0.95), a = 1 - clamp(c * 4), x = mix(-270, 330, out((t - B(49, 0.6)) / 2.4));
    for (const [fx, h] of [[905, 260], [1010, 190]]) fir(back, fx, y10(fx) - 4, h, a);
    snow(back, H, y10, 0, 0, a); stroke(front, y10, -10, W + 10, C.blue, 18, a);
    skier(front, x, y10(x) - 9, angle(0.18), { s: 1.9, sway: Math.sin(t * 2) * 0.6, alpha: a });
    show('install', c > 0 ? slit(y10, c) : '');
  };
  const STOP = k => 860 + 330 * k;
  /** A white tile with a sign on it; the signs are the ones to look for in the iPhone's own menu. */
  const tile = (x, y, k, draw) => {
    const g = front, r = 85 * mix(0.6, 1, k); g.save(); g.globalAlpha = k; g.translate(x, y); g.shadowColor = 'rgba(27,44,85,0.2)'; g.shadowBlur = 36; g.shadowOffsetY = 10; g.beginPath(); g.roundRect(-r, -r, 2 * r, 2 * r, 40); g.fillStyle = '#fff'; g.fill();
    g.shadowColor = 'transparent'; g.scale(r / 85, r / 85); g.lineWidth = 9; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C.blue; g.beginPath(); draw(g); g.stroke(); g.restore();
  };
  const share = g => { g.moveTo(-14, -12); g.lineTo(-34, -12); g.lineTo(-34, 48); g.lineTo(34, 48); g.lineTo(34, -12); g.lineTo(14, -12); g.moveTo(0, 20); g.lineTo(0, -50); g.moveTo(-20, -31); g.lineTo(0, -51); g.lineTo(20, -31); };
  const plus = g => { g.roundRect(-40, -40, 80, 80, 18); g.moveTo(-19, 0); g.lineTo(19, 0); g.moveTo(0, -19); g.lineTo(0, 19); };

  const IDS = ['sun', 'sunny', 'ride', 'offline', 'friends', 'resort', 'add', 'areas', 'install'];
  window.FILM.later = t => {
    IDS.forEach(i => show(i, ''));
    if (t < B(14)) return;
    show('route', '');
    if (t < B(23)) five(t); else if (t < B(27) + 1.25) six(t); else if (t < B(32) + 0.9) seven(t); else if (t < B(36)) eight(t); else if (t < B(42)) nine(t); else ten(t);
  };

  // ---- words
  const out13 = [['u1', B(14, 0.5), B(15)], ['u2', B(15, 0.6), B(16)], ['u3', B(16), B(17)], ['u4', B(17, 0.6), B(18, 0.6)], ['u5', B(18, 0.6), B(19)], ['u5b', B(19, 0.7), B(20)], ['u5c', B(20), B(21)],
    ['u6', B(21, 0.6), B(22)], ['u7', B(22), B(23)], ['u8', B(23, 0.6), B(24)], ['u9', B(24, 0.6), B(25, 3)], ['u10', B(25, 3), B(27)],
    ['u11', B(27, 0.8), B(28)], ['u12', B(28), B(29)], ['u13', B(29), B(31)], ['u14', B(31, 0.7), B(32, 0.5)],
    ['u15', B(32, 0.6), B(33)], ['u16', B(33, 0.4), B(34)], ['u17', B(34), B(35)], ['u18', B(35, 0.3), B(36)],
    ['u19', B(36, 0.3), B(38)], ['u20', B(38, 0.3), B(39)], ['u21', B(39), B(40, 2)], ['u22', B(40, 2), B(42)],
    ['u23', B(42, 0.8), B(44)], ['u24', B(44, 0.8), B(45)], ['u25', B(45, 0.3), B(47)], ['u26', B(47, 0.6), B(49)], ['u27', B(49, 0.8), 0]];
  out13.forEach(w => sayAt(...w));
  tl.fromTo('#home', { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, B(50, 1));
  [0, 1, 2].forEach(k => tl.fromTo(`#stop${k}`, { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power3.out' }, B(45, 0.8 + 1.7 * k)).to(`#stop${k}`, { opacity: 0, duration: 0.25 }, B(47) - 0.3));
  tl.fromTo('#icon', { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(1.6)' }, B(45, 4.0)).to('#icon', { opacity: 0, duration: 0.25 }, B(47) - 0.3);

  // ---- cameras: `at(row, size, left)`, rows and columns of the app's picture, 1080 wide
  const cam = (id, ...steps) => steps.forEach(([when, sec, to], i) => (i ? tl.to(`#${id} .cam`, { ...to, duration: sec, ease: 'power2.inOut' }, when) : tl.fromTo(`#${id} .cam`, to, { ...to, duration: 0.05 }, when)));
  cam('sun', [B(14), 0, at(650, 1, 0)]);
  cam('sunny', [B(17) - 0.05, 0, at(505, 1, 0)], [B(18) - 0.15, 0.8, at(570, 1, 0)]);
  tl.fromTo('#lit', { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, B(18, 2));
  cam('ride', [B(21) - 0.05, 0, at(562, 1, 0)], [B(21, 3) + 0.1, 0.8, at(432, 1, 0)]);
  cam('offline', [B(24) - 0.05, 0, at(590, 1, 0)], [B(25, 2.8), 0.7, at(200, 1, 0)]);
  cam('friends', [B(27) - 0.05, 0, at(190, 1, 0)], [B(28) + 0.95, 0.55, at(580, 1, 0)], [B(29) - 0.05, 0.8, at(225, 1, 0)], [B(30) - 0.1, 0.9, at(440, 1, 0)]);
  cam('resort', [B(32) - 0.05, 0, at(620, 1, 0)]);
  cam('add', [B(38) - 0.05, 0, at(0, 1, 0)], [B(39) - 0.02, 0.02, at(372, 1, 0)], [B(40, 1) + 0.25, 0.02, at(30, 1, 0)]);
  cam('areas', [B(42) - 0.05, 0, at(195, 1, 0)]);
  cam('install', [B(47) - 0.05, 0, at(590, 1, 0)]);
  // ---- where the screen is touched: a small, soft dot, and one faint ring. No finger, no hand; quiet, on the owner's wish.
  // The places and the moments are the takes' own (prepare.mjs writes them).
  for (const [id, when, x, y, x1, y1, sec] of window.TOUCHES) {
    const dot = document.createElement('div'); dot.className = 'touch'; dot.innerHTML = '<i></i><b></b>'; dot.style.left = `${x}px`; dot.style.top = `${y}px`;
    el(id).querySelector('.cam').append(dot);
    const [ring, knob] = dot.children, off = when + (sec || 0);
    tl.fromTo(knob, { opacity: 0, scale: 1.3 }, { opacity: 1, scale: 1, duration: 0.42, ease: 'power2.out' }, when - 0.5).to(knob, { scale: 0.82, duration: 0.09, ease: 'power2.in' }, when - 0.08);
    if (sec) tl.to(dot, { x: x1 - x, y: y1 - y, duration: sec, ease: 'power1.out' }, when);
    tl.to(knob, { scale: 1.05, opacity: 0, duration: 0.3, ease: 'power1.out' }, off + 0.12).fromTo(ring, { opacity: 0, scale: 0.7 }, { opacity: 0, scale: 0.7, duration: 0.01 }, 0)
      .to(ring, { opacity: 0.6, duration: 0.03 }, when).to(ring, { scale: 1.75, duration: 0.5, ease: 'power2.out' }, when).to(ring, { opacity: 0, duration: 0.38, ease: 'power1.in' }, when + 0.12);
  }
  tl.fromTo('#press', { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, B(48, 0.9));
  tl.fromTo('#where', { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, B(27) + 1.3).to('#where', { opacity: 0, duration: 0.25, ease: 'none' }, B(28) - 0.1);
})();
