// Seguridad de patrón 3x3 con derivación PBKDF2-SHA256, espera progresiva y nunca en texto plano.
// El patrón jamás se envía a Supabase; permanece exclusivamente en el dispositivo.

const PATTERN_STORAGE_KEY = 'mcf_security_pattern_v1';
const LOCKOUT_STORAGE_KEY = 'mcf_security_lockout_v1';
const PBKDF2_ITERATIONS = 100000;
export const MIN_PATTERN_NODES = 4;
export const MAX_CONSECUTIVE_FAILS = 5;

function getSubtleCrypto() {
  const c = globalThis.crypto;
  if (!c?.subtle || !c?.getRandomValues) {
    throw new Error('Web Crypto API no está disponible en este entorno.');
  }
  return c;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1.length !== s2.length || s1.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i += 1) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

export function normalizePattern(nodes = []) {
  const arr = Array.isArray(nodes)
    ? nodes.map(Number)
    : String(nodes || '')
        .split('-')
        .filter(Boolean)
        .map(Number);

  const unique = [];
  const seen = new Set();
  for (const n of arr) {
    if (!Number.isInteger(n) || n < 0 || n > 8) continue;
    if (!seen.has(n)) {
      seen.add(n);
      unique.push(n);
    }
  }
  return unique;
}

export function validatePatternNodes(nodes = []) {
  const clean = normalizePattern(nodes);
  if (clean.length < MIN_PATTERN_NODES) {
    throw new Error(`Conecta al menos ${MIN_PATTERN_NODES} puntos para definir tu patrón.`);
  }
  return clean.join('-');
}

export async function derivePatternHash(patternStr, saltHex, iterations = PBKDF2_ITERATIONS) {
  const cryptoObj = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    encoder.encode(String(patternStr)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await cryptoObj.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export function getPatternRecord(storage = globalThis.localStorage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PATTERN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.saltHex || !parsed?.hashHex) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hasPatternConfigured(storage = globalThis.localStorage) {
  return Boolean(getPatternRecord(storage));
}

export async function savePattern(nodes, storage = globalThis.localStorage) {
  const patternStr = validatePatternNodes(nodes);
  const cryptoObj = getSubtleCrypto();
  const saltBytes = cryptoObj.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await derivePatternHash(patternStr, saltHex, PBKDF2_ITERATIONS);

  const record = {
    version: 1,
    algorithm: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltHex,
    hashHex,
    updatedAt: new Date().toISOString(),
  };

  if (storage) {
    storage.setItem(PATTERN_STORAGE_KEY, JSON.stringify(record));
    storage.removeItem(LOCKOUT_STORAGE_KEY);
  }
  return record;
}

export function clearPattern(storage = globalThis.localStorage) {
  if (!storage) return;
  storage.removeItem(PATTERN_STORAGE_KEY);
  storage.removeItem(LOCKOUT_STORAGE_KEY);
}

export function getLockoutState(storage = globalThis.localStorage, nowMs = Date.now()) {
  const fallback = { failedAttempts: 0, lockedUntilMs: 0, remainingMs: 0, isLockedOut: false };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const failedAttempts = Math.max(0, Number(parsed.failedAttempts) || 0);
    const lockedUntilMs = Math.max(0, Number(parsed.lockedUntilMs) || 0);
    const remainingMs = Math.max(0, lockedUntilMs - nowMs);
    return {
      failedAttempts,
      lockedUntilMs,
      remainingMs,
      isLockedOut: remainingMs > 0,
      requiresRecovery: failedAttempts >= MAX_CONSECUTIVE_FAILS,
    };
  } catch {
    return fallback;
  }
}

export function resetLockoutState(storage = globalThis.localStorage) {
  if (storage) storage.removeItem(LOCKOUT_STORAGE_KEY);
}

export function computeProgressiveCooldownMs(failedAttempts) {
  if (failedAttempts < 3) return 0;
  if (failedAttempts === 3) return 15000;
  if (failedAttempts === 4) return 30000;
  const extraSteps = Math.min(4, failedAttempts - 5);
  return Math.min(300000, 60000 * Math.pow(2, extraSteps));
}

export async function verifyPattern(
  nodes,
  storage = globalThis.localStorage,
  nowMs = Date.now()
) {
  const record = getPatternRecord(storage);
  if (!record) {
    throw new Error('No hay un patrón configurado en este dispositivo.');
  }

  const lockout = getLockoutState(storage, nowMs);
  if (lockout.isLockedOut) {
    const secs = Math.ceil(lockout.remainingMs / 1000);
    return {
      valid: false,
      lockedOut: true,
      remainingMs: lockout.remainingMs,
      failedAttempts: lockout.failedAttempts,
      requiresRecovery: lockout.requiresRecovery,
      message: `Demasiados intentos fallidos. Espera ${secs}s o recupera el acceso con Supabase.`,
    };
  }

  let patternStr;
  try {
    patternStr = validatePatternNodes(nodes);
  } catch (err) {
    return {
      valid: false,
      lockedOut: false,
      failedAttempts: lockout.failedAttempts,
      message: err.message,
    };
  }

  const derived = await derivePatternHash(
    patternStr,
    record.saltHex,
    record.iterations || PBKDF2_ITERATIONS
  );

  if (timingSafeEqualHex(derived, record.hashHex)) {
    resetLockoutState(storage);
    return { valid: true, lockedOut: false, failedAttempts: 0 };
  }

  const nextFailed = lockout.failedAttempts + 1;
  const cooldownMs = computeProgressiveCooldownMs(nextFailed);
  const lockedUntilMs = cooldownMs > 0 ? nowMs + cooldownMs : 0;

  if (storage) {
    storage.setItem(
      LOCKOUT_STORAGE_KEY,
      JSON.stringify({ failedAttempts: nextFailed, lockedUntilMs })
    );
  }

  const cooldownMsg =
    cooldownMs > 0
      ? ` Espera ${Math.ceil(cooldownMs / 1000)}s antes de reintentar.`
      : '';

  return {
    valid: false,
    lockedOut: cooldownMs > 0,
    remainingMs: cooldownMs,
    failedAttempts: nextFailed,
    requiresRecovery: nextFailed >= MAX_CONSECUTIVE_FAILS,
    message: `Patrón incorrecto (intento ${nextFailed} de ${MAX_CONSECUTIVE_FAILS}).${cooldownMsg}`,
  };
}

// Interpolación automática de nodo intermedio en grilla 3x3 (ej. 0->2 pasa por 1, 0->8 pasa por 4)
function getIntermediateNode(a, b) {
  const r1 = Math.floor(a / 3);
  const c1 = a % 3;
  const r2 = Math.floor(b / 3);
  const c2 = b % 3;
  if ((r1 + r2) % 2 === 0 && (c1 + c2) % 2 === 0) {
    const mid = ((r1 + r2) / 2) * 3 + (c1 + c2) / 2;
    if (mid !== a && mid !== b) return mid;
  }
  return null;
}

export function renderPatternGridHtml({ id = 'pattern-grid', disabled = false } = {}) {
  const dots = Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const cx = 42 + col * 78;
    const cy = 42 + row * 78;
    return `
      <g class="pattern-node" data-node="${i}" transform="translate(${cx}, ${cy})">
        <circle class="pattern-node-halo" r="24" cx="0" cy="0" />
        <circle class="pattern-node-ring" r="14" cx="0" cy="0" />
        <circle class="pattern-node-core" r="6" cx="0" cy="0" />
      </g>
    `;
  }).join('');

  return `
    <div id="${id}" class="pattern-grid-wrap ${disabled ? 'is-disabled' : ''}" data-pattern-grid>
      <svg viewBox="0 0 240 240" class="pattern-svg" aria-label="Cuadrícula de patrón 3 por 3">
        <polyline class="pattern-trail" points="" fill="none" stroke-linecap="round" stroke-linejoin="round" />
        <line class="pattern-active-ray" x1="0" y1="0" x2="0" y2="0" visibility="hidden" stroke-linecap="round" />
        ${dots}
      </svg>
    </div>
  `;
}

export function mountPatternGrid(containerEl, { onComplete, disabled = false } = {}) {
  if (!containerEl) return () => {};
  const svg = containerEl.querySelector('.pattern-svg');
  const trail = containerEl.querySelector('.pattern-trail');
  const ray = containerEl.querySelector('.pattern-active-ray');
  const nodes = Array.from(containerEl.querySelectorAll('.pattern-node'));

  const nodeCoords = Array.from({ length: 9 }, (_, i) => ({
    x: 42 + (i % 3) * 78,
    y: 42 + Math.floor(i / 3) * 78,
  }));

  let drawing = false;
  let selected = [];

  const updateVisuals = (cursorPt = null) => {
    for (const el of nodes) {
      const idx = Number(el.dataset.node);
      el.classList.toggle('is-selected', selected.includes(idx));
    }
    const pts = selected.map((idx) => `${nodeCoords[idx].x},${nodeCoords[idx].y}`).join(' ');
    trail.setAttribute('points', pts);

    if (drawing && selected.length > 0 && cursorPt) {
      const last = nodeCoords[selected[selected.length - 1]];
      ray.setAttribute('x1', String(last.x));
      ray.setAttribute('y1', String(last.y));
      ray.setAttribute('x2', String(cursorPt.x));
      ray.setAttribute('y2', String(cursorPt.y));
      ray.setAttribute('visibility', 'visible');
    } else {
      ray.setAttribute('visibility', 'hidden');
    }
  };

  const toSvgCoords = (clientX, clientY) => {
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 240,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 240,
    };
  };

  const hitTestNode = (pt) => {
    for (let i = 0; i < nodeCoords.length; i += 1) {
      const dx = pt.x - nodeCoords[i].x;
      const dy = pt.y - nodeCoords[i].y;
      if (Math.hypot(dx, dy) <= 28) return i;
    }
    return null;
  };

  const addNodeWithMid = (idx) => {
    if (idx === null || selected.includes(idx)) return;
    if (selected.length > 0) {
      const prev = selected[selected.length - 1];
      const mid = getIntermediateNode(prev, idx);
      if (mid !== null && !selected.includes(mid)) {
        selected.push(mid);
      }
    }
    selected.push(idx);
  };

  const finishDraw = () => {
    if (!drawing) return;
    drawing = false;
    const result = [...selected];
    updateVisuals(null);
    if (result.length > 0 && onComplete) {
      onComplete(result);
    }
    setTimeout(() => {
      if (!drawing) {
        selected = [];
        updateVisuals(null);
      }
    }, 280);
  };

  const onPointerDown = (e) => {
    if (disabled) return;
    e.preventDefault();
    svg.setPointerCapture?.(e.pointerId);
    drawing = true;
    selected = [];
    const pt = toSvgCoords(e.clientX, e.clientY);
    const hit = hitTestNode(pt);
    addNodeWithMid(hit);
    updateVisuals(pt);
  };

  const onPointerMove = (e) => {
    if (!drawing || disabled) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    const hit = hitTestNode(pt);
    addNodeWithMid(hit);
    updateVisuals(pt);
  };

  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', finishDraw);
  svg.addEventListener('pointercancel', finishDraw);

  return () => {
    svg.removeEventListener('pointerdown', onPointerDown);
    svg.removeEventListener('pointermove', onPointerMove);
    svg.removeEventListener('pointerup', finishDraw);
    svg.removeEventListener('pointercancel', finishDraw);
  };
}
