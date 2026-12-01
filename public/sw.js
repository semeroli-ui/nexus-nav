/* ============================================================
   NEXUS · 星穹导航  |  Service Worker
   静态资源缓存优先，接口一律走网络，后台页面不缓存
   ============================================================ */

const CACHE = 'nexus-nav-v1';
const STATIC = [
  '/',
  '/index.html',
  '/assets/style.css',
  '/assets/app.js',
  '/assets/fonts/orbitron-latin.woff2',
  '/assets/fonts/inter-latin.woff2',
  '/favicon.svg',
  '/favicon.ico',
  '/site.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(STATIC))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 接口和后台不做缓存，保证数据与管理操作实时生效
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin/')) return;

  // 页面导航走网络优先，重新部署后不会被旧缓存锁住
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
