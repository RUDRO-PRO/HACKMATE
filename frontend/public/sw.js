/* Public HTML shells and static assets only. Account data remains in scoped IndexedDB. */
const CACHE = 'hackmate-shell-v1';
const SHELLS = ['/judge', '/judge/login'];
const ASSETS = ['/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];
const cacheable = (response) => response.ok && response.type !== 'opaque' && !response.redirected;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELLS.map(async (path) => {
      const response = await fetch(new Request(path, { cache: 'reload', credentials: 'same-origin' }));
      if (!cacheable(response) || !response.headers.get('content-type')?.includes('text/html')) throw new Error('App shell unavailable');
      await cache.put(path, response.clone());
      // Include the route's scripts/CSS even if they loaded before this worker claimed the tab.
      const html = await response.text();
      const assets = new Set(Array.from(html.matchAll(/(?:src|href)="([^"<>]+)"/g), (match) => match[1].replaceAll('&amp;', '&')));
      await Promise.all([...assets].filter((url) => url.startsWith('/_next/static/')).map(async (url) => {
        const asset = await fetch(url); if (cacheable(asset)) await cache.put(url, asset);
      }));
    }));
    await Promise.all(ASSETS.map(async (path) => { const response = await fetch(path); if (cacheable(response)) await cache.put(path, response); }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter((key) => key.startsWith('hackmate-shell-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  const route = url.pathname.replace(/\/$/, '');
  if (request.mode === 'navigate' && SHELLS.includes(route)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (cacheable(response) && response.headers.get('content-type')?.includes('text/html')) {
          // Smart QR query strings share the same non-personalized client shell.
          await cache.put(route, response.clone());
          return response;
        }
        return (await cache.match(route)) || response;
      } catch {
        return (await cache.match(route)) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || ASSETS.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (cacheable(response)) await cache.put(request, response.clone());
      return response;
    })());
  }
});
