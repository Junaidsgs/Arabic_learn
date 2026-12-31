const CACHE_NAME = 'quranic-arabic-v6';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './web/styles.css?v=6',
  './web/data-course.js?v=6',
  './web/data-p1.js?v=6',
  './web/data-p2.js?v=6',
  './web/data-p3.js?v=6',
  './web/app.js?v=6',
  './web/icon.svg',
  './web/icon-192.png',
  './web/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Network-first for core app files so updates show immediately; cache-first for PDFs
  const url = new URL(req.url);
  if (url.pathname.endsWith('.pdf')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
