const CACHE_NAME = 'mcf-etapa7-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './assets/character/idle.png',
  './assets/character/character_master.png',
  './assets/character/greeting.png',
  './assets/character/thinking.png',
  './assets/character/celebrating.png',
  './assets/character/worried.png',
  './assets/character/sleeping.png',
  './src/styles/app.css',
  './src/main.js',
  './src/config.js',
  './src/domain/currency.js',
  './src/domain/dates.js',
  './src/domain/export.js',
  './src/domain/finance.js',
  './src/domain/analytics.js',
  './src/domain/automation.js',
  './src/domain/assistant.js',
  './src/data/indexeddb-adapter.js',
  './src/data/supabase-client.js',
  './src/data/repository.js',
  './src/security/pattern-lock.js',
  './src/security/webauthn.js',
  './src/security/security-manager.js',
  './src/ui/utils.js',
  './src/ui/toast.js',
  './src/ui/modals.js',
  './src/ui/charts.js',
  './src/ui/character.js',
  './src/ui/views/lock-screen.js',
  './src/ui/views/seguridad.js',
  './src/ui/views/asistente.js',
  './src/ui/views/inicio.js',
  './src/ui/views/ingresos.js',
  './src/ui/views/gastos.js',
  './src/ui/views/cuentas.js',
  './src/ui/views/presupuesto.js',
  './src/ui/views/historial.js',
  './src/ui/views/plan-nav.js',
  './src/ui/views/deudas.js',
  './src/ui/views/ahorro.js',
  './src/ui/views/recurrentes.js',
  './src/ui/views/calendario.js',
  './src/ui/views/proyeccion.js',
  './src/ui/views/cierres.js',
  './src/ui/views/informes.js',
  './src/ui/views/analisis-nav.js',
  './src/ui/views/analisis-resumen.js',
  './src/ui/views/analisis-gastos.js',
  './src/ui/views/recordatorios.js',
  './src/ui/views/analisis-simulador.js',
  './src/ui/views/analisis-comparar.js',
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
