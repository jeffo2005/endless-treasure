/**
 * Endless Treasure - Service Worker
 * Enables 100% offline access and fast local loading.
 */

const CACHE_NAME = 'endless-treasury-v21';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './roots.html',
  './css/style.css',
  './css/roots.css',
  './js/data.js',
  './js/cloud-config.js',
  './js/cloud.js',
  './js/roots-data.js',
  './js/roots.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then(networkResponse => {
        // Cache font requests and same-origin assets
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          (event.request.url.startsWith(self.location.origin) ||
           event.request.url.includes('fonts.googleapis.com') ||
           event.request.url.includes('fonts.gstatic.com') ||
           event.request.url.includes('cdn.jsdelivr.net'))
        ) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => {
        // Fallback for HTML documents if offline
        if (event.request.mode === 'navigate') {
          const page = new URL(event.request.url).pathname.endsWith('/roots.html')
            ? './roots.html'
            : './index.html';
          return caches.match(page);
        }
      });
    })
  );
});
