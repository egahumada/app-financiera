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

async function runStage4Suite(browserType, name, baseUrl, viewport, launchOpts = {}) {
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

  // 1. Verificar sin scroll horizontal en móvil y escritorio
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflow, false, `${name} (${viewport.width}px): No debe haber scroll horizontal`);

  // 2. Poblar dos períodos reales (mes actual y 2027-01) con ingresos, gastos, presupuesto, deuda y ahorro
  await page.click('[data-tab="ingresos"]');
  await page.click('[data-testid="btn-new-income"]');
  await page.fill('#income-amount', '2000000');
  await page.click('[data-testid="submit-income"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="gastos"]');
  await page.click('[data-testid="btn-new-expense"]');
  await page.fill('#expense-description', 'Supermercado semanal');
  await page.selectOption('#expense-category', 'Supermercado');
  await page.fill('#expense-amount', '220000');
  await page.click('[data-testid="submit-expense"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="presupuesto"]');
  await page.locator('[data-budget-category="Supermercado"] [data-action="edit-budget"]').click();
  await page.fill('#budget-amount', '200000');
  await page.click('[data-testid="submit-budget"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="planificacion"]');
  await page.click('[data-testid="btn-new-debt"]');
  await page.fill('#debt-institution', 'Banco Estado');
  await page.fill('#debt-description', 'Crédito consumo');
  await page.fill('#debt-original', '600000');
  await page.fill('#debt-remaining', '600000');
  await page.fill('#debt-installment', '100000');
  await page.fill('#debt-total-installments', '6');
  await page.click('[data-testid="submit-debt"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-testid="plan-tab-ahorro"]');
  await page.click('[data-testid="btn-new-goal"]');
  await page.fill('#goal-name', 'Reserva');
  await page.fill('#goal-target-amount', '1000000');
  await page.fill('#goal-initial-amount', '250000');
  await page.click('[data-testid="submit-goal"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // Crear segundo mes 2027-01 para habilitar patrimonio y comparación histórica
  await page.click('#month-switcher-btn');
  await page.fill('#new-month-key', '2027-01');
  await page.click('[data-testid="submit-new-month"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="ingresos"]');
  await page.click('[data-testid="btn-new-income"]');
  await page.fill('#income-amount', '2200000');
  await page.click('[data-testid="submit-income"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-tab="gastos"]');
  await page.click('[data-testid="btn-new-expense"]');
  await page.fill('#expense-description', 'Supermercado semanal');
  await page.selectOption('#expense-category', 'Supermercado');
  await page.fill('#expense-amount', '300000');
  await page.click('[data-testid="submit-expense"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  // 3. Abrir pestaña ANÁLISIS: Dashboard avanzado, tendencias, alertas e indicadores
  await page.click('[data-tab="analisis"]');
  await page.waitForSelector('[data-testid="analysis-real-balance"]');
  await page.waitForSelector('[data-testid="dashboard-trend-svg"]');
  await page.waitForSelector('[data-testid="financial-indicators-card"]');
  await page.waitForSelector('[data-testid="net-worth-svg"]');

  const analysisOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(analysisOverflow, false, `${name}: Sin scroll horizontal en Análisis`);

  // Verificar que existen alertas sin duplicados
  await page.waitForSelector('[data-testid="analysis-alerts-card"]');
  const alertKeys = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-alert-key]')).map((el) =>
      el.getAttribute('data-alert-key')
    )
  );
  assert.equal(new Set(alertKeys).size, alertKeys.length, 'Alertas en UI no deben duplicarse');

  // 4. Análisis de gastos: top categorías, aumento significativo y recurrencia
  await page.click('[data-testid="analysis-tab-gastos"]');
  await page.waitForSelector('[data-testid="analysis-top-categories"]');
  assert.match(await page.textContent('[data-testid="analysis-top-categories"]'), /Supermercado/);
  assert.match(await page.textContent('[data-testid="analysis-recurring-vs-extra"]'), /\$520\.000 CLP/);

  // 5. Simulador financiero: aplicar cambios y verificar que los datos reales NO cambian
  await page.click('[data-testid="analysis-tab-simulador"]');
  await page.waitForSelector('[data-testid="simulator-isolation-banner"]');
  await page.waitForSelector('[data-testid="simulator-bar-svg"]');

  const baseMonth1 = await page.textContent('[data-testid="sim-month1-balance"]');
  await page.click('[data-preset="boost-income"]');
  const simMonth1 = await page.textContent('[data-testid="sim-month1-balance"]');
  assert.notEqual(simMonth1, baseMonth1, 'El simulador debe actualizar el saldo proyectado');

  // Confirmar que los ingresos reales siguen intactos ($2.200.000 CLP en 2027-01)
  await page.click('[data-tab="ingresos"]');
  assert.match(await page.textContent('[data-testid="incomes-total"]'), /\$2\.200\.000 CLP/);

  // 6. Comparación histórica entre dos meses
  await page.click('[data-tab="analisis"]');
  await page.click('[data-testid="analysis-tab-comparar"]');
  await page.waitForSelector('[data-testid="compare-metrics-table"]');
  await page.waitForSelector('[data-testid="historical-compare-svg"]');
  assert.match(await page.textContent('[data-testid="compare-metrics-table"]'), /Ingresos/);
  assert.match(await page.textContent('[data-testid="compare-metrics-table"]'), /\+\$200\.000/);

  assert.deepEqual(errors, [], `${name}: No debe haber errores JS ni de consola`);

  await browser.close();
  console.log(`✔ E2E Etapa 4 (${name} ${viewport.width}x${viewport.height}): OK`);
}

const { server, url } = await startStaticServer();
try {
  await runStage4Suite(
    chromium,
    'Chromium Móvil',
    url,
    { width: 390, height: 844 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage4Suite(
    chromium,
    'Chromium Escritorio',
    url,
    { width: 1280, height: 800 },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );
  await runStage4Suite(webkit, 'WebKit iPhone', url, { width: 390, height: 844 });
} finally {
  server.close();
}
