// Opens the app without a connection. Online, the newest version is always fetched first.
const CACHE = 'meowscles-v2';
const SHELL = ['./', 'styles.css', 'manifest.json', 'js/app.js', 'js/core.js', 'js/sync.js', 'js/cloud.js', 'js/icons.js', 'js/quotes.js', 'icons/apple-touch-icon.png',
  'assets/meowscles_cat.png', 'assets/mood_1.png', 'assets/mood_2.png', 'assets/mood_3.png', 'assets/mood_4.png', 'assets/mood_5.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('meowscles-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/__')) return; // Firebase sign-in pages
    e.respondWith(fresh(e.request));
  } else if (url.href.startsWith('https://www.gstatic.com/firebasejs/')) e.respondWith(cached(e.request)); // versioned, never changes
});

async function fresh(req) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? './' : req;
  const network = fetch(req).then((res) => {
    if (res.ok && !res.redirected) cache.put(key, res.clone());
    return res;
  });
  network.catch(() => {});
  const slow = new Promise((r) => setTimeout(r, 3000)).then(() => cache.match(key));
  try {
    return (await Promise.race([network, slow])) || (await network);
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}
async function cached(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
