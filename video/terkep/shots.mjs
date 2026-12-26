// The takes of the film "A térkép" (README.md): what each opens and taps. Filmed by ../film.mjs with --film terkep.
// Every take leaves the top of the picture free, because the film's own card stands there.
const CARD = 212 // CSS pixels from the top that the card may cover
const LIVE = 'http://localhost:8787'
const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 22)
/** Out of the picture: the search field, the account and the map's buttons. The status line stays. */
const BARE = '[data-testid=account-button],[data-testid=map-controls],[data-testid=map-controls] *,[data-testid=top-bar]>:first-child,[data-testid=top-bar]>:first-child *{visibility:hidden!important}'
/** The app's top bar, moved down under the card. */
const LOWER = d => `[data-testid=top-bar],[data-testid=route-card]{transform:translateY(${d}px)}`
const phone = {phone: 393}
const ease = (page, to) => page.evaluate(t => window.__map.easeTo(t), to)
const jump = (page, to) => page.evaluate(t => window.__map.jumpTo(t), to)
/** From here on the camera is the film's: the app would frame things for a screen without our card. */
const own = page => page.evaluate(() => { const m = window.__map; m.stop(); m.fitBounds = () => m; m.flyTo = () => m })
const drag = async ({page, roll, mark}, [x0, y0], [x1, y1], seconds, fps) => {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints})
  mark(x0, y0)
  await touch('touchStart', [{x: x0, y: y0}])
  const n = Math.round(seconds * fps)
  for (let i = 1; i <= n; i++) {
    const e = i / n, s = e * e * (3 - 2 * e)
    await touch('touchMove', [{x: x0 + (x1 - x0) * s, y: y0 + (y1 - y0) * s}])
    await roll(1 / fps)
  }
  await touch('touchEnd', [])
}

export const SHOTS = {
  search: { // a town's name finds the ski area beside it, and the map flies there
    ...phone, open: '/#6.35/46.3/15.6', css: LOWER(CARD - 4),
    film: async ({page, roll, wait, tap}) => {
      await roll(0.3)
      await tap(page.getByRole('combobox'))
      await roll(0.6)
      for (const c of 'Eplény') { await page.keyboard.type(c); await roll(0.2) }
      await roll(1.8)
      await tap(page.getByRole('option').first())
      await roll(0.2)
      await page.addStyleTag({content: '[data-testid=top-bar]{opacity:0;transition:opacity .4s}'})
      await roll(2.9)
      const c = await page.evaluate(() => window.__map.getCenter().toArray())
      await ease(page, {center: [c[0], c[1] + 0.0024], zoom: 14, duration: 3000})
      await roll(3)
    },
  },
  section: { // the opening case of ../FACTS.md: from the whole ski area down to it, and a tap; the page is taller than the picture, so that the end of the card is below it
    ...phone, size: '1080x2474', open: '/#13.6/47.2020/12.6830', css: BARE,
    film: async ({page, roll, tapAt, spot, wait}) => {
      await wait(1)
      await roll(0.5)
      await ease(page, {center: [12.6784, 47.1966], zoom: 15.6, duration: 2800})
      await roll(3.2)
      const p = await spot(47.197945, 12.678416)
      await tapAt(p.x, p.y)
      await roll(2)
    },
  },
  sun: { // from 8:00 to 11:00 on a day with sun in the real forecast
    ...phone, open: '/#14.4/46.1035/12.5063/sun', css: BARE, at: '2026-12-26T08:00:00+01:00',
    film: async s => {
      await s.wait(3)
      await s.roll(0.4)
      const b = await s.page.getByTestId('sun-slider').boundingBox()
      await drag(s, [b.x + 14, b.y + b.height / 2], [b.x + 14 + (b.width - 28) * 0.33, b.y + b.height / 2], 5, s.fps)
      await s.roll(0.8)
    },
  },
  route: { // the fastest way, then on blue only; the page is taller than the picture, so that the sheet's lower half is below it
    ...phone, size: '1080x2860', open: '/?from=47.40089,12.64633&to=47.39038,12.63523&mode=fastest', at: '2026-12-26T10:00:00+01:00', css: LOWER(CARD - 4),
    film: async ({page, roll, tap, wait}) => {
      await own(page)
      await ease(page, {center: [12.6405, 47.3955], zoom: 12.6, offset: [0, -50], duration: 0})
      await wait(2)
      await roll(0.4)
      await tap(page.getByRole('radio', {name: 'Kékig', exact: true}))
      await roll(2.6)
    },
  },
  friends: { // a meeting point for made-up friends, on a server on this machine
    ...phone, local: true, open: '/#14.7/47.2010/12.6835', css: BARE + LOWER(CARD - 60),
    context: {geolocation: {latitude: 47.1962, longitude: 12.6838, accuracy: 8}, permissions: ['geolocation']},
    film: async s => {
      const {page, roll, wait, tap, tapAt, spot} = s, at = [47.1992, 12.6832], view = {center: [12.6841, 47.2020], zoom: 14.55}
      const {group} = await (await fetch(LIVE + '/g', {method: 'POST'})).json()
      const others = [['Anna', 47.2026, 12.6803, 420], ['Peti', 47.2012, 12.6868, 300]].map(([name, lat, lon, eta]) => ({member: id(), name, lat, lon, acc: 8, eta: null, soon: eta}))
      const post = () => Promise.all(others.map(({soon, ...o}) => fetch(`${LIVE}/g/${group}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(o)})))
      await post()
      await page.evaluate(g => { history.replaceState(null, '', `/?group=${g}#14.7/47.2010/12.6835`); location.reload() }, group)
      await page.waitForTimeout(3000)
      await page.addStyleTag({content: SHOTS.friends.css})
      await wait(2)
      const card = page.getByRole('dialog', {name: 'Csatlakozol a csoporthoz?'})
      await card.getByLabel('A neved').fill('Zoli')
      await card.getByRole('button', {name: 'Csatlakozom, és megosztom a helyem', exact: true}).click()
      await wait(2)
      await page.waitForTimeout(1500)
      await jump(page, view)
      await wait(1)
      await roll(0.5)
      await page.getByTestId('group-chip').click()
      await wait(0.6)
      await page.getByRole('button', {name: 'Találkozó kiválasztása a térképen', exact: true}).click()
      await wait(0.6)
      await page.waitForTimeout(3000) // the server lets a phone speak only every few seconds
      await roll(0.4)
      const p = await spot(...at)
      await tapAt(p.x, p.y)
      await roll(1.1)
      await tap(page.getByRole('button', {name: 'Találkozó kijelölése', exact: true}))
      await page.waitForTimeout(800)
      await roll(0.9)
      for (const o of others) { o.lat += (at[0] - o.lat) * 0.4; o.lon += (at[1] - o.lon) * 0.4; o.eta = o.soon }
      await post()
      // The app asks for the places every 15 seconds: the wait in between is not filmed.
      const drawn = () => page.evaluate(async () => JSON.stringify((await window.__map.getSource('live').getData()).features.map(f => f.geometry.coordinates)))
      const before = await drawn()
      for (let i = 0; i < 200 && await drawn() === before; i++) { await wait(0.1); await page.waitForTimeout(60) }
      await roll(1.6)
    },
  },
  offline: { // saved, then the network of the filming browser is switched off and the map is moved
    ...phone, open: '/#12.9/47.2130/12.6830', css: BARE + LOWER(CARD - 60),
    film: async ({page, roll, wait, tap, fps}) => {
      await page.getByTestId('bottom-more').click()
      await wait(0.6)
      await page.getByTestId('more-offline').click()
      await wait(1.5)
      await roll(0.4)
      await tap(page.getByRole('button', {name: /^Mentés offline/}))
      // The download runs in real time: a picture every so often, until it is there.
      for (let i = 0; i < 150 && (await page.getByText(/^Mentés…/).count() || !await page.getByRole('button', {name: 'Törlés'}).count()); i++) { await page.waitForTimeout(300); await roll(1 / fps) }
      await roll(1.2)
      await page.context().setOffline(true) // from here on without a network
      for (let i = 0; i < 3 && await page.getByRole('dialog').count(); i++) { await page.getByRole('dialog').first().getByRole('button', {name: 'Bezárás'}).click(); await wait(0.6) }
      await roll(0.4)
      await ease(page, {center: [12.6825, 47.2015], zoom: 14.3, duration: 3200})
      await roll(3.6)
    },
  },
  missing: { // the page of a ski area with runs that nobody recorded
    ...phone, open: '/?terep=hochkar', css: BARE + LOWER(-300),
    film: async ({page, roll, wait}) => {
      await wait(2)
      await jump(page, {center: [14.9190, 47.7135], zoom: 13.1})
      await wait(2)
      await ease(page, {center: [14.9190, 47.7145], zoom: 13.5, duration: 5000})
      await roll(5)
    },
  },
  pick: { // where a file is chosen
    ...phone, local: true, open: '/?add=1',
    film: async ({page, roll, mark}) => {
      await roll(0.2)
      const b = await page.getByRole('button', {name: 'GPX-fájlok választása'}).boundingBox()
      mark(b.x + b.width / 2, b.y + b.height / 2)
      await roll(0.2)
    },
  },
  add: { // the owner's own day, with their yes; it goes to a server on this machine
    ...phone, size: '1080x2088', local: true, open: '/?add=1', css: BARE + LOWER(-300),
    film: async ({page, roll, wait, tap, file}) => {
      await own(page)
      await ease(page, {center: [14.9190, 47.7135], zoom: 12.9, offset: [0, -67], duration: 0})
      await wait(1)
      await page.getByTestId('day-file').setInputFiles(file)
      const send = page.getByRole('button', {name: 'Felteszem a térképre', exact: true})
      for (let i = 0; i < 20 && !await send.count(); i++) { await page.waitForTimeout(200); await wait(0.1) }
      await roll(5)
      await tap(send)
      await page.waitForTimeout(1500)
      await wait(0.2)
      await roll(1.5)
      if (!await page.getByText('Köszönjük, megvan').count()) throw new Error('the day was not taken: ' + await page.getByRole('dialog').first().innerText())
    },
  },
  areas: { // the owner's own ski days, with their yes
    ...phone, size: '1080x2364', local: true, open: '/?days=1', css: BARE + LOWER(-300),
    film: async ({page, roll, wait}) => {
      await own(page)
      await page.getByTestId('my-areas-open').click()
      await ease(page, {center: [13.5, 46.38], zoom: 5.95, offset: [0, -69], duration: 0})
      await wait(0.2)
      await roll(6)
    },
  },
  end: { ...phone, open: '/#6.9/47.1/13.6', css: BARE, film: async ({page, roll}) => { await ease(page, {center: [13.6, 47.1], zoom: 6.25, duration: 7000}); await roll(6) } },
}
