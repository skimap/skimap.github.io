// The short film that asks for ski days: 28 bars, 1 min 16 s. Its times are its own; `parts` says which bars come from the long film (cut.js).
(() => {
  const { C, clamp, mix, io, out, span, fir, snow } = window.WORLD, W = 1080, H = 1920;
  const line = (y, s) => x => y + (x - 540) * s, B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat;
  const THREE = [[line(1210, 0.2), 480, 'sun'], [line(860, 0.2), 760, 'rose'], [line(1560, 0.2), 840, 'green']];
  window.CUT = {
    length: 28, end: 167.4, steps: true, windows: ['fly'], from: { resort: 'fly' }, left: THREE.map(([y]) => [y, W + 10]),
    until: { u18: B(18), u14: B(50), w4: B(50) },
    // at: bar of this film; long: bar of the long film from there on; or a scene of its own, while the long film rests at a bar
    parts: [{ at: 0, scene: 'open', rest: 10 }, { at: 3, long: 10 }, { at: 6, scene: 'fly', rest: 13 }, { at: 8, long: 13 }, { at: 13, long: 50 }, { at: 19, scene: 'ends', rest: 56 }, { at: 21, scene: 'share', rest: 56 }, { at: 23, long: 56 }, { at: 26.5, long: 60.5 }],
    tune: { open: [0, 1, 2], fly: [5, 6], ends: [32, 33], share: [34, 15] }, taps: [[22, 1]], // bars of the tune (score.py), and touches
    clips: { fly: [B(6) - 0.05, 6.8] }, text: { home: 'Tedd fel egy síelős napodat!' },
    scenes({ tl, el, back, front, show, slit, ridges, rider, hill, stroke, trace, DAY, sayAt, cam, at, ALL, END }) {
      const y0 = x => 1290 + (x - 470) * 0.18, yc = line(1200, 0.2), KEPT = 108, OFF = 8; // the day has 109 points here; the first and last 8 stand for the 300 metres
      const rr = (g, x, y, w, h, r, c) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = c; g.fill(); };
      const dots = (pts, a, w = 16) => { if (a <= 0 || pts.length < 2) return; front.save(); front.globalAlpha = a; front.setLineDash([1, 30]); front.lineWidth = w; front.lineCap = 'round'; front.strokeStyle = '#a3b3ce'; front.beginPath(); pts.forEach(p => front.lineTo(...p)); front.stroke(); front.restore(); };
      /** The points of a line between two places on it, which may lie between two points. */
      const piece = (pts, a, b) => { const p = v => { const n = Math.min(pts.length - 2, Math.floor(v)); return [0, 1].map(k => mix(pts[n][k], pts[n + 1][k], v - n)); }; return [p(a), ...pts.filter((_, i) => i > a && i < b), p(b)]; };

      // ---- 1: a skier records a run; others come, and each leaves a line
      const open = t => {
        const k = span(t, B(1, 1.9), B(1, 1.9) + 0.9), off = clamp((t - B(2, 2.4)) / 1.05), gone = 1 - span(t, B(2, 2.8), B(3)), [y1, x1] = THREE[0], y = x => mix(y0(x), y1(x), k);
        if (k < 1) hill(y, 300 * t, 1 - k, false);
        if (k > 0) { snow(back, H, THREE[2][0], 0, 300 * t, k * gone); [[1000, 1], [880, 0], [140, 2]].forEach(([x, i]) => fir(back, x, THREE[i][0](x) - 4, 150, k * gone)); }
        const x = mix(400, x1, k) + 30 * Math.max(0, t - B(2)) + 760 * off * off;
        stroke(front, y, -10, Math.min(W + 10, x - 20), C.blue, 18);
        if (x < W + 250) rider(front, x, y, 9 - Math.sin(t * 9) * 2.2 * (1 - k), Math.atan(mix(0.18, 0.2, k)), { s: mix(1.75, 1.15, k), phone: true, sway: Math.sin(t * 3) }, k === 0);
        THREE.slice(1).forEach(([yy, xx, coat], i) => {
          const s = t - B(1, 2.6 + 0.8 * i); if (s <= 0) return;
          const q = mix(-150, xx, out(s / 1.3)) + 30 * Math.max(0, t - B(2)) + 760 * off * off;
          stroke(front, yy, -10, Math.min(W + 10, q - 14), C.blue, 18); if (q < W + 250) rider(front, q, yy, 9, Math.atan(0.2), { s: 1.15, coat, phone: true, sway: Math.sin(t * 3 + i + 1) }, false);
        });
        const a = span(t, B(0, 0.6), B(0, 1.2)) * (1 - span(t, B(1, 1.5), B(1, 1.9))); // what the phone in the pocket sees
        if (a > 0) {
          const g = front; g.save(); g.globalAlpha = a; g.setLineDash([1, 20]); g.lineCap = 'round'; g.lineWidth = 8; g.strokeStyle = '#8a97ad'; g.beginPath(); g.moveTo(470, y(470) - 190); g.quadraticCurveTo(620, y(470) - 230, 700, 965); g.stroke(); g.setLineDash([]);
          g.translate(745, 700 + 30 * (1 - a)); g.rotate(0.09); g.shadowColor = 'rgba(27,44,85,0.22)'; g.shadowBlur = 40; rr(g, 0, 0, 176, 312, 36, C.ink); g.shadowColor = 'transparent'; rr(g, 12, 12, 152, 288, 25, '#fff');
          const pts = DAY.slice(0, KEPT + 1).map(([u, v]) => [22 + (u - 0.2) * 215, 26 + v * 350]), n = clamp((t - 0.7) / 3.6) * KEPT; if (n > 1) trace(g, piece(pts, 0, n), 8, C.blue, a);
          g.restore();
        }
      };

      // ---- 2: from the whole ski area down to one slope: the colours
      const fly = () => show('fly', ALL);
      cam('fly', [B(6) - 0.05, 0, { scale: 1.02787, x: -15.05, y: -195.3 }], [B(6) + 0.45, 1.9, { scale: 1.05, x: -28, y: -222 }], [B(7), 3.4, { scale: 1.09, x: -48, y: -250 }]);

      // ---- 3: the app closes into the line of the day, and its two ends go
      const big = ([u, v]) => [175 + (u - 0.2) * 1220, 500 + v * 1500], small = ([u, v]) => [330 + (u - 0.2) * 640, 950 + v * 430], ICON = [460, 1594];
      const ring = (p, a) => { if (a <= 0) return; front.save(); front.globalAlpha = a; front.beginPath(); front.arc(...p, 22, 0, 7); front.fillStyle = '#fff'; front.fill(); front.lineWidth = 9; front.strokeStyle = C.ink; front.stroke(); front.restore(); };
      const ends = t => {
        const s = t - B(19), c = 1 - span(s, 0, 0.9), j = span(s, 0.75, 1.75), away = span(t, B(21), B(21, 1.2));
        show('add', c > 0 ? slit(yc, c) : '');
        const pts = DAY.slice(0, KEPT + 1).map((p, i) => { const x = -10 + (W + 20) * i / KEPT, q = big(p), r = small(p), z = io(clamp(j * 1.4 - 0.4 * i / KEPT)); return [mix(mix(x, q[0], z), r[0], away), mix(mix(yc(x), q[1], z), r[1], away)]; });
        const m = OFF * span(s, 2.2, 3.0), a = (1 - clamp(c * 4)), note = span(s, 2.7, 3.1) * (1 - clamp(away * 3));
        dots(piece(pts, 0, Math.max(0.1, m)), clamp(m) * (1 - clamp(away * 3))); dots(piece(pts, KEPT - Math.max(0.1, m), KEPT), clamp(m) * (1 - clamp(away * 3)));
        const kept = piece(pts, m, KEPT - m); trace(front, kept, mix(mix(18, 22, j), 12, away), C.blue, a);
        for (const p of [kept[0], kept.at(-1)]) ring(p, span(s, 1.75, 2.05) * (1 - clamp(away * 3)));
        if (note > 0) { front.save(); front.globalAlpha = note; front.fillStyle = '#4a5263'; front.font = '680 50px Film'; front.textAlign = 'left'; front.fillText('300 m', pts[0][0] + 78, pts[0][1] + 14); front.textAlign = 'right'; front.fillText('300 m', pts[KEPT][0] - 46, pts[KEPT][1] + 34); front.restore(); }
      };

      // ---- 4: the same day in the Share menu of a phone. A drawn phone; no real app is named
      const phone = (t, drop) => {
        const g = back, up = 1400 * (1 - span(t, B(21), B(21, 1.4), out)) + 1500 * drop, sheet = 640 * (1 - span(t, B(21, 2.1), B(21, 3.1), out)), hit = t - B(22, 1), press = hit > 0 ? 1 - 0.1 * Math.max(0, 1 - Math.abs(hit - 0.06) / 0.1) + 0.12 * Math.max(0, 1 - Math.abs(hit - 0.95) / 0.22) : 1;
        g.save(); g.translate(0, up); g.shadowColor = 'rgba(27,44,85,0.16)'; g.shadowBlur = 60; rr(g, 170, 700, 740, 1400, 90, '#fff'); g.shadowColor = 'transparent'; g.lineWidth = 10; g.strokeStyle = '#c9d6ea'; g.beginPath(); g.roundRect(170, 700, 740, 1400, 90); g.stroke();
        rr(g, 455, 734, 170, 36, 18, '#dfe6f1'); [380, 560, 480].forEach((w, i) => rr(g, 232, 820 + i * 52, w, 26, 13, '#e8edf5')); // a ski app, only hinted at
        g.save(); g.beginPath(); g.roundRect(175, 705, 730, 1390, 85); g.clip(); g.translate(0, sheet); g.shadowColor = 'rgba(27,44,85,0.2)'; g.shadowBlur = 50; rr(g, 190, 1360, 700, 760, 60, '#f3f6fb'); g.shadowColor = 'transparent'; rr(g, 490, 1384, 100, 12, 6, '#cdd7e6');
        g.fillStyle = C.ink; g.font = '720 48px Film'; g.textAlign = 'left'; g.fillText('Megosztás', 240, 1470);
        [0, 2, 3].forEach(i => { const x = 240 + i * 156; rr(g, x, 1530, 128, 128, 32, '#dfe6f1'); rr(g, x + 20, 1684, 88, 18, 9, '#dfe6f1'); });
        g.fillStyle = C.ink; g.font = '680 36px Film'; g.textAlign = 'center'; g.fillText('siterkep', ICON[0], 1716);
        g.translate(...ICON); g.scale(press, press); g.shadowColor = 'rgba(27,44,85,0.35)'; g.shadowBlur = 40; g.shadowOffsetY = 14; rr(g, -76, -76, 152, 152, 38, '#0d4fb0'); g.shadowColor = 'transparent'; g.beginPath(); g.roundRect(-76, -76, 152, 152, 38); g.clip(); if (el('icon').complete) g.drawImage(el('icon'), -76, -76, 152, 152);
        g.restore(); g.restore();
      };
      const share = t => {
        phone(t, 0); if (t < B(21, 1.2)) return ends(t);
        const hit = B(22, 1), go = span(t, hit + 0.15, hit + 0.95), pts = piece(DAY.map(small), OFF, KEPT - OFF);
        if (go < 1) trace(front, pts.map(([x, y], i) => { const z = io(clamp(go * 1.5 - 0.5 * (1 - i / pts.length))); return [mix(x, ICON[0], z), mix(y, ICON[1], z) - 40 * Math.sin(Math.PI * z)]; }), mix(12, 8, go), C.blue, 1);
        const a = span(t, hit - 0.5, hit - 0.08) * (1 - span(t, hit + 0.12, hit + 0.42)), o = clamp((t - hit) / 0.5); // the touch, as everywhere (kit.js)
        front.save(); front.translate(ICON[0] + 14, ICON[1] + 16); if (a > 0) { front.globalAlpha = a; front.beginPath(); front.arc(0, 0, 38, 0, 7); front.fillStyle = 'rgba(20,26,38,0.26)'; front.fill(); front.lineWidth = 4; front.strokeStyle = 'rgba(255,255,255,0.9)'; front.stroke(); }
        if (o > 0 && o < 1) { front.globalAlpha = 0.6 * (1 - o); front.beginPath(); front.arc(0, 0, 38 * mix(0.7, 1.75, out(o)), 0, 7); front.lineWidth = 3; front.strokeStyle = '#fff'; front.stroke(); } front.restore();
      };
      const over = t => { if (t >= B(23) && t < B(23) + 0.6) phone(t, span(t, B(23), B(23) + 0.6, k => clamp(k) ** 2)); };

      tl.set('#a1', { visibility: 'visible' }, 0).to('#a1 .row > span, #a1 .label', { yPercent: -60, opacity: 0, duration: 0.26, ease: 'power2.in', stagger: 0.03 }, B(1, 2) - 0.32);
      sayAt('a2', B(1, 2.1), B(3)); sayAt('a3', B(6), B(8, 0.5)); sayAt('a4', B(19, 0.4), B(21)); sayAt('a5', B(21, 0.2), B(23, 0.3)); sayAt('a1', END - 0.85, 0, true);
      return { open, fly, ends, share, over };
    },
  };
})();
