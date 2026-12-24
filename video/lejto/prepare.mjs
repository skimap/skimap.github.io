// Makes what scenes 1 to 4 of the third cut are made from, in lejto/assets/ (never committed): fonts, GSAP, the app's
// pictures from the takes `dive` and `route` (film.mjs --size 1620x2880 --keep), and the sound.
//   node video/lejto/prepare.mjs        after node video/prepare.mjs, which fetches GSAP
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
const last = shot => fs.readdirSync(path.join(video, 'footage', `${shot}-frames`)).length - 1

/** `seconds` of a take in which picture `key` comes at second `at`; its first and last pictures stand before and after. */
function clip(out, shot, seconds, key, at) {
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
clip('route', 'route', 11, route, 32.17 - 27.4)
// The recorded instruments: VSCO 2 Community Edition, CC0. Only the folders that the music uses.
const vsco = path.join(video, 'footage/vsco'), git = (...a) => execFileSync('git', ['-C', vsco, ...a], {stdio: 'inherit'})
if (!fs.existsSync(vsco)) {
  execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', 'https://github.com/sgossner/VSCO-2-CE', vsco], {stdio: 'inherit'})
  git('sparse-checkout', 'set', '--no-cone', ...['Strings/Violin Section/susVib', 'Strings/Viola Section/susvib', 'Strings/Viola Section/spic', 'Strings/Cello Section/susvib', 'Strings/Cello Section/spic',
    'Strings/Solo Contrabass/SusVib', 'Strings/Solo Contrabass/Pizz', 'Strings/Harp', 'Percussion/Marimba', 'Brass/F Horn/sus', 'VSCO 1 Percussion/drums/bass', 'VSCO 1 Percussion/drums/tenor/tenor_lower', 'VSCO 1 Percussion/varMetal/Cymbals/susp'].map(d => `/${d}/`))
  git('checkout')
}
execFileSync('python3', [path.join(here, 'score.py'), vsco, path.join(made, 'sound.wav'), process.argv[2] ?? 'orchestra'])
