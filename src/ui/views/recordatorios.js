import { escapeHtml } from '../utils.js';
import { renderAnalysisSubnav } from './analisis-nav.js';

const PREF_LABELS = [
  ['due_upcoming', 'Pagos próximos a vencer (próximos 7 días)'],
  ['due_overdue', 'Vencimientos atrasados'],
  ['budget_warning', 'Presupuestos cercanos al límite (≥ 80%)'],
  ['budget_exceeded', 'Presupuestos alcanzados o excedidos (≥ 100%)'],
  ['negative_projection', 'Saldo proyectado negativo o déficit'],
  ['recurring_pending', 'Movimientos recurrentes pendientes de confirmación'],
];

export function renderRecordatoriosView({
  smartReminders = [],
  reminderPreferences = {},
}) {
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifPermission = notifSupported ? Notification.permission : 'unsupported';

  return `
    ${renderAnalysisSubnav('recordatorios')}

    <section class="card" data-testid="reminders-settings-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Recordatorios Inteligentes</h1>
          <p class="section-subtitle">Configura qué alertas recibir dentro de la app o en el navegador sin duplicados</p>
        </div>
      </div>

      <div class="form-stack" style="margin-top: 12px; gap: 8px;">
        ${PREF_LABELS.map(
          ([key, label]) => `
          <label class="checkbox-row">
            <input
              type="checkbox"
              data-reminder-pref="${key}"
              ${reminderPreferences[key] !== false ? 'checked' : ''}
            />
            <span>${escapeHtml(label)}</span>
          </label>
        `
        ).join('')}

        <div style="border-top: 1px solid var(--border); padding-top: 10px; margin-top: 4px;">
          <label class="checkbox-row">
            <input
              type="checkbox"
              data-reminder-pref="browser_notifications"
              ${reminderPreferences.browser_notifications ? 'checked' : ''}
              ${!notifSupported ? 'disabled' : ''}
            />
            <span>Notificaciones del navegador (${
              !notifSupported
                ? 'No disponible en este navegador — usando alertas dentro de la app'
                : notifPermission === 'granted'
                ? 'Permiso concedido'
                : notifPermission === 'denied'
                ? 'Bloqueadas por el navegador (respaldo en la app activo)'
                : 'Al activar se solicitará permiso'
            })</span>
          </label>
        </div>
      </div>
    </section>

    <section class="card" data-testid="reminders-active-list">
      <div class="section-header">
        <div>
          <h2 class="section-title">Alertas activas (${smartReminders.length})</h2>
          <p class="section-subtitle">Deduplicadas automáticamente según tus preferencias actuales</p>
        </div>
      </div>

      ${
        smartReminders.length === 0
          ? `
        <div class="alert-banner is-info" style="margin-top: 10px;" data-testid="reminders-empty">
          <p class="alert-title">Sin recordatorios pendientes</p>
          <p class="alert-text">No hay alertas activas para los tipos habilitados.</p>
        </div>
      `
          : `
        <div class="item-list" style="margin-top: 10px;">
          ${smartReminders
            .map((r) => {
              const bannerClass =
                r.severity === 'danger'
                  ? 'is-danger'
                  : r.severity === 'warning'
                  ? 'is-warning'
                  : 'is-info';
              const isPlan = ['deudas', 'proyeccion', 'recurrentes'].includes(r.actionTab);
              return `
                <div class="alert-banner ${bannerClass}" data-reminder-key="${escapeHtml(r.key)}">
                  <div class="item-top" style="align-items: center;">
                    <div>
                      <p class="alert-title">${escapeHtml(r.title)}</p>
                      <p class="alert-text">${escapeHtml(r.message)}</p>
                    </div>
                    <button
                      type="button"
                      class="btn btn-secondary btn-xs"
                      data-action="${isPlan ? 'go-plan-tab' : 'go-tab'}"
                      ${isPlan ? `data-plan-tab="${escapeHtml(r.actionTab)}"` : `data-tab="${escapeHtml(r.actionTab)}"`}
                    >
                      Abrir
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      }
    </section>
  `;
}
