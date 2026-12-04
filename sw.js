// Service worker: lets Drills open offline.
// App files: try the network first (so updates show up right away), fall back to the saved copy.
// Lichess requests are never touched here; studies are stored in IndexedDB by the app.

const CACHE = 'drills-v3';
const SOUND_CACHE = 'drills-sounds'; // Lichess piece sounds, kept across app updates
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/lichess.js',
  './js/pgn.js',
  './js/sync.js',
  './js/ui.js',
  './js/board.js',
  './js/sound.js',
  './js/lines.js',
  './js/positions.js',
  './js/review.js',
  './sounds/Move.wav',
  './sounds/Capture.wav',
  './sounds/Check.wav',
  './js/preview.js',
  './js/sets.js',
  './vendor/chess.js',
  './vendor/chessground/chessground.min.js',
  './vendor/chessground/chessground.base.css',
  './vendor/chessground/chessground.cburnett.css',
  './icons/icon-192.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SOUND_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Lichess's piece sounds (see js/sound.js): keep a copy on the device once loaded, so they
  // still play offline. Cache first; they never change.
  if (req.method === 'GET' && url.origin === 'https://lichess1.org' && url.pathname.startsWith('/assets/sound/')) {
    event.respondWith((async () => {
      const cache = await caches.open(SOUND_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Pages are cached without their query string, so the login return (./?code=...) maps to the app shell.
    const key = req.mode === 'navigate' ? new Request(url.origin + url.pathname) : req;
    try {
      // no-cache: ask the server every time (cheap when unchanged). Without it the browser reuses
      // its own copy for up to 10 minutes (GitHub Pages' max-age), which hides new versions.
      const res = await withTimeout(fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }), 4000);
      if (req.mode === 'navigate' && res.redirected) return Response.redirect(res.url, 302);
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch {
      const cached = await cache.match(key, { ignoreSearch: true });
      return cached || Response.error();
    }
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
