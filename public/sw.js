// __CACHE_VERSION__ is replaced at build time (scripts/version-sw.mjs) with a
// value unique to that deployment. This is what makes the browser detect a
// byte-diff in this file on every deploy and actually re-run install/activate
// instead of running the SW that was first installed weeks ago on a phone
// forever. Do not hardcode a static string here again.
const CACHE_VERSION = '__CACHE_VERSION__';

// Safety: if the placeholder was never replaced (broken build pipeline),
// unregister self immediately so we never poison the cache with a bad version.
if (CACHE_VERSION === '__CACHE_VERSION__') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.claim())
    );
  });
  // Stop processing — do not register any fetch handler.
  throw new Error('[Wasel SW] Build placeholder not replaced. SW self-destructed.');
}
const PRECACHE = `${CACHE_VERSION}-precache`;
const RUNTIME = `${CACHE_VERSION}-runtime`;
const MAX_RUNTIME_CACHE_ENTRIES = 120;
const NETWORK_TIMEOUT_MS = 6000;
const IMAGE_CACHE = `${CACHE_VERSION}-images`;
const FONT_CACHE = `${CACHE_VERSION}-fonts`;
const MAX_IMAGE_CACHE_ENTRIES = 60;
const MAX_FONT_CACHE_ENTRIES = 20;

// Deliberately NOT precaching '/' or '/index.html' here. The navigation
// document must always come from the network when possible (handleNavigation
// already does that and stores the freshest successful response in RUNTIME).
// Precaching it at install time meant a phone that installed this SW once
// would keep serving that one snapshot's HTML - with asset hashes that no
// longer exist on the server after later deploys - every time the network
// hiccuped, which is what produced app_mount_timeout on mobile.
const PRECACHE_STATIC = [
  '/offline.html',
  '/initial-locale.js',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-192.webp',
  '/icon-512.webp',
  '/robots.txt',
  '/sitemap.xml',
];

function fetchWithTimeout(request, timeoutMs = NETWORK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

const API_PATTERNS = [
  '/api/',
  '/functions/',
  '/rest/',
  '/auth/',
  '/storage/',
  '/realtime/',
];

function isSafeUrl(url) {
  try {
    const parsed = new URL(url, self.location.origin);
    return parsed.origin === self.location.origin;
  } catch {
    return false;
  }
}

function sanitizeNotificationText(text) {
  if (typeof text !== 'string') return String(text ?? '');
  return text.replace(/[\r\n\t\x00-\x1f]/g, ' ').slice(0, 200);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
      caches.open(PRECACHE)
      .then((cache) => cache.addAll(PRECACHE_STATIC))
      .then(() =>
        fetchWithTimeout(new Request('/precache-manifest.json'), 8000)
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null),
      )
      .then((manifest) => {
        if (manifest && Array.isArray(manifest.urls)) {
          const extraUrls = manifest.urls.filter((url) => !PRECACHE_STATIC.includes(url));
          if (extraUrls.length > 0) {
            return caches.open(PRECACHE).then((cache) =>
              Promise.all(extraUrls.map((url) => cache.add(url).catch(() => {}))),
            );
          }
        }
      })
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.clients
      .claim()
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then(async (clients) => {
        // Let the fresh shell start loading before removing caches used by an
        // old controller. Once clients reload, no stale chunk can be mixed
        // with the new module graph.
        // Only delete caches from OLDER deploys. Deleting every cache here also wiped the
        // precache this version had just filled (offline.html included).
        // No SW_UPDATED broadcast: main.tsx reloads on a genuine controller swap only, so a
        // first-time visitor is no longer force-reloaded mid-load.
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((name) => !name.startsWith(`${CACHE_VERSION}-`))
            .map((name) => caches.delete(name)),
        );
      })
      .catch(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isApiRequest(request)) {
    // Auth, realtime and storage responses are user/token specific: never cache them.
    if (/^\/(auth|realtime|storage)\//.test(url.pathname)) {
      event.respondWith(networkOnly(request));
      return;
    }
    event.respondWith(networkFirst(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.startsWith('/assets/') && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (request.destination === 'image') {
    event.respondWith(cacheFirstWithLimit(request, IMAGE_CACHE, MAX_IMAGE_CACHE_ENTRIES));
    return;
  }

  if (request.destination === 'font') {
    event.respondWith(cacheFirstWithLimit(request, FONT_CACHE, MAX_FONT_CACHE_ENTRIES));
    return;
  }

  if (request.destination === 'script' || request.destination === 'style' || request.destination === 'worker') {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(networkFirst(request));
});

async function handleNavigation(request) {
  try {
    if (!isSafeUrl(request.url)) {
      const cachedPage = (await caches.match(request, { cacheName: RUNTIME }))
        || (await caches.match(request, { cacheName: PRECACHE }));
      return cachedPage || caches.match('/offline.html', { cacheName: PRECACHE });
    }

    const response = await fetchWithTimeout(request);

    if (response && response.ok) {
      const cache = await caches.open(RUNTIME);
      await cache.put(request, response.clone());
      await trimRuntimeCache(cache);
    }

    return response;
  } catch {
    // Only fall back to the CURRENT version's caches, never to stale
    // precached snapshots from an older deploy whose asset hashes may
    // reference chunks that no longer exist on the server.
    const cachedPage = (await caches.match(request, { cacheName: RUNTIME }))
      || (await caches.match(request, { cacheName: PRECACHE }));
    if (cachedPage) return cachedPage;

    const cachedRoot = (await caches.match('/', { cacheName: RUNTIME }))
      || (await caches.match('/', { cacheName: PRECACHE }));
    if (cachedRoot) return cachedRoot;

    return caches.match('/offline.html', { cacheName: PRECACHE });
  }
}

async function networkFirst(request) {
  try {
    if (!isSafeUrl(request.url)) {
      const cachedRoot = await caches.match(request, { cacheName: RUNTIME });
      return cachedRoot || caches.match(request, { cacheName: PRECACHE }) || new Response('Offline', { status: 503, statusText: 'Offline' });
    }

    const response = await fetchWithTimeout(request);

    if (response && response.ok && !/no-store|private/i.test(response.headers.get('Cache-Control') || '')) {
      const cache = await caches.open(RUNTIME);
      await cache.put(request, response.clone());
      await trimRuntimeCache(cache);
    }

    return response;
  } catch {
    // Only fall back to the CURRENT version's caches, never to stale
    // old-version caches that may hold chunks with a different React
    // module graph (which causes "Invalid hook call" errors).
    const cached = (await caches.match(request, { cacheName: RUNTIME }))
      || (await caches.match(request, { cacheName: PRECACHE }));
    if (cached) return cached;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function cacheFirst(request, cacheName = RUNTIME) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  if (!isSafeUrl(request.url)) return cached || new Response('Offline', { status: 503, statusText: 'Offline' });

  try {
    const response = await fetchWithTimeout(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      await trimRuntimeCache(cache);
    }
    return response;
  } catch {
    return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function cacheFirstWithLimit(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  if (!isSafeUrl(request.url)) return cached || new Response('Offline', { status: 503, statusText: 'Offline' });

  try {
    const response = await fetchWithTimeout(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      await trimRuntimeCache(cache, maxEntries);
    }
    return response;
  } catch {
    return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function trimRuntimeCache(cache, maxEntries = MAX_RUNTIME_CACHE_ENTRIES) {
  const keys = await cache.keys();
  const overflow = keys.length - maxEntries;
  if (overflow <= 0) return;
  await Promise.all(keys.slice(0, overflow).map((key) => cache.delete(key)));
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME);
  const cached = await cache.match(request);

  if (!isSafeUrl(request.url)) return cached || new Response('Unavailable', { status: 503, statusText: 'Unavailable' });

  const networkPromise = fetchWithTimeout(request)
    .then(async (response) => {
      if (response && response.ok) {
        await cache.put(request, response.clone());
        await trimRuntimeCache(cache);
      }
      return response;
    })
    .catch(() => null);

  return cached || networkPromise || new Response('Unavailable', { status: 503, statusText: 'Unavailable' });
}

async function networkOnly(request) {
  try {
    if (!isSafeUrl(request.url)) return new Response('Offline', { status: 503, statusText: 'Offline' });

    const response = await fetchWithTimeout(request, 15000);
    return response;
  } catch {
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

function isApiRequest(request) {
  const url = new URL(request.url);
  return API_PATTERNS.some((pattern) => url.pathname.startsWith(pattern));
}

self.addEventListener('message', (event) => {
  if (event.origin !== self.location.origin) return;

  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};

  try {
    payload = event.data.json();
  } catch {
    payload = { body: event.data.text() };
  }

  if (!payload || typeof payload !== 'object') return;

  const title = sanitizeNotificationText(payload.title || 'Wasel');
  const options = {
    body: sanitizeNotificationText(payload.body || ''),
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: payload.data || {},
    vibrate: [200, 100, 200],
    tag: typeof payload.tag === 'string' ? payload.tag.slice(0, 64) : `wasel-${Date.now()}`,
    renotify: true,

    actions: [
      { action: 'open', title: 'Open' },
      { action: 'close', title: 'Close' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') return;

  const rawTargetUrl = event.notification.data?.url || '/';
  const targetUrl = (typeof rawTargetUrl === 'string' && rawTargetUrl.startsWith('/')) ? rawTargetUrl.replace(/[\r\n]/g, '').slice(0, 500) : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existingClient = clients.find((client) => {
        try { return new URL(client.url).pathname === targetUrl.split('?')[0]; } catch { return false; }
      });

      if (existingClient) {
        existingClient.postMessage({ type: 'NAVIGATE', url: targetUrl });
        return existingClient.focus();
      }

      return self.clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'wasel-background-sync') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'BACKGROUND_SYNC' });
        });
      })
    );
  }
});
