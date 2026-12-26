// Puts the film together: node video/terkep/render.mjs [--at 3,12.5,40 | --out FILE.mp4 [--sound FILE.wav]] [--fps 30]
// --at writes single pictures into video/renders/. Prints the reading time of every line.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const {chromium} = createRequire(import.meta.url)('playwright')
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d }
const root = fileURLToPath(new URL('..', import.meta.url)), renders = path.join(root, 'renders'), FPS = +arg('--fps', '30')
fs.mkdirSync(renders, {recursive: true})
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2'}
const server = http.createServer((q, r) => {
  const f = path.join(root, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)))
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return }
  r.writeHead(200, {'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream'}); fs.createReadStream(f).pipe(r)
}).listen(0)
const takes = {}
for (const d of fs.readdirSync(path.join(root, 'footage')).filter(d => d.endsWith('-frames'))) {
  const n = d.slice(0, -7), json = path.join(root, 'footage', `${n}.json`), about = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json)) : {}
  takes[n] = {frames: fs.readdirSync(path.join(root, 'footage', d)).length, fps: about.fps ?? 30, taps: about.taps ?? [], marks: about.marks ?? {}}
}
const browser = await chromium.launch()
const open = async () => {
  const p = await browser.newPage({viewport: {width: 1080, height: 1920}})
  p.on('console', m => m.type() === 'error' && console.error(m.text())); p.on('pageerror', e => console.error(e.message))
  await p.goto(`http://localhost:${server.address().port}/terkep/index.html`)
  return [p, await p.evaluate(t => film.open(t), takes)]
}
const [first, about] = await open()
fs.writeFileSync(path.join(renders, 'terkep.json'), JSON.stringify(about, null, 1))
for (const b of about.beats) console.log(`${b.at.toFixed(1).padStart(6)} s  ${b.len.toFixed(1)} s on screen, ${b.read.toFixed(1)} needed, ${b.chars} letters, card to ${196 + b.card}  ${b.h.replace('\n', ' ')}`)
console.log(`${about.length.toFixed(1)} s in all`)
if (arg('--at')) {
  for (const t of arg('--at').split(',')) { await first.evaluate(t => film.seek(t), +t); await first.screenshot({path: path.join(renders, `at-${t}.jpg`), type: 'jpeg', quality: 90}) }
} else if (arg('--out')) {
  const N = Math.round(about.length * FPS), W = 4, dir = path.join(renders, 'frames')
  fs.rmSync(dir, {recursive: true, force: true}); fs.mkdirSync(dir)
  const pages = [first, ...(await Promise.all(Array.from({length: W - 1}, open))).map(x => x[0])]
  await Promise.all(pages.map(async (p, w) => {
    for (let i = Math.floor(N * w / W); i < Math.floor(N * (w + 1) / W); i++) {
      await p.evaluate(t => film.seek(t), i / FPS)
      await p.screenshot({path: path.join(dir, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 94})
    }
  }))
  const sound = arg('--sound') ? ['-i', arg('--sound'), '-c:a', 'aac', '-b:a', '192k', '-shortest'] : []
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%05d.jpg'), ...sound, '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', arg('--out')])
  fs.rmSync(dir, {recursive: true})
}
await browser.close(); server.close()
