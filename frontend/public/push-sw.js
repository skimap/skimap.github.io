// Loaded into the generated service worker (workbox importScripts, after push-config.js): shows the owner's
// notifications and "your day is on the map". A push carries no text, so the worker asks the day server what it was about.
const COPY = {
  // the server sends `day:<id>` for one day, `days` for several
  day: {
    en: 'siterkep.hu: your ski day is on the map. Tap to open it.',
    hu: 'siterkep.hu: a síelős napod a térképen van. Koppints a megnyitáshoz.',
  },
  days: {
    en: 'siterkep.hu: your ski days are on the map.',
    hu: 'siterkep.hu: a síelős napjaid a térképen vannak.',
  },
  upload: {
    en: 'siterkep.hu: someone added a day. Tap to review.',
    hu: 'siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez.',
  },
  name: {
    en: 'siterkep.hu: someone suggested a name for a ski area. Tap to review.',
    hu: 'siterkep.hu: valaki nevet javasolt egy síterepnek. Koppints az ellenőrzéshez.',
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
  map_tracks: {
    en: 'siterkep.hu: the map is made from an old copy of the tracks, new days are missing.',
    hu: 'siterkep.hu: a térkép a nyomvonalak régi másolatából készül, az új napok hiányoznak.',
  },
  map_ok: {
    en: 'siterkep.hu: the map updates again.',
    hu: 'siterkep.hu: a térkép újra frissül.',
  },
}

const known = kind => kind.startsWith('day:') ? kind.length > 4 : kind !== 'day' && Object.hasOwn(COPY, kind)

/** Its own tag per thing to open; `news` must not replace a map warning, which is sent only once. */
function tagOf(kind) {
  if (kind.startsWith('day:') || kind === 'days') return 'my-' + kind
  return kind === 'upload' ? 'day-upload' : kind === 'name' ? 'day-name' : kind === 'news' ? 'map-news' : 'map-state'
}

function pathOf(tag) {
  if (tag.startsWith('my-day:')) return './?day=' + encodeURIComponent(tag.slice('my-day:'.length))
  return tag === 'my-days' ? './?days=1' : tag === 'day-upload' || tag === 'day-name' ? './?review=1' : './'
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
    return (await res.json()).kinds.filter(known)
  } catch { return null }
}

async function showPushed() {
  const lang = /^en\b/i.test(self.navigator.language || '') ? 'en' : 'hu' // the default of src/i18n.tsx
  const asked = await pushedKinds()
  // One notification per kind, in the order of each kind's newest note: map notices replace each other.
  // With no answer it cannot know whose device this is, so it says only that there is news.
  const kinds = (asked ?? []).filter((kind, i, all) => all.lastIndexOf(kind) === i)
  // A push must always show something.
  for (const kind of kinds.length ? kinds : ['news']) {
    await self.registration.showNotification(COPY[kind.startsWith('day:') ? 'day' : kind][lang], {
      icon: 'icons/icon-192.png',
      tag: tagOf(kind),
    })
  }
}

self.addEventListener('push', event => {
  event.waitUntil(showPushed())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL(pathOf(event.notification.tag), self.registration.scope).href
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    // A window of this app, preferably one in scope. navigate() rejects for a client this worker does not control
    // (clientsClaim is off), so any failure falls back to a new window.
    const open = list.find(c => c.url.startsWith(self.registration.scope))
    if (!open || !('navigate' in open)) return self.clients.openWindow(url)
    return open.navigate(url).then(c => (c || open).focus()).catch(() => self.clients.openWindow(url))
  }))
})
