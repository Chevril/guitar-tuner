// Offline support. Every file is fetched from the network when there is signal
// (so updates show up straight away) and saved; with no signal the saved copy is used.
// When releasing, bump V here to match the ?v= numbers in index.html and the JS imports.
const V = 12;
const CACHE = `tuner-v${V}`;
const FILES = [
  './',
  'index.html',
  `css/style.css?v=${V}`,
  `js/app.js?v=${V}`,
  `js/pitch.js?v=${V}`,
  `js/tunings.js?v=${V}`,
  `js/intonation.js?v=${V}`,
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // Don't wait forever on a weak signal: fall back to the saved copy after 3 s.
      const res = await Promise.race([
        fetch(req),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
      ]);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      return hit || (await cache.match('index.html')) || Response.error();
    }
  })());
});
