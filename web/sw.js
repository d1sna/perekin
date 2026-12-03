// Service worker of the web version. Its only job is notifications: a Mac running the Perekin app can
// call this device when it wants to send a file, even while the site is closed.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  let message = {}
  try { message = event.data.json() } catch {}
  event.waitUntil(self.registration.showNotification(message.title || 'Perekin', {
    body: message.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'perekin-call', renotify: true
  }))
})

// Tapping the notification brings the site up; once it is open, the Mac sees this device and sends its offer.
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(windows => {
    const open = windows.find(client => client.url.startsWith(self.registration.scope))
    return open ? open.focus() : self.clients.openWindow(self.registration.scope)
  }))
})
