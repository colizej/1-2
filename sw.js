// BUILD подставляет CI из хеша коммита (см. .github/workflows/pages.yml): каждый
// деплой — новый Service Worker, старый кэш вычищается в activate. Локально
// остаётся 'dev'.
const BUILD = 'dev';
const CACHE_NAME = 'odindva-' + BUILD;

// Оболочка приложения: качается при установке SW. Ничего тяжёлого сюда не класть —
// всё из этого списка скачивается до первого взаимодействия.
const ASSETS = [
  './',
  './index.html',
  './static/style.css',
  './static/app.js',
  './static/consent.js',
  './manifest.json',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './sounds/beep_tick.m4a',
  './sounds/beep_go.m4a',
  './sounds/beep_warn.m4a',
  './sounds/beep_end.m4a',
];

// Демо-музыка в кэш SW не попадает: app.js и так кладёт её в IndexedDB,
// второй копии на устройстве не нужно.
const SKIP_CACHE = /\/sounds\/demo_/;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function cacheable(response) {
  return response && response.status === 200 && response.type === 'basic';
}

// Навигация: сначала сеть, кэш — запасной вариант. Так новая версия видна сразу
// после деплоя, а офлайн по-прежнему открывается. Параметры запроса (?utm_,
// ?yclid=) отбрасываются: страница одна, и в кэше она лежит под './'.
async function handleNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  const url = new URL(request.url);
  const key = url.pathname.endsWith('/') ? './' : url.pathname;
  try {
    const fresh = await fetch(request);
    if (cacheable(fresh)) cache.put(key, fresh.clone());
    return fresh;
  } catch {
    return (await cache.match(key)) || (await cache.match('./')) || Response.error();
  }
}

// Статика: отдаём из кэша, в фоне обновляем (stale-while-revalidate).
async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request).then(response => {
    if (cacheable(response)) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  if (cached) return cached;
  const fresh = await network;
  return fresh || Response.error();
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (SKIP_CACHE.test(url.pathname)) return;

  if (e.request.mode === 'navigate') {
    e.respondWith(handleNavigation(e.request));
  } else {
    e.respondWith(handleAsset(e.request));
  }
});
