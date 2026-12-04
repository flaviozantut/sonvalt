// Sonvalt service worker: network-first with cache fallback, so updates arrive immediately
// when online and the app keeps working offline.
const CACHE = 'sonvalt-v7';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/main.js', 'js/synth-processor.js', 'js/wavetables.js', 'js/params.js', 'js/fx.js',
  'js/ui.js', 'js/presets.js', 'js/presets-library.js', 'js/wtedit.js', 'js/seq.js', 'js/browser.js', 'js/preview.js', 'js/preset-schema.js', 'js/storage.js', 'js/history.js', 'js/share.js', 'js/wav.js', 'js/recorder-processor.js', 'js/midiclock.js', 'js/settings.js', 'js/random.js', 'js/tuning.js', 'js/pwa.js', 'js/sonvalt-dsp.wasm',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
