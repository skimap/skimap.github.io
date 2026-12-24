// What each shot opens and taps. The words on screen and the proof for each are in SHOTS.md.
// `local`: the shot needs a build with the servers of local_servers.py (--site http://localhost:5199 --token ...).
import {fileURLToPath} from 'node:url'

const HOOK = [47.197463, 12.678307] // section 7d11b96438-36, see FACTS.md
const LIVE = 'http://localhost:8787'
const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 22)
/** Drags a finger from one point to another, slowing down at the end. */
const drag = async ({page, roll, mark}, [x0, y0], [x1, y1], seconds, fps) => {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points})
  mark(x0, y0)
  await touch('touchStart', [{x: x0, y: y0}])
  const n = Math.round(seconds * fps)
  for (let i = 1; i <= n; i++) {
    const e = 1 - (1 - i / n) ** 2
    await touch('touchMove', [{x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e}])
    await roll(1 / fps)
  }
  await touch('touchEnd', [])
  mark(x1, y1)
}

/** A group on this machine with two made-up friends in it, and Zoli's phone has joined it. */
const group = async s => {
  const {page, wait} = s
  const {group} = await (await fetch(LIVE + '/g', {method: 'POST'})).json()
  const others = [['Anna', 47.2030, 12.6805, 420], ['Peti', 47.2012, 12.6868, 300]].map(([name, lat, lon, eta]) => ({member: id(), name, lat, lon, acc: 8, eta: null, soon: eta}))
  const post = () => Promise.all(others.map(({soon, ...o}) => fetch(`${LIVE}/g/${group}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(o)})))
  await post()
  await page.evaluate(g => { history.replaceState(null, '', `/?group=${g}#15/47.1985/12.6835`); location.reload() }, group)
  await page.waitForTimeout(3000)
  await wait(3)
  return {others, post, card: page.getByRole('dialog', {name: 'Csatlakozol a csoporthoz?'})}
}
/** The app asks for the places every 15 seconds: the wait until the friends have moved is not filmed. */
const moved = async ({page, wait}, post) => {
  const drawn = () => page.evaluate(async () => JSON.stringify((await window.__map.getSource('live').getData()).features.map(f => f.geometry.coordinates)))
  const before = await drawn()
  await post()
  for (let i = 0; i < 200 && await drawn() === before; i++) { await wait(0.1); await page.waitForTimeout(60) }
}

/** From here on the phone has no network. The area was saved before, see save-area.mjs. */
const away = async ({page, wait}) => { await page.context().setOffline(true); await wait(1) }

/** The browser's own made-up place drops out while the clock stands still; with this one the page is told where it is. */
const ownPlace = () => {
  const heard = new Map(); let here = [12.64633, 47.40089], n = 0
  const position = () => ({coords: {longitude: here[0], latitude: here[1], accuracy: 6, altitude: null, altitudeAccuracy: null, heading: null, speed: null}, timestamp: Date.now()})
  window.__place = p => { here = p; for (const f of heard.values()) f(position()) }
  Object.defineProperty(navigator, 'geolocation', {value: {
    getCurrentPosition: ok => { setTimeout(() => ok(position()), 20) },
    watchPosition: ok => { heard.set(++n, ok); setTimeout(() => ok(position()), 20); return n },
    clearWatch: i => { heard.delete(i) },
  }})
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
  sun: { // Piancavallo, from 8:00 to 11:00; `sunny` goes on at the same place and hour. `at` is a day with sun in the real
    // forecast on the day of filming: under clouds the app says so, and does not plan by the sun
    open: '/#14.8/46.1022/12.5063/sun',
    at: '2026-12-26T08:00:00+01:00',
    film: async s => {
      await s.roll(0.5)
      const b = await s.page.getByTestId('sun-slider').boundingBox()
      await drag(s, [b.x + 14, b.y + b.height / 2], [b.x + 14 + (b.width - 28) * 0.33, b.y + b.height / 2], 4, s.fps)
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
  ride: { // the way on blue from `route`, started, then a time-lapse of the skiing; the place comes from this file, not from a skier
    open: '/?from=47.40089,12.64633&to=47.39038,12.63523&mode=blue',
    at: '2026-12-24T10:00:00+01:00',
    context: {geolocation: {latitude: 47.40089, longitude: 12.64633, accuracy: 6}, permissions: ['geolocation']},
    init: ownPlace,
    film: async ({page, roll, wait, tap}, saved = false) => {
      const lines = await page.evaluate(async () => (await window.__map.getSource('route').getData()).features.filter(f => f.geometry.type === 'LineString').map(f => f.geometry.coordinates))
      const way = lines.sort((a, b) => b.length - a.length)[0]
      const far = ([x0, y0], [x1, y1]) => Math.hypot((x1 - x0) * 75300, (y1 - y0) * 111200)
      const place = d => { for (let i = 1; i < way.length; i++) { const l = far(way[i - 1], way[i]); if (d <= l) return way[i - 1].map((v, k) => v + (way[i][k] - v) * d / l); d -= l } return way.at(-1) }
      const move = d => page.evaluate(p => window.__place(p), place(d))
      await roll(0.8)
      await tap(page.getByTestId('go'))
      await roll(1.4)
      // Not filmed: the first 450 metres. Without a network each step is slow to draw, so there are fewer of them.
      for (let d = 40; d <= 450; d += saved ? 82 : 30) { await move(d); await wait(saved ? 0.3 : 1) }
      for (let i = 0; i < 6; i++) { await move(470 + i * 26); await roll(1) }
    },
  },
  resort: { // the page of a ski area with fewer recordings than runs
    open: '/?terep=hochkar',
    film: async ({roll, wait}) => { await wait(3); await roll(0.2) },
  },
  offline: {
    open: '/#13/47.2000/12.6830',
    film: async ({page, roll, wait, tap, fps}) => {
      await roll(0.4)
      await tap(page.getByTestId('bottom-more'))
      await roll(0.8)
      await tap(page.getByTestId('more-offline'))
      await roll(1.4)
      await tap(page.getByRole('button', {name: /^Mentés offline/}))
      // The download runs in real time: a picture every so often, until it is there.
      for (let i = 0; i < 150 && (await page.getByText(/^Mentés…/).count() || !await page.getByRole('button', {name: 'Törlés'}).count()); i++) { await page.waitForTimeout(300); await roll(1 / fps) }
      await roll(1.2)
      await page.context().setOffline(true) // from here on without a network
      for (let i = 0; i < 3 && await page.getByRole('dialog').count(); i++) { await page.getByRole('dialog').first().getByRole('button', {name: 'Bezárás'}).click(); await wait(0.6) }
      await page.evaluate(() => window.__map.flyTo({center: [12.6825, 47.1985], zoom: 14.6, duration: 2600}))
      await roll(4)
    },
  },
  install: { // the app's own button, there in the browsers that can put a page on the home screen; the browser's own word for
    // that never comes without a screen, so it is given here. What the button opens is the browser's, and is not filmed
    open: '/#13/47.2000/12.6830',
    film: async ({page, roll, wait, tap}) => {
      await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {prompt: async () => {}, userChoice: new Promise(() => {})})))
      await wait(0.5)
      await roll(0.4)
      await tap(page.getByTestId('bottom-more'))
      await roll(0.8)
      await tap(page.getByTestId('more-offline'))
      await roll(1.4)
      for (let i = 0; i < 12; i++) { // the sheet scrolls down to it
        await page.getByTestId('offline-install').evaluate((el, k) => { let p = el; while (p.scrollHeight <= p.clientHeight + 1) p = p.parentElement; p.__end ??= p.scrollHeight - p.clientHeight; p.scrollTop = p.__end * k }, (i + 1) / 12)
        await roll(1 / 30)
      }
      await roll(0.8)
      await tap(page.getByRole('button', {name: 'Alkalmazás telepítése', exact: true}))
      await roll(1.2)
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
  sunny: { // two runs side by side, one top and one bottom: the switch takes the other one, and the app says what it brings
    open: '/?from=46.10331,12.50155&to=46.1052,12.5107&mode=fastest#15/46.1046/12.5063/sun',
    at: '2026-12-26T11:00:00+01:00',
    film: async ({page, roll, wait, tapAt}) => {
      await wait(3) // the forecast arrives
      await roll(1)
      const b = await page.getByRole('switch', {name: 'Inkább napos úton'}).boundingBox()
      await tapAt(b.x + b.width - 26, b.y + b.height / 2)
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
  // ---- for the four clips (clips/README.md)
  sunday: { // the same place as `sun`, from 8:00 to the evening
    open: '/#14.8/46.1022/12.5063/sun',
    at: '2026-12-26T08:00:00+01:00',
    film: async s => {
      await s.roll(0.4)
      const b = await s.page.getByTestId('sun-slider').boundingBox()
      await drag(s, [b.x + 14, b.y + b.height / 2], [b.x + b.width - 14, b.y + b.height / 2], 3.2, s.fps)
      await s.roll(0.3)
    },
  },
  suncard: { // a tap on a slope: from when until when the sun is on it
    open: '/#14.8/46.1046/12.5063/sun',
    at: '2026-12-26T11:00:00+01:00',
    film: async ({roll, tapAt, spot}) => {
      await roll(0.6)
      const p = await spot(46.10528, 12.50778)
      await tapAt(p.x, p.y)
      await roll(2.4)
    },
  },
  sundays: { // the same slider for tomorrow and the day after, each with its own forecast
    open: '/#14.8/46.1022/12.5063/sun',
    at: '2026-12-24T12:00:00+01:00',
    film: async ({page, roll, wait, tap}) => {
      const day = i => page.getByRole('radio', {name: /^(Ma|Holnap|[A-Zé][a-zéöőüűáíóú]+)$/}).nth(i)
      await roll(0.8)
      await tap(day(1))
      await wait(0.1)
      await roll(1.6)
      await tap(day(2))
      await wait(0.1)
      await roll(1.8)
    },
  },
  invite: { // a group begins: a name, then the link for the others
    local: true,
    open: '/#15/47.1985/12.6835',
    context: {geolocation: {latitude: 47.1962, longitude: 12.6838, accuracy: 8}, permissions: ['geolocation']},
    init: ownPlace,
    film: async ({page, roll, wait, tap}) => {
      await page.evaluate(() => window.__place([12.6838, 47.1962]))
      await page.getByTestId('bottom-group').click()
      await wait(1)
      await page.getByLabel('A neved').fill('Anna')
      await roll(0.8)
      await tap(page.getByRole('button', {name: 'Helyzetem megosztása', exact: true}))
      await page.waitForTimeout(1200)
      await wait(0.2)
      await roll(1.4)
      await tap(page.getByRole('button', {name: 'Barátok meghívása', exact: true}))
      await roll(1.4)
    },
  },
  meet: { // an invitation, then the app finds the place that everybody reaches soonest
    local: true,
    open: '/#15/47.1985/12.6835',
    context: {geolocation: {latitude: 47.1962, longitude: 12.6838, accuracy: 8}, permissions: ['geolocation']},
    init: ownPlace,
    film: async s => {
      const {page, roll, wait, tap} = s, {others, post, card} = await group(s)
      const here = () => page.evaluate(() => window.__place([12.6838, 47.1962]))
      await here()
      await card.getByLabel('A neved').fill('Zoli')
      await roll(1)
      await tap(card.getByRole('button', {name: 'Csatlakozás', exact: true}))
      await roll(0.8)
      for (let i = 0; i < 4; i++) { await here(); await page.waitForTimeout(1500); await wait(1) }
      await post()
      await page.evaluate(() => window.__map.jumpTo({center: [12.6835, 47.1985], zoom: 15}))
      await wait(1)
      await roll(1)
      await tap(page.getByTestId('group-chip'))
      await roll(1)
      await tap(page.getByRole('button', {name: 'Hol találkozzunk?', exact: true}))
      const set = page.getByRole('button', {name: 'Találkozó kijelölése', exact: true})
      await roll(0.2)
      for (let i = 0; i < 60 && !await set.count(); i++) { await page.waitForTimeout(200); await wait(0.1) }
      await roll(3)
      await page.waitForTimeout(3000) // the server lets a phone speak only every few seconds
      await tap(set)
      await page.waitForTimeout(800)
      await roll(1)
      const at = await page.evaluate(async () => { for (const id of Object.keys(window.__map.getStyle().sources)) if (/meet/.test(id)) { const f = (await window.__map.getSource(id).getData()).features.find(f => f.geometry.type === 'Point'); if (f) return f.geometry.coordinates } })
      for (const o of others) { if (at) { o.lat += (at[1] - o.lat) * 0.45; o.lon += (at[0] - o.lon) * 0.45 } o.eta = Math.round(o.soon / 2) }
      await moved(s, post)
      await roll(1)
      await tap(page.getByTestId('group-chip'))
      await roll(2.2)
      await tap(page.getByRole('button', {name: 'Útvonal oda', exact: true}))
      await page.waitForTimeout(1500)
      await wait(0.2)
      await roll(3)
    },
  },
  nosignal: { // an area that was saved before; then without a network: a slope and its card
    open: '/#14.6/47.1985/12.6825', saved: true,
    film: async ({page, roll, wait, tapAt, spot}) => {
      await away({page, wait})
      await page.evaluate(() => window.__map.jumpTo({center: [12.6785, 47.1968], zoom: 15.4}))
      await wait(3)
      await roll(1.2)
      const p = await spot(...HOOK)
      await tapAt(p.x, p.y)
      await roll(2.4)
    },
  },
  addmore: { // what the app found in the file, and what it left out; without the row that shows the date
    local: true,
    open: '/?add=1',
    film: async ({page, roll, wait, tap, file}) => {
      await roll(0.6)
      await tap(page.getByRole('button', {name: 'GPX-fájlok választása'}))
      await roll(0.6)
      await page.getByTestId('day-file').setInputFiles(file)
      const send = page.getByRole('button', {name: 'Felteszem a térképre', exact: true})
      for (let i = 0; i < 40 && !await send.count(); i++) { await page.waitForTimeout(200); await wait(0.1) }
      await wait(4)
      await page.getByText('Leghosszabb', {exact: true}).evaluate(el => { let p = el; while (p.scrollHeight <= p.clientHeight + 1) p = p.parentElement; p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 88; window.__sheet = p; p.__from = p.scrollTop })
      await wait(0.5)
      await roll(1.2)
      for (let i = 1; i <= 45; i++) { await page.evaluate(k => { const p = window.__sheet; p.scrollTop = p.__from + (p.scrollHeight - p.clientHeight - p.__from) * k * k * (3 - 2 * k) }, i / 45); await roll(1 / 30) }
      await roll(1.2)
    },
  },
  gaps: { // what is missing at one ski area
    open: '/?terep=hochkar',
    film: async ({page, roll, wait}) => {
      await wait(3)
      await roll(0.6)
      const slide = async (id, n) => { for (let i = 0; i < n; i++) { await page.getByTestId(id).evaluate((el, k) => { let p = el; while (p.scrollHeight <= p.clientHeight + 1) p = p.parentElement; p.__from ??= p.scrollTop; p.__to ??= p.scrollHeight - p.clientHeight; const want = Math.min(p.__to, p.__from + el.getBoundingClientRect().top - p.getBoundingClientRect().top + (p.scrollTop - p.__from) - 8); p.scrollTop = p.__from + (want - p.__from) * (k * k * (3 - 2 * k)) }, (i + 1) / n); await roll(1 / 30) } }
      await slide('resort-missing', 24)
      await roll(2)
    },
  },
}
// The same way without a network: the app is opened, the network goes, and only then the way on blue is asked for and found.
SHOTS.rideoff = {...SHOTS.ride, saved: true, open: SHOTS.ride.open.replace('mode=blue', 'mode=fastest'), film: async s => {
  await away(s)
  await s.roll(1)
  await s.tap(s.page.getByRole('radio', {name: 'Kékig', exact: true}))
  await s.roll(1.6)
  await SHOTS.ride.film(s, true)
}}
