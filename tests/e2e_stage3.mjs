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

async function runStage3Suite(browserType, name, baseUrl, viewport, launchOpts = {}) {
  const browser = await browserType.launch(launchOpts);
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width < 500,
    isMobile: viewport.width < 500,
    locale: 'es-CL',
    acceptDownloads: true,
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

  // 1. Verificar sin desborde horizontal en móvil y escritorio
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflow, false, `${name} (${viewport.width}px): No debe haber scroll horizontal`);

  // 2. Registrar ingreso ($2.000.000) y gasto ($100.000) base
  await page.click('[data-tab="ingresos"]');
  await page.click('[data-testid="btn-new-income"]');
  await page.fill('#income-amount', '2000000');
  await page.click('[data-testid="submit-income"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="gastos"]');
  await page.click('[data-testid="btn-new-expense"]');
  await page.fill('#expense-description', 'Compra feria');
  await page.selectOption('#expense-category', 'Feria/Verduras');
  await page.fill('#expense-amount', '100000');
  await page.click('[data-testid="submit-expense"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // 3. Módulo DEUDAS: crear deuda, pagar cuota, editar y verificar historial sin doble descuento
  await page.click('[data-tab="planificacion"]');
  await page.waitForSelector('[data-testid="btn-new-debt"]');

  const planOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(planOverflow, false, `${name}: No debe haber scroll horizontal en Planificación`);

  await page.click('[data-testid="btn-new-debt"]');
  await page.selectOption('#debt-type', 'Crédito de consumo');
  await page.fill('#debt-institution', 'Banco de Chile');
  await page.fill('#debt-description', 'Crédito automotriz');
  await page.fill('#debt-original', '1200000');
  await page.fill('#debt-remaining', '1200000');
  await page.fill('#debt-installment', '200000');
  await page.fill('#debt-interest', '1.4');
  await page.fill('#debt-total-installments', '6');
  await page.fill('#debt-paid-installments', '0');
  await page.click('[data-testid="submit-debt"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  assert.match(await page.textContent('[data-testid="debts-total-remaining"]'), /\$1\.200\.000 CLP/);

  const debtCard = page.locator('[data-testid="debts-list"] article', {
    hasText: 'Banco de Chile',
  });
  await debtCard.locator('[data-action="pay-debt"]').click();
  await page.fill('#debt-pay-note', 'Pago cuota 1');
  await page.click('[data-testid="submit-debt-payment"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  assert.match(await page.textContent('[data-testid="debts-total-remaining"]'), /\$1\.000\.000 CLP/);

  // Editar deuda (cambiar nota / cuota) y verificar persistencia
  await debtCard.locator('[data-action="edit-debt"]').click();
  await page.fill('#debt-notes', 'Cuota al día');
  await page.click('[data-testid="submit-debt"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });
  assert.match(await debtCard.textContent(), /Cuota al día/);

  // 4. Módulo METAS DE AHORRO: crear 2 metas, aportar, retirar, editar y eliminar
  await page.click('[data-testid="plan-tab-ahorro"]');
  await page.waitForSelector('[data-testid="btn-new-goal"]');

  await page.click('[data-testid="btn-new-goal"]');
  await page.fill('#goal-name', 'Fondo emergencia');
  await page.fill('#goal-target-amount', '1000000');
  await page.fill('#goal-initial-amount', '200000');
  await page.click('[data-testid="submit-goal"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-testid="btn-new-goal"]');
  await page.fill('#goal-name', 'Vacaciones');
  await page.fill('#goal-target-amount', '500000');
  await page.fill('#goal-initial-amount', '0');
  await page.click('[data-testid="submit-goal"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  const emergenciaCard = page.locator('[data-testid="goals-list"] article', {
    hasText: 'Fondo emergencia',
  });
  await emergenciaCard.locator('[data-action="add-goal-deposit"]').click();
  await page.fill('#sav-mov-amount', '200000');
  await page.click('[data-testid="submit-savings-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await emergenciaCard.locator('[data-action="add-goal-withdrawal"]').click();
  await page.fill('#sav-mov-amount', '50000');
  await page.click('[data-testid="submit-savings-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  assert.match(await page.textContent('[data-testid="savings-total-saved"]'), /\$350\.000 CLP/);

  // Editar y eliminar la segunda meta (Vacaciones)
  const vacCard = page.locator('[data-testid="goals-list"] article', {
    hasText: 'Vacaciones',
  });
  await vacCard.locator('[data-action="edit-goal"]').click();
  await page.fill('#goal-name', 'Vacaciones Sur');
  await page.click('[data-testid="submit-goal"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });
  assert.match(await page.textContent('[data-testid="goals-list"]'), /Vacaciones Sur/);

  const vacSurCard = page.locator('[data-testid="goals-list"] article', {
    hasText: 'Vacaciones Sur',
  });
  await vacSurCard.locator('[data-action="delete-goal"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="goals-list"] article').length === 1
  );

  // 5. Módulo CALENDARIO FINANCIERO: navegar meses y seleccionar día
  await page.click('[data-testid="plan-tab-calendario"]');
  await page.waitForSelector('[data-testid="calendar-grid"]');
  const currentCalLabel = await page.textContent('[data-testid="calendar-month-label"]');
  await page.click('[data-testid="calendar-next"]');
  const nextCalLabel = await page.textContent('[data-testid="calendar-month-label"]');
  assert.notEqual(nextCalLabel.trim(), currentCalLabel.trim());
  await page.click('[data-testid="calendar-prev"]');

  // Seleccionar primer día del mes
  await page.locator('[data-testid="calendar-grid"] button.calendar-cell').first().click();
  await page.waitForSelector('[data-testid="calendar-selected-day"]');

  // 6. Módulo PROYECCIÓN FINANCIERA: verificar cálculo real vs estimado y futuro sin sueldo fijo
  await page.click('[data-testid="plan-tab-proyeccion"]');
  await page.waitForSelector('[data-testid="projection-hero"]');
  await page.waitForSelector('[data-testid="projection-future-table"]');

  // Navegar a mes futuro sin sueldo registrado -> debe mostrar alerta de sin ingresos
  await page.click('[data-testid="projection-next"]');
  await page.waitForSelector('[data-testid="projection-no-income-banner"]');

  // 7. Módulo INFORMES: cambiar modo anual/mensual y exportar CSV + XLSX
  await page.click('[data-testid="plan-tab-informes"]');
  await page.waitForSelector('[data-testid="reports-summary-card"]');
  await page.selectOption('#report-mode-select', 'annual');
  await page.waitForSelector('[data-testid="report-income-vs-expense"]');

  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="btn-export-csv"]'),
  ]);
  assert.match(csvDownload.suggestedFilename(), /\.csv$/);

  const [xlsxDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="btn-export-xlsx"]'),
  ]);
  assert.match(xlsxDownload.suggestedFilename(), /\.xlsx$/);

  // 8. Recargar y verificar persistencia en IndexedDB + resumen compacto en Inicio
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="inicio-planning-card"]');
  const planningText = await page.textContent('[data-testid="inicio-planning-card"]');
  assert.match(planningText, /\$1\.000\.000 CLP/);
  assert.match(planningText, /\$350\.000 CLP/);

  assert.deepEqual(errors, [], `${name}: No debe haber errores JS ni de consola`);

  await browser.close();
  console.log(`✔ E2E Etapa 3 (${name} ${viewport.width}x${viewport.height}): OK`);
}

const { server, url } = await startStaticServer();
try {
  await runStage3Suite(
    chromium,
    'Chromium Móvil',
    url,
    { width: 390, height: 844 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage3Suite(
    chromium,
    'Chromium Escritorio',
    url,
    { width: 1280, height: 800 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage3Suite(webkit, 'WebKit iPhone', url, { width: 390, height: 844 });
} finally {
  server.close();
}
