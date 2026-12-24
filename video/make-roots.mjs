// Writes the two roots of the film: index.html (1080x1920, Reels and Stories) and feed.html (1080x1350, the Facebook
// feed, in feed/, a project of its own because a project has one root). The scenes are the same files; film.css lays
// them out again for the lower one.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
fs.rmSync(path.join(here, 'feed'), {recursive: true, force: true})
fs.mkdirSync(path.join(here, 'feed'))
for (const x of ['compositions', 'assets', 'hyperframes.json']) fs.cpSync(path.join(here, x), path.join(here, 'feed', x), {recursive: true})

for (const x of fs.readdirSync(path.join(here, 'feed/compositions'))) {
  const p = path.join(here, 'feed/compositions', x)
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('data-height="1920"', 'data-height="1350"').replace('const feed = false', 'const feed = true'))
}

const LENGTH = 44
const SCENES = [['hook', 0, 8], ['sun', 8, 6], ['sunny', 14, 5], ['friends', 19, 7], ['areas', 26, 5], ['names', 31, 5], ['day', 36, 4], ['end', 40, 4]]
for (const [file, H] of [['index.html', 1920], ['feed/index.html', 1350]]) {
  fs.writeFileSync(path.join(here, file), `<!doctype html>
<!-- made by make-roots.mjs -->
<html lang="hu">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=${H}" />
    <script src="assets/made/gsap.min.js"></script>
    <script src="assets/made/names.js"></script>
    <style>
      html, body { margin: 0; width: 1080px; height: ${H}px; overflow: hidden; background: #f6f8fb; }
      #ground { position: absolute; left: 0; top: 0; width: 1080px; height: ${H}px; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${LENGTH}" data-width="1080" data-height="${H}">
      <canvas id="ground" width="1080" height="${H}" data-layout-ignore></canvas>
${SCENES.map(([id, start, length], i) => `      <div id="${id}" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${start}" data-duration="${length}" data-track-index="1" data-track-kind="graphics" data-width="1080" data-height="${H}" style="z-index: ${i + 1}"></div>`).join('\n')}
      <audio id="sound" class="clip" data-start="0" data-duration="${LENGTH}" data-track-index="2" data-volume="1" src="assets/made/sound.wav"></audio>
    </div>
    <script>
      // Quiet height lines behind everything: a drawing, not a real place. A function of the film's time alone.
      const H = ${H}, STEP = 24, g = document.getElementById("ground").getContext("2d"), film = { t: 0 };
      const height = (x, y, k) => Math.sin(x * 0.0031 + 1.3) + 0.9 * Math.sin(y * 0.0023 - x * 0.0012 + k) + 0.6 * Math.sin((x + y) * 0.0041 + 2);
      const draw = () => {
        const k = film.t * 0.05;
        g.fillStyle = "#f6f8fb"; g.fillRect(0, 0, 1080, H); g.beginPath();
        for (let l = -2.2; l < 2.4; l += 0.26) for (let x = 0; x < 1080; x += STEP) for (let y = 0; y < H; y += STEP) {
          const p = [[x, y], [x + STEP, y], [x + STEP, y + STEP], [x, y + STEP]], v = p.map((q) => height(q[0], q[1], k) - l), cut = [];
          for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; if (v[i] < 0 !== v[j] < 0) { const f = v[i] / (v[i] - v[j]); cut.push([p[i][0] + (p[j][0] - p[i][0]) * f, p[i][1] + (p[j][1] - p[i][1]) * f]); } }
          if (cut.length > 1) { g.moveTo(...cut[0]); g.lineTo(...cut[1]); }
        }
        g.strokeStyle = "#d9e1ee"; g.lineWidth = 2; g.stroke();
      };
      draw();
      const tl = gsap.timeline({ paused: true });
      tl.to(film, { t: ${LENGTH}, duration: ${LENGTH}, ease: "none", onUpdate: draw }, 0);
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`)
}
