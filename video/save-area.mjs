// Saves ski areas for offline use in a browser of its own, by the app's own button, for the shots without a network:
//   node video/save-area.mjs DIR '#14.6/47.1985/12.6825' ['#13/…' …] [--site https://siterkep.hu]
// Then: node video/film.mjs --shot nosignal --profile DIR --site (the same site)
import {createRequire} from 'node:module'

const {chromium} = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2), i = args.indexOf('--site')
const site = i < 0 ? 'https://siterkep.hu' : args.splice(i, 2)[1].replace(/\/$/, '')
const [dir, ...places] = args
if (!places.length) { console.error('which folder, and which places?'); process.exit(2) }

const context = await chromium.launchPersistentContext(dir, {
  env: {...process.env, LANG: 'hu_HU.UTF-8', LANGUAGE: 'hu'}, args: ['--lang=hu-HU', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  viewport: {width: 360, height: 640}, isMobile: true, hasTouch: true, locale: 'hu-HU', // the service worker stays: without a network it answers for the server
})
await context.addInitScript(() => localStorage.setItem('skimap.welcomed', '1'))
for (const place of places) {
  const page = await context.newPage()
  await page.goto(`${site}/${place}`)
  await page.waitForFunction(() => window.__map?.isStyleLoaded(), null, {timeout: 40000})
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(3000)
  await page.getByTestId('bottom-more').click()
  await page.getByTestId('more-offline').click()
  await page.getByRole('button', {name: /^Mentés offline/}).click()
  const saving = page.getByText(/^Mentés… /)
  await saving.waitFor()
  await saving.waitFor({state: 'detached', timeout: 600000})
  console.log(place, (await page.getByRole('dialog').first().innerText()).replace(/\n+/g, ' | '))
  await page.close()
}
await context.close()
