const CACHE_NAME = 'mcf-etapa3-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './src/styles/app.css',
  './src/main.js',
  './src/config.js',
  './src/domain/currency.js',
  './src/domain/dates.js',
  './src/domain/export.js',
  './src/domain/finance.js',
  './src/data/indexeddb-adapter.js',
  './src/data/supabase-client.js',
  './src/data/repository.js',
  './src/ui/utils.js',
  './src/ui/toast.js',
  './src/ui/modals.js',
  './src/ui/views/inicio.js',
  './src/ui/views/ingresos.js',
  './src/ui/views/gastos.js',
  './src/ui/views/cuentas.js',
  './src/ui/views/presupuesto.js',
  './src/ui/views/historial.js',
  './src/ui/views/plan-nav.js',
  './src/ui/views/deudas.js',
  './src/ui/views/ahorro.js',
  './src/ui/views/calendario.js',
  './src/ui/views/proyeccion.js',
  './src/ui/views/informes.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first para reflejar actualizaciones al instante y usar caché si está offline
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
