# Mi Control Financiero — Etapas 1 y 2

Aplicación web progresiva (PWA) móvil-primaria optimizada para computador y iPhone, diseñada para el control financiero personal mensual en pesos chilenos (**CLP**).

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

## Funcionalidades implementadas (Etapa 2)

- **Gastos**: registro, edición y eliminación de gastos diarios con fecha (`DD/MM/AAAA`), descripción, monto CLP, 11 categorías (`Vivienda`, `Alimentación`, `Supermercado`, `Feria/Verduras`, `Transporte`, `Combustible`, `Servicios básicos`, `Salud`, `Deudas`, `Entretención`, `Otros`) y medio de pago (`Débito`, `Crédito`, `Efectivo`, `Transferencia`, `Otro`).
- **Presupuestos por categoría**: topes mensuales por categoría con barra de uso, monto gastado, saldo disponible, copia desde el mes anterior y alertas automáticas al acercarse (`>= 80%`), alcanzar (`100%`) o superar (`> 100%`) el presupuesto.
- **Resumen financiero ampliado**: total de ingresos, gastos diarios, egresos totales, saldo disponible, distribución porcentual de gastos por categoría y comparación directa con meses anteriores.
- **Historial unificado de movimientos**: listado cronológico de ingresos, gastos y pagos de cuentas con filtros por mes, año, categoría, tipo y búsqueda por descripción, además de edición y eliminación directa.

## Estructura del proyecto

- `index.html`, `manifest.json`, `sw.js`, `_headers` — Shell PWA listo para **Cloudflare Pages** (sin paso de build).
- `src/domain/` — Formato CLP (`currency.js`), fechas `DD/MM/AAAA` (`dates.js`) y lógica financiera centralizada (`finance.js`).
- `src/data/` — Persistencia IndexedDB (`indexeddb-adapter.js`), cliente Supabase (`supabase-client.js`) y repositorio (`repository.js`).
- `src/ui/` — Vistas (`inicio.js`, `ingresos.js`, `gastos.js`, `cuentas.js`, `presupuesto.js`, `historial.js`) y modales (`modals.js`).
- `supabase/schema.sql` — Tablas Etapa 1 (`profiles`, `financial_periods`, `incomes`, `bill_templates`, `bill_instances`, `bill_payments`) + RLS.
- `supabase/stage2_expenses_budgets.sql` — Tablas Etapa 2 (`expenses`, `category_budgets`) + RLS por usuario.
- `tests/` — Pruebas unitarias, de sincronización y E2E en Playwright (Chromium móvil/escritorio y WebKit iOS).

## Despliegue en Supabase y Cloudflare Pages

1. **Supabase**:
   - Ejecuta `supabase/schema.sql` (Etapa 1) y luego `supabase/stage2_expenses_budgets.sql` (Etapa 2) en el **SQL Editor** de tu proyecto Supabase.
   - Configura la **Project URL** y la **clave pública (`anon` / `publishable`)** en `src/config.js` o directamente desde el botón de cuenta dentro de la aplicación. Nunca expongas `service_role`.
2. **Cloudflare Pages**:
   - Conecta el repositorio de GitHub a Cloudflare Pages.
   - Framework preset: `None` / sitio estático.
   - Build command: *(vacío)* — Build output directory: `.` (raíz).
