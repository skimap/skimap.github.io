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
const LINK = 'https://tiles.siterkep.hu/t/siarena-vibe-park.jpg'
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
const [route] = taps('route'), [dive] = taps('dive')
fs.copyFileSync(frame('dive', 0), path.join(made, 'area.jpg'))
fs.copyFileSync(frame('dive', dive - 1), path.join(made, 'near.jpg'))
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
// bar(k, beat) is where the music is (film2.js); every number after a minus is the second at which the clip starts (index.html).
const bar = (k, beat = 0) => 0.45 + 2.7 * k + 0.675 * beat, [sunny] = taps('sunny'), [ride] = taps('ride'), off = taps('offline'), pals = taps('friends'), [add] = taps('add'), town = taps('town')
run('dive', 'dive', 9.6, [[0, 30], [0.5, 60], [2.2, 126], [bar(6) - 13.9, dive], [bar(6) - 13.9 + 3, last('dive')]]) // the flight, and the finger lands on the bar
clip('route', 'route', 14.7, route, bar(34, 3) + 0.02 - 86.8)
run('town', 'town', 12, [[bar(19) - 49.04, town[0] - 1], [bar(19) - 49, town[0]], [bar(20, 3) - 49, town[1] - 12], [bar(21) - 49, town[1]], [bar(21) + 4.3 - 49, last('town')]])
const [chip, open, pull, end] = taps('page')
run('page', 'page', 12, [[bar(22, 2.2) - 59.84, chip - 1], [bar(22, 2.2) - 59.8, chip], [bar(22, 2.2) - 56.9, chip + 87], [bar(24, 2) - 59.84, open - 1], [bar(24, 2) - 59.8, open], [bar(24, 2) - 59.8 + (last('page') - open) / 30, last('page')]])
run('sun', 'sun', 9.5, [[bar(40, 1.2) - 108.4, taps('sun')[0]], [bar(42, 3) - 108.4, taps('sun')[1]], [9.5, last('sun')]]) // the drag runs at its own speed: a picture shown twice would look jerky
clip('sunny', 'sunny', 6.8, sunny, bar(43, 3) - 116.5)
clip('ride', 'ride', 3.4, ride, bar(37, 3) - 100.3)
run('ride2', 'ride', 3.0, [[0, 70], [3, 160]])
const saved = last('offline') - 120 - 36 // the take ends with a rest of 1.2 s and four seconds without a network
run('offline', 'offline', 9.5, [[bar(29, 1.2) - 78.7, off[0] - 3], [bar(29, 2) - 78.7, off[1]], [bar(30) - 78.7, off[2]], [bar(30, 1.6) - 78.7, saved], [bar(30, 2.8) - 78.7, saved + 34], [bar(30, 2.8) - 78.66, saved + 37], [9.4, last('offline')]])
run('friends', 'friends', 11.9, [[bar(46, 1) - 122.6, 3], [bar(46, 1) - 121.9, pals[0]], [bar(46, 3) - 121.9, pals[1]], [bar(47, 3.6) - 121.9, pals[2]], [11, last('friends')]])
run('add', 'add', 11.9, [[0, 0], [bar(54) - 140.84, 20], [bar(54) - 140.8, 37], [bar(54, 3) - 140.8, add], [bar(54, 3) + 1.4 - 140.8, last('add')]])
// The windows of the shorter films (uploads.js, features.js; their own seconds), and the picture that a ski area's link shows
run('fly', 'dive', 6.8, [[0.5, 60], [2.4, 126], [2.6, dive - 1]])
if (fs.existsSync(path.join(video, 'footage/huts.json'))) { const [pin, way] = taps('huts'); run('huts', 'huts', 9.5, [[0, 0], [bar(33, 1) - bar(32) + 0.05, pin], [bar(33, 3.2) - bar(32) + 0.05, way], [bar(33, 3.2) - bar(32) + 0.05 + (last('huts') - way) / 30, last('huts')]]) }
if (!skip('link')) fs.writeFileSync(path.join(made, 'link.jpg'), Buffer.from(await (await fetch(LINK)).arrayBuffer()))
// Where and when the screen is touched, for the marks: [window, second of the film, x, y (, x and y at the end, seconds of a drag)]
const spots = shot => { const j = JSON.parse(fs.readFileSync(path.join(video, 'footage', `${shot}.json`), 'utf8')); return j.taps.map(t => [Math.round(t.x * 1080 / j.size[0]), Math.round(t.y * 1080 / j.size[0])]) }
const touch = (id, when, i = 0) => [id, +when.toFixed(3), ...spots(id)[i]]
fs.writeFileSync(path.join(made, 'touches.js'), `window.TOUCHES = ${JSON.stringify([
  touch('dive', bar(6)), touch('town', bar(19)), touch('town', bar(21), 1), touch('page', bar(22, 2.2)), touch('page', bar(24, 2), 1), [...touch('page', bar(24, 2) + (pull - open) / 30, 2), ...spots('page')[3], +((end - pull) / 30).toFixed(3)], touch('offline', bar(29, 1.2)), touch('offline', bar(29, 2), 1), touch('offline', bar(30), 2), touch('route', bar(34, 3) + 0.02), touch('ride', bar(37, 3)),
  [...touch('sun', bar(40, 1.2)), ...spots('sun')[1], +(bar(42, 3) - bar(40, 1.2)).toFixed(3)], touch('sunny', bar(43, 3)), touch('friends', bar(46, 1)), touch('friends', bar(46, 3), 1), touch('friends', bar(47, 3.6), 2), touch('add', bar(54, 3)),
])}\n`)
fs.copyFileSync(frame('resort', last('resort')), path.join(made, 'resort.jpg'))
fs.copyFileSync(path.join(video, '../frontend/public/apple-touch-icon.png'), path.join(made, 'icon.png'))
if (!skip('runs')) execFileSync('node', [path.join(here, 'runs.mjs')], {stdio: 'inherit'})
// The recorded instruments: VSCO 2 Community Edition, CC0. Only the folders that the music uses.
const vsco = path.join(video, 'footage/vsco'), git = (...a) => execFileSync('git', ['-C', vsco, ...a], {stdio: 'inherit'})
if (!fs.existsSync(vsco)) {
  execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', 'https://github.com/sgossner/VSCO-2-CE', vsco], {stdio: 'inherit'})
  git('sparse-checkout', 'set', '--no-cone', ...['Strings/Violin Section/susVib', 'Strings/Viola Section/susvib', 'Strings/Cello Section/susvib', 'Strings/Cello Section/spic',
    'Strings/Solo Contrabass/SusVib', 'Strings/Harp', 'Percussion/Marimba', 'VSCO 1 Percussion/drums/bass'].map(d => `/${d}/`))
  git('checkout')
}
if (!skip('sound')) execFileSync('python3', [path.join(here, 'score.py'), vsco, path.join(made, 'sound.wav')])
