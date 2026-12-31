// VERSION se calcula con `npm run version-sw`; una prueba falla si queda desactualizada.
const VERSION = '665a0a0fed3f';
const PREFIX = 'journal-';
const FILES = [
  './', 'styles.css', 'manifest.webmanifest',
  'src/app.js', 'src/autosave.js', 'src/backup.js', 'src/dates.js', 'src/dom.js',
  'src/editor.js', 'src/ink.js', 'src/journal-views.js', 'src/pdf.js', 'src/repository.js',
  'src/settings-views.js', 'src/share.js', 'src/templates.js', 'src/zip.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(PREFIX + VERSION);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // El origen se comparte con otras páginas: solo se tocan cachés propias.
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== PREFIX + VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const cache = await caches.open(PREFIX + VERSION);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
