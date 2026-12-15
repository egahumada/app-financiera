// Cliente ligero para Supabase Auth y PostgREST (sin claves privadas).

const SESSION_STORAGE_KEY = 'mcf_supabase_session';
export const MAX_SESSION_AGE_MS = 8 * 60 * 60 * 1000; // 8 horas máximas desde autenticación

export function translateSupabaseError(rawMessage = '', status = 0) {
  const msg = String(rawMessage || '').toLowerCase();

  if (msg.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Debes confirmar tu correo electrónico antes de iniciar sesión.';
  }
  if (msg.includes('user already registered') || msg.includes('already been registered')) {
    return 'Ya existe una cuenta registrada con ese correo.';
  }
  if (msg.includes('password should be at least') || msg.includes('weak_password')) {
    return 'La contraseña debe tener al menos 6 caracteres.';
  }
  if (msg.includes('unable to validate email address') || msg.includes('invalid email')) {
    return 'El formato del correo electrónico no es válido.';
  }
  if (msg.includes('rate limit') || status === 429) {
    return 'Demasiados intentos en poco tiempo. Espera un momento e intenta nuevamente.';
  }
  if (msg.includes('row-level security')) {
    return 'Permiso denegado por las políticas de seguridad (RLS) en Supabase.';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network')) {
    return 'Sin conexión a internet. Los cambios quedan guardados localmente.';
  }
  return rawMessage || 'No se pudo completar la operación en Supabase.';
}

export class SupabaseClient {
  constructor({ url = '', anonKey = '', fetchImpl = null, storageImpl = null } = {}) {
    this.url = String(url ?? '').trim().replace(/\/+$/, '');
    this.anonKey = String(anonKey ?? '').trim();
    this.fetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    this.storage = storageImpl || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.session = null;
    this.authListeners = new Set();
    this._refreshPromise = null;
  }

  get isConfigured() {
    return Boolean(this.url && this.anonKey);
  }

  configure({ url, anonKey }) {
    this.url = String(url ?? '').trim().replace(/\/+$/, '');
    this.anonKey = String(anonKey ?? '').trim();
  }

  onAuthStateChange(listener) {
    this.authListeners.add(listener);
    return () => this.authListeners.delete(listener);
  }

  _emitAuthChange(event, session) {
    for (const cb of this.authListeners) {
      try {
        cb(event, session);
      } catch (err) {
        console.warn('Error en listener de sesión:', err);
      }
    }
  }

  _persistSession(session, { preserveAuthenticatedAt = false } = {}) {
    if (session) {
      const authenticatedAt =
        preserveAuthenticatedAt && this.session?.authenticated_at
          ? this.session.authenticated_at
          : Number(session.authenticated_at) || Date.now();
      this.session = { ...session, authenticated_at: authenticatedAt };
    } else {
      this.session = null;
    }

    if (!this.storage) return;
    try {
      if (this.session) {
        this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this.session));
      } else {
        this.storage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // Ignorar si el almacenamiento local está bloqueado
    }
  }

  restoreSession() {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.access_token || !parsed?.user?.id) return null;
      const authenticatedAt = Number(parsed.authenticated_at) || Date.now();
      this.session = { ...parsed, authenticated_at: authenticatedAt };
      if (!parsed.authenticated_at) {
        this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this.session));
      }
      return this.session;
    } catch {
      return null;
    }
  }

  isSessionExpired(nowMs = Date.now()) {
    if (!this.session?.user?.id) return false;
    const authAt = Number(this.session.authenticated_at);
    if (!Number.isFinite(authAt) || authAt <= 0) return true;
    return nowMs - authAt >= MAX_SESSION_AGE_MS;
  }

  getSessionRemainingMs(nowMs = Date.now()) {
    if (!this.session?.user?.id) return 0;
    const authAt = Number(this.session.authenticated_at) || 0;
    return Math.max(0, MAX_SESSION_AGE_MS - (nowMs - authAt));
  }

  getUser() {
    return this.session?.user || null;
  }

  getAccessToken() {
    return this.session?.access_token || null;
  }

  _headers(extra = {}, useAuthToken = true) {
    const headers = {
      apikey: this.anonKey,
      'Content-Type': 'application/json',
      ...extra,
    };
    const authToken = useAuthToken ? this.getAccessToken() : null;
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    } else if (this.anonKey && !/^sb_publishable_/i.test(this.anonKey)) {
      headers.Authorization = `Bearer ${this.anonKey}`;
    }
    return headers;
  }

  async _parseResponse(res) {
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const rawMsg =
        data?.msg ||
        data?.message ||
        data?.error_description ||
        data?.error ||
        `Error HTTP ${res.status}`;
      const error = new Error(translateSupabaseError(rawMsg, res.status));
      error.status = res.status;
      error.raw = data;
      throw error;
    }
    return data;
  }

  async signUp({ email, password, fullName = '' }) {
    if (!this.isConfigured) throw new Error('Supabase no está configurado.');
    const res = await this.fetch(`${this.url}/auth/v1/signup`, {
      method: 'POST',
      headers: this._headers({}, false),
      body: JSON.stringify({
        email: String(email).trim().toLowerCase(),
        password,
        data: { full_name: String(fullName).trim() },
      }),
    });
    const data = await this._parseResponse(res);
    if (data?.access_token && data?.user) {
      this._persistSession(data);
      this._emitAuthChange('SIGNED_IN', data);
      return { session: data, user: data.user, requiresEmailConfirmation: false };
    }
    return { session: null, user: data?.user || null, requiresEmailConfirmation: true };
  }

  async signInWithPassword({ email, password }) {
    if (!this.isConfigured) throw new Error('Supabase no está configurado.');
    const res = await this.fetch(`${this.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: this._headers({}, false),
      body: JSON.stringify({
        email: String(email).trim().toLowerCase(),
        password,
      }),
    });
    const data = await this._parseResponse(res);
    this._persistSession(data);
    this._emitAuthChange('SIGNED_IN', data);
    return data;
  }

  async refreshSession() {
    if (!this.isConfigured || !this.session?.refresh_token) return null;
    if (this.isSessionExpired()) {
      this._persistSession(null);
      this._emitAuthChange('SIGNED_OUT', null);
      const err = new Error('La sesión expiró al alcanzar el límite de 8 horas.');
      err.code = 'SESSION_EXPIRED';
      throw err;
    }
    if (this._refreshPromise) return this._refreshPromise;

    this._refreshPromise = (async () => {
      try {
        const res = await this.fetch(`${this.url}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: this._headers({}, false),
          body: JSON.stringify({ refresh_token: this.session.refresh_token }),
        });
        const data = await this._parseResponse(res);
        this._persistSession(data, { preserveAuthenticatedAt: true });
        this._emitAuthChange('TOKEN_REFRESHED', this.session);
        return this.session;
      } catch (err) {
        if (err.status === 400 || err.status === 401) {
          this._persistSession(null);
          this._emitAuthChange('SIGNED_OUT', null);
        }
        throw err;
      } finally {
        this._refreshPromise = null;
      }
    })();

    return this._refreshPromise;
  }

  async signOut() {
    try {
      if (this.isConfigured && this.getAccessToken()) {
        await this.fetch(`${this.url}/auth/v1/logout`, {
          method: 'POST',
          headers: this._headers(),
        });
      }
    } catch {
      // Limpiar sesión local aunque no haya conexión
    } finally {
      this._persistSession(null);
      this._emitAuthChange('SIGNED_OUT', null);
    }
  }

  async rest(path, { method = 'GET', body = undefined, headers = {} } = {}) {
    if (!this.isConfigured) throw new Error('Supabase no está configurado.');
    const cleanPath = path.startsWith('/') ? path : `/${path}`;

    const exec = async () => {
      const res = await this.fetch(`${this.url}/rest/v1${cleanPath}`, {
        method,
        headers: this._headers(headers),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return this._parseResponse(res);
    };

    try {
      return await exec();
    } catch (err) {
      if (err.status === 401 && this.session?.refresh_token) {
        await this.refreshSession();
        return exec();
      }
      throw err;
    }
  }

  async select(table, query = '') {
    const suffix = query ? `?${query}` : '';
    return this.rest(`/${table}${suffix}`, { method: 'GET' });
  }

  async upsert(table, rows, { onConflict = 'id' } = {}) {
    return this.rest(`/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: rows,
    });
  }

  async insert(table, rows) {
    return this.rest(`/${table}`, {
      method: 'POST',
      headers: {
        Prefer: 'return=representation',
      },
      body: rows,
    });
  }

  async update(table, filterQuery, patch) {
    return this.rest(`/${table}?${filterQuery}`, {
      method: 'PATCH',
      headers: {
        Prefer: 'return=representation',
      },
      body: patch,
    });
  }

  async remove(table, filterQuery) {
    return this.rest(`/${table}?${filterQuery}`, {
      method: 'DELETE',
      headers: {
        Prefer: 'return=representation',
      },
    });
  }
}
