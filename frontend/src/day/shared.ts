// The files that Android's Share menu handed to the service worker (public/share-sw.js).

const SHARED_CACHE = 'skimap-shared'

/** Takes the shared files out, once: opening the app again does not offer them again. */
export async function takeShared(): Promise<File[]> {
  try {
    const cache = await caches.open(SHARED_CACHE)
    const files: File[] = []
    for (const request of await cache.keys()) {
      const kept = await cache.match(request)
      if (!kept) continue
      // A form does not carry the file's own date: always the same one, so that a second share of it is recognised.
      files.push(new File([await kept.blob()], decodeURIComponent(kept.headers.get('X-Name') ?? '') || 'siterkep.gpx', {lastModified: 0}))
    }
    await caches.delete(SHARED_CACHE)
    return files
  } catch { return [] }
}
