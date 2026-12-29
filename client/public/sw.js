// Shows a KOYUN page instead of a browser error when the installed app is opened without a connection.
// Game files are left to the normal browser cache, so an update is never held back.
const CACHE = 'koyun-offline-1', PAGE = '/offline.html';
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll([PAGE, '/icon-192.png'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match(PAGE)));
  else if (new URL(e.request.url).pathname === '/icon-192.png') e.respondWith(fetch(e.request).catch(() => caches.match('/icon-192.png')));
});
