/* จดจำ: makes the web app work offline. Change VERSION whenever any file changes. */
const VERSION = 'jodjam-1.2.0';
const FILES = [
  './', 'index.html', 'slipparse.js', 'manifest.webmanifest', 'logo.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
  'ocr/tesseract.min.js', 'ocr/worker.min.js',
  'ocr/core/tesseract-core-simd-lstm.wasm.js', 'ocr/core/tesseract-core-lstm.wasm.js',
  'tessdata/tha.gzdata', 'tessdata/eng.gzdata'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('index.html').then(r => r || fetch(req));
      return fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      });
    })
  );
});
