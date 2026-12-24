// Makes what the film is cut from, in assets/made/ (never committed): the takes of film.mjs (--keep) with their first or
// last picture held, the still of the end, the sound, and GSAP.
//   node video/prepare.mjs
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url)), made = path.join(here, 'assets/made')
fs.mkdirSync(made, {recursive: true})
const frame = (shot, i) => path.join(here, 'footage', `${shot}-frames`, `${String(i).padStart(5, '0')}.jpg`)
const taps = shot => JSON.parse(fs.readFileSync(path.join(here, 'footage', `${shot}.json`), 'utf8')).taps.map(t => t.frame)
const count = shot => fs.readdirSync(path.join(here, 'footage', `${shot}-frames`)).length

/** `out` lasts `seconds`; picture `from` stands still for `hold` seconds, then it runs to `to`, which stands to the end.
 * `step`: take every step-th picture, 2 for a take of 60 a second at its true speed. */
function clip(out, shot, seconds, {from = 0, hold = 0, to = count(shot) - 1, step = 1}) {
  const n = Math.round(seconds * 30), h = Math.round(hold * 30)
  const list = Array.from({length: n}, (_, i) => `file '${frame(shot, Math.min(to, from + Math.max(0, i - h) * step))}'\nduration ${1 / 30}`).join('\n')
  const txt = path.join(made, `${out}.txt`)
  fs.writeFileSync(txt, list)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', txt, '-r', '30', '-frames:v', String(n),
    '-c:v', 'libx264', '-crf', '12', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-g', '15', path.join(made, `${out}.mp4`)])
  fs.rmSync(txt)
}
const [hookTap] = taps('hook'), [routeTap] = taps('route'), [addTap] = taps('add')
clip('hook', 'hook', 6, {hold: 2 - hookTap / 30}) // the finger lands at 2.0
clip('known', 'known', 4, {hold: 0.4})
clip('route', 'route', 6, {hold: 2 - routeTap / 30})
clip('missing', 'missing', 4, {})
// `add` is filmed with --fps 60: the day draws itself at half speed, the rest is at true speed.
clip('day', 'add', 8, {from: 82, hold: 0.4, to: addTap - 1})
clip('add', 'add', 4, {from: addTap - 6, hold: 0.9, step: 2})
fs.copyFileSync(frame('add', count('add') - 1), path.join(made, 'end.jpg'))
execFileSync('python3', [path.join(here, 'sound.py'), path.join(made, 'sound.wav'), '36', path.join(here, 'cues.json')])
if (!fs.existsSync(path.join(made, 'gsap.min.js'))) {
  execFileSync('npm', ['pack', 'gsap@3.15.0', '--silent'], {cwd: made})
  execFileSync('tar', ['xzf', 'gsap-3.15.0.tgz', 'package/dist/gsap.min.js'], {cwd: made})
  fs.renameSync(path.join(made, 'package/dist/gsap.min.js'), path.join(made, 'gsap.min.js'))
}
