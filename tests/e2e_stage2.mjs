import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const PLAYWRIGHT_PATH =
  process.env.PLAYWRIGHT_MODULE ||
  pathToFileURL(
    path.resolve(ROOT_DIR, '../.twa-toolchain/test-runner/node_modules/playwright/index.mjs')
  ).href;

const { chromium, webkit } = await import(PLAYWRIGHT_PATH);

function resolveChromiumExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

const CHROME_PATH = resolveChromiumExecutable();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === '/') relPath = '/index.html';
    const fullPath = path.join(ROOT_DIR, relPath);
    if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runStage2Suite(browserType, name, baseUrl, viewport, launchOpts = {}) {
  const browser = await browserType.launch(launchOpts);
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width < 500,
    isMobile: viewport.width < 500,
    locale: 'es-CL',
  });
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('dialog', (dialog) => dialog.accept());

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="hero-summary"]');

  // 1. Verificar aviso claro de que la sincronización en la nube aún requiere sesión
  await page.waitForSelector('[data-testid="cloud-status-banner"]');
  const cloudBannerText = await page.textContent('[data-testid="cloud-status-banner"]');
  assert.match(cloudBannerText, /Modo local|Sin conexión/);

  // 2. Sin desborde horizontal
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflow, false, `${name} (${viewport.width}px): No debe haber scroll horizontal`);

  // 3. Registrar ingreso variable ($1.500.000)
  await page.click('[data-tab="ingresos"]');
  await page.click('[data-testid="btn-new-income"]');
  await page.selectOption('#income-concept', 'Sueldo líquido');
  await page.fill('#income-amount', '1500000');
  await page.fill('#income-description', 'Sueldo mes actual');
  await page.click('[data-testid="submit-income"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // 4. Registrar gastos con diferentes categorías y medios de pago
  await page.click('[data-tab="gastos"]');
  const expensesToCreate = [
    ['Compra semanal Jumbo', 'Supermercado', '120000', 'Débito'],
    ['Carga bencina Copec', 'Combustible', '65000', 'Crédito'],
    ['Frutas y verduras feria', 'Feria/Verduras', '25000', 'Efectivo'],
  ];

  for (const [desc, cat, amount, method] of expensesToCreate) {
    await page.click('[data-testid="btn-new-expense"]');
    await page.fill('#expense-description', desc);
    await page.selectOption('#expense-category', cat);
    await page.fill('#expense-amount', amount);
    await page.selectOption('#expense-payment-method', method);
    await page.click('[data-testid="submit-expense"]');
    await page.waitForSelector('#modal-root', { state: 'hidden' });
  }

  assert.match(await page.textContent('[data-testid="expenses-total"]'), /\$210\.000 CLP/);

  // Editar un gasto (Supermercado de $120.000 a $135.000)
  const jumboCard = page.locator('[data-testid="expenses-list"] article', {
    hasText: 'Compra semanal Jumbo',
  });
  await jumboCard.locator('[data-action="edit-expense"]').click();
  await page.fill('#expense-amount', '135000');
  await page.click('[data-testid="submit-expense"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });
  assert.match(await page.textContent('[data-testid="expenses-total"]'), /\$225\.000 CLP/);

  // 5. Configurar presupuestos por categoría y validar alertas
  await page.click('[data-tab="presupuesto"]');
  const superBudgetCard = page.locator('[data-budget-category="Supermercado"]');
  await superBudgetCard.locator('[data-action="edit-budget"]').click();
  await page.fill('#budget-amount', '100000');
  await page.click('[data-testid="submit-budget"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.waitForSelector('[data-testid="budget-alerts-banner"]');
  assert.match(
    await page.textContent('[data-testid="budget-alerts-banner"]'),
    /Supermercado.*superó el presupuesto por \$35\.000 CLP/
  );

  // 6. Verificar Resumen Financiero en Inicio (Ingresos, Gastos, Distribución por categoría, Saldo disponible)
  await page.click('[data-tab="inicio"]');
  assert.match(await page.textContent('[data-testid="kpi-total-income"]'), /\$1\.500\.000 CLP/);
  assert.match(await page.textContent('[data-testid="kpi-total-expenses"]'), /\$225\.000 CLP/);
  // Cuentas semilla = 751.324 + Gastos = 225.000 -> Total egresos = 976.324 -> Disponible = 523.676
  assert.match(await page.textContent('[data-testid="available-money"]'), /\$523\.676 CLP/);
  assert.match(await page.textContent('[data-testid="expense-distribution"]'), /Supermercado/);
  assert.match(await page.textContent('[data-testid="inicio-budget-alerts"]'), /Supermercado superado/);

  // 7. Verificar Historial unificado con filtros y búsqueda por descripción
  await page.click('[data-tab="historial"]');
  await page.waitForSelector('[data-testid="movements-list"]');
  assert.equal(await page.locator('[data-testid="movements-list"] article').count(), 4);

  await page.fill('#history-search', 'copec');
  assert.equal(await page.locator('[data-testid="movements-list"] article').count(), 1);
  await page.click('[data-action="reset-history-filters"]');
  assert.equal(await page.locator('[data-testid="movements-list"] article').count(), 4);

  // Filtrar por tipo Gastos y eliminar Feria/Verduras
  await page.selectOption('#history-filter-type', 'expense');
  assert.equal(await page.locator('[data-testid="movements-list"] article').count(), 3);
  const feriaMov = page.locator('[data-testid="movements-list"] article', {
    hasText: 'Frutas y verduras feria',
  });
  await feriaMov.locator('[data-action="delete-expense"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="movements-list"] article').length === 2
  );

  // 8. Crear un segundo mes para validar comparación mensual y recargar página
  await page.click('[data-testid="btn-new-month"]');
  await page.fill('#new-month-key', '2027-01');
  await page.click('[data-testid="submit-new-month"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="inicio"]');
  assert.match(await page.textContent('[data-testid="period-comparison"]'), /Comparando Enero 2027 vs/);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="hero-summary"]');
  await page.click('[data-tab="historial"]');
  assert.equal(await page.locator('[data-testid="movements-list"] article').count(), 3);

  assert.deepEqual(errors, [], `${name}: No debe haber errores JS ni de consola`);

  await browser.close();
  console.log(`✔ E2E Etapa 2 (${name} ${viewport.width}x${viewport.height}): OK`);
}

const { server, url } = await startStaticServer();
try {
  await runStage2Suite(
    chromium,
    'Chromium Móvil',
    url,
    { width: 390, height: 844 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage2Suite(
    chromium,
    'Chromium Escritorio',
    url,
    { width: 1280, height: 800 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage2Suite(webkit, 'WebKit iPhone', url, { width: 390, height: 844 });
} finally {
  server.close();
}
