# Mi Control Financiero — Etapas 1 a 5

Aplicación web progresiva (PWA) móvil-primaria optimizada para computador y iPhone, diseñada para el control, planificación, análisis y automatización financiera personal mensual en pesos chilenos (**CLP**).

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

## Funcionalidades implementadas (Etapa 4)

- **Dashboard financiero avanzado** (`Análisis → Dashboard e Indicadores`):
  - Evolución mensual de ingresos, egresos y ahorro con gráficos SVG nativos sin dependencias.
  - Saldo disponible real, comparación directa frente al mes anterior y selector de períodos históricos.
- **Análisis de gastos** (`Análisis → Análisis Gastos`):
  - Categorías con mayor gasto y porcentajes, detección automática de aumentos significativos (`>= 20%` y `>= $10.000 CLP`) respecto del mes anterior, clasificación entre gastos habituales/recurrentes y puntuales/extraordinarios, con filtros por período y categoría.
- **Alertas financieras deduplicadas**:
  - Consolidación única (sin alertas duplicadas) de presupuestos (`>= 80%`, `100%`, superado), próximos vencimientos y atrasos de cuentas/deudas, déficit del período y meses con saldo proyectado negativo.
- **Simulador financiero** (`Análisis → Simulador`):
  - Simulación independiente en memoria (nunca altera los movimientos reales) para evaluar reducción de gastos, aumento del ahorro mensual, pago anticipado de deudas y cambios en ingresos sobre el saldo a 6 meses.
- **Indicadores financieros**:
  - Porcentaje de ahorro mensual, porcentaje de ingresos comprometidos, gastos fijos vs variables, capacidad de ahorro, saldo disponible después de compromisos y evolución del patrimonio neto (calculado únicamente cuando existen al menos 2 períodos y datos de ahorro o deudas).
- **Comparación histórica** (`Análisis → Comparar Meses`):
  - Comparación entre dos meses cualesquiera en CLP y porcentajes, desglose por categoría, detección de tendencias y gráfico histórico multi-mes.

## Funcionalidades implementadas (Etapa 5)

- **Movimientos recurrentes** (`Planif. → Recurrentes`):
  - Reglas de ingresos y gastos con frecuencia semanal, quincenal, mensual, anual o personalizada, fecha de inicio/término, cuenta asociada y modo configurable (**requiere confirmación** por defecto o registro automático).
  - Control de ocurrencias mediante clave única (`occurrence_key`) para evitar duplicaciones, permitiendo ajustar monto y fecha antes de confirmar u omitir.
- **Calendario financiero ampliado** (`Planif. → Calendario`):
  - Vistas **Mes**, **Semana** y **Día**, mostrando ingresos previstos, gastos recurrentes, vencimientos, cuotas y fecha de cierre mensual, con acción directa para confirmar o marcar como pagado/recibido.
- **Recordatorios inteligentes** (`Análisis → Recordatorios`):
  - Alertas configurables por tipo (vencimientos próximos/atrasados, presupuestos 80%/100%, saldo proyectado negativo y recurrentes pendientes) sin duplicados, con soporte de **notificaciones del navegador** y respaldo dentro de la app.
- **Registro rápido + Detección de duplicados** (botón flotante `+ Rápido`):
  - Disponible desde cualquier sección con monto destacado, categorías sugeridas según historial, selección de cuenta, confirmación previa y advertencia ante posibles duplicados (permitiendo continuar si son movimientos distintos).
- **Cierre mensual automático** (`Planif. → Cierres`):
  - Instantáneas reproducibles sin alterar históricos con ingresos, gastos, ahorro, categorías, presupuestos excedidos, deudas pendientes, comparación mensual y exportación a **CSV** / **Excel (`.xlsx`)**.
- **Proyección de disponibilidad 30 / 60 / 90 días** (`Planif. → Proyección`):
  - Separa claramente **Saldo real**, **Ingresos previstos**, **Gastos previstos** y **Saldo proyectado**.

## Funcionalidades Etapa 6 (Identidad Visual, Personaje Virtual, Seguridad y Compatibilidad iPhone/Android)

- **Identidad Anime 2D y Personaje Oficial** (`assets/character/`, `src/ui/character.js`):
  - Tema oscuro moderno (`#090b16`) con acentos morado eléctrico, azul cian y naranja.
  - Personaje oficial basado en `character_master.png`, `idle.png` (`1024×438`, 8 fotogramas `128×438`) y las 5 poses dedicadas (`greeting.png` `177×438`, `thinking.png` `150×438`, `celebrating.png` `200×438`, `worried.png` `165×438`, `sleeping.png` `159×438`) sin deformación en Inicio, Pantalla de Bloqueo y Seguridad.
- **Bloqueo local y Pantalla de Bienvenida** (`src/security/`, `src/ui/views/lock-screen.js`):
  - Cuadrícula interactiva `3 × 3` cifrada localmente con **PBKDF2-SHA256** (`100.000` iteraciones + sal aleatoria de 16 bytes; nunca en texto plano ni enviada a Supabase) y espera progresiva ante fallos.
  - Biometría y Passkeys reales vía WebAuthn de plataforma (Face ID, Touch ID, Windows Hello, Android) sin simulación cuando no está disponible.
  - Bloqueo automático configurable (`5`, `10`, `15` predeterminado o `30` minutos) y bloqueo manual inmediato que oculta y vacía los datos financieros del DOM.
  - Expiración máxima de sesión Supabase de **8 horas** desde el login; el desbloqueo local no extiende el límite y al cumplirse solicita reautenticación en Supabase.
- **PWA y Compatibilidad iPhone / Android / Escritorio**:
  - Íconos PNG dedicados (`180×180` Apple Touch Icon, `192×192`, `512×512` y maskable), `viewport-fit=cover`, manejo de áreas seguras (`env(safe-area-inset-*)`), inputs `>= 16px` en móviles para evitar zoom automático en Safari iOS y manejo de teclado virtual (`visualViewport`).

## Funcionalidades Etapa 7 y Última (Asistente Financiero Inteligente)

- **Centro "ASISTENTE FINANCIERO"** (`Asist.` en navegación / acceso directo en Inicio):
  - Protagonizado por el personaje Anime oficial con reacciones contextuales (`greeting`, `thinking`, `celebrating`, `worried`, `idle`).
  - Comprende consultas en español natural sobre ingresos, gastos, saldos reales/comprometidos, presupuestos, deudas prioritarias, próximos vencimientos, comparación mensual, ahorro y proyecciones a 30/60/90 días, reutilizando exactamente los módulos de cálculo de Etapas 1 a 5 (cero APIs externas pagadas obligatorias y puente modular backend listo en `createExternalAIProviderAdapter`).
- **Simulador "¿Qué pasaría si...?" y Recomendaciones fundamentadas**:
  - Simula cambios de gastos por categoría o porcentaje, ahorro adicional, adelanto de deudas, ingresos extraordinarios, gastos inesperados o eliminación de compromisos recurrentes en horizontes de 3, 6 y 12 meses sin mutar datos reales.
  - Emite recomendaciones explicando qué detectó, qué datos reales utilizó, por qué importa, acción sugerida e impacto estimado.
- **Memoria financiera e historial privado**:
  - Conversaciones persistidas localmente en IndexedDB (`DB_VERSION = 5`) y sincronizadas en Supabase (`assistant_conversations` y `assistant_messages`) con políticas RLS estrictas por `auth.uid() = user_id` y modo estricto de solo lectura financiera.

## Estructura del proyecto

- `index.html`, `manifest.json`, `sw.js`, `_headers` — Shell PWA listo para despliegue estático en Cloudflare Pages (sin paso de build).
- `assets/character/` — Recursos gráficos oficiales del personaje (`character_master.png`, `idle.png`, `greeting.png`, `thinking.png`, `celebrating.png`, `worried.png`, `sleeping.png`).
- `icons/` — Íconos PWA SVG y PNG para Safari iOS (`icon-180.png`), Android (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) y escritorio.
- `src/domain/` — Formato CLP (`currency.js`), fechas (`dates.js`), lógica financiera (`finance.js`), exportación (`export.js`), análisis (`analytics.js`), automatización (`automation.js`) y motor del asistente (`assistant.js`).
- `src/security/` — Patrón `3 × 3` PBKDF2-SHA256 (`pattern-lock.js`), Passkeys WebAuthn (`webauthn.js`) y gestor de inactividad/sesión (`security-manager.js`).
- `src/data/` — Persistencia IndexedDB (`indexeddb-adapter.js`), cliente Supabase (`supabase-client.js`) y repositorio (`repository.js`).
- `src/ui/` — Animador del personaje (`character.js`), gráficos SVG (`charts.js`), vistas Etapas 1–7 y modales (`modals.js`).
- `supabase/schema.sql`, `stage2_expenses_budgets.sql`, `stage3_planning_modules.sql`, `stage5_automation.sql`, `stage7_assistant.sql` — Esquemas y políticas RLS por usuario.
- `tests/` — Pruebas unitarias y E2E en Playwright (Chromium Android/Escritorio y WebKit iPhone).

## Despliegue en Supabase y Cloudflare Pages

1. **Supabase**:
   - Ejecuta en orden en el **SQL Editor** de tu proyecto Supabase si aún no lo hiciste:
     1. `supabase/schema.sql` (Etapa 1)
     2. `supabase/stage2_expenses_budgets.sql` (Etapa 2)
     3. `supabase/stage3_planning_modules.sql` (Etapa 3)
     4. `supabase/stage5_automation.sql` (Etapa 5)
     5. `supabase/stage7_assistant.sql` (Etapa 7)
   - En **Supabase Auth → Authentication → Sessions**, puedes opcionalmente alinear *Time-box user sessions* a `8h` (`28800` segundos) en el servidor como refuerzo adicional a la validación cliente de 8 horas.
   - Configura la **Project URL** y la **clave pública (`anon` / `publishable`)** en `src/config.js` o desde el botón de cuenta dentro de la aplicación. Nunca expongas `service_role`.
2. **Pruebas locales**:
   - `npm run test:unit` — Ejecuta todas las pruebas unitarias y de sincronización (Etapas 1 a 7).
   - `npm run test:e2e` — Ejecuta las suites E2E de Etapas 1 a 7 en Chromium (Android y Escritorio) y WebKit (iPhone).
