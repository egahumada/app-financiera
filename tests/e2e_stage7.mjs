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

async function runStage7Suite(browserType, name, baseUrl, contextOptions, launchOpts = {}) {
  const browser = await browserType.launch(launchOpts);
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('dialog', (dialog) => dialog.accept());

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="hero-summary"]');

  // Registrar un ingreso y un gasto reales para validar respuestas con datos verdaderos
  await page.click('[data-testid="quick-add-fab"]');
  await page.waitForSelector('#quick-movement-form');
  await page.click('#quick-type-income');
  await page.fill('#quick-amount', '2000000');
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#quick-confirm-box', { state: 'visible' });
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  await page.click('[data-testid="quick-add-fab"]');
  await page.waitForSelector('#quick-movement-form');
  await page.fill('#quick-amount', '150000');
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#quick-confirm-box', { state: 'visible' });
  await page.click('[data-testid="submit-quick-movement"]');
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  const realAvailableBefore = await page.locator('[data-testid="available-money"]').innerText();

  // Ir al centro Asistente Financiero
  await page.click('[data-testid="nav-tab-asistente"]');
  await page.waitForSelector('[data-testid="asistente-hero-card"]');

  // 1. Verificar encuadre compacto del personaje, protagonismo del chat y ausencia de desborde horizontal
  const uiCheck = await page.evaluate(() => {
    const hero = document.querySelector('[data-testid="asistente-hero-card"]')?.getBoundingClientRect();
    const stage = document.querySelector('[data-testid="asistente-character-sprite"]');
    const sprite = stage?.querySelector('[data-character-sprite]');
    const rect = sprite?.getBoundingClientRect();
    const chatCard = document.querySelector('[data-testid="assistant-chat-card"]')?.getBoundingClientRect();
    const quickFabHidden = Boolean(document.getElementById('quick-add-fab')?.hidden);
    return {
      hasSprite: Boolean(sprite),
      width: rect?.width || 0,
      height: rect?.height || 0,
      heroH: hero?.height || 0,
      chatTop: chatCard?.top || 0,
      chatW: chatCard?.width || 0,
      chatH: chatCard?.height || 0,
      quickFabHidden,
      noHorizOverflow:
        document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    };
  });
  assert.equal(uiCheck.hasSprite, true);
  assert.ok(uiCheck.width > 18 && uiCheck.height <= 80, `Personaje demasiado grande en ${name}: ${uiCheck.height}px`);
  assert.ok(uiCheck.heroH <= 110, `Encabezado del asistente muy alto en ${name}: ${uiCheck.heroH}px`);
  assert.ok(uiCheck.chatTop <= 265, `El chat empieza muy abajo en ${name}: ${uiCheck.chatTop}px`);
  assert.ok(uiCheck.chatW > uiCheck.width * 5 && uiCheck.chatH > uiCheck.height * 3);
  assert.equal(uiCheck.quickFabHidden, true);
  assert.equal(uiCheck.noHorizOverflow, true, `Desborde horizontal en ${name}`);

  // 2. Consulta en español natural sobre saldo disponible (debe coincidir exactamente con realAvailableBefore)
  await page.fill('#assistant-query-input', '¿Cuánto dinero tengo disponible actualmente?');
  await page.click('[data-testid="btn-assistant-send"]');
  await page.waitForSelector('[data-testid="assistant-msg-reply"]');
  const replyText = await page.locator('[data-testid="assistant-msg-reply"]').last().innerText();
  assert.ok(
    replyText.includes(realAvailableBefore.replace(/\s*CLP$/, '')),
    `El asistente no coincidió con el disponible real (${realAvailableBefore}) en ${name}: ${replyText}`
  );

  // 3. Pregunta frecuente de proyección 3 meses (debe renderizar gráfico SVG inline)
  await page.fill(
    '#assistant-query-input',
    '¿Cómo se ve mi situación financiera durante los próximos tres meses?'
  );
  await page.click('[data-testid="btn-assistant-send"]');
  await page.waitForSelector('[data-testid^="assistant-chart-"]');

  // 4. Simulador "¿Qué pasaría si...?" (no debe mutar el saldo real)
  await page.click('[data-testid="tab-assistant-whatif"]');
  await page.waitForSelector('[data-testid="assistant-whatif-card"]');
  await page.click('[data-testid="preset-extra-save-50k"]');
  await page.waitForSelector('[data-testid="assistant-whatif-chart"]');
  const whatIfText = await page.locator('[data-testid="assistant-whatif-result"]').innerText();
  assert.match(whatIfText, /300\.000/);

  // 5. Recomendaciones y proyección 30/60/90 días
  await page.click('[data-testid="tab-assistant-insights"]');
  await page.waitForSelector('[data-testid="assistant-horizon-card"]');

  // 6. Historial: ver conversación guardada, crear nueva y eliminar la anterior
  await page.click('[data-testid="tab-assistant-history"]');
  await page.waitForSelector('[data-testid="assistant-conv-item"]');
  const convCountBefore = await page.locator('[data-testid="assistant-conv-item"]').count();
  assert.ok(convCountBefore >= 1);

  await page.click('[data-testid="btn-assistant-new-conv"]');
  await page.click('[data-testid="tab-assistant-history"]');
  const convCountAfterNew = await page.locator('[data-testid="assistant-conv-item"]').count();
  assert.equal(convCountAfterNew, convCountBefore + 1);

  await page.locator('[data-action="assistant-delete-conversation"]').first().click();
  await page.waitForTimeout(150);
  const convCountAfterDel = await page.locator('[data-testid="assistant-conv-item"]').count();
  assert.equal(convCountAfterDel, convCountBefore);

  // 7. Volver a Inicio y verificar que las simulaciones NO alteraron el saldo real
  await page.click('[data-tab="inicio"]');
  await page.waitForSelector('[data-testid="available-money"]');
  const realAvailableAfter = await page.locator('[data-testid="available-money"]').innerText();
  assert.equal(realAvailableAfter, realAvailableBefore);

  // 8. En Escritorio Chromium: comprobar funcionamiento offline PWA con SW v7
  if (name === 'Chromium Escritorio') {
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid="hero-summary"]');
    await page.click('[data-testid="nav-tab-asistente"]');
    await page.waitForSelector('[data-testid="assistant-chat-form"]');
    await page.fill('#assistant-query-input', '¿Cuánto gasté este mes?');
    await page.click('[data-testid="btn-assistant-send"]');
    await page.waitForSelector('[data-testid="assistant-msg-reply"]');
    await context.setOffline(false);
  }

  assert.equal(errors.length, 0, `Errores en ${name}: ${errors.join('; ')}`);
  await browser.close();
  console.log(`✔ ${name} (Etapa 7) superado sin regresiones.`);
}

const { server, url } = await startStaticServer();
try {
  await runStage7Suite(
    chromium,
    'Chromium Android',
    url,
    {
      viewport: { width: 412, height: 915 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      locale: 'es-CL',
    },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );

  await runStage7Suite(
    chromium,
    'Chromium Escritorio',
    url,
    {
      viewport: { width: 1280, height: 800 },
      hasTouch: false,
      isMobile: false,
      locale: 'es-CL',
    },
    CHROME_PATH ? { executablePath: CHROME_PATH } : {}
  );

  await runStage7Suite(webkit, 'WebKit iPhone', url, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    locale: 'es-CL',
  });
} finally {
  server.close();
}
