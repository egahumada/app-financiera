// Gestor de seguridad local, bloqueo por inactividad y expiración máxima de sesión (8h).

import {
  clearPattern,
  getLockoutState,
  hasPatternConfigured,
  resetLockoutState,
  savePattern,
  verifyPattern,
} from './pattern-lock.js';
import {
  authenticateWithPasskey,
  isPlatformBiometricAvailable,
  listPasskeys,
  registerPasskey,
  removePasskey,
} from './webauthn.js';

const SECURITY_SETTINGS_KEY = 'mcf_security_settings_v1';
export const INACTIVITY_TIMEOUT_OPTIONS = [5, 10, 15, 30];
export const DEFAULT_INACTIVITY_MINUTES = 15;

export class SecurityManager {
  constructor({ supabase, storage = globalThis.localStorage, onLockChange = null } = {}) {
    this.supabase = supabase;
    this.storage = storage;
    this.onLockChange = onLockChange;
    this.isLocked = false;
    this.lockReason = null; // 'boot' | 'inactivity' | 'manual' | 'session_expired'
    this.lastActivityAt = Date.now();
    this._intervalId = null;
    this._listenersBound = false;
    this._lastTouchBumpAt = 0;
  }

  getSettings() {
    const fallback = { inactivityMinutes: DEFAULT_INACTIVITY_MINUTES };
    if (!this.storage) return fallback;
    try {
      const raw = this.storage.getItem(SECURITY_SETTINGS_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const mins = Number(parsed.inactivityMinutes);
      return {
        inactivityMinutes: INACTIVITY_TIMEOUT_OPTIONS.includes(mins)
          ? mins
          : DEFAULT_INACTIVITY_MINUTES,
      };
    } catch {
      return fallback;
    }
  }

  setInactivityMinutes(minutes) {
    const mins = Number(minutes);
    if (!INACTIVITY_TIMEOUT_OPTIONS.includes(mins)) {
      throw new Error('Selecciona un tiempo válido (5, 10, 15 o 30 minutos).');
    }
    if (this.storage) {
      this.storage.setItem(SECURITY_SETTINGS_KEY, JSON.stringify({ inactivityMinutes: mins }));
    }
    this.recordActivity(Date.now());
    return this.getSettings();
  }

  hasLocalLockConfigured() {
    return hasPatternConfigured(this.storage) || listPasskeys(this.storage).length > 0;
  }

  evaluateInitialLock(nowMs = Date.now()) {
    if (this.supabase?.isSessionExpired?.(nowMs)) {
      this.supabase.signOut?.();
      this.isLocked = true;
      this.lockReason = 'session_expired';
      return { isLocked: true, lockReason: 'session_expired' };
    }
    if (this.hasLocalLockConfigured()) {
      this.isLocked = true;
      this.lockReason = 'boot';
      return { isLocked: true, lockReason: 'boot' };
    }
    this.isLocked = false;
    this.lockReason = null;
    return { isLocked: false, lockReason: null };
  }

  recordActivity(nowMs = Date.now()) {
    if (this.isLocked) return;
    this.lastActivityAt = nowMs;
  }

  checkTimers(nowMs = Date.now()) {
    if (this.supabase?.isSessionExpired?.(nowMs)) {
      this.supabase.signOut?.();
      this.lock('session_expired');
      return { locked: true, reason: 'session_expired' };
    }

    const canAutoLock =
      this.hasLocalLockConfigured() || Boolean(this.supabase?.getUser?.());
    if (!this.isLocked && canAutoLock) {
      const timeoutMs = this.getSettings().inactivityMinutes * 60 * 1000;
      if (nowMs - this.lastActivityAt >= timeoutMs) {
        this.lock('inactivity');
        return { locked: true, reason: 'inactivity' };
      }
    }
    return { locked: this.isLocked, reason: this.lockReason };
  }

  lock(reason = 'manual') {
    const changed = !this.isLocked || this.lockReason !== reason;
    this.isLocked = true;
    this.lockReason = reason;
    if (changed && this.onLockChange) {
      this.onLockChange({ isLocked: true, lockReason: reason });
    }
  }

  _completeUnlock() {
    this.isLocked = false;
    this.lockReason = null;
    this.lastActivityAt = Date.now();
    if (this.onLockChange) {
      this.onLockChange({ isLocked: false, lockReason: null });
    }
  }

  async unlockWithPattern(nodes, nowMs = Date.now()) {
    if (this.supabase?.isSessionExpired?.(nowMs)) {
      this.supabase.signOut?.();
      this.lock('session_expired');
      return {
        valid: false,
        sessionExpired: true,
        message: 'La sesión de Supabase superó las 8 horas. Inicia sesión nuevamente para continuar.',
      };
    }

    const result = await verifyPattern(nodes, this.storage, nowMs);
    if (result.valid) {
      this._completeUnlock();
    }
    return result;
  }

  async unlockWithPasskey(nowMs = Date.now()) {
    if (this.supabase?.isSessionExpired?.(nowMs)) {
      this.supabase.signOut?.();
      this.lock('session_expired');
      throw new Error(
        'La sesión de Supabase superó las 8 horas. Inicia sesión nuevamente con tu cuenta.'
      );
    }
    const res = await authenticateWithPasskey({ storage: this.storage });
    if (res.verified) {
      this._completeUnlock();
    }
    return res;
  }

  async recoverAccessWithSupabase({ email, password, resetPattern = true }) {
    if (!this.supabase?.isConfigured) {
      throw new Error('Supabase no está configurado para recuperar el acceso.');
    }
    await this.supabase.signInWithPassword({ email, password });
    resetLockoutState(this.storage);
    if (resetPattern) {
      clearPattern(this.storage);
    }
    this._completeUnlock();
    return true;
  }

  async enableOrChangePattern(nodes) {
    return savePattern(nodes, this.storage);
  }

  disablePattern() {
    clearPattern(this.storage);
  }

  async registerDevicePasskey(label) {
    const user = this.supabase?.getUser?.();
    return registerPasskey({
      userId: user?.id || 'owner-device',
      userEmail: user?.email || 'propietario@mcf.local',
      label,
      storage: this.storage,
    });
  }

  deleteDevicePasskey(credId) {
    return removePasskey(credId, this.storage);
  }

  async getStatus(nowMs = Date.now()) {
    const biometric = await isPlatformBiometricAvailable();
    const passkeys = listPasskeys(this.storage);
    const patternEnabled = hasPatternConfigured(this.storage);
    const lockout = getLockoutState(this.storage, nowMs);
    const settings = this.getSettings();
    const user = this.supabase?.getUser?.() || null;

    return {
      isLocked: this.isLocked,
      lockReason: this.lockReason,
      patternEnabled,
      passkeys,
      biometricSupported: biometric.supported,
      biometricReason: biometric.reason,
      inactivityMinutes: settings.inactivityMinutes,
      lockout,
      authenticated: Boolean(user),
      userEmail: user?.email || null,
      sessionExpired: this.supabase?.isSessionExpired?.(nowMs) || false,
      sessionRemainingMs: this.supabase?.getSessionRemainingMs?.(nowMs) || 0,
    };
  }

  startMonitoring() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!this._listenersBound) {
      this._listenersBound = true;
      const onActivity = () => {
        const now = Date.now();
        if (now - this._lastTouchBumpAt < 2000) return;
        this._lastTouchBumpAt = now;
        this.recordActivity(now);
      };
      window.addEventListener('pointerdown', onActivity, { passive: true });
      window.addEventListener('keydown', onActivity, { passive: true });
      window.addEventListener('touchstart', onActivity, { passive: true });
      window.addEventListener('scroll', onActivity, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.checkTimers(Date.now());
        }
      });
    }

    if (this._intervalId === null) {
      this._intervalId = setInterval(() => {
        this.checkTimers(Date.now());
      }, 5000);
    }
  }

  stopMonitoring() {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }
}
