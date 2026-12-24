// Puts the four clips together, each a small HyperFrames project in video/clips/out/<name>/ (never committed):
//   [PYTHON=python3] node video/clips/build.mjs [sun friends signal day]    after the takes (README.md), and node video/lejto/prepare.mjs
// The music comes from score.py, with a sound for every touch, as loud as the long film.
import {execFileSync, spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {CLIPS, CLOSE, L} from './clips.mjs'

const here = fileURLToPath(new URL('.', import.meta.url)), lejto = path.join(here, '../lejto'), footage = path.join(here, '../footage')
const css = /<style>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(lejto, 'index.html'), 'utf8'))[1]
const names = process.argv.slice(2)

for (const name of names.length ? names : Object.keys(CLIPS)) {
  const clip = CLIPS[name], out = path.join(here, 'out', name), made = path.join(out, 'assets/made')
  fs.mkdirSync(made, {recursive: true})
  fs.cpSync(path.join(lejto, 'assets/fonts'), path.join(out, 'assets/fonts'), {recursive: true})
  fs.copyFileSync(path.join(lejto, 'assets/made/gsap.min.js'), path.join(made, 'gsap.min.js'))
  fs.copyFileSync(path.join(lejto, 'hyperframes.json'), path.join(out, 'hyperframes.json'))
  for (const f of ['world.js', 'kit.js']) fs.copyFileSync(path.join(lejto, f), path.join(out, f))
  fs.copyFileSync(path.join(here, 'clip.js'), path.join(out, 'clip.js'))
  const touches = []
  const windows = clip.windows.map((w, i) => {
    const id = `win${i}`, info = JSON.parse(fs.readFileSync(path.join(footage, `${w.take}.json`), 'utf8')), k = 1080 / info.size[0], dir = path.join(footage, `${w.take}-frames`)
    const take = {tap: info.taps.map(t => t.frame), last: info.frames - 1}, points = w.run(take)
    const until = clip.windows[i + 1] ? clip.windows[i + 1].from + 1.3 : CLOSE + 1, start = Math.max(0, w.from - 0.1), n = Math.ceil((until - start) * 30)
    const picture = s => { if (s <= points[0][0]) return points[0][1]; for (let j = 1; j < points.length; j++) if (s <= points[j][0]) { const [a, f] = points[j - 1], [b, g] = points[j]; return f + (g - f) * (s - a) / (b - a) } return points.at(-1)[1] }
    const list = path.join(made, `${id}.txt`)
    fs.writeFileSync(list, Array.from({length: n}, (_, j) => `file '${path.join(dir, `${String(Math.max(0, Math.min(take.last, Math.round(picture(start + j / 30))))).padStart(5, '0')}.jpg`)}'\nduration ${1 / 30}`).join('\n'))
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-r', '30', '-frames:v', String(n), '-c:v', 'libx264', '-crf', '13', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', path.join(made, `${id}.mp4`)])
    fs.rmSync(list)
    const spot = j => { const t = info.taps[j]; return [Math.round(t.x * k), Math.round(t.y * k)] }
    for (const [when, j, end, j2] of w.touch) touches.push([id, when, ...spot(j), ...(end ? [...spot(j2), end - when] : [])])
    return {id, from: w.from, cam: w.cam, who: w.who, start, seconds: n / 30, height: Math.round(info.size[1] * k)}
  })
  const wav = path.join(made, 'sound.wav'), taps = clip.windows.flatMap(w => w.touch).filter(t => !t[2]).map(t => +((t[0] - 0.45) / 0.675).toFixed(3))
  execFileSync(process.env.PYTHON ?? 'python3', ['score.py', '../footage/vsco', wav, clip.bars.join(), taps.join()], {cwd: lejto})
  const loud = +/I:\s+(-[\d.]+) LUFS(?![\s\S]*I:)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'ebur128', '-f', 'null', '-'], {encoding: 'utf8'}).stderr)[1]
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', `volume=${(-15.4 - loud).toFixed(2)}dB`, `${wav}.wav`]); fs.renameSync(`${wav}.wav`, wav)
  const say = (id, lines, label = '', cls = '') => `      <div class="say" id="${id}"><h1 class="line ${cls}">${lines.map(l => `<span class="row"><span>${l}</span></span>`).join('')}</h1>${label ? `<div class="label">${label}</div>` : ''}</div>`
  fs.writeFileSync(path.join(out, 'def.js'), `window.CLIP = ${JSON.stringify({name, L, CLOSE, colour: clip.colour, windows, words: clip.words.map(w => w.slice(0, 2)), touches})}\n`)
  fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html>
<html lang="hu">
  <head>
    <meta charset="UTF-8" />
    <title>${clip.title}</title>
    <meta name="viewport" content="width=1080, height=1920" />
    <script src="assets/made/gsap.min.js"></script>
    <script src="world.js"></script>
    <style>${css}
      #site { position: absolute; left: 120px; top: 222px; font-size: 40px; font-weight: 700; letter-spacing: -0.01em; color: #1f6fe0; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${L}" data-width="1080" data-height="1920">
      <canvas id="back" width="1080" height="1920" data-layout-ignore></canvas>
${windows.map((w, i) => `      <div class="app" id="${w.id}" data-layout-allow-overflow><div class="win w"><div class="cam"><video id="${w.id}-clip" class="clip" style="height: ${w.height}px" data-start="${w.start.toFixed(3)}" data-duration="${w.seconds.toFixed(3)}" data-track-index="${1 + i % 2}" src="assets/made/${w.id}.mp4" muted playsinline></video></div></div></div>`).join('\n')}
      <canvas id="front" width="1080" height="1920" data-layout-ignore></canvas>
      <div id="site">siterkep.hu · ${clip.topic}</div>
${say('hook', clip.hook)}
${clip.words.map(([, , a, b, label, cls], i) => say(`w${i}`, [a, b], label, cls)).join('\n')}
${say('end', ['siterkep.hu'], 'Ingyenes. Telepíteni nem muszáj.', 'site')}
      <audio id="sound" class="clip" data-start="0" data-duration="${L}" data-track-index="9" data-volume="1" src="assets/made/sound.wav"></audio>
    </div>
    <script src="def.js"></script>
    <script src="kit.js"></script>
    <script src="clip.js"></script>
  </body>
</html>
`)
  console.log(`${name}: ${out}`)
}
