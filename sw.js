/**
 * Endless Treasure - Service Worker
 * Enables 100% offline access and fast local loading.
 */

const CACHE_NAME = 'endless-treasury-v26';
// On-device semantic model files are large and optional, so they live in their
// own cache and are only fetched the first time Semantical Jumps is used.
const ML_CACHE = 'et-ml-v1';
const ML_ROOT = new URL('./ml/', self.location.href).href;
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
  './js/semantic.js',
  './js/semantic-worker.js',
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
        keys.filter(key => key !== CACHE_NAME && !key.startsWith('et-ml-')).map(key => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Cache-first for the optional ML bundle. Kept separate from the app shell so
// the ~45 MB model never lands in ASSETS_TO_CACHE or blocks install.
async function mlCacheFirst(request) {
  if (request.headers.has('range')) return fetch(request);
  const cache = await caches.open(ML_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.status === 200 && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

// Page loads are network-first so a fresh deploy cannot be pinned by a stale
// cached page (including old index.html?word=... navigations). Offline falls
// back to the cached document for the same path.
async function navigationResponse(request) {
  try {
    const response = await fetch(request);
    if (response && response.status === 200 && response.type === 'basic') {
      const url = new URL(request.url);
      if (url.origin === self.location.origin) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(url.origin + url.pathname, response.clone()).catch(() => {});
      }
    }
    return response;
  } catch (e) {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    const page = new URL(request.url).pathname.endsWith('/roots.html') ? './roots.html' : './index.html';
    return (await cache.match(page)) || Response.error();
  }
}

self.addEventListener('fetch', event => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  if (event.request.url.startsWith(ML_ROOT)) {
    event.respondWith(mlCacheFirst(event.request));
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(navigationResponse(event.request));
    return;
  }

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
