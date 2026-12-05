const CACHE_NAME = 'reliefgrid-shell-v3';
const PUBLIC_API_CACHE = 'reliefgrid-public-v3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/appearance.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

// Sensitive routes explicitly excluded from Service Worker caching (OFF-001)
const EXCLUDED_PATTERNS = [
  /\/api\/v1\/admin\//,
  /\/api\/v1\/allocations\//,
  /\/api\/v1\/auth\//,
  /\/api\/v1\/maintenance\//,
  /\/api\/v1\/requests\/track/,
  /\/api\/v1\/audit/,
  /\/api\/v1\/ai\//,
  /identitytoolkit\.googleapis\.com/,
  /securetoken\.googleapis\.com/,
  /firebasestorage\.googleapis\.com/,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== PUBLIC_API_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PURGE_PRIVATE_CACHES') {
    event.waitUntil(caches.delete(PUBLIC_API_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = request.url;
  if (EXCLUDED_PATTERNS.some((pattern) => pattern.test(url))) {
    return; // NetworkOnly for sensitive/auth/signed URLs
  }

  // Public health or catalog: NetworkFirst with bounded fallback
  if (url.includes('/api/health') || url.includes('/api/v1/public/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(PUBLIC_API_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Navigation requests: NetworkFirst -> cached shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static app assets: StaleWhileRevalidate
  const reqUrl = new URL(url);
  if (reqUrl.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((res) => {
            if (res.ok && res.type === 'basic') {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
});
