// Makes public/share.jpg and, for links with /en, public/share-en.jpg: the picture Facebook and chat apps show for a shared link: the live map of the Kitzsteinhorn
// with the question the site answers. It only reads the live site. Run it again when the map's look changes, then look at it:
//   node e2e/share-picture.mjs
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'

const {chromium} = createRequire(import.meta.url)('playwright')

// --site http://localhost:4173: from a build on this machine, for a look that is not live yet
const at = process.argv.indexOf('--site')
const site = at > 0 ? process.argv[at + 1] : 'https://siterkep.hu'
const PICTURES = [
  ['share.jpg', 'Milyen meredek valójában?', 'Sípályák, felvett síelős napok alapján'],
  ['share-en.jpg', 'How steep is it really?', 'Ski slopes, measured from recorded ski days'],
]
const SIZE = {width: 1200, height: 630}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skimap-share-'))

const browser = await chromium.launch({args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']})
try {
  const page = await (await browser.newContext({viewport: SIZE, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block'})).newPage()
  await page.route('**/*', r => r.request().method() === 'GET' ? r.continue() : r.abort())
  await page.goto(site + '/#15.3/47.1982/12.6755')
  await page.waitForFunction(() => window.__map?.getLayer('segment-ground') && window.__map.areTilesLoaded() && !window.__map.isMoving(), null, {timeout: 90000})
  await page.waitForTimeout(3000) // names fade in
  await page.evaluate(() => {
    // Only the map stays: everything beside the path down to its canvas goes.
    for (let el = document.querySelector('.maplibregl-canvas'); el && el !== document.body; el = el.parentElement)
      for (const s of el.parentElement.children) if (s !== el && s.tagName !== 'STYLE') s.style.setProperty('display', 'none', 'important')
    const box = document.createElement('div')
    box.innerHTML = `
      <div style="position:fixed;inset:0;background:linear-gradient(90deg,#fff 0,#fff 34%,rgba(255,255,255,0) 52%)"></div>
      <div style="position:fixed;left:56px;top:0;bottom:0;width:500px;display:flex;flex-direction:column;justify-content:center;color:#14181f">
        <div id="title" style="font-size:84px;line-height:1.04;font-weight:800;letter-spacing:-.025em"></div>
        <div id="text" style="font-size:34px;line-height:1.25;font-weight:500;margin-top:26px;color:#3b4454"></div>
        <div style="font-size:38px;font-weight:800;margin-top:34px;color:#0b4fb3">siterkep.hu</div>
      </div>
      <div style="position:fixed;right:14px;bottom:10px;padding:2px 8px;border-radius:6px;background:rgba(255,255,255,.85);font-size:18px;color:#14181f">© OpenStreetMap</div>`
    document.body.append(box)
  })
  await page.evaluate(() => document.fonts.ready)
  for (const [file, title, text] of PICTURES) {
    await page.evaluate(([title, text]) => {
      document.getElementById('title').textContent = title
      document.getElementById('text').textContent = text
    }, [title, text])
    const png = path.join(dir, `${file}.png`), out = fileURLToPath(new URL(`../public/${file}`, import.meta.url))
    await page.screenshot({path: png})
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1200:630:flags=lanczos', '-q:v', '3', out])
    console.log(out, fs.statSync(out).size, 'bytes')
  }
} finally { await browser.close() }
fs.rmSync(dir, {recursive: true})
