// Loaded into the generated service worker (workbox importScripts, after push-config.js): shows the owner's
// notifications. A push carries no text, so the worker asks the day server what it was about.
const COPY = {
  upload: {
    en: 'siterkep.hu: someone added a day. Tap to review.',
    hu: 'siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez.',
  },
  // the server answered, but an earlier push already showed what was waiting
  news: {
    en: 'siterkep.hu: there is news on the map.',
    hu: 'siterkep.hu: újdonság van a térképen.',
  },
  map_old: {
    en: 'siterkep.hu: the map has not been updated for more than a day.',
    hu: 'siterkep.hu: a térkép több mint egy napja nem frissült.',
  },
  map_failed: {
    en: 'siterkep.hu: the last map update failed. The old map stays up.',
    hu: 'siterkep.hu: a legutóbbi térképfrissítés nem sikerült. A régi térkép marad fent.',
  },
  map_ok: {
    en: 'siterkep.hu: the map updates again.',
    hu: 'siterkep.hu: a térkép újra frissül.',
  },
}

/** What waits for this device on the day server; null when there is no answer. */
async function pushedKinds() {
  try {
    // DAY_URL may end in /day, as in src/day/client.ts.
    const base = (self.SKIMAP_DAY_URL || '').replace(/\/+$/, '').replace(/\/day$/, '')
    const sub = base && await self.registration.pushManager.getSubscription()
    if (!sub) return null
    const res = await fetch(base + '/day/push/why', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({endpoint: sub.endpoint}),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    return (await res.json()).kinds.filter(kind => Object.hasOwn(COPY, kind))
  } catch { return null }
}

async function showPushed() {
  const hu = /^hu/i.test(self.navigator.language || '')
  const asked = await pushedKinds()
  // One notification per kind, in the order of each kind's newest note: map notices replace each other.
  const kinds = (asked ?? ['upload']).filter((kind, i, all) => all.lastIndexOf(kind) === i)
  // A push must always show something.
  for (const kind of kinds.length ? kinds : ['news']) {
    await self.registration.showNotification(COPY[kind][hu ? 'hu' : 'en'], {
      icon: 'icons/icon-192.png',
      // its own tag for `news`: it must not replace a warning, which is sent only once
      tag: kind === 'upload' ? 'day-upload' : kind === 'news' ? 'map-news' : 'map-state',
    })
  }
}

self.addEventListener('push', event => {
  event.waitUntil(showPushed())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const path = event.notification.tag === 'day-upload' ? './?review=1' : './'
  const url = new URL(path, self.registration.scope).href
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    // A window of this app, preferably one in scope. navigate() rejects for a client this worker does not control
    // (clientsClaim is off), so any failure falls back to a new window.
    const open = list.find(c => c.url.startsWith(self.registration.scope))
    if (!open || !('navigate' in open)) return self.clients.openWindow(url)
    return open.navigate(url).then(c => (c || open).focus()).catch(() => self.clients.openWindow(url))
  }))
})
