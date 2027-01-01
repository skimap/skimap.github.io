// Makes the two pictures, Hungarian and English (DIR/en), of each ski area in TODO (tools/area_pictures.py) from the live map, for the page that a shared link
// shows in a chat. It only reads the live site:
//   node e2e/area-pictures.mjs TODO DIR [--site http://localhost:4173]
// CHROME names the browser to use instead of Playwright's own.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'

const need = createRequire(import.meta.url)
const {chromium} = (() => { try { return need('playwright') } catch { return need('playwright-core') } })()
const [todo, dir] = process.argv.slice(2)
const at = process.argv.indexOf('--site')
const site = at > 0 ? process.argv[at + 1] : 'https://siterkep.hu'
const areas = JSON.parse(fs.readFileSync(todo, 'utf8'))
fs.mkdirSync(path.join(dir, 'en'), {recursive: true})

// 1200 x 630 in the end, with letters that can be read in the small picture of a chat
const SIZE = {width: 800, height: 420}, TEXT_W = 290
const drawn = page => page.waitForFunction(() => window.__map?.getLayer('segment-ground') && window.__map.areTilesLoaded() && !window.__map.isMoving(), null, {timeout: 60000})

async function open(browser) {
  const page = await (await browser.newContext({viewport: SIZE, deviceScaleFactor: 1.5, locale: 'en-US', colorScheme: 'light', serviceWorkers: 'block'})).newPage()
  await page.route('**/*', r => r.request().method() === 'GET' ? r.continue() : r.abort())
  await page.goto(`${site}/#12/47.2/12.68`)
  await drawn(page)
  await page.evaluate(textW => {
    // Only the map stays: everything beside the path down to its canvas goes.
    for (let el = document.querySelector('.maplibregl-canvas'); el && el !== document.body; el = el.parentElement)
      for (const s of el.parentElement.children) if (s !== el && s.tagName !== 'STYLE') s.style.setProperty('display', 'none', 'important')
    const box = document.createElement('div')
    box.innerHTML = `
      <div style="position:fixed;inset:0;background:linear-gradient(90deg,#fff 0,#fff ${textW - 10}px,rgba(255,255,255,0) ${textW + 90}px)"></div>
      <div style="position:fixed;left:30px;top:0;bottom:0;width:${textW - 30}px;display:flex;flex-direction:column;justify-content:center;color:#14181f">
        <div id="area-name" style="line-height:1.08;font-weight:800;letter-spacing:-.02em"></div>
        <div id="area-runs" style="font-size:21px;line-height:1.25;font-weight:500;margin-top:14px;color:#3b4454"></div>
        <div style="font-size:23px;font-weight:800;margin-top:18px;color:#0b4fb3">siterkep.hu</div>
      </div>
      <div style="position:fixed;right:8px;bottom:6px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.85);font-size:11px;color:#14181f">© OpenStreetMap</div>`
    document.body.append(box)
  }, TEXT_W)
  return page
}

/** The marks of whole ski areas: this one has its name beside the map. */
const hideMarks = page => page.evaluate(() => {
  for (const l of window.__map.getStyle().layers) if (/^(ski-areas|resort-names)/.test(l.id)) window.__map.setLayoutProperty(l.id, 'visibility', 'none')
})

/** Where the area is: a place that nobody has recorded has it in its card (tools/area_cards.py). */
async function boxOf(area) {
  if (area.box) return area.box
  const res = await fetch(area.card)
  if (!res.ok) throw new Error(`card ${res.status}`)
  return (await res.json()).box
}

/** The words beside the map. */
const write = (page, name, text) => page.evaluate(({name, text}) => {
  document.getElementById('area-runs').textContent = text
  const el = document.getElementById('area-name')
  el.textContent = name.replace(/([/-])(?=\S)/g, '$1\u200b')
  for (let px = 44; px >= 22; px -= 2) {
    el.style.fontSize = `${px}px`
    if (el.scrollWidth <= el.clientWidth && el.offsetHeight <= 230) break
  }
}, {name, text})

async function picture(page, area) {
  const box = await boxOf(area)
  await hideMarks(page)
  await page.evaluate(({box, textW}) => {
    const [w, s, e, n] = box
    window.__map.fitBounds([[w, s], [e, n]], {padding: {left: textW + 20, right: 15, top: 15, bottom: 15}, maxZoom: 15, duration: 0})
  }, {box, textW: TEXT_W})
  await page.waitForTimeout(300)
  await drawn(page)
  await hideMarks(page) // again: at the first picture the app may still have been adding layers
  await page.waitForTimeout(1500) // names fade in
  const {runs, card} = area, en = `${card ? 'Estimated' : 'Measured'} steepness of ${runs}\u00a0run${runs === 1 ? '' : 's'}`
  for (const [folder, name, text] of [['', area.name, `${runs} pálya ${card ? 'becsült' : 'mért'} meredeksége`], ['en', area.name_en ?? area.name, en]]) {
    await write(page, name, text)
    await page.screenshot({path: path.join(dir, folder, `${area.address}.jpg`), type: 'jpeg', quality: 82})
  }
}

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  ...(process.env.CHROME ? {executablePath: process.env.CHROME} : {}),
})
let failed = 0
try {
  let page = null
  for (const area of areas) {
    try {
      page ??= await open(browser)
      await picture(page, area)
      console.log(area.address)
    } catch (e) { // the others are still made; this one is tried again after the next build
      failed++
      console.log(`${area.address}: ${String(e.message).split('\n')[0]}`)
      await page?.context().close().catch(() => {})
      page = null
    }
  }
} finally { await browser.close() }
if (failed) console.log(`${failed} of ${areas.length} pictures failed`)
process.exit(failed && failed === areas.length ? 1 : 0)
