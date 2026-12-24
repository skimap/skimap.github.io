// The drawn half of the film: slopes seen from the side, and skiers. Everything is a function of the film's time alone.
// The steepness of a drawn slope is true: an angle of atan(0.34) where the film speaks of 34 %, and its colour follows
// the app's own limits (frontend/src/legend.ts): blue to 25 %, red to 40 %, black above.
(() => {
  const C = { blue: '#1f6fe0', red: '#d7262b', black: '#16181d', ink: '#141a26', snow: '#e6eef9', groove: '#d0ddf0', edge: '#bccde6' };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const io = k => { k = clamp(k); return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
  const out = k => 1 - (1 - clamp(k)) ** 3;
  const span = (t, a, b, e = io) => e((t - a) / (b - a));
  const colour = pct => (pct <= 25 ? C.blue : pct <= 40 ? C.red : C.black);
  const slope = pct => pct / 100;

  // ---- the skier: feet at 0,0, looking right, about 200 high. p: 0 at ease, 1 leaning back in fright.
  const JACKETS = { sun: ['#f5a623', '#d98608'], green: ['#1f9d63', '#157a4b'], plum: ['#8a4fc4', '#6b37a0'], sky: ['#3aa6d8', '#2484b3'], rose: ['#e2688f', '#bd4a70'] };
  function skier(g, x, y, angle, { p = 0, s = 1, coat = 'sun', phone = false, sway = 0, alpha = 1 } = {}) {
    const [jack, dark] = JACKETS[coat];
    const j = (a, b) => [mix(a[0], b[0], p), mix(a[1], b[1], p)];
    const ankle = [0, -18], knee = j([27, -58], [31, -52]), hip = j([-20, -88], [-42, -66]);
    const neck = j([14, -150], [-52, -138]), head = [neck[0] + mix(13, 2, p), neck[1] - 25];
    const elbow = j([40, -112], [-6, -118]), hand = j([62, -96], [34, -150]), back = j([28, -108], [-22, -98]), hand2 = j([44, -84], [16, -122]);
    const line = (pts, w, c) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    const limb = (a, b, w0, w1, c) => { // a tapered limb with round ends
      const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / n, ny = (b[0] - a[0]) / n;
      g.beginPath(); g.moveTo(a[0] + nx * w0, a[1] + ny * w0); g.lineTo(b[0] + nx * w1, b[1] + ny * w1);
      g.lineTo(b[0] - nx * w1, b[1] - ny * w1); g.lineTo(a[0] - nx * w0, a[1] - ny * w0); g.closePath();
      g.fillStyle = c; g.fill();
      for (const [q, r] of [[a, w0], [b, w1]]) { g.beginPath(); g.arc(q[0], q[1], r, 0, 7); g.fill(); }
    };
    g.save(); g.translate(x, y); g.rotate(angle); g.scale(s, s); g.globalAlpha *= alpha; g.lineCap = g.lineJoin = 'round';
    // skis: the far one a little ahead
    const ski = (dx, c) => { g.beginPath(); g.moveTo(-92 + dx, -5); g.quadraticCurveTo(0 + dx, -3, 84 + dx, -5); g.quadraticCurveTo(104 + dx, -7, 114 + dx, -24); g.lineWidth = 8; g.strokeStyle = c; g.stroke(); };
    ski(13, '#5b6579');
    g.rotate(-angle * mix(0.55, 0.3, p) + sway * 0.03);
    line([hand2, [hand2[0] - mix(74, 100, p), hand2[1] + mix(66, 14, p)]], 4, '#8b94a5');
    limb(back, hand2, 10, 8, dark); limb([neck[0] - 2, neck[1] + 12], back, 12, 10, dark);
    limb([knee[0] + 9, knee[1] - 1], [ankle[0] + 10, ankle[1] + 2], 13, 11, '#1c2334'); limb(hip, [knee[0] + 9, knee[1] - 1], 18, 13, '#1c2334');
    limb([10, -24], [14, -10], 13, 12, '#3b4357');
    limb(knee, ankle, 14, 12, '#2f3a52'); limb(hip, knee, 20, 14.5, '#2f3a52');
    limb([0, -26], [3, -9], 14, 13, '#11151f'); line([[-13, -20], [15, -20]], 3.5, '#5b6579');
    // body: a coat, wider at the hips, with a darker hem and collar
    const d = [neck[0] - hip[0], neck[1] - hip[1]], n = Math.hypot(...d), u = [d[0] / n, d[1] / n], v = [-u[1], u[0]];
    const at = (k, w) => [hip[0] + d[0] * k + v[0] * w, hip[1] + d[1] * k + v[1] * w];
    g.beginPath(); g.moveTo(...at(-0.16, -23)); g.quadraticCurveTo(...at(0.5, -31), ...at(0.98, -17)); g.quadraticCurveTo(...at(1.1, 0), ...at(0.98, 16));
    g.quadraticCurveTo(...at(0.5, 27), ...at(-0.16, 24)); g.closePath(); g.fillStyle = jack; g.fill();
    line([at(-0.13, -21), at(-0.13, 21)], 8, dark); line([at(1.0, -11), at(1.0, 11)], 12, dark);
    if (phone) {
      const q = at(0.2, -3); g.save(); g.translate(...q); g.rotate(Math.atan2(u[1], u[0]) + Math.PI / 2);
      g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-15, -25, 30, 50, 7); g.fill(); g.fillStyle = C.ink; g.beginPath(); g.roundRect(-12, -22, 24, 44, 5); g.fill();
      g.fillStyle = '#7db4ff'; g.beginPath(); g.arc(0, -4, 5.5, 0, 7); g.fill(); g.restore();
    }
    line([hand, [hand[0] - mix(84, 104, p), hand[1] + mix(76, 6, p)]], 4.5, '#5b6579');
    const sh = at(0.86, 2); limb(sh, elbow, 14, 11, dark); limb(sh, elbow, 12, 9.5, jack); limb(elbow, hand, 10.5, 8.5, jack); limb(hand, hand, 10, 10, C.ink);
    // helmet, face, goggles
    g.beginPath(); g.arc(head[0] + 4, head[1] + 7, 15, 0, 7); g.fillStyle = '#f0c3a0'; g.fill();
    g.beginPath(); g.arc(head[0], head[1], 23, Math.PI * 0.72, Math.PI * 2.02); g.quadraticCurveTo(head[0] + 6, head[1] + 2, head[0] - 4, head[1] + 19); g.closePath(); g.fillStyle = '#fbfcfe'; g.fill(); g.lineWidth = 4; g.strokeStyle = C.ink; g.stroke();
    line([[head[0] - 21, head[1] + 3], [head[0] + 8, head[1] - 1]], 5, C.ink);
    g.save(); g.translate(head[0] + 14, head[1]); g.rotate(-0.06); g.fillStyle = C.ink; g.beginPath(); g.roundRect(-8, -9, 20, 19, 7); g.fill(); g.fillStyle = '#7db4ff'; g.beginPath(); g.roundRect(-2, -5, 11, 10, 4); g.fill(); g.restore();
    if (p > 0.4) { g.beginPath(); g.ellipse(head[0] + 15, head[1] + 17, 3.2 * p, 4.2 * p, 0, 0, 7); g.fillStyle = C.ink; g.fill(); }
    g.restore();
  }

  const fir = (g, x, y, h, a = 1) => { g.save(); g.globalAlpha *= a; g.fillStyle = '#b9cbe2'; for (let i = 0; i < 3; i++) { const top = y - h + i * h * 0.24, w = h * (0.17 + i * 0.075), low = top + h * 0.46; g.beginPath(); g.moveTo(x, top); g.lineTo(x + w, low); g.lineTo(x - w, low); g.closePath(); g.fill(); } g.fillRect(x - h * 0.03, y - h * 0.1, h * 0.06, h * 0.12); g.restore(); };
  const rnd = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

  /** Snow under a slope line, with the grooves of the groomer that run by. */
  function snow(g, H, y, k, run, a = 1, x0 = 0, x1 = 1080, deep = H) {
    g.save(); g.globalAlpha *= a; g.beginPath(); g.moveTo(x0, y(x0)); g.lineTo(x1, y(x1)); g.lineTo(x1, Math.max(deep, y(x1))); g.lineTo(x0, Math.max(deep, y(x0))); g.closePath();
    const f = g.createLinearGradient(0, y(x0), 0, Math.min(y(x1) + 620, deep)); f.addColorStop(0, C.snow); f.addColorStop(1, '#f6f8fb'); g.fillStyle = f; g.fill(); g.clip();
    g.strokeStyle = C.groove; g.lineWidth = 4; g.lineCap = 'round';
    for (let r = 0; r < 13; r++) for (let i = -1; i < 5; i++) { // short dashes, each row at its own pace: near ones faster
      const per = 330, off = (rnd(r * 9) * per + run * (0.8 + r * 0.05)) % per, x = i * per - off + per, l = 90 + 150 * rnd(r * 31 + 5), d = 38 + r * 40;
      g.globalAlpha = a * (1 - r / 14); g.beginPath(); g.moveTo(x, y(x) + d); g.lineTo(x + l, y(x + l) + d); g.stroke();
    }
    g.restore();
  }
  window.WORLD = { C, clamp, mix, io, out, span, colour, slope, skier, fir, snow, rnd };
})();
