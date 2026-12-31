const CACHE = 'financas-v3'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return

  // Network first: updates (including router changes) reach users on the next visit.
  // The cached shell is used only when offline or when the network fails.
  // Página HTML (navegação) sempre revalidada, ignorando cache HTTP de até 10 min do GitHub Pages.
  const isNavigation = event.request.mode === 'navigate'

  event.respondWith(
    fetch(event.request, isNavigation ? { cache: 'no-cache' } : undefined)
      .then((response) => {
        const isSameOrigin = new URL(event.request.url).origin === self.location.origin
        if (response.ok && isSameOrigin) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(event.request, copy))
        }
        return response
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html'))),
  )
})
