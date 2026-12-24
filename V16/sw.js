const CACHE = 'pdf-translator-v16b';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll([
        './', './index.html', './manifest.webmanifest', './image-engine.js',
        './apple-touch-icon.png', './icon-192.png', './icon-512.png',
        './curated/protocolo-es.jpg',
        './lens/ios-lens.js', './lens/engine.js', './lens/transport.js', './lens/types.js',
        './lens/store.js', './lens/cache.js', './lens/textlike.js', './lens/likeness.js',
        './lens/detect.js', './lens/image.js', './lens/protobuf.js',
        './lens/request.js', './lens/response.js', './lens/text.js',
        './lens/lens/client.js', './lens/lens/ask.js', './lens/lens/tiles.js',
        './lens/lens/request.js', './lens/lens/response.js', './lens/lens/text.js',
        './lens/lens/search.js', './lens/lens/gen/fields.js',
        './lens/render/canvas.js', './lens/render/bubble.js', './lens/render/hull.js',
        './lens/render/background.js', './lens/render/edits.js', './lens/render/cover.js',
        './lens/render/layout.js', './lens/render/overlay.js', './lens/render/watch.js'
      ]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE && (
        n.startsWith('pdf-translator-v') ||
        n.startsWith('pdf-image-translator-ios-')
      )).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const req = event.request;

  if (req.mode === 'navigate' || new URL(req.url).pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(req).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return response;
      }).catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((response) => {
      if (response.ok && (req.url.startsWith('https://cdn.jsdelivr.net') || new URL(req.url).origin === self.location.origin)) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return response;
    }))
  );
});
