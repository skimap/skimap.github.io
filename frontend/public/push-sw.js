// Loaded into the generated service worker (workbox importScripts): shows the owner's upload notification.
const COPY = {
  en: 'siterkep.hu: someone added a day. Tap to review.',
  hu: 'siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez.',
}

self.addEventListener('push', event => {
  const hu = /^hu/i.test(self.navigator.language || '')
  event.waitUntil(self.registration.showNotification(hu ? COPY.hu : COPY.en, {
    icon: 'icons/icon-192.png',
    tag: 'day-upload',
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL('./?review=1', self.registration.scope).href
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    // A window of this app, preferably one in scope. navigate() rejects for a client this worker does not control
    // (clientsClaim is off), so any failure falls back to a new window.
    const open = list.find(c => c.url.startsWith(self.registration.scope))
    if (!open || !('navigate' in open)) return self.clients.openWindow(url)
    return open.navigate(url).then(c => (c || open).focus()).catch(() => self.clients.openWindow(url))
  }))
})
