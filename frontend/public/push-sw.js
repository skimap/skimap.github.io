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
    const open = list[0]
    if (open && 'navigate' in open) return open.navigate(url).then(c => (c || open).focus())
    return self.clients.openWindow(url)
  }))
})
