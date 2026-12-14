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

async function runSuiteOnBrowser(browserType, name, baseUrl, launchOpts = {}) {
  const browser = await browserType.launch(launchOpts);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: 'es-CL',
  });
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="hero-summary"]');

  // Verificar layout móvil sin desborde horizontal
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflow, false, `${name}: No debe haber scroll horizontal en iPhone`);

  // Estado inicial sin ingresos: presupuesto pendiente de configurar
  await page.waitForSelector('[data-testid="pending-budget-banner"]');

  // PRUEBA 2: Verificar que están cargadas las 9 cuentas de ejemplo
  await page.click('[data-tab="cuentas"]');
  await page.waitForSelector('[data-testid="bills-list"]');
  const initialBillsCount = await page.locator('[data-testid="bills-list"] article').count();
  assert.equal(initialBillsCount, 9, `${name}: Deben cargarse 9 cuentas de ejemplo`);

  // Editar Pensión Samuel ($200.000) y Línea de crédito ($80.000)
  for (const [billName, amount] of [
    ['Pensión Samuel', '200000'],
    ['Línea de crédito', '80000'],
  ]) {
    const card = page.locator('[data-testid="bills-list"] article', { hasText: billName });
    await card.locator('[data-action="edit-bill"]').click();
    await page.fill('#bill-budget', amount);
    await page.click('[data-testid="submit-bill"]');
    await page.waitForSelector('#modal-root', { state: 'hidden' });
  }

  // PRUEBA 1: Ingresar $1.588.000 en Ingresos
  await page.click('[data-tab="ingresos"]');
  const sampleIncomes = [
    ['Sueldo líquido', '1300000', 'Sueldo base mes'],
    ['Turnos nocturnos', '180000', 'Turnos noche'],
    ['Horas extras', '80000', 'Horas extras'],
    ['Otros ingresos', '28000', 'Bono colación'],
  ];

  for (const [concept, amount, desc] of sampleIncomes) {
    await page.click('[data-testid="btn-new-income"]');
    await page.selectOption('#income-concept', concept);
    await page.fill('#income-amount', amount);
    await page.fill('#income-description', desc);
    await page.click('[data-testid="submit-income"]');
    await page.waitForSelector('#modal-root', { state: 'hidden' });
  }

  const totalIncomeText = await page.textContent('[data-testid="incomes-total"]');
  assert.match(totalIncomeText, /\$1\.588\.000 CLP/, `${name}: Total ingresos debe ser $1.588.000 CLP`);

  // PRUEBA 3: Marcar 3 cuentas como pagadas (incluyendo una por monto diferente: Gas $95.000)
  await page.click('[data-tab="cuentas"]');
  for (const [billName, paidAmount] of [
    ['Dividendo', '372000'],
    ['Internet', '21990'],
    ['Gas', '95000'],
  ]) {
    const card = page.locator('[data-testid="bills-list"] article', { hasText: billName });
    await card.locator('[data-action="pay-bill"]').click();
    await page.fill('#pay-amount', paidAmount);
    await page.click('[data-testid="submit-payment"]');
    await page.waitForSelector('#modal-root', { state: 'hidden' });
  }

  // PRUEBA 4: Verificar cálculo exacto en Panel Principal (Inicio)
  await page.click('[data-tab="inicio"]');
  // Total cuentas = 372000 + 21990 + 95000 + 150000 + 200000 + 80000 + 47500 + 28800 + 31034 = 1.026.324
  // Disponible = 1.588.000 - 1.026.324 = 561.676
  assert.match(await page.textContent('[data-testid="available-money"]'), /\$561\.676 CLP/);
  assert.match(await page.textContent('[data-testid="kpi-total-income"]'), /\$1\.588\.000 CLP/);
  assert.match(await page.textContent('[data-testid="kpi-total-bills"]'), /\$1\.026\.324 CLP/);
  assert.match(await page.textContent('[data-testid="kpi-paid-bills"]'), /3 cuentas/);
  assert.match(await page.textContent('[data-testid="kpi-pending-bills"]'), /6 cuentas/);
  assert.match(await page.textContent('[data-testid="kpi-total-paid"]'), /\$488\.990 CLP/);

  // PRUEBA 5: Modificar el sueldo y verificar actualización inmediata
  await page.click('[data-tab="ingresos"]');
  const sueldoCard = page.locator('[data-testid="incomes-list"] article', {
    hasText: 'Sueldo líquido',
  });
  await sueldoCard.locator('[data-action="edit-income"]').click();
  await page.fill('#income-amount', '1450000');
  await page.click('[data-testid="submit-income"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });
  assert.match(await page.textContent('[data-testid="incomes-total"]'), /\$1\.738\.000 CLP/);

  await page.click('[data-tab="inicio"]');
  // Nuevo disponible: 1.738.000 - 1.026.324 = 711.676
  assert.match(await page.textContent('[data-testid="available-money"]'), /\$711\.676 CLP/);

  // PRUEBA 6: Crear nuevo mes (2099-01) y verificar independencia e integridad del mes previo
  await page.click('[data-tab="historial"]');
  await page.click('[data-testid="btn-new-month"]');
  await page.fill('#new-month-key', '2099-01');
  await page.click('[data-testid="submit-new-month"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // En el nuevo mes no deben copiarse ingresos y las cuentas deben estar pendientes
  await page.click('[data-tab="inicio"]');
  await page.waitForSelector('[data-testid="pending-budget-banner"]');
  assert.match(await page.textContent('[data-testid="kpi-total-income"]'), /\$0 CLP/);
  assert.match(await page.textContent('[data-testid="kpi-paid-bills"]'), /0 cuentas/);
  assert.match(await page.textContent('[data-testid="kpi-pending-bills"]'), /9 cuentas/);

  // Verificar en Historial que el mes anterior conserva sus $1.738.000 ingresos y $711.676 disponible
  await page.click('[data-tab="historial"]');
  const historyCardsCount = await page.locator('[data-testid="history-list"] article').count();
  assert.equal(historyCardsCount, 2, `${name}: Deben existir 2 meses en el historial`);
  const prevHistoryCard = page.locator('[data-testid="history-list"] article').nth(1);
  const prevText = await prevHistoryCard.textContent();
  assert.match(prevText, /\$1\.738\.000 CLP/);
  assert.match(prevText, /\$711\.676 CLP/);

  // PRUEBA 7: Recargar la aplicación y verificar persistencia completa en IndexedDB
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="hero-summary"]');
  await page.click('[data-tab="historial"]');
  assert.equal(
    await page.locator('[data-testid="history-list"] article').count(),
    2,
    `${name}: Tras recargar deben persistir los 2 meses`
  );
  const prevAfterReload = await page.locator('[data-testid="history-list"] article').nth(1).textContent();
  assert.match(prevAfterReload, /\$1\.738\.000 CLP/);
  assert.match(prevAfterReload, /\$711\.676 CLP/);

  // Verificación adicional de todos los botones: crear/eliminar cuenta, filtros, revertir pago, modal cuenta y déficit
  page.on('dialog', (dialog) => dialog.accept());
  await page.click('[data-tab="cuentas"]');
  await page.click('[data-testid="btn-new-bill"]');
  await page.fill('#bill-name', 'Gasto prueba');
  await page.fill('#bill-budget', '50000');
  await page.click('[data-testid="submit-bill"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });
  assert.equal(await page.locator('[data-testid="bills-list"] article').count(), 10);

  const testBillCard = page.locator('[data-testid="bills-list"] article', { hasText: 'Gasto prueba' });
  await testBillCard.locator('[data-action="pay-bill"]').click();
  await page.click('[data-testid="submit-payment"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-filter="paid"]');
  assert.equal(await page.locator('[data-testid="bills-list"] article').count(), 1);
  await page.locator('[data-testid="bills-list"] article [data-action="unpay-bill"]').click();
  await page.click('[data-filter="all"]');
  await page.waitForSelector('[data-testid="bills-list"] article >> text=Gasto prueba');
  await page
    .locator('[data-testid="bills-list"] article', { hasText: 'Gasto prueba' })
    .locator('[data-action="delete-bill"]')
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="bills-list"] article').length === 9
  );

  // Abrir y cerrar modal de cuenta Supabase y selector de meses
  await page.click('#account-header-btn');
  await page.waitForSelector('#auth-form, #supabase-config-form');
  await page.click('[data-modal-close]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  assert.deepEqual(errors, [], `${name}: No debe haber errores de consola ni excepciones JS`);

  await browser.close();
  console.log(`✔ E2E Etapa 1 (${name} iPhone 390x844): Pruebas 1 a 7 y botones OK`);
}

const { server, url } = await startStaticServer();
try {
  await runSuiteOnBrowser(chromium, 'Chromium', url, CHROME_PATH ? { executablePath: CHROME_PATH } : {});
  await runSuiteOnBrowser(webkit, 'WebKit (Safari iOS)', url);
} finally {
  server.close();
}
