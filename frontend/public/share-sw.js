// Loaded into the generated service worker (workbox importScripts): Android's Share menu. The manifest's share_target
// sends the shared files here as a form. They stay on the phone: they are put aside in a cache and the app opens at
// ./?add=shared, where src/day/shared.ts takes them out and shows them like files the person picked.
const SHARED_CACHE = 'skimap-shared' // the same name in src/day/shared.ts
const MAX_SHARED_FILES = 100
const MAX_SHARED_BYTES = 100 * 1024 * 1024

async function keepShared(request) {
  try {
    const files = (await request.formData()).getAll('recordings').filter(f => typeof f !== 'string').slice(0, MAX_SHARED_FILES)
    await self.caches.delete(SHARED_CACHE) // a share nobody opened gives way to the new one
    const cache = await self.caches.open(SHARED_CACHE)
    let bytes = 0
    for (const [i, file] of files.entries()) {
      bytes += file.size
      if (bytes > MAX_SHARED_BYTES) break
      await cache.put(new URL(`shared/${i}`, self.registration.scope), new Response(file, {headers: {'X-Name': encodeURIComponent(file.name)}}))
    }
  } catch { /* no room, or no form: the app opens at the ski days and says that nothing came */ }
  return Response.redirect(new URL('./?add=shared', self.registration.scope).href, 303)
}

self.addEventListener('fetch', event => {
  const {method, url} = event.request
  if (method === 'POST' && new URL(url).href === new URL('share-day', self.registration.scope).href) event.respondWith(keepShared(event.request))
})
