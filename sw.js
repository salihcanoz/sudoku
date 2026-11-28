'use strict';
// The shell is revalidated on every page load (see refreshShell), so
// edits to listed files need no version bump. Bump only to discard the cache outright.
const CACHE_PREFIX = `sudoku-${self.registration.scope}-`;
const CACHE_NAME = `${CACHE_PREFIX}v18`;
const APP_FILES = [
  './', './index.html', './style.css', './languages.js', './script.js',
  './logic.js', './puzzles.js', './pwa.js', './manifest.webmanifest', './icons/icon-192.png',
  './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'
];
const shellRequests = cache => APP_FILES.map(path => new Request(new URL(path, self.registration.scope), { cache }));
let refreshing = null;
// How long a page load waits for fresh files before falling back to the cached shell.
const REFRESH_WAIT_MS = 3000;
// Revalidates every shell file and stores them together, so a load gets one
// consistent, current version. addAll stores nothing if any file fails (e.g. offline).
function refreshShell() {
  refreshing ||= caches.open(CACHE_NAME)
    .then(cache => cache.addAll(shellRequests('no-cache')))
    .catch(() => {})
    .finally(() => { refreshing = null; });
  return refreshing;
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    // Reload avoids filling a new offline cache with stale HTTP-cache files.
    await cache.addAll(shellRequests('reload'));
    await self.skipWaiting();
  }));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    if (request.mode === 'navigate') {
      // Bring the shell up to date before answering, so a change shows on this load
      // rather than the next one. Offline or on a slow network the cached shell is used.
      const refresh = refreshShell();
      event.waitUntil(refresh);
      let timer;
      await Promise.race([refresh, new Promise(resolve => { timer = setTimeout(resolve, REFRESH_WAIT_MS); })]);
      clearTimeout(timer);
    }
    const cache = await caches.open(CACHE_NAME);
    const shellURL = new URL(request.url);
    shellURL.search = '';
    const cached = await cache.match(shellURL.href);
    if (cached) return cached;
    try {
      return await fetch(request);
    } catch (error) {
      if (request.mode === 'navigate') return await cache.match(new URL('./index.html', self.registration.scope).href);
      throw error;
    }
  })());
});
