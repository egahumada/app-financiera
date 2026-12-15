# Mi Control Financiero — Etapas 1, 2 y 3

Aplicación web progresiva (PWA) móvil-primaria optimizada para computador y iPhone, diseñada para el control y planificación financiera personal mensual en pesos chilenos (**CLP**).

## Funcionalidades implementadas (Etapa 1)

- **Inicio (Panel Principal)**:
  - Total de ingresos del mes, total de cuentas del mes, cuentas pagadas, cuentas pendientes, total efectivamente pagado, dinero disponible y porcentaje comprometido.
  - Estado explícito **"Presupuesto pendiente de configurar"** cuando aún no hay ingresos registrados (no se inventan ni copian sueldos).
  - Alerta visual de **déficit** cuando los compromisos superan a los ingresos.
  - Botones rápidos `+ Agregar ingreso`, `+ Registrar gasto` y `+ Crear cuenta`, además de lista de cuentas con indicadores visuales de estado.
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
- **Historial unificado de movimientos**: listado cronológico de ingresos, gastos, pagos de cuentas, pagos de deudas y movimientos de ahorro con filtros por mes, año, categoría, tipo y búsqueda por descripción.

## Funcionalidades implementadas (Etapa 3)

- **Control de Deudas** (`Planif. → Deudas`):
  - Registro de créditos de consumo, tarjetas de crédito, préstamos y otras obligaciones con institución, descripción, monto original, saldo pendiente, cuota mensual, cuotas pagadas/totales, tasa de interés opcional y fecha de vencimiento.
  - Registro de pagos con actualización automática del saldo pendiente y conteo de cuotas, historial de pagos, edición, cierre manual o automático al llegar a `$0 CLP`, y bloqueo de pagos duplicados por número de cuota o doble descuento mensual (con soporte explícito de abonos extraordinarios).
- **Metas de Ahorro** (`Planif. → Ahorro`):
  - Múltiples objetivos simultáneos con nombre, monto objetivo y fecha deseada.
  - Registro de aportes y retiros (validando saldo disponible), porcentaje de avance, monto faltante, ahorro mensual sugerido e historial de movimientos por meta.
- **Calendario Financiero** (`Planif. → Calendario`):
  - Vista mensual interactiva con navegación entre meses, identificación visual de próximos vencimientos y eventos vencidos, diferenciación entre ingresos, pagos realizados y compromisos pendientes de cuentas y deudas.
- **Proyección Financiera** (`Planif. → Proyección`):
  - Cálculo de saldo proyectado al fin del mes considerando saldo inicial, ingresos reales registrados (sin asumir sueldo fijo), egresos reales, cuentas pendientes/recurrentes, cuotas de deudas activas sin duplicar pagos realizados y remanente opcional de presupuestos por categoría.
  - Diferenciación explícita entre valores **Reales** y **Estimados**, más proyección a 6 meses futuros.
- **Informes y Exportación** (`Planif. → Informes`):
  - Resumen mensual y anual seleccionable, comparación ingresos vs egresos, evolución de deudas, evolución del ahorro, distribución de gastos por categoría y exportación directa a **CSV** (UTF-8 BOM) y **Excel (`.xlsx`)** multihoja sin dependencias externas.

## Estructura del proyecto

- `index.html`, `manifest.json`, `sw.js`, `_headers` — Shell PWA listo para despliegue estático (sin paso de build).
- `src/domain/` — Formato CLP (`currency.js`), fechas `DD/MM/AAAA` (`dates.js`), lógica financiera centralizada (`finance.js`) y exportación CSV/XLSX (`export.js`).
- `src/data/` — Persistencia IndexedDB (`indexeddb-adapter.js`), cliente Supabase (`supabase-client.js`) y repositorio (`repository.js`).
- `src/ui/` — Vistas (`inicio.js`, `ingresos.js`, `gastos.js`, `cuentas.js`, `presupuesto.js`, `historial.js`, `deudas.js`, `ahorro.js`, `calendario.js`, `proyeccion.js`, `informes.js`) y modales (`modals.js`).
- `supabase/schema.sql` — Tablas Etapa 1 (`profiles`, `financial_periods`, `incomes`, `bill_templates`, `bill_instances`, `bill_payments`) + RLS.
- `supabase/stage2_expenses_budgets.sql` — Tablas Etapa 2 (`expenses`, `category_budgets`) + RLS por usuario.
- `supabase/stage3_planning_modules.sql` — Tablas Etapa 3 (`debts`, `debt_payments`, `savings_goals`, `savings_movements`) + RLS por usuario.
- `tests/` — Pruebas unitarias y E2E en Playwright (Chromium móvil/escritorio y WebKit iOS).

## Despliegue en Supabase y Cloudflare

1. **Supabase**:
   - Ejecuta en orden en el **SQL Editor** de tu proyecto Supabase:
     1. `supabase/schema.sql` (Etapa 1)
     2. `supabase/stage2_expenses_budgets.sql` (Etapa 2)
     3. `supabase/stage3_planning_modules.sql` (Etapa 3)
   - Configura la **Project URL** y la **clave pública (`anon` / `publishable`)** en `src/config.js` o desde el botón de cuenta dentro de la aplicación. Nunca expongas `service_role`.
2. **Pruebas locales**:
   - `npm run test:unit` — Ejecuta las 15 pruebas unitarias y de sincronización.
   - `npm run test:e2e` — Ejecuta las suites E2E de Etapas 1, 2 y 3 en Chromium y WebKit.
