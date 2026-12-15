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

async function runStage5Suite(browserType, name, baseUrl, viewport, launchOpts = {}) {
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

  // 1. Verificar FAB de Registro Rápido accesible desde cualquier vista + confirmación y detección de duplicados
  await page.click('[data-testid="quick-add-fab"]');
  await page.waitForSelector('#quick-movement-form');
  await page.click('#quick-type-income');
  await page.fill('#quick-amount', '1500000');
  await page.click('[data-testid="submit-quick-movement"]'); // Paso 1: confirmación
  await page.waitForSelector('#quick-confirm-box', { state: 'visible' });
  await page.click('[data-testid="submit-quick-movement"]'); // Paso 2: guardar
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // Registrar un gasto rápido
  await page.click('[data-testid="quick-add-fab"]');
  await page.fill('#quick-amount', '35000');
  await page.selectOption('#quick-category', 'Supermercado');
  await page.fill('#quick-description', 'Compra rápida supermercado');
  await page.click('[data-testid="submit-quick-movement"]');
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // Intentar registrar un posible duplicado ($35.000 Supermercado hoy) -> debe advertir y permitir continuar
  await page.click('[data-testid="quick-add-fab"]');
  await page.fill('#quick-amount', '35000');
  await page.selectOption('#quick-category', 'Supermercado');
  await page.fill('#quick-description', 'Compra rápida supermercado');
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('[data-testid="duplicate-warning-banner"]', { state: 'visible' });
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="gastos"]');
  assert.match(await page.textContent('[data-testid="expenses-total"]'), /\$70\.000 CLP/);

  // 2. MOVIMIENTOS RECURRENTES: crear regla pendiente de confirmación y confirmar con monto ajustado
  await page.click('[data-tab="planificacion"]');
  await page.click('[data-testid="plan-tab-recurrentes"]');
  await page.waitForSelector('[data-testid="btn-new-recurring"]');

  await page.click('[data-testid="btn-new-recurring"]');
  await page.fill('#rec-description', 'Internet hogar');
  await page.fill('#rec-amount', '22000');
  await page.selectOption('#rec-frequency', 'monthly');
  // Fecha de hoy -> genera ocurrencia pendiente de confirmación inmediatamente
  await page.click('[data-testid="submit-recurring-rule"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.waitForSelector('[data-testid="recurring-pending-list"]');
  const occCard = page.locator('[data-testid="recurring-pending-list"] article', {
    hasText: 'Internet hogar',
  });
  await occCard.locator('[data-action="confirm-occurrence"]').click();
  await page.fill('#occ-amount', '24000');
  await page.click('[data-testid="submit-confirm-occurrence"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="gastos"]');
  assert.match(await page.textContent('[data-testid="expenses-total"]'), /\$94\.000 CLP/);

  // 3. CALENDARIO FINANCIERO: probar vistas Mes, Semana y Día en móvil/escritorio
  await page.click('[data-tab="planificacion"]');
  await page.click('[data-testid="plan-tab-calendario"]');
  await page.waitForSelector('[data-testid="calendar-grid"]');

  await page.click('[data-testid="calendar-view-week"]');
  await page.waitForSelector('[data-testid="calendar-week-view"]');

  await page.click('[data-testid="calendar-view-day"]');
  await page.waitForSelector('[data-testid="calendar-day-view"]');

  await page.click('[data-testid="calendar-view-month"]');
  await page.waitForSelector('[data-testid="calendar-grid"]');

  // 4. PROYECCIÓN 30 / 60 / 90 DÍAS
  await page.click('[data-testid="plan-tab-proyeccion"]');
  await page.waitForSelector('[data-testid="availability-horizon-card"]');
  assert.match(await page.textContent('[data-testid="availability-horizon-card"]'), /30 días/);
  assert.match(await page.textContent('[data-testid="availability-horizon-card"]'), /60 días/);
  assert.match(await page.textContent('[data-testid="availability-horizon-card"]'), /90 días/);

  // 5. CIERRE MENSUAL AUTOMÁTICO Y EXPORTACIÓN
  await page.click('[data-testid="plan-tab-cierres"]');
  await page.click('[data-testid="btn-generate-closure"]');
  await page.waitForSelector('[data-testid="closure-detail-card"]');
  assert.match(await page.textContent('[data-testid="closure-total-income"]'), /\$1\.500\.000 CLP/);

  const [csvDown] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="btn-export-closure-csv"]'),
  ]);
  assert.match(csvDown.suggestedFilename(), /\.csv$/);

  const [xlsxDown] = await Promise.all([
    page.waitForEvent('download'),
    page.click('[data-testid="btn-export-closure-xlsx"]'),
  ]);
  assert.match(xlsxDown.suggestedFilename(), /\.xlsx$/);

  // 6. RECORDATORIOS INTELIGENTES: toggles por tipo de alerta
  await page.click('[data-tab="analisis"]');
  await page.click('[data-testid="analysis-tab-recordatorios"]');
  await page.waitForSelector('[data-testid="reminders-settings-card"]');
  const prefCheckbox = page.locator('[data-reminder-pref="due_upcoming"]');
  await prefCheckbox.uncheck();
  await page.waitForTimeout(100);
  assert.equal(await prefCheckbox.isChecked(), false);

  // Verificar cero scroll horizontal y cero errores JS
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflow, false, `${name} (${viewport.width}px): No debe haber scroll horizontal`);
  assert.deepEqual(errors, [], `${name}: No debe haber errores JS ni de consola`);

  await browser.close();
  console.log(`✔ E2E Etapa 5 (${name} ${viewport.width}x${viewport.height}): OK`);
}

const { server, url } = await startStaticServer();
try {
  await runStage5Suite(
    chromium,
    'Chromium Móvil',
    url,
    { width: 390, height: 844 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage5Suite(
    chromium,
    'Chromium Escritorio',
    url,
    { width: 1280, height: 800 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage5Suite(webkit, 'WebKit iPhone', url, { width: 390, height: 844 });
} finally {
  server.close();
}
