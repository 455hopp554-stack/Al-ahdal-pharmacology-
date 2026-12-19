import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

type ManifestEntryLike = PrecacheEntry | string;

declare global {
  interface Window {
    __WB_MANIFEST: ManifestEntryLike[];
  }
}

interface SwFetchEventLike extends Event {
  request: Request;
  respondWith(response: Promise<Response> | Response): void;
}

interface SwExtendableEventLike extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwMessageEventLike extends Event {
  data?: { type?: string } | null;
}

interface SwScopeLike {
  location: Location;
  registration?: {
    active?: unknown;
  };
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
  };
  addEventListener(type: 'install', listener: (ev: SwExtendableEventLike) => void): void;
  addEventListener(type: 'activate', listener: (ev: SwExtendableEventLike) => void): void;
  addEventListener(type: 'fetch', listener: (ev: SwFetchEventLike) => void): void;
  addEventListener(type: 'message', listener: (ev: SwMessageEventLike) => void): void;
}

const sw = self as unknown as SwScopeLike;

const PROD_SHELL_CACHE = 'pharma-app-shell-v6';
const PROD_ASSETS_CACHE = 'pharma-app-assets-v6';
const PROD_PACKS_CACHE = 'offline-medical-packs';
const PROD_ICONS_CACHE = 'pharma-brand-icons-v6';
const PROD_MANIFEST_CACHE = 'pharma-manifest-v6';
const DEV_SHELL_CACHE = 'pharma-dev-shell-v6';
const DEV_MODULES_CACHE = 'pharma-dev-modules-v6';

const IS_DEV_SW =
  Boolean(import.meta.env.DEV) || sw.location.pathname.includes('dev-sw.js');

const entryUrlOf = (entry: ManifestEntryLike): string =>
  typeof entry === 'string' ? entry : entry.url;

const normalizePathname = (rawUrl: string): string => {
  try {
    return new URL(rawUrl, sw.location.origin).pathname;
  } catch {
    return rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  }
};

const isHeavyOptionalEntry = (entry: ManifestEntryLike): boolean => {
  const path = normalizePathname(entryUrlOf(entry));
  return (
    path.includes('pdf.worker') ||
    path.includes('pdfExtractor') ||
    path.includes('firebaseApp') ||
    /\/assets\/esm-[^/]+\.js$/i.test(path)
  );
};

const isCoreBootEntry = (entry: ManifestEntryLike): boolean => {
  return !isHeavyOptionalEntry(entry);
};

const fetchWithTimeout = async (request: Request | string, timeoutMs: number): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const isHtmlResponse = (res: Response | undefined | null): res is Response => {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/html') || ct === '';
};

let warmStarted = false;

const warmSecondaryEntriesInBackground = async (entries: ManifestEntryLike[]): Promise<void> => {
  if (warmStarted || entries.length === 0) return;
  warmStarted = true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  // Prioritize offline views & helpers first, heavy PDF/AI chunks last
  const ordered = [
    ...entries.filter((e) => !isHeavyOptionalEntry(e)),
    ...entries.filter((e) => isHeavyOptionalEntry(e)),
  ];

  try {
    const cache = await caches.open(PROD_ASSETS_CACHE);
    const BATCH_SIZE = 4;
    for (let i = 0; i < ordered.length; i += BATCH_SIZE) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      const batch = ordered.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (entry) => {
          const url = normalizePathname(entryUrlOf(entry));
          const alreadyPrecached = await matchPrecache(url);
          if (alreadyPrecached) return;
          const existing = await cache.match(url);
          if (existing) return;
          const res = await fetchWithTimeout(url, 8000);
          if (res.ok) {
            await cache.put(url, res.clone());
          }
        })
      );
    }
  } catch {
    // Non-fatal; individual assets also populate cache via runtime CacheFirst on access
  }
};

const seedProdAppShell = async (): Promise<void> => {
  try {
    const cache = await caches.open(PROD_SHELL_CACHE);
    const precachedIndex =
      (await matchPrecache('/index.html')) || (await matchPrecache('index.html'));
    if (precachedIndex) {
      await cache.put('/index.html', precachedIndex.clone());
      await cache.put('/', precachedIndex.clone());
      return;
    }
    const existingRoot = await cache.match('/');
    if (existingRoot) return;
    const netRes = await fetchWithTimeout('/index.html', 4000);
    if (isHtmlResponse(netRes)) {
      await cache.put('/index.html', netRes.clone());
      await cache.put('/', netRes.clone());
    }
  } catch {
    // Fallback will continue to retry on first navigation
  }
};

sw.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

if (IS_DEV_SW) {
  void sw.skipWaiting();
}
clientsClaim();

const rawManifest: ManifestEntryLike[] = self.__WB_MANIFEST || [];
const seenManifestPaths = new Set<string>();
const WB_MANIFEST_LIST: ManifestEntryLike[] = rawManifest.filter((entry) => {
  const key = normalizePathname(entryUrlOf(entry));
  if (seenManifestPaths.has(key)) return false;
  seenManifestPaths.add(key);
  return true;
});

if (IS_DEV_SW) {
  // Dev/Preview Mode (ais-dev-*): NetworkFirst keeps edits live online, caches shell & Vite modules for offline reopen

  sw.addEventListener('install', (event) => {
    event.waitUntil(
      (async () => {
        const shellCache = await caches.open(DEV_SHELL_CACHE);
        const modCache = await caches.open(DEV_MODULES_CACHE);
        await Promise.allSettled([
          fetchWithTimeout('/', 4000).then((res) =>
            isHtmlResponse(res) ? shellCache.put('/', res) : undefined
          ),
          fetchWithTimeout('/manifest.webmanifest', 3000).then((res) =>
            res.ok ? modCache.put('/manifest.webmanifest', res) : undefined
          ),
          fetchWithTimeout('/pharmacology-icon-832e5b20-192.png', 3000).then((res) =>
            res.ok ? modCache.put('/pharmacology-icon-832e5b20-192.png', res) : undefined
          ),
          fetchWithTimeout('/pharmacology-icon-832e5b20-512.png', 3000).then((res) =>
            res.ok ? modCache.put('/pharmacology-icon-832e5b20-512.png', res) : undefined
          ),
          fetchWithTimeout('/pharmacology-maskable-832e5b20-512.png', 3000).then((res) =>
            res.ok ? modCache.put('/pharmacology-maskable-832e5b20-512.png', res) : undefined
          ),
          fetchWithTimeout('/pharmacology-apple-touch-832e5b20.png', 3000).then((res) =>
            res.ok ? modCache.put('/pharmacology-apple-touch-832e5b20.png', res) : undefined
          ),
          fetchWithTimeout('/favicon-832e5b20-32x32.png', 3000).then((res) =>
            res.ok ? modCache.put('/favicon-832e5b20-32x32.png', res) : undefined
          ),
          fetchWithTimeout('/offline-packs/medical-ar-en-v1.json', 3000).then((res) =>
            res.ok ? modCache.put('/offline-packs/medical-ar-en-v1.json', res) : undefined
          ),
        ]);
      })()
    );
  });

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k !== DEV_SHELL_CACHE &&
                k !== DEV_MODULES_CACHE &&
                !k.startsWith('google-fonts') &&
                !k.startsWith('gstatic-fonts')
            )
            .map((k) => caches.delete(k))
        );
      })()
    );
  });

  sw.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    let url: URL;
    try {
      url = new URL(req.url);
    } catch {
      return;
    }

    if (url.origin !== sw.location.origin) {
      if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
        event.respondWith(
          (async () => {
            const cache = await caches.open('google-fonts-cache');
            const cached = await cache.match(req);
            if (cached) return cached;
            const res = await fetch(req);
            if (res.ok || res.type === 'opaque') {
              await cache.put(req, res.clone());
            }
            return res;
          })()
        );
      }
      return;
    }

    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/__/') ||
      url.pathname.startsWith('/__pharma') ||
      url.pathname === '/@vite/hmr'
    ) {
      return;
    }

    if (req.mode === 'navigate') {
      event.respondWith(
        (async () => {
          const shellCache = await caches.open(DEV_SHELL_CACHE);
          try {
            const netRes = await fetchWithTimeout(req, 10000);
            if (isHtmlResponse(netRes)) {
              await shellCache.put('/', netRes.clone());
              return netRes;
            }
          } catch {
            // Network unavailable -> serve cached app shell
          }
          const cachedRoot = await shellCache.match('/');
          if (cachedRoot) return cachedRoot;
          return fetch(req);
        })()
      );
      return;
    }

    event.respondWith(
      (async () => {
        const modCache = await caches.open(DEV_MODULES_CACHE);
        try {
          const netRes = await fetchWithTimeout(req, 10000);
          if (netRes.ok) {
            await modCache.put(req, netRes.clone());
          }
          return netRes;
        } catch {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const exact = await modCache.match(req);
            if (exact) return exact;
            const byPath = await modCache.match(req, { ignoreSearch: true });
            if (byPath) return byPath;
          }
          throw new Error('Dev module fetch failed');
        }
      })()
    );
  });
} else {
  // Production Mode (ais-pre-* & standalone PWA builds)
  const fullManifest = WB_MANIFEST_LIST;
  const coreManifest = fullManifest.filter(isCoreBootEntry);
  const secondaryManifest = fullManifest.filter((entry) => !isCoreBootEntry(entry));

  // Core App Shell + view chunks precached atomically during install so active version never hits 404 chunk skew
  precacheAndRoute(coreManifest.length > 0 ? coreManifest : fullManifest);
  cleanupOutdatedCaches();

  sw.addEventListener('install', (event) => {
    event.waitUntil(
      (async () => {
        await seedProdAppShell();
        if (!sw.registration?.active) {
          await sw.skipWaiting();
        }
      })()
    );
  });

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        await seedProdAppShell();
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k === DEV_SHELL_CACHE ||
                k === DEV_MODULES_CACHE ||
                k === 'pharma-dev-shell-v1' ||
                k === 'pharma-dev-modules-v1' ||
                k === 'pharma-dev-shell-v2' ||
                k === 'pharma-dev-modules-v2' ||
                k === 'pharma-dev-shell-v3' ||
                k === 'pharma-dev-modules-v3' ||
                k === 'pharma-dev-shell-v4' ||
                k === 'pharma-dev-modules-v4' ||
                k === 'pharma-dev-shell-v5' ||
                k === 'pharma-dev-modules-v5' ||
                k === 'pharma-app-shell-v1' ||
                k === 'pharma-app-shell-v2' ||
                k === 'pharma-app-shell-v3' ||
                k === 'pharma-app-shell-v4' ||
                k === 'pharma-app-shell-v5' ||
                k === 'pharma-app-assets-v1' ||
                k === 'pharma-app-assets-v2' ||
                k === 'pharma-app-assets-v3' ||
                k === 'pharma-app-assets-v4' ||
                k === 'pharma-app-assets-v5'
            )
            .map((k) => caches.delete(k))
        );
        // Remove stale legacy AH icon, un-fingerprinted icon, & manifest entries from the persistent packs cache
        // while keeping the offline medical translation dictionary intact.
        try {
          const packsCache = await caches.open(PROD_PACKS_CACHE);
          const reqs = await packsCache.keys();
          await Promise.all(
            reqs
              .filter((r) =>
                /\/(?:ah-|pharmacology-|favicon).*\.(?:png|ico|svg)$|bb7ffd80|\/manifest\.webmanifest$/i.test(
                  r.url
                )
              )
              .map((r) => packsCache.delete(r))
          );
        } catch {
          // Non-fatal
        }
      })()
    );
    // Warm remaining heavy optional assets non-blockingly
    void warmSecondaryEntriesInBackground(secondaryManifest);
  });

  // Never cache /api/* requests — always forward directly to network/serverless backend
  registerRoute(
    ({ url }) => url.origin === sw.location.origin && url.pathname.startsWith('/api/'),
    new NetworkOnly()
  );

  // Navigation requests (/, /index.html, /?fresh=..., SPA routes):
  // Always serve precached App Shell immediately offline & online, except explicit ?fresh= recovery reloads
  registerRoute(
    ({ request, url }) =>
      request.mode === 'navigate' &&
      url.origin === sw.location.origin &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/__/') &&
      !/\/[^/?]+\.[^/]+$/.test(url.pathname),
    async ({ request, url }) => {
      const shellCache = await caches.open(PROD_SHELL_CACHE);

      if (url.searchParams.has('fresh')) {
        try {
          const freshRes = await fetchWithTimeout(request, 3500);
          if (isHtmlResponse(freshRes)) {
            await shellCache.put('/index.html', freshRes.clone());
            await shellCache.put('/', freshRes.clone());
            return freshRes;
          }
        } catch {
          // Fall through to cached shell if offline
        }
      }

      const precached =
        (await matchPrecache('/index.html')) || (await matchPrecache('index.html'));
      if (precached) {
        return precached;
      }

      const cachedShell =
        (await shellCache.match('/index.html')) || (await shellCache.match('/'));
      if (cachedShell) {
        return cachedShell;
      }

      try {
        const netRes = await fetchWithTimeout(request, 5000);
        if (isHtmlResponse(netRes)) {
          await shellCache.put('/index.html', netRes.clone());
          await shellCache.put('/', netRes.clone());
        }
        return netRes;
      } catch {
        return new Response(
          '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pharmacology</title><body style="font-family:system-ui;text-align:center;padding:32px"><h3>Pharmacology</h3><p>جاري تجهيز الذاكرة المحلية، أعد المحاولة.</p></body></html>',
          {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }
        );
      }
    }
  );

  // Lazy & hashed app assets: Precache / Background-warmed Cache -> Network with timeout (cache 200 OK)
  registerRoute(
    ({ request, url }) =>
      request.method === 'GET' &&
      url.origin === sw.location.origin &&
      /\/assets\/.*\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname),
    async ({ request }) => {
      const precached = await matchPrecache(request.url);
      if (precached) return precached;

      const assetsCache = await caches.open(PROD_ASSETS_CACHE);
      const cached = await assetsCache.match(request);
      if (cached) return cached;

      const legacyCache = await caches.open('app-lazy-assets');
      const legacyCached = await legacyCache.match(request);
      if (legacyCached) return legacyCached;

      const netRes = await fetchWithTimeout(request, 12000);
      if (netRes.ok) {
        await assetsCache.put(request, netRes.clone());
      }
      return netRes;
    }
  );

  // Web App Manifest: ALWAYS NetworkFirst so Android Chrome detects icon/manifest updates promptly
  registerRoute(
    ({ request, url }) =>
      request.method === 'GET' &&
      url.origin === sw.location.origin &&
      url.pathname === '/manifest.webmanifest',
    new NetworkFirst({
      cacheName: PROD_MANIFEST_CACHE,
      networkTimeoutSeconds: 3,
      plugins: [
        new ExpirationPlugin({
          maxEntries: 2,
          maxAgeSeconds: 24 * 60 * 60,
        }),
        new CacheableResponsePlugin({
          statuses: [200],
        }),
      ],
    })
  );

  // Versioned brand icons & favicons (stored separately from offline medical dictionary packs)
  registerRoute(
    ({ request, url }) =>
      request.method === 'GET' &&
      url.origin === sw.location.origin &&
      /^\/(?:pharmacology-.*|favicon.*)\.(?:png|ico|svg)$/i.test(url.pathname),
    new CacheFirst({
      cacheName: PROD_ICONS_CACHE,
      plugins: [
        new ExpirationPlugin({
          maxEntries: 16,
          maxAgeSeconds: 365 * 24 * 60 * 60,
        }),
        new CacheableResponsePlugin({
          statuses: [0, 200],
        }),
      ],
    })
  );

  // Offline medical translation dictionary packs
  registerRoute(
    ({ request, url }) =>
      request.method === 'GET' &&
      url.origin === sw.location.origin &&
      /^\/offline-packs\/.*\.json$/i.test(url.pathname),
    new CacheFirst({
      cacheName: PROD_PACKS_CACHE,
      plugins: [
        new ExpirationPlugin({
          maxEntries: 20,
          maxAgeSeconds: 365 * 24 * 60 * 60,
        }),
        new CacheableResponsePlugin({
          statuses: [0, 200],
        }),
      ],
    })
  );

  // Google Fonts
  registerRoute(
    ({ url }) => url.origin === 'https://fonts.googleapis.com',
    new CacheFirst({
      cacheName: 'google-fonts-cache',
      plugins: [
        new ExpirationPlugin({
          maxEntries: 12,
          maxAgeSeconds: 365 * 24 * 60 * 60,
        }),
        new CacheableResponsePlugin({
          statuses: [0, 200],
        }),
      ],
    })
  );

  registerRoute(
    ({ url }) => url.origin === 'https://fonts.gstatic.com',
    new CacheFirst({
      cacheName: 'gstatic-fonts-cache',
      plugins: [
        new ExpirationPlugin({
          maxEntries: 16,
          maxAgeSeconds: 365 * 24 * 60 * 60,
        }),
        new CacheableResponsePlugin({
          statuses: [0, 200],
        }),
      ],
    })
  );
}
