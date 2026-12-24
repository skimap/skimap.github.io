// What each shot opens and taps. The words on screen and the proof for each are in SHOTS.md.
// `local`: the shot needs a build with the servers of local_servers.py (--site http://localhost:5199 --token ...).
import {fileURLToPath} from 'node:url'

const HOOK = [47.197463, 12.678307] // section 7d11b96438-36, see FACTS.md
const LIVE = 'http://localhost:8787'
const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 22)
/** Drags a finger from one point to another, slowing down at the end. */
const drag = async ({page, roll}, [x0, y0], [x1, y1], seconds, fps) => {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points})
  await touch('touchStart', [{x: x0, y: y0}])
  const n = Math.round(seconds * fps)
  for (let i = 1; i <= n; i++) {
    const e = 1 - (1 - i / n) ** 2
    await touch('touchMove', [{x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e}])
    await roll(1 / fps)
  }
  await touch('touchEnd', [])
}

export const SHOTS = {
  hook: {
    open: '/#16.2/47.1968/12.6785',
    film: async ({roll, tapAt, spot}) => {
      await roll(1.2)
      const p = await spot(...HOOK)
      await tapAt(p.x, p.y)
      await roll(2.5)
    },
  },
  dive: { // the whole ski area, then down to the section of the opening case, and a tap on it: one take
    open: '/#13.55/47.2005/12.6800',
    film: async ({page, roll, tapAt, spot, wait}) => {
      await wait(1)
      await roll(2)
      await page.evaluate(([lat, lon]) => window.__map.easeTo({center: [lon, lat], zoom: 16.2, duration: 2200}), [47.1968, 12.6785])
      await roll(2.7)
      const p = await spot(...HOOK)
      await tapAt(p.x, p.y)
      await roll(3)
    },
  },
  known: { // the same card, pulled up to the number of recorded runs
    open: '/#16.2/47.1968/12.6785',
    film: async s => {
      const p = await s.spot(...HOOK)
      await s.page.touchscreen.tap(p.x, p.y)
      await s.wait(1.5)
      await s.roll(0.4)
      const b = await s.page.getByTestId('segment-sheet').boundingBox()
      await drag(s, [180, b.y + 12], [180, 120], 0.6, s.fps)
      await s.roll(2)
    },
  },
  sun: { // Turracher Höhe, from 8:00 to noon; `sunny` goes on at the same place and hour
    open: '/#13.9/46.9185/13.8650/sun',
    at: '2026-12-24T08:00:00+01:00',
    film: async s => {
      await s.roll(0.5)
      const b = await s.page.getByTestId('sun-slider').boundingBox()
      await drag(s, [b.x + 14, b.y + b.height / 2], [b.x + 14 + (b.width - 28) * 0.455, b.y + b.height / 2], 4, s.fps)
      await s.roll(1.5)
    },
  },
  route: { // from the top of the Kohlmaisbahn to the valley, first the fastest way, then on blue only
    open: '/?from=47.40089,12.64633&to=47.39038,12.63523&mode=fastest',
    at: '2026-12-24T10:00:00+01:00',
    film: async ({page, roll, tap}) => {
      await roll(1)
      await tap(page.getByRole('radio', {name: 'Kékig', exact: true}))
      await roll(2.5)
    },
  },
  offline: {
    open: '/#13/47.2000/12.6830',
    film: async ({page, roll, tap}) => {
      await roll(0.4)
      await tap(page.getByTestId('bottom-more'))
      await roll(0.8)
      await tap(page.getByTestId('more-offline'))
      await roll(1.8)
    },
  },
  missing: { // the west of the Glemm valley: 39 of 40 sections rest on one recorded run
    open: '/#15/47.3490/12.5680',
    film: async ({roll}) => { await roll(2.5) },
  },
  flight: { // the whole map, then a chosen ski area
    open: '/#6.2/47.2/12.6',
    film: async ({page, roll, tap}) => {
      await roll(0.5)
      await tap(page.getByRole('combobox'))
      await roll(0.3)
      for (const c of 'Kaprun') { await page.keyboard.type(c); await roll(0.12) }
      await roll(0.5)
      await tap(page.getByRole('option', {name: /Kaprun/}).first())
      await roll(3)
    },
  },
  sunny: { // the switch for sunny slopes; another way, and what it costs, in the app's own words
    open: '/?from=46.9156,13.8559&to=46.9237,13.8713&mode=fastest#14/46.92/13.86/sun',
    at: '2026-12-24T12:00:00+01:00',
    film: async ({page, roll, tap}) => {
      await roll(1)
      await tap(page.getByRole('switch', {name: 'Inkább napos úton'}))
      await roll(3.5)
    },
  },
  areas: { // the owner's own ski days, on the test server (local_servers.py with the files)
    local: true,
    open: '/?days=1',
    film: async ({page, roll, tap}) => {
      await page.getByTestId('my-areas-open').scrollIntoViewIfNeeded()
      await roll(0.6)
      await tap(page.getByTestId('my-areas-open'))
      await roll(5)
    },
  },
  friends: { // a meeting point for made-up friends on the test server
    local: true,
    open: '/#15/47.1985/12.6835',
    context: {geolocation: {latitude: 47.1962, longitude: 12.6838, accuracy: 8}, permissions: ['geolocation']},
    film: async s => {
      const {page, roll, wait, tap, tapAt, spot} = s
      const {group} = await (await fetch(LIVE + '/g', {method: 'POST'})).json()
      const others = [['Anna', 47.2030, 12.6805, 420], ['Peti', 47.2012, 12.6868, 300]].map(([name, lat, lon, eta]) => ({member: id(), name, lat, lon, acc: 8, eta: null, soon: eta}))
      const post = () => Promise.all(others.map(({soon, ...o}) => fetch(`${LIVE}/g/${group}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(o)})))
      await post()
      await page.evaluate(g => { history.replaceState(null, '', `/?group=${g}#15/47.1985/12.6835`); location.reload() }, group)
      await page.waitForTimeout(3000)
      await wait(3)
      const card = page.getByRole('dialog', {name: 'Csatlakozol a csoporthoz?'})
      await card.getByLabel('A neved').fill('Zoli')
      await card.getByRole('button', {name: 'Csatlakozás', exact: true}).click()
      await wait(2)
      await page.waitForTimeout(1500)
      await wait(1)
      await page.evaluate(() => window.__map.jumpTo({center: [12.6835, 47.1985], zoom: 15}))
      await wait(1)
      await page.getByTestId('group-chip').click()
      await wait(0.6)
      await page.getByRole('button', {name: 'Találkozó kiválasztása a térképen', exact: true}).click()
      await wait(0.6)
      await page.waitForTimeout(3000) // the server lets a phone speak only every few seconds
      await roll(0.8)
      const p = await spot(47.1992, 12.6832)
      await tapAt(p.x, p.y)
      await roll(1.1)
      await tap(page.getByRole('button', {name: 'Találkozó kijelölése', exact: true}))
      await page.waitForTimeout(800)
      if (await page.getByRole('dialog').count()) await wait(0.3)
      await roll(1)
      for (const o of others) { o.lat += (47.1992 - o.lat) * 0.45; o.lon += (12.6832 - o.lon) * 0.45; o.eta = o.soon }
      await post()
      // The app asks for the places every 15 seconds: the wait in between is not filmed.
      const drawn = () => page.evaluate(async () => JSON.stringify((await window.__map.getSource('live').getData()).features.map(f => f.geometry.coordinates)))
      const before = await drawn()
      for (let i = 0; i < 200 && await drawn() === before; i++) { await wait(0.1); await page.waitForTimeout(60) }
      await roll(1.8)
      await tap(page.getByTestId('group-chip'))
      await roll(2.5)
    },
  },
  add: { // rough takes use the made-up file of the tests; the film needs a recording its owner agreed to
    local: true,
    open: '/?add=1',
    film: async ({page, roll, wait, tap, file}) => {
      await roll(1.2)
      await page.getByTestId('day-file').setInputFiles(file ?? fileURLToPath(new URL('../tests/fixtures/day/one_run.gpx', import.meta.url)))
      const send = page.getByRole('button', {name: 'Felteszem a térképre', exact: true})
      for (let i = 0; i < 20 && !await send.count(); i++) { await page.waitForTimeout(200); await wait(0.1) }
      await roll(3.5) // the day draws itself, and rests
      await tap(send)
      await page.waitForTimeout(1500)
      // A server that has the day already answers with an error: start local_servers.py again before each take.
      if (!await page.getByText('Köszönjük, megvan').count()) throw new Error('the day was not taken: ' + await page.getByRole('dialog').first().innerText())
      await roll(1.5)
    },
  },
}
