import { renderPatternGridHtml } from '../../security/pattern-lock.js';
import { renderCharacterSprite } from '../character.js';
import { escapeHtml } from '../utils.js';

export function renderLockScreen({
  securityStatus,
  showRecoveryForm = false,
  errorMessage = '',
}) {
  const {
    lockReason,
    patternEnabled,
    passkeys = [],
    biometricSupported,
    biometricReason,
    lockout,
    userEmail,
    authenticated,
  } = securityStatus;

  const isExpired = lockReason === 'session_expired';
  const isSleeping = lockReason === 'inactivity' || lockReason === 'manual';
  const charState = isSleeping ? 'sleeping' : 'greeting';

  const ownerName = userEmail ? userEmail.split('@')[0] : 'Propietario';
  const subtitle = isExpired
    ? 'Tu sesión superó el límite máximo de 8 horas. Inicia sesión con Supabase para continuar.'
    : isSleeping
    ? 'Aplicación bloqueada para proteger tus finanzas. Desbloquea para continuar.'
    : 'Acceso privado protegido. Verifica tu identidad para ingresar a tus finanzas.';

  const mustUseSupabaseOnly = isExpired || showRecoveryForm || (!patternEnabled && passkeys.length === 0);
  const canUsePasskey = !isExpired && passkeys.length > 0 && biometricSupported;
  const cooldownSecs = lockout?.remainingMs ? Math.ceil(lockout.remainingMs / 1000) : 0;

  return `
    <div class="lock-shell" data-testid="lock-screen">
      <div class="lock-card">
        <div class="lock-brand-row">
          <span class="badge badge-primary">Acceso Privado</span>
          <span class="badge badge-neutral">${isSleeping ? 'En descanso' : 'Etapa 6'}</span>
        </div>

        <h1 class="lock-title">Mi Control Financiero</h1>
        <p class="lock-greeting">¡Hola, ${escapeHtml(ownerName)}!</p>
        <p class="lock-subtitle">${escapeHtml(subtitle)}</p>

        <div class="lock-character-wrap">
          ${renderCharacterSprite({
            state: charState,
            heightPx: 190,
            testId: 'lock-character-sprite',
            showBadge: true,
          })}
        </div>

        ${
          errorMessage
            ? `<div class="alert-banner is-danger" role="alert" data-testid="lock-error-banner"><p class="alert-text">${escapeHtml(errorMessage)}</p></div>`
            : ''
        }

        ${
          mustUseSupabaseOnly
            ? `
          <form id="lock-supabase-form" class="form-stack" data-testid="lock-supabase-form">
            <div class="field">
              <label for="lock-auth-email">Correo Supabase</label>
              <input
                id="lock-auth-email"
                name="email"
                type="email"
                value="${escapeHtml(userEmail || '')}"
                autocomplete="email"
                required
              />
            </div>
            <div class="field">
              <label for="lock-auth-password">Contraseña</label>
              <input
                id="lock-auth-password"
                name="password"
                type="password"
                autocomplete="current-password"
                required
              />
            </div>
            <button type="submit" class="btn btn-primary btn-block" data-testid="btn-lock-supabase-submit">
              ${showRecoveryForm ? 'Verificar con Supabase y recuperar acceso' : 'Iniciar sesión en Supabase'}
            </button>
            ${
              showRecoveryForm && !isExpired && patternEnabled
                ? `
              <button type="button" class="btn btn-secondary btn-sm btn-block" data-action="lock-back-to-pattern">
                Volver al patrón
              </button>
            `
                : ''
            }
          </form>
        `
            : `
          ${
            patternEnabled
              ? `
            <div class="lock-pattern-section">
              <p class="field-hint" style="text-align: center;">
                ${
                  cooldownSecs > 0
                    ? `Demasiados intentos. Espera ${cooldownSecs}s o recupera el acceso con Supabase.`
                    : 'Dibuja tu patrón de desbloqueo (3 × 3)'
                }
              </p>
              ${renderPatternGridHtml({
                id: 'unlock-pattern-grid',
                disabled: cooldownSecs > 0,
              })}
            </div>
          `
              : ''
          }

          ${
            canUsePasskey
              ? `
            <button type="button" class="btn btn-primary btn-block" data-action="unlock-passkey" data-testid="btn-passkey-unlock">
              Desbloquear con biometría / Passkey
            </button>
          `
              : passkeys.length > 0 && !biometricSupported
              ? `<p class="field-hint" style="text-align: center;">${escapeHtml(biometricReason)}</p>`
              : ''
          }

          <div class="lock-footer-actions">
            ${
              patternEnabled
                ? `
              <button type="button" class="btn btn-soft btn-sm btn-block" data-action="lock-show-recovery" data-testid="btn-lock-recovery">
                ${authenticated ? '¿Olvidaste tu patrón? Recuperar con Supabase' : 'Recuperar acceso con Supabase'}
              </button>
            `
                : ''
            }
          </div>
        `
        }
      </div>
    </div>
  `;
}
