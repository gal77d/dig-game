// שומר את המשחק בטלפון כדי שייפתח גם בלי אינטרנט.
// כשיש אינטרנט תמיד נטענת הגרסה החדשה.
const CACHE = 'games-v2';
const FILES = ['./', './index.html', './detector.webmanifest', './icons/detector-180.png', './icons/detector-192.png', './icons/detector-512.png', './fishing.html', './fishing.webmanifest', './icons/fish-180.png', './icons/fish-192.png', './icons/fish-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
