// Loaded into the generated service worker (workbox importScripts). An app from before 26 December 2026 does not know the
// addresses of the ski areas (/t/<name>): its service worker answers them with its own page, which looks for its files
// beside that address and stays at "Betöltés…". Nothing of that app runs, so nobody could tell it to update. This
// worker, which the browser fetches because of that very visit, takes over by itself then, and opens the area. The same
// goes for an app from before 2 January 2027 and the addresses with /en at the end (/en, /t/<name>/en).
const AREA = /^(.*?\/)(?:t\/([a-z0-9-]+)(?:\/en)?|en)\/?$/i, ENGLISH = /\/en\/?$/i

/** The addresses that the page of the app that this worker replaces does not know; null when it knows them all. */
async function unknown() {
  for (const name of await self.caches.keys()) {
    if (!name.startsWith('workbox-precache')) continue
    const cache = await self.caches.open(name)
    for (const request of await cache.keys()) {
      if (new URL(request.url).pathname !== new URL('index.html', self.registration.scope).pathname) continue
      const page = await cache.match(request)
      const text = page ? await page.text() : ''
      if (page && !text.includes('?terep=')) return AREA
      if (page && !text.includes('(?:\\/en)?')) return ENGLISH // it can open an area, so leave its other windows alone
    }
  }
  return null
}

/** The windows that wait at such an address. */
const waiting = async () => (await self.clients.matchAll({type: 'window', includeUncontrolled: true}))
  .filter(c => stuck.test(new URL(c.url).pathname))

let stuck = null, takeOver = false

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    stuck = self.registration.active ? await unknown() : null
    takeOver = !!stuck && (await waiting()).length > 0
    if (takeOver) await self.skipWaiting()
  })().catch(() => { /* the usual update then */ }))
})

self.addEventListener('activate', event => {
  if (!takeOver) return
  event.waitUntil(self.clients.claim().then(waiting).then(list => {
    for (const client of list) {
      const {pathname, search, hash} = new URL(client.url), [, base, name] = AREA.exec(pathname)
      // Not waited for: the page is only served once this worker is active.
      client.navigate(`${base}${name ? `?terep=${name}${search.replace('?', '&')}` : search}${hash}`).catch(() => { /* closed meanwhile */ })
    }
  }))
})
