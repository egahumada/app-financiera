import { INACTIVITY_TIMEOUT_OPTIONS } from '../../security/security-manager.js';
import { formatDateCL } from '../../domain/dates.js';
import { renderCharacterSprite } from '../character.js';
import { escapeHtml } from '../utils.js';

function formatRemainingDuration(ms) {
  if (!ms || ms <= 0) return '0m';
  const totalMin = Math.floor(ms / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

export function renderSeguridadView({
  securityStatus,
  cloudStatus,
  pwaStatus = {},
}) {
  const {
    isStandalone = false,
    isIOS = false,
    isAndroid = false,
    canPromptInstall = false,
  } = pwaStatus;
  const {
    patternEnabled,
    passkeys = [],
    biometricSupported,
    biometricReason,
    inactivityMinutes,
    authenticated,
    userEmail,
    sessionRemainingMs,
  } = securityStatus;

  return `
    <section class="card hero-card-anime" data-testid="security-header-card">
      <div class="companion-row">
        ${renderCharacterSprite({
          state: 'idle',
          heightPx: 112,
          testId: 'security-character-sprite',
        })}
        <div class="companion-copy">
          <span class="badge badge-primary">Seguridad y Privacidad</span>
          <h1 class="section-title" style="margin-top: 6px;">Protección de tu cuenta</h1>
          <p class="section-subtitle">
            Bloqueo local adicional por patrón 3×3 y Passkeys, más expiración máxima de sesión Supabase cada 8 horas.
          </p>
        </div>
      </div>
    </section>

    <section class="card" data-testid="security-pattern-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Bloqueo por patrón (3 × 3)</h2>
          <p class="section-subtitle">
            ${
              patternEnabled
                ? 'Activo en este dispositivo (almacenado con derivación PBKDF2-SHA256, nunca en texto plano ni en la nube).'
                : 'Desactivado. Agrega una capa rápida de bloqueo local sobre tu sesión.'
            }
          </p>
        </div>
        <span class="badge ${patternEnabled ? 'badge-paid' : 'badge-neutral'}" data-testid="pattern-status-badge">
          ${patternEnabled ? 'Activo' : 'Inactivo'}
        </span>
      </div>

      <div class="action-row" style="margin-top: 12px;">
        ${
          !patternEnabled
            ? `
          <button type="button" class="btn btn-primary btn-sm" data-action="setup-pattern" data-testid="btn-setup-pattern" style="grid-column: 1 / -1;">
            Activar patrón 3 × 3
          </button>
        `
            : `
          <button type="button" class="btn btn-secondary btn-sm" data-action="change-pattern" data-testid="btn-change-pattern">
            Cambiar patrón
          </button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-action="disable-pattern" data-testid="btn-disable-pattern">
            Desactivar patrón
          </button>
        `
        }
      </div>
    </section>

    <section class="card" data-testid="security-passkeys-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Biometría y Passkeys (WebAuthn)</h2>
          <p class="section-subtitle">${escapeHtml(biometricReason)}</p>
        </div>
        <span class="badge ${biometricSupported ? 'badge-paid' : 'badge-neutral'}">
          ${biometricSupported ? 'Compatible' : 'No compatible'}
        </span>
      </div>

      <div style="margin-top: 12px;">
        <button
          type="button"
          class="btn ${biometricSupported ? 'btn-primary' : 'btn-secondary'} btn-sm btn-block"
          data-action="register-passkey"
          data-testid="btn-register-passkey"
          ${!biometricSupported ? 'disabled' : ''}
        >
          + Registrar Passkey en este dispositivo
        </button>
      </div>

      ${
        passkeys.length > 0
          ? `
        <div class="item-list" style="margin-top: 12px;" data-testid="passkeys-list">
          ${passkeys
            .map(
              (pk) => `
            <article class="item-card">
              <div class="item-top">
                <div>
                  <h3 class="item-title">${escapeHtml(pk.label || 'Dispositivo actual')}</h3>
                  <div class="item-meta">
                    <span class="badge badge-primary">Passkey WebAuthn</span>
                    <span>Registrada: ${formatDateCL(pk.createdAt)}</span>
                  </div>
                </div>
                <button type="button" class="btn btn-danger-outline btn-xs" data-action="delete-passkey" data-passkey-id="${escapeHtml(pk.id)}">
                  Eliminar
                </button>
              </div>
            </article>
          `
            )
            .join('')}
        </div>
      `
          : '<p class="field-hint" style="margin-top: 8px;">No hay Passkeys registradas en este dispositivo.</p>'
      }
    </section>

    <section class="card" data-testid="security-autolock-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Bloqueo automático e inactividad</h2>
          <p class="section-subtitle">Oculta los datos financieros y muestra al personaje en descanso tras inactividad.</p>
        </div>
      </div>

      <div class="field" style="margin-top: 12px;">
        <label for="inactivity-timeout-select">Tiempo de bloqueo automático</label>
        <select id="inactivity-timeout-select" data-security-control="inactivityMinutes">
          ${INACTIVITY_TIMEOUT_OPTIONS.map(
            (m) => `
            <option value="${m}" ${Number(inactivityMinutes) === m ? 'selected' : ''}>
              ${m} minutos
            </option>
          `
          ).join('')}
        </select>
      </div>

      <button type="button" class="btn btn-soft btn-block" style="margin-top: 10px;" data-action="lock-now" data-testid="btn-lock-now">
        Bloquear aplicación manualmente
      </button>
    </section>

    <section class="card" data-testid="security-session-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Sesión Supabase (límite 8 horas)</h2>
          <p class="section-subtitle">
            ${
              authenticated
                ? `Conectado como ${escapeHtml(userEmail)} · Tiempo restante de sesión: ${formatRemainingDuration(sessionRemainingMs)}`
                : 'Sin sesión iniciada en Supabase (operando en modo local).'
            }
          </p>
        </div>
        <span class="badge ${cloudStatus?.state === 'synced' ? 'badge-paid' : 'badge-warning'}">
          ${authenticated ? 'Activa' : 'Local'}
        </span>
      </div>

      <div class="action-row" style="margin-top: 12px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-account-modal">
          Cuenta y respaldo
        </button>
        ${
          authenticated
            ? `
          <button type="button" class="btn btn-danger-outline btn-sm" data-action="security-sign-out" data-testid="btn-security-signout">
            Cerrar sesión
          </button>
        `
            : `
          <button type="button" class="btn btn-primary btn-sm" data-action="open-account-modal">
            Iniciar sesión
          </button>
        `
        }
      </div>
    </section>

    <section class="card" data-testid="pwa-install-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Aplicación instalada (PWA iPhone y Android)</h2>
          <p class="section-subtitle">
            ${
              isStandalone
                ? 'Estás usando Mi Control Financiero en modo aplicación independiente con caché offline activa.'
                : isIOS
                ? 'En Safari iPhone: toca el ícono Compartir (cuadro con flecha hacia arriba) y selecciona "Agregar a pantalla de inicio".'
                : canPromptInstall
                ? 'Tu dispositivo permite instalarla como app nativa con ícono, pantalla de inicio y uso offline.'
                : isAndroid
                ? 'En Chrome Android: abre el menú (⋮) y elige "Instalar aplicación" o "Agregar a pantalla principal".'
                : 'En Chrome o Edge de escritorio también puedes instalarla desde el ícono de instalación en la barra de direcciones.'
            }
          </p>
        </div>
        <span class="badge ${isStandalone ? 'badge-paid' : 'badge-primary'}" data-testid="pwa-status-badge">
          ${isStandalone ? 'Instalada' : 'PWA Lista'}
        </span>
      </div>
      ${
        !isStandalone && canPromptInstall
          ? `
        <button type="button" class="btn btn-primary btn-block" style="margin-top: 12px;" data-action="install-pwa" data-testid="btn-install-pwa">
          Instalar aplicación ahora
        </button>
      `
          : ''
      }
    </section>
  `;
}
