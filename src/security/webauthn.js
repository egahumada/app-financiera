// WebAuthn / Passkeys con autenticadores de plataforma (Face ID, Windows Hello, Android).
// Nunca simula biometría inexistente ni almacena datos biométricos o fotografías.

const PASSKEYS_STORAGE_KEY = 'mcf_passkeys_v1';

function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64Url) {
  const b64 = String(base64Url || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function isPlatformBiometricAvailable() {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.credentials ||
    typeof window.PublicKeyCredential === 'undefined'
  ) {
    return {
      supported: false,
      reason: 'Este navegador no soporta WebAuthn / Passkeys.',
    };
  }

  if (!window.isSecureContext && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    return {
      supported: false,
      reason: 'Passkeys requiere un contexto seguro (HTTPS).',
    };
  }

  try {
    const available =
      await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return {
        supported: false,
        reason: 'No se detectó autenticador biométrico de plataforma en este dispositivo.',
      };
    }
    return {
      supported: true,
      reason: 'Autenticador biométrico de plataforma disponible (Face ID / Windows Hello / Huella).',
    };
  } catch {
    return {
      supported: false,
      reason: 'No fue posible consultar la compatibilidad biométrica del dispositivo.',
    };
  }
}

export function listPasskeys(storage = globalThis.localStorage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PASSKEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function removePasskey(credId, storage = globalThis.localStorage) {
  if (!storage) return [];
  const next = listPasskeys(storage).filter((k) => k.id !== credId);
  storage.setItem(PASSKEYS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function registerPasskey({
  userId = 'local-owner',
  userEmail = 'propietario@local',
  label = 'Este dispositivo',
  storage = globalThis.localStorage,
} = {}) {
  const compat = await isPlatformBiometricAvailable();
  if (!compat.supported) {
    throw new Error(compat.reason);
  }

  const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const userIdBytes = new TextEncoder().encode(String(userId).slice(0, 64));

  const credential = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Mi Control Financiero',
        id: location.hostname,
      },
      user: {
        id: userIdBytes,
        name: String(userEmail || 'propietario'),
        displayName: String(userEmail || 'Propietario'),
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      timeout: 60000,
      attestation: 'none',
    },
  });

  if (!credential) {
    throw new Error('No se completó el registro de Passkey en el dispositivo.');
  }

  const rawIdB64 = bufferToBase64Url(credential.rawId);
  const existing = listPasskeys(storage).filter((k) => k.id !== credential.id);
  const meta = {
    id: credential.id,
    rawIdB64,
    label: String(label || 'Dispositivo actual').trim(),
    transports: credential.response?.getTransports?.() || ['internal'],
    createdAt: new Date().toISOString(),
  };
  const updated = [meta, ...existing];
  if (storage) {
    storage.setItem(PASSKEYS_STORAGE_KEY, JSON.stringify(updated));
  }
  return meta;
}

export async function authenticateWithPasskey({ storage = globalThis.localStorage } = {}) {
  const compat = await isPlatformBiometricAvailable();
  if (!compat.supported) {
    throw new Error(compat.reason);
  }

  const registered = listPasskeys(storage);
  if (registered.length === 0) {
    throw new Error('No hay Passkeys registradas en este dispositivo.');
  }

  const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const expectedChallengeB64 = bufferToBase64Url(challenge);

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: location.hostname,
      allowCredentials: registered.map((k) => ({
        type: 'public-key',
        id: base64UrlToBytes(k.rawIdB64),
        transports: k.transports || ['internal'],
      })),
      userVerification: 'required',
      timeout: 60000,
    },
  });

  if (!assertion) {
    throw new Error('Verificación biométrica cancelada.');
  }

  const matched = registered.find((k) => k.id === assertion.id);
  if (!matched) {
    throw new Error('La Passkey utilizada no coincide con las registradas en esta app.');
  }

  const clientDataText = new TextDecoder().decode(assertion.response.clientDataJSON);
  const clientData = JSON.parse(clientDataText);
  if (clientData.challenge !== expectedChallengeB64) {
    throw new Error('Validación criptográfica de desafío Passkey inválida.');
  }

  return { verified: true, credential: matched };
}
