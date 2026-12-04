// Service worker of the web version. It receives files from the system Share menu once the site is
// installed as an app, and shows notifications: a Mac running the Perekin app can call this device when it
// wants to send a file, even while the site is closed.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

// Files shared to the installed site arrive here as a form. They are kept in IndexedDB and the page picks
// them up after the redirect, so the person only has to choose who gets them.
function keepShared(files) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('perekin-share', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('files', 'readwrite')
      tx.objectStore('files').put(files, 'latest')
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); reject(tx.error) }
    }
  })
}
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'POST' || new URL(request.url).pathname !== new URL('share', self.registration.scope).pathname) return
  event.respondWith((async () => {
    try {
      const form = await request.formData()
      const files = form.getAll('files').filter(file => file instanceof File && file.size >= 0 && file.name)
      if (files.length) await keepShared(files)
    } catch {}
    return Response.redirect(new URL('./?shared', self.registration.scope).href, 303)
  })())
})

// A link is followed only when it points to a download page inside a private network.
const localLink = /^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[0-9.]+:\d{2,5}\/f\/[A-Za-z0-9_-]{20,64}\/view(\?auto)?$/

self.addEventListener('push', event => {
  let message = {}
  try { message = event.data.json() } catch {}
  const url = localLink.test(message.url || '') ? message.url : ''
  event.waitUntil(self.registration.showNotification(message.title || 'Perekin', {
    body: message.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'perekin-call', renotify: true,
    // The button and the notification itself do the same thing: start the download.
    actions: message.action ? [{action: 'open', title: String(message.action).slice(0, 24)}] : [],
    data: {url}
  }))
})

// A notification that carries a file opens its download page, which starts the download by itself.
// Without a file it brings the site up, and the Mac's offer follows once the site is open.
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = event.notification.data && event.notification.data.url
  if (url) return event.waitUntil(self.clients.openWindow(url))
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(windows => {
    const open = windows.find(client => client.url.startsWith(self.registration.scope))
    return open ? open.focus() : self.clients.openWindow(self.registration.scope)
  }))
})
