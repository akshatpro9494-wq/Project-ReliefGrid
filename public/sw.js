const CACHE_NAME = 'reliefgrid-shell-v4';
const PUBLIC_API_CACHE = 'reliefgrid-public-v4';
const SHELL_ASSETS = [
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

async function cacheShell() {
  const cache = await caches.open(CACHE_NAME);
  const shell = await fetch('/', { cache: 'reload' });
  if (!shell.ok) throw new Error('ReliefGrid shell unavailable');
  const html = await shell.clone().text();
  const entryAssets = [...new Set(Array.from(html.matchAll(/(?:href|src)="(\/assets\/[^"\s]+\.(?:css|js))"/g), (match) => match[1]))];
  await cache.addAll([...SHELL_ASSETS, ...entryAssets]);
  await cache.put('/', shell);
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => /^reliefgrid-(shell|public)-v/.test(key) && key !== CACHE_NAME && key !== PUBLIC_API_CACHE)
      .map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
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

  // The canonical root shell is shared by SPA routes. API and cross-origin responses never use it.
  if (request.mode === 'navigate' && new URL(url).origin === self.location.origin) {
    event.respondWith(fetch(request).catch(async () => {
      const shell = await caches.open(CACHE_NAME);
      return await shell.match('/') ?? new Response('ReliefGrid is unavailable offline.', { status: 503 });
    }));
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
