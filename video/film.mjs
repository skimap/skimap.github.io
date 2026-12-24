// Films the real app, one picture per frame, so that slow drawing on this machine never shows:
//   node video/film.mjs --shot hook [--site https://siterkep.hu] [--size 1080x1920] [--fps 60] [--rough] [--token T] [--gpx FILE]
//   --profile DIR: a browser that already saved the area, made by video/save-area.mjs; the shots without a network need it
//   --resorts FILE: the ski areas from this file, for a map build that is not out yet; film again when it is
// Writes video/footage/<shot>.mp4 and <shot>.json (where and when the screen was tapped).
//
// The page's clock is stopped and moved on by one frame at a time. MapLibre, timers and requestAnimationFrame all read
// that clock; CSS movements are set to the same time by hand. The app's own movements therefore run at their own speed.
// Only GET requests leave the page, so nothing is ever added to a live server. The shots are in video/shots.mjs.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {SHOTS} from './shots.mjs'

const {chromium} = createRequire(import.meta.url)('playwright')
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback }
const name = arg('--shot')
const shot = SHOTS[name]
if (!shot) { console.error(`--shot one of: ${Object.keys(SHOTS).join(', ')}`); process.exit(2) }
const rough = process.argv.includes('--rough')
const site = arg('--site', 'https://siterkep.hu').replace(/\/$/, '')
const [W, H] = arg('--size', '1080x1920').split('x').map(Number)
const PHONE = 360 // the width of the phone, in CSS pixels
const FPS = rough ? 10 : +arg('--fps', '30') // 60 for a moment that the film plays at half speed
const scale = W / PHONE / (rough ? 2 : 1)

const footage = fileURLToPath(new URL('footage/', import.meta.url))
const frames = path.join(footage, `${name}-frames`)
fs.rmSync(frames, {recursive: true, force: true})
fs.mkdirSync(frames, {recursive: true})

const token = arg('--token')
if (shot.local && !/localhost|127\.0\.0\.1/.test(site)) { console.error('this shot adds something: film it on this machine, see local_servers.py'); process.exit(2) }

const launch = {env: {...process.env, LANG: 'hu_HU.UTF-8', LANGUAGE: 'hu'}, args: ['--lang=hu-HU', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']}
const look = {
  viewport: {width: PHONE, height: Math.round(H * PHONE / W)}, deviceScaleFactor: scale, isMobile: true, hasTouch: true,
  locale: 'hu-HU', timezoneId: 'Europe/Budapest', colorScheme: 'light', serviceWorkers: shot.saved ? 'allow' : 'block', ...shot.context,
}
if (shot.saved && !arg('--profile')) { console.error('this shot needs an area saved before: video/save-area.mjs, then --profile DIR'); process.exit(2) }
const browser = arg('--profile') ? null : await chromium.launch(launch)
const context = browser ? await browser.newContext(look) : await chromium.launchPersistentContext(arg('--profile'), {...launch, ...look})
const local = u => ['localhost', '127.0.0.1'].includes(new URL(u).hostname)
await context.route('**/*', r => r.request().method() === 'GET' || local(r.request().url()) ? r.continue() : r.abort())
// A site on this machine gets the same forecast as the live one.
await context.route(u => local(u.href) && u.pathname === '/forecast', async r => {
  const u = new URL(r.request().url())
  await r.fulfill({response: await r.fetch({url: `https://live.siterkep.hu/forecast${u.search}`, headers: {}}), headers: {'content-type': 'application/json', 'access-control-allow-origin': '*'}})
})
if (arg('--resorts')) await context.route(/\/resorts\.json$/, r => r.fulfill({path: arg('--resorts'), headers: {'access-control-allow-origin': '*', 'content-type': 'application/json'}}))
await context.addInitScript(() => { try { if (!location.search.includes('first')) localStorage.setItem('skimap.welcomed', '1') } catch { /* fine */ } })
if (shot.init) await context.addInitScript(shot.init)
if (token) await context.addInitScript(t => localStorage.setItem('skimap.day.token', t), token)
const page = await context.newPage()
// CSS movements have a timeline of their own, in real time: it stands still, and step() moves each one on.
const cdp = await context.newCDPSession(page)
await cdp.send('Animation.enable')
page.on('pageerror', e => console.error('page error:', e.message))
const start = new Date(shot.at ?? Date.now()).getTime()
await page.clock.install({time: start}) // it runs until hold() stops it

let n = 0, now = 0
const taps = []

/** The page loads by itself; from here on its clock moves only when step() says so. */
const hold = async () => {
  await page.waitForFunction(() => window.__map?.isStyleLoaded(), null, {timeout: 40000})
  // Far enough ahead that a busy machine is not past it when the call arrives.
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5000)
  await cdp.send('Animation.setPlaybackRate', {playbackRate: 0})
}
/** Lets the network and the map's workers catch up while the page's clock stands still. */
const settle = async (ms = 6000) => {
  // Without a network, tiles beyond the saved area never come: what is on the phone is there at once.
  const until = Date.now() + (shot.saved ? Math.min(ms, 900) : ms)
  while (Date.now() < until) {
    if (await page.evaluate(() => { try { return !window.__map || window.__map.areTilesLoaded() } catch { return false } })) return
    await page.waitForTimeout(40)
  }
}
/** Moves the page's clock on, CSS movements with it. */
const step = async ms => {
  await page.clock.runFor(ms)
  now += ms
  await page.evaluate(t => {
    const seen = (window.__film ??= new Map())
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) { seen.set(a, t); a.pause() }
      const at = t - seen.get(a), end = a.effect?.getComputedTiming().endTime ?? 0
      if (at >= end) a.finish(); else a.currentTime = at
    }
  }, now)
}
/** Films this many seconds. */
const roll = async s => {
  for (let i = 0; i < Math.round(s * FPS); i++) {
    await step(1000 / FPS)
    await settle()
    await page.screenshot({path: path.join(frames, `${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95})
  }
}
/** Keeps only the last seconds of what was filmed so far: for a wait whose end nobody knows. */
const cut = s => {
  const drop = Math.max(0, n - Math.round(s * FPS)), file = i => path.join(frames, `${String(i).padStart(5, '0')}.jpg`)
  for (let i = 0; i < n; i++) i < drop ? fs.rmSync(file(i)) : fs.renameSync(file(i), file(i - drop))
  n -= drop
}
/** Lets this many seconds pass without filming. */
const wait = async s => { for (let i = 0; i < s * 10; i++) { await step(100); if (i % 5 === 4) await settle(1500) } await settle(15000) }
const mark = (x, y) => { taps.push({frame: n, x: x * W / PHONE, y: y * W / PHONE}) }
const tapAt = async (x, y) => { mark(x, y); await page.touchscreen.tap(x, y) }
const tap = async locator => { const b = await locator.boundingBox({timeout: 5000}); await tapAt(b.x + b.width / 2, b.y + b.height / 2) }
const spot = (lat, lon) => page.evaluate(([la, lo]) => window.__map.project([lo, la]), [lat, lon])

try {
  await page.goto(site + shot.open)
  await hold()
  await wait(3)
  await shot.film({page, roll, wait, cut, tap, tapAt, mark, spot, fps: FPS, file: arg('--gpx')})
} catch (e) {
  await page.screenshot({path: path.join(footage, `${name}-failed.png`)}).catch(() => {})
  throw e
} finally { await (browser ?? context).close() }

const out = path.join(footage, `${name}.mp4`)
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%05d.jpg'),
  '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-g', String(FPS), out])
fs.writeFileSync(path.join(footage, `${name}.json`), JSON.stringify({site, size: [W, H], fps: FPS, frames: n, taps}, null, 1))
if (!process.argv.includes('--keep')) fs.rmSync(frames, {recursive: true})
console.log(`${out}: ${n} frames, ${(n / FPS).toFixed(1)} s`)
