// Makes the app installable. It caches nothing: every request goes to the network as usual,
// so the books are always live and a new deploy shows up as before.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})
