// One picture per ski area for its own groups: "Hochkar, 8 pálya még hiányzik", with the numbers of the day.
//   node video/area-pictures.mjs [slug ...] [--site https://siterkep.hu] [--resorts resorts.json]
// The app makes them (the button "Kép készítése" on the area's page); this only presses it for every area that misses
// something. Writes video/renders/areas/<slug>.png and prints what each one says. --resorts: use this file in place of
// the live one, for a map build that is not out yet.
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'

const {chromium} = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1] }
const site = option('--site', 'https://siterkep.hu').replace(/\/$/, '')
const file = option('--resorts')
const out = fileURLToPath(new URL('renders/areas/', import.meta.url))
fs.mkdirSync(out, {recursive: true})

const TILES = 'https://tiles.siterkep.hu'
const doc = file ? JSON.parse(fs.readFileSync(file, 'utf8'))
  : await (await fetch(`${TILES}/${(await (await fetch(`${TILES}/latest.json`)).json()).resorts}`)).json()
const wanted = doc.resorts.filter(r => args.length ? args.includes(r.slug) : r.missing?.length)
if (!wanted.length) { console.error('no such ski area, or the live map build does not name the missing runs yet'); process.exit(2) }

const browser = await chromium.launch({args: ['--lang=hu-HU', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']})
const context = await browser.newContext({viewport: {width: 375, height: 740}, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  locale: 'hu-HU', timezoneId: 'Europe/Budapest', colorScheme: 'light', serviceWorkers: 'block', acceptDownloads: true})
if (file) await context.route(/\/resorts\.json$/, r => r.fulfill({path: file, headers: {'access-control-allow-origin': '*', 'content-type': 'application/json'}}))
await context.addInitScript(() => localStorage.setItem('skimap.welcomed', '1'))

async function make(r) {
  const page = await context.newPage()
  try {
    await page.goto(`${site}/?terep=${r.slug}`)
    await page.getByRole('button', {name: 'Kép készítése'}).click({timeout: 40000})
    const share = page.getByRole('button', {name: 'Kép megosztása'})
    await share.waitFor({timeout: 40000})
    const [saved] = await Promise.all([page.waitForEvent('download'), share.click()])
    await saved.saveAs(`${out}${r.slug}.png`)
    console.log(`${r.slug}: ${r.missing.length} missing of ${r.marked}, ${r.recordings} recordings`)
  } catch (e) {
    console.error(`${r.slug}: ${e.message.split('\n')[0]}`)
    process.exitCode = 1
  } finally {
    await page.close()
  }
}
const queue = [...wanted]
await Promise.all(Array.from({length: 4}, async () => { while (queue.length) await make(queue.shift()) }))
await browser.close()
