// Makes what the third cut is made from, in lejto/assets/ (never committed): fonts, GSAP, the app's
// pictures from the takes (README.md says which, and at what size), and the sound.
//   node video/lejto/prepare.mjs [sun sunny sound]        only these clips, or all; after node video/prepare.mjs, which fetches GSAP
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url)), video = path.dirname(path.resolve(here)), made = path.join(here, 'assets/made')
fs.mkdirSync(made, {recursive: true})
fs.cpSync(path.join(video, 'assets/fonts'), path.join(here, 'assets/fonts'), {recursive: true})
fs.copyFileSync(path.join(video, 'assets/made/gsap.min.js'), path.join(made, 'gsap.min.js'))
const frame = (shot, i) => path.join(video, 'footage', `${shot}-frames`, `${String(i).padStart(5, '0')}.jpg`)
const taps = shot => JSON.parse(fs.readFileSync(path.join(video, 'footage', `${shot}.json`), 'utf8')).taps.map(t => t.frame)
const only = process.argv.slice(2), skip = out => only.length > 0 && !only.includes(out)
const last = shot => fs.readdirSync(path.join(video, 'footage', `${shot}-frames`)).length - 1

/** `seconds` of a take in which picture `key` comes at second `at`; its first and last pictures stand before and after. */
function clip(out, shot, seconds, key, at) {
  if (skip(out)) return
  const txt = path.join(made, `${out}.txt`), n = Math.round(seconds * 30)
  fs.writeFileSync(txt, Array.from({length: n}, (_, i) => `file '${frame(shot, Math.max(0, Math.min(last(shot), key + i - Math.round(at * 30))))}'\nduration ${1 / 30}`).join('\n'))
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', txt, '-r', '30', '-frames:v', String(n),
    '-c:v', 'libx264', '-crf', '13', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', path.join(made, `${out}.mp4`)])
  fs.rmSync(txt)
}
const [dive] = taps('dive'), [route] = taps('route')
fs.copyFileSync(frame('dive', 0), path.join(made, 'area.jpg'))
fs.copyFileSync(frame('dive', dive - 1), path.join(made, 'near.jpg'))
clip('dive', 'dive', 9.1, dive, 16.65 - 11.2) // the finger lands on the bar
clip('route', 'route', 12, route, 32.17 - 27.4)
/** A take run through these points: [second of the clip, picture of the take]; between two of them it moves evenly. */
function run(out, shot, seconds, points) {
  if (skip(out)) return
  const txt = path.join(made, `${out}.txt`), n = Math.round(seconds * 30), end = last(shot)
  const pic = s => { if (s <= points[0][0]) return points[0][1]; for (let i = 1; i < points.length; i++) if (s <= points[i][0]) { const [a, f] = points[i - 1], [b, g] = points[i]; return f + (g - f) * (s - a) / (b - a) } return points.at(-1)[1] }
  fs.writeFileSync(txt, Array.from({length: n}, (_, i) => `file '${frame(shot, Math.max(0, Math.min(end, Math.round(pic(i / 30)))))}'\nduration ${1 / 30}`).join('\n'))
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', txt, '-r', '30', '-frames:v', String(n),
    '-c:v', 'libx264', '-crf', '13', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', path.join(made, `${out}.mp4`)])
  fs.rmSync(txt)
}
// Scenes 5 to 10; bar(k, beat) is where the music is (film2.js).
const bar = (k, beat = 0) => 0.45 + 2.7 * k + 0.675 * beat, [sunny] = taps('sunny'), [ride] = taps('ride'), off = taps('offline'), pals = taps('friends'), [add] = taps('add')
run('sun', 'sun', 6.8, [[bar(15, 1.2) - 40.9, 15], [bar(16, 3) - 40.9, 135], [6.8, 179]])
clip('sunny', 'sunny', 6.8, sunny, bar(17, 3) - 46.3)
clip('ride', 'ride', 3.4, ride, bar(21, 3) - 57.1)
run('ride2', 'ride', 3.0, [[0, 70], [3, 160]])
const saved = last('offline') - 120 - 36 // the take ends with a rest of 1.2 s and four seconds without a network
run('offline', 'offline', 9.5, [[bar(24, 1.2) - 65.2, off[0] - 3], [bar(24, 2) - 65.2, off[1]], [bar(25) - 65.2, off[2]], [bar(25, 1.6) - 65.2, saved], [bar(25, 2.8) - 65.2, saved + 34], [bar(25, 2.8) - 65.16, saved + 37], [9.4, last('offline')]])
run('friends', 'friends', 11.9, [[bar(28, 1) - 74, 3], [bar(28, 1) - 73.3, pals[0]], [bar(28, 3) - 73.3, pals[1]], [bar(29, 3.6) - 73.3, pals[2]], [11, last('friends')]])
run('add', 'add', 12.2, [[0, 0], [bar(39) - 103.04, 20], [bar(39) - 103, 37], [bar(40, 1) - 103, add], [12, last('add')]])
run('areas', 'areas', 6.5, [[0, 24], [0.9, 26], [5.6, last('areas')]])
const inst = taps('install')
run('install', 'install', 6.6, [[bar(47, 1.6) - 127.2, inst[0]], [bar(47, 3.2) - 127.2, inst[1]], [bar(48, 0.8) - 127.2, inst[2] - 1]]) // it stays on the button: what it opens is the browser's
// Where and when the screen is touched, for the marks: [window, second of the film, x, y (, x and y at the end, seconds of a drag)]
const spots = shot => { const j = JSON.parse(fs.readFileSync(path.join(video, 'footage', `${shot}.json`), 'utf8')); return j.taps.map(t => [Math.round(t.x * 1080 / j.size[0]), Math.round(t.y * 1080 / j.size[0])]) }
const touch = (id, when, i = 0) => [id, +when.toFixed(3), ...spots(id)[i]]
fs.writeFileSync(path.join(made, 'touches.js'), `window.TOUCHES = ${JSON.stringify([
  touch('dive', 16.65), touch('route', 32.17), [...touch('sun', bar(15, 1.2)), ...spots('sun')[1], +(bar(16, 3) - bar(15, 1.2)).toFixed(3)], touch('sunny', bar(17, 3)), touch('ride', bar(21, 3)),
  touch('offline', bar(24, 1.2)), touch('offline', bar(24, 2), 1), touch('offline', bar(25), 2), touch('friends', bar(28, 1)), touch('friends', bar(28, 3), 1), touch('friends', bar(29, 3.6), 2),
  touch('add', bar(40, 1)), touch('install', bar(47, 1.6)), touch('install', bar(47, 3.2), 1), touch('install', bar(48, 2.6), 2),
])}\n`)
fs.copyFileSync(frame('resort', last('resort')), path.join(made, 'resort.jpg'))
fs.copyFileSync(path.join(video, '../frontend/public/apple-touch-icon.png'), path.join(made, 'icon.png'))
// The recorded instruments: VSCO 2 Community Edition, CC0. Only the folders that the music uses.
const vsco = path.join(video, 'footage/vsco'), git = (...a) => execFileSync('git', ['-C', vsco, ...a], {stdio: 'inherit'})
if (!fs.existsSync(vsco)) {
  execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', 'https://github.com/sgossner/VSCO-2-CE', vsco], {stdio: 'inherit'})
  git('sparse-checkout', 'set', '--no-cone', ...['Strings/Violin Section/susVib', 'Strings/Viola Section/susvib', 'Strings/Cello Section/susvib', 'Strings/Cello Section/spic',
    'Strings/Solo Contrabass/SusVib', 'Strings/Harp', 'Percussion/Marimba', 'VSCO 1 Percussion/drums/bass'].map(d => `/${d}/`))
  git('checkout')
}
if (!skip('sound')) execFileSync('python3', [path.join(here, 'score.py'), vsco, path.join(made, 'sound.wav')])
