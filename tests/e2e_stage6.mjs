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

async function swipePattern(page, gridSelector, nodeIndexes) {
  const svgLoc = page.locator(`${gridSelector} svg`);
  await svgLoc.waitFor({ state: 'visible' });
  const box = await svgLoc.boundingBox();
  assert.ok(box && box.width > 100, `Grilla ${gridSelector} no visible`);
  const coords = [50, 130, 210];
  const pts = nodeIndexes.map((idx) => {
    const row = Math.floor(idx / 3);
    const col = idx % 3;
    return {
      x: box.x + (coords[col] / 260) * box.width,
      y: box.y + (coords[row] / 260) * box.height,
    };
  });
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i += 1) {
    await page.mouse.move(pts[i].x, pts[i].y, { steps: 6 });
  }
  await page.mouse.up();
}

async function runStage6Suite(browserType, name, baseUrl, contextOptions, launchOpts = {}) {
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

  // 1. Verificar tema oscuro anime, icono PWA y sprite oficial sin deformación
  const visualCheck = await page.evaluate(async () => {
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const manifestLink = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
    const appleIcon = document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href');
    const stage = document.querySelector('[data-testid="inicio-character-sprite"]');
    const sprite = stage?.querySelector('[data-character-sprite]');
    const spriteRect = sprite ? sprite.getBoundingClientRect() : null;
    const animSrc = stage?.getAttribute('data-animation-source') || './assets/character/idle.png';
    const img = new Image();
    img.src = animSrc;
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
    });
    const noHorizOverflow =
      document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
    const minNavHeight = Math.min(
      ...Array.from(document.querySelectorAll('#bottom-nav .nav-item')).map(
        (el) => el.getBoundingClientRect().height
      )
    );
    return {
      bodyBg,
      manifestLink,
      appleIcon,
      animSrc,
      imgWidth: img.naturalWidth,
      imgHeight: img.naturalHeight,
      spriteRatio: spriteRect ? spriteRect.width / spriteRect.height : 0,
      noHorizOverflow,
      minNavHeight,
    };
  });

  assert.equal(visualCheck.manifestLink, './manifest.json');
  assert.equal(visualCheck.appleIcon, './icons/icon-180.png');
  assert.equal(visualCheck.animSrc, './assets/character/worried.png');
  assert.equal(visualCheck.imgWidth, 165);
  assert.equal(visualCheck.imgHeight, 438);
  assert.ok(
    Math.abs(visualCheck.spriteRatio - visualCheck.imgWidth / visualCheck.imgHeight) < 0.03,
    `Proporción alterada en ${name}: ${visualCheck.spriteRatio}`
  );
  assert.equal(visualCheck.noHorizOverflow, true, `Desborde horizontal en ${name}`);
  assert.ok(visualCheck.minNavHeight >= 44, `Botones táctiles muy pequeños en ${name}`);

  // En móvil (iPhone/Android) comprobar que filtros/inputs >= 16px para evitar auto-zoom iOS
  if (contextOptions.isMobile) {
    await page.click('[data-tab="historial"]');
    await page.waitForSelector('#history-search');
    const inputFontPx = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.querySelector('#history-search')).fontSize)
    );
    assert.ok(inputFontPx >= 16, `Fuente < 16px en móvil (${inputFontPx}px) provocaría zoom iOS`);
  }

  // 2. Ir a Seguridad, verificar tarjeta PWA y configurar patrón 3x3 + confirmación
  await page.click('[data-testid="security-header-btn"]');
  await page.waitForSelector('[data-testid="security-pattern-card"]');
  await page.waitForSelector('[data-testid="pwa-install-card"]');

  if (contextOptions.userAgent?.includes('iPhone')) {
    const pwaText = await page.locator('[data-testid="pwa-install-card"]').innerText();
    assert.match(pwaText, /Agregar a pantalla de inicio/i);
  }

  // Cambiar tiempo de bloqueo automático a 5 min
  await page.selectOption('[data-security-control="inactivityMinutes"]', '5');

  await page.click('[data-testid="btn-setup-pattern"]');
  await page.waitForSelector('#setup-pattern-grid');
  await swipePattern(page, '#setup-pattern-grid', [0, 1, 2, 5, 8]); // Dibujo inicial
  await swipePattern(page, '#setup-pattern-grid', [0, 1, 2, 5, 8]); // Confirmación
  await page.waitForSelector('#modal-root', { state: 'hidden' });

  const badgeText = await page.locator('[data-testid="pattern-status-badge"]').innerText();
  assert.match(badgeText, /Activo/i);

  // Verificar que el patrón NUNCA se guardó en texto plano
  const rawStored = await page.evaluate(() => localStorage.getItem('mcf_security_pattern_v1') || '');
  assert.ok(rawStored.includes('PBKDF2-SHA256'));
  assert.equal(rawStored.includes('0-1-2-5-8'), false);

  // 3. Bloqueo manual: debe ocultar datos financieros, vaciar #app-main y mostrar sleeping.png
  await page.click('[data-testid="btn-lock-now"]');
  await page.waitForSelector('[data-testid="lock-screen"]', { state: 'visible' });

  const hiddenCheck = await page.evaluate(() => ({
    appHidden: document.getElementById('app').hidden,
    mainEmpty: document.getElementById('app-main').innerHTML.trim() === '',
    lockAnim: document
      .querySelector('[data-testid="lock-character-sprite"]')
      ?.getAttribute('data-animation-source'),
  }));
  assert.equal(hiddenCheck.appHidden, true);
  assert.equal(hiddenCheck.mainEmpty, true);
  assert.equal(hiddenCheck.lockAnim, './assets/character/sleeping.png');

  // 4. Patrón incorrecto muestra error sin desbloquear; patrón correcto desbloquea
  await swipePattern(page, '#unlock-pattern-grid', [6, 7, 8, 5]);
  await page.waitForSelector('[data-testid="lock-error-banner"]');
  assert.equal(await page.evaluate(() => document.getElementById('app').hidden), true);

  await swipePattern(page, '#unlock-pattern-grid', [0, 1, 2, 5, 8]);
  await page.waitForSelector('[data-testid="security-pattern-card"]');

  // 5. Bloqueo por inactividad al cumplirse el temporizador
  await page.evaluate(() => {
    window.__MCF_APP__.security.recordActivity(Date.now() - 6 * 60 * 1000);
    window.__MCF_APP__.security.checkTimers(Date.now());
  });
  await page.waitForSelector('[data-testid="lock-screen"]', { state: 'visible' });

  // Recargar página: debe arrancar bloqueada y desbloquear con el patrón
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="lock-screen"]', { state: 'visible' });
  await swipePattern(page, '#unlock-pattern-grid', [0, 1, 2, 5, 8]);
  await page.waitForSelector('[data-testid="hero-summary"]');

  // 6. En Escritorio Chromium: comprobar caché PWA offline y expiración de sesión de 8 horas
  if (name === 'Chromium Escritorio') {
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid="lock-screen"]', { state: 'visible' });
    await swipePattern(page, '#unlock-pattern-grid', [0, 1, 2, 5, 8]);
    await page.waitForSelector('[data-testid="hero-summary"]');
    await context.setOffline(false);

    // Simular sesión Supabase de hace 9 horas -> debe exigir reautenticación Supabase y bloquear patrón
    await page.evaluate(() => {
      const app = window.__MCF_APP__;
      app.security.supabase._persistSession({
        access_token: 't1',
        refresh_token: 'r1',
        expires_in: 3600,
        authenticated_at: Date.now() - 9 * 60 * 60 * 1000,
        user: { id: 'u1', email: 'owner@test.cl' },
      });
      app.security.checkTimers(Date.now());
    });
    await page.waitForSelector('[data-testid="lock-supabase-form"]', { state: 'visible' });
  }

  assert.equal(errors.length, 0, `Errores en ${name}: ${errors.join('; ')}`);
  await browser.close();
  console.log(`✔ ${name} (Etapa 6) superado sin regresiones.`);
}

const { server, url } = await startStaticServer();
try {
  await runStage6Suite(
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

  await runStage6Suite(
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

  await runStage6Suite(webkit, 'WebKit iPhone', url, {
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
