# Mi Control Financiero — Etapa 1

Aplicación web progresiva (PWA) móvil-primaria optimizada para iPhone, diseñada para el control financiero personal mensual en pesos chilenos (**CLP**).

## Funcionalidades implementadas (Etapa 1)

- **Inicio (Panel Principal)**:
  - Total de ingresos del mes, total de cuentas del mes, cuentas pagadas, cuentas pendientes, total efectivamente pagado, dinero disponible y porcentaje comprometido.
  - Estado explícito **"Presupuesto pendiente de configurar"** cuando aún no hay ingresos registrados (no se inventan ni copian sueldos).
  - Alerta visual de **déficit** cuando los compromisos superan a los ingresos.
  - Botones rápidos `+ Agregar ingreso` y `+ Crear cuenta`, además de lista de cuentas con indicadores visuales de estado.
- **Ingresos Variables**:
  - Registro independiente por mes para `Sueldo líquido`, `Horas extras`, `Turnos nocturnos`, `Aguinaldos`, `Bonos` y `Otros ingresos`.
  - Crear, editar y eliminar registros con monto entero CLP, fecha (`DD/MM/AAAA`) y descripción opcional.
- **Cuentas Mensuales**:
  - 9 cuentas iniciales de ejemplo (`Mercadería`, `Pensión Samuel`, `Dividendo`, `Línea de crédito`, `Gas`, `Agua`, `Luz`, `Internet`, `Celular`), con montos editables.
  - Estados `Pendiente`, `Pagada` y `Vencida`, tipo `Fija` / `Variable`, categoría, vencimiento y repetición mensual mediante plantillas recurrentes (`bill_templates`) que no alteran meses anteriores.
- **Pagos sin doble descuento**:
  - Al marcar como pagada se registra fecha de pago, monto realmente pagado (pudiendo diferir del presupuestado), estado y movimiento en `bill_payments`.
  - Cálculo centralizado: `Dinero disponible = ingresos recibidos - compromisos del período` (pagadas por su monto real + pendientes/vencidas por su monto presupuestado).
- **Historial Mensual**:
  - Consulta íntegra por mes de ingresos, cuentas, importes presupuestados, realmente pagados, pendientes y saldo final calculado.
- **Persistencia local + Supabase**:
  - Persistencia offline inmediata con **IndexedDB** y sincronización segura con **Supabase** (Auth + PostgREST + RLS).

## Estructura del proyecto

- `index.html`, `manifest.json`, `sw.js`, `_headers` — Shell PWA listo para **Cloudflare Pages** (sin paso de build).
- `src/domain/` — Formato CLP (`currency.js`), fechas `DD/MM/AAAA` (`dates.js`) y lógica financiera centralizada (`finance.js`).
- `src/data/` — Persistencia IndexedDB (`indexeddb-adapter.js`), cliente Supabase (`supabase-client.js`) y repositorio (`repository.js`).
- `src/ui/` — Vistas (`inicio.js`, `ingresos.js`, `cuentas.js`, `historial.js`) y modales (`modals.js`).
- `supabase/schema.sql` — Tablas (`profiles`, `financial_periods`, `incomes`, `bill_templates`, `bill_instances`, `bill_payments`), claves, restricciones y políticas RLS.
- `tests/` — Pruebas unitarias, de sincronización y E2E en Playwright (Chromium y WebKit iOS).

## Despliegue en Supabase y Cloudflare Pages

1. **Supabase**:
   - Crea un proyecto en Supabase y ejecuta el contenido de `supabase/schema.sql` en el **SQL Editor**.
   - Configura la **Project URL** y la **clave pública (`anon` / `publishable`)** en `src/config.js` o directamente desde el botón de cuenta dentro de la aplicación. Nunca expongas `service_role`.
2. **Cloudflare Pages**:
   - Conecta el repositorio de GitHub a Cloudflare Pages.
   - Framework preset: `None` / sitio estático.
   - Build command: *(vacío)* — Build output directory: `.` (raíz).
