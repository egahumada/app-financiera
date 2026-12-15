import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { SupabaseClient } from '../src/data/supabase-client.js';
import {
  computeProgressiveCooldownMs,
  derivePatternHash,
  hasPatternConfigured,
  savePattern,
  verifyPattern,
} from '../src/security/pattern-lock.js';
import {
  DEFAULT_INACTIVITY_MINUTES,
  INACTIVITY_TIMEOUT_OPTIONS,
  SecurityManager,
} from '../src/security/security-manager.js';
import { isPlatformBiometricAvailable, listPasskeys, removePasskey } from '../src/security/webauthn.js';
import { CHARACTER_ANIMATIONS, CHARACTER_MASTER_SRC, resolveCharacterAnimation } from '../src/ui/character.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('Etapa 6 - Personaje oficial y spritesheets mantienen proporciones exactas sin deformación', () => {
  const idleBuf = fs.readFileSync('./assets/character/idle.png');
  const masterBuf = fs.readFileSync('./assets/character/character_master.png');

  assert.equal(idleBuf.readUInt32BE(16), 1024);
  assert.equal(idleBuf.readUInt32BE(20), 438);
  assert.equal(masterBuf.readUInt32BE(16), 128);
  assert.equal(masterBuf.readUInt32BE(20), 438);
  assert.equal(CHARACTER_MASTER_SRC, './assets/character/character_master.png');

  const idleAnim = resolveCharacterAnimation('idle');
  assert.equal(idleAnim.activeAnimationId, 'idle');
  assert.equal(idleAnim.usesFallback, false);
  assert.equal(idleAnim.frameWidth, 128);
  assert.equal(idleAnim.frameHeight, 438);
  assert.equal(idleAnim.frames, 8);

  const expectedSizes = {
    greeting: [177, 438],
    thinking: [150, 438],
    celebrating: [200, 438],
    worried: [165, 438],
    sleeping: [159, 438],
  };

  for (const state of Object.keys(expectedSizes)) {
    assert.ok(CHARACTER_ANIMATIONS[state], `Falta estado ${state}`);
    const [expW, expH] = expectedSizes[state];
    const buf = fs.readFileSync(`./assets/character/${state}.png`);
    assert.equal(buf.readUInt32BE(16), expW, `Ancho incorrecto en ${state}.png`);
    assert.equal(buf.readUInt32BE(20), expH, `Alto incorrecto en ${state}.png`);
    const resolved = resolveCharacterAnimation(state);
    assert.equal(resolved.available, true);
    assert.equal(resolved.usesFallback, false);
    assert.equal(resolved.frameWidth, expW);
    assert.equal(resolved.frameHeight, expH);
  }
});

test('Etapa 6 - Patrón 3x3 se cifra con PBKDF2-SHA256 (nunca texto plano) y aplica espera progresiva', async () => {
  const storage = createMemoryStorage();
  await assert.rejects(() => savePattern([0, 1, 2], storage), /al menos 4 puntos/);

  const saved = await savePattern([0, 1, 2, 5, 8], storage);
  assert.equal(saved.iterations, 100000);
  assert.equal(hasPatternConfigured(storage), true);

  const rawStorage = JSON.stringify(storage.dump());
  assert.equal(rawStorage.includes('0-1-2-5-8'), false);
  assert.equal(rawStorage.includes('"0,1,2,5,8"'), false);

  const directHash = await derivePatternHash('0-1-2-5-8', saved.saltHex, saved.iterations);
  assert.equal(directHash.length, 64);

  const baseNow = 1_700_000_000_000;
  const ok = await verifyPattern([0, 1, 2, 5, 8], storage, baseNow);
  assert.equal(ok.valid, true);

  assert.equal(computeProgressiveCooldownMs(1), 0);
  assert.equal(computeProgressiveCooldownMs(2), 0);
  assert.equal(computeProgressiveCooldownMs(3), 15000);
  assert.equal(computeProgressiveCooldownMs(4), 30000);
  assert.equal(computeProgressiveCooldownMs(5), 60000);

  const f1 = await verifyPattern([8, 7, 6, 3], storage, baseNow + 1000);
  const f2 = await verifyPattern([8, 7, 6, 3], storage, baseNow + 2000);
  const f3 = await verifyPattern([8, 7, 6, 3], storage, baseNow + 3000);
  assert.equal(f1.valid, false);
  assert.equal(f2.valid, false);
  assert.equal(f3.valid, false);
  assert.equal(f3.remainingMs, 15000);

  // Durante el cooldown incluso un patrón correcto queda bloqueado
  const blockedCorrect = await verifyPattern([0, 1, 2, 5, 8], storage, baseNow + 5000);
  assert.equal(blockedCorrect.valid, false);
  assert.equal(blockedCorrect.lockedOut, true);

  // Pasados los 15s, permite volver a verificar
  const unlockedAfterWait = await verifyPattern([0, 1, 2, 5, 8], storage, baseNow + 20000);
  assert.equal(unlockedAfterWait.valid, true);
});

test('Etapa 6 - WebAuthn / Passkeys reporta incompatibilidad real sin simular y no guarda biometría', async () => {
  const storage = createMemoryStorage();
  const compat = await isPlatformBiometricAvailable();
  assert.equal(compat.supported, false);
  assert.match(compat.reason, /WebAuthn|Passkeys/i);

  storage.setItem(
    'mcf_passkeys_v1',
    JSON.stringify([{ id: 'cred-1', label: 'iPhone', createdAt: '2026-12-15' }])
  );
  assert.equal(listPasskeys(storage).length, 1);
  removePasskey('cred-1', storage);
  assert.equal(listPasskeys(storage).length, 0);
});

test('Etapa 6 - Sesión Supabase expira tras máximo 8 horas y el desbloqueo local no la renueva', async () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  let fakeNow = t0;
  const origNow = Date.now;
  Date.now = () => fakeNow;
  try {
    const client = new SupabaseClient({
      url: 'https://demo.supabase.co',
      anonKey: 'demo-anon-key',
      storage,
      fetchImpl: async (url) => {
        if (String(url).includes('grant_type=password')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                access_token: 'tok-1',
                refresh_token: 'ref-1',
                expires_in: 3600,
                user: { id: 'u1', email: 'owner@test.cl' },
              }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'tok-2',
              refresh_token: 'ref-2',
              expires_in: 3600,
              user: { id: 'u1', email: 'owner@test.cl' },
            }),
        };
      },
    });

    await client.signInWithPassword({ email: 'owner@test.cl', password: 'secret' });
    assert.equal(client.isSessionExpired(t0 + 7 * 60 * 60 * 1000), false);
    assert.ok(client.getSessionRemainingMs(t0 + 7 * 60 * 60 * 1000) > 0);

    // Tras 8h + 1ms, la sesión está expirada y refreshSession no puede renovarla
    const past8h = t0 + 8 * 60 * 60 * 1000 + 1;
    fakeNow = past8h;
    assert.equal(client.isSessionExpired(past8h), true);
    await assert.rejects(() => client.refreshSession(), /8 horas/);

    // Restaurar t0 para probar ciclo completo de SecurityManager
    fakeNow = t0;

    // SecurityManager rechaza desbloquear por patrón cuando la sesión superó 8h
    const secStorage = createMemoryStorage();
    const sec = new SecurityManager({ supabase: client, storage: secStorage });
    await sec.enableOrChangePattern([0, 3, 6, 7, 8]);
    assert.equal(sec.getSettings().inactivityMinutes, DEFAULT_INACTIVITY_MINUTES);
    assert.deepEqual(INACTIVITY_TIMEOUT_OPTIONS, [5, 10, 15, 30]);

    sec.setInactivityMinutes(5);
    assert.equal(sec.getSettings().inactivityMinutes, 5);

    // Simular reloj tras 6 min de inactividad antes de las 8h
    client._persistSession({
      access_token: 'tok-fresh',
      refresh_token: 'ref-fresh',
      expires_in: 3600,
      authenticated_at: t0,
      user: { id: 'u1', email: 'owner@test.cl' },
    });
    sec.evaluateInitialLock(t0);
    const unlockOk = await sec.unlockWithPattern([0, 3, 6, 7, 8], t0 + 1000);
    assert.equal(unlockOk.valid, true);
    assert.equal(sec.isLocked, false);

    sec.recordActivity(t0 + 1000);
    const autoLocked = sec.checkTimers(t0 + 1000 + 5 * 60 * 1000);
    assert.equal(autoLocked.locked, true);
    assert.equal(autoLocked.reason, 'inactivity');

    // Al superar las 8h, incluso con el patrón correcto, obliga reautenticar en Supabase
    const expiredUnlock = await sec.unlockWithPattern([0, 3, 6, 7, 8], past8h);
    assert.equal(expiredUnlock.valid, false);
    assert.equal(expiredUnlock.sessionExpired, true);
    assert.equal(sec.isLocked, true);
  } finally {
    Date.now = origNow;
  }
});
