// Service worker: caches only the app shell (code, styles, icons).
// Financial data is never cached here. Bump CACHE on every release.
const CACHE = 'ff-shell-v0.85.0';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/config.js', 'js/kategorien.js', 'js/rules.js', 'js/fixkosten.js', 'js/zeitraum.js', 'js/kontostand.js', 'js/verbrauch.js', 'js/kredit.js', 'js/bank-csv.js', 'js/amazon-csv.js', 'js/xlsx.js', 'js/trade-republic.js', 'js/scalable.js', 'js/depot.js', 'js/kurse.js', 'js/krypto.js', 'js/freibetrag.js', 'js/tresor.js', 'js/offenhalten.js', 'js/supabase.js', 'js/store.js', 'js/verbrauch-ansicht.js', 'js/kredit-ansicht.js', 'js/amazon-ansicht.js', 'js/freibetrag-ansicht.js', 'js/krypto-ansicht.js', 'js/depot-ansicht.js', 'js/app.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Same-origin GET only; network first so updates arrive, cache as offline fallback.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
