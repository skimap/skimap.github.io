// Loaded into the generated service worker (workbox importScripts). An app from before 26 December 2026 does not know the
// addresses of the ski areas (/t/<name>): its service worker answers them with its own page, which looks for its files
// beside that address and stays at "Betöltés…". Nothing of that app runs, so nobody could tell it to update. This
// worker, which the browser fetches because of that very visit, takes over by itself then, and opens the area.
const AREA = /^(.*\/)t\/([a-z0-9-]+)\/?$/i

/** Whether the app that this worker replaces has a page that does not know the addresses. */
async function oldPage() {
  for (const name of await self.caches.keys()) {
    if (!name.startsWith('workbox-precache')) continue
    const cache = await self.caches.open(name)
    for (const request of await cache.keys()) {
      if (new URL(request.url).pathname !== new URL('index.html', self.registration.scope).pathname) continue
      const page = await cache.match(request)
      if (page && !(await page.text()).includes('?terep=')) return true
    }
  }
  return false
}

/** The windows that wait at such an address. */
const waiting = async () => (await self.clients.matchAll({type: 'window', includeUncontrolled: true}))
  .filter(c => AREA.test(new URL(c.url).pathname))

let takeOver = false

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    takeOver = !!self.registration.active && await oldPage() && (await waiting()).length > 0
    if (takeOver) await self.skipWaiting()
  })().catch(() => { /* the usual update then */ }))
})

self.addEventListener('activate', event => {
  if (!takeOver) return
  event.waitUntil(self.clients.claim().then(waiting).then(list => {
    for (const client of list) {
      const {pathname, search, hash} = new URL(client.url), [, base, name] = AREA.exec(pathname)
      // Not waited for: the page is only served once this worker is active.
      client.navigate(`${base}?terep=${name}${search ? '&' + search.slice(1) : ''}${hash}`).catch(() => { /* closed meanwhile */ })
    }
  }))
})
