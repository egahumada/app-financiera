import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { RECURRING_FREQUENCIES } from '../../domain/automation.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderRecurrentesView({
  recurringRules = [],
  recurringOccurrences = [],
}) {
  const pendingOccs = recurringOccurrences.filter((o) => o.status === 'pending');
  const activeRules = recurringRules.filter((r) => r.is_active !== false);
  const monthlyIncomeEst = activeRules
    .filter((r) => r.movement_type === 'income' && r.frequency === 'monthly')
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const monthlyExpenseEst = activeRules
    .filter((r) => r.movement_type === 'expense' && r.frequency === 'monthly')
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);

  return `
    ${renderPlanSubnav('recurrentes')}

    <section class="card" data-testid="recurring-summary-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Movimientos Recurrentes</h1>
          <p class="section-subtitle">Automatización de ingresos y gastos periódicos con confirmación controlada</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Reglas activas</span>
          <strong class="tabular" data-testid="recurring-active-count">${activeRules.length} de ${recurringRules.length}</strong>
        </div>
        <div class="history-stat">
          <span>Pendientes de confirmar</span>
          <strong class="tabular" style="color: ${pendingOccs.length > 0 ? 'var(--warning)' : 'var(--text)'};" data-testid="recurring-pending-count">
            ${pendingOccs.length}
          </strong>
        </div>
        <div class="history-stat">
          <span>Ingresos mensuales reg.</span>
          <strong class="tabular" style="color: var(--success);">${formatCLP(monthlyIncomeEst)}</strong>
        </div>
        <div class="history-stat">
          <span>Gastos mensuales reg.</span>
          <strong class="tabular" style="color: var(--danger);">${formatCLP(monthlyExpenseEst)}</strong>
        </div>
      </div>
    </section>

    <button class="btn btn-primary btn-block" type="button" data-action="open-add-recurring" data-testid="btn-new-recurring">
      + Nuevo movimiento recurrente
    </button>

    ${
      pendingOccs.length > 0
        ? `
      <section class="card" data-testid="recurring-pending-section">
        <div class="section-header">
          <div>
            <h2 class="section-title">Pendientes de confirmación (${pendingOccs.length})</h2>
            <p class="section-subtitle">Revisa el monto y confirma para registrar el movimiento real sin duplicados</p>
          </div>
        </div>

        <div class="item-list" style="margin-top: 10px;" data-testid="recurring-pending-list">
          ${pendingOccs
            .map((occ) => {
              const isInc = occ.movement_type === 'income';
              return `
                <article class="item-card is-pending" data-occurrence-id="${escapeHtml(occ.id)}">
                  <div class="item-top">
                    <div>
                      <h3 class="item-title">${escapeHtml(occ.description)}</h3>
                      <div class="item-meta">
                        <span class="badge badge-pending">Pendiente</span>
                        <span class="badge ${isInc ? 'badge-paid' : 'badge-neutral'}">${isInc ? 'Ingreso' : 'Gasto'}</span>
                        <span class="badge badge-neutral">${escapeHtml(occ.category)}</span>
                        <span>Programado: ${formatDateCL(occ.scheduled_date)}</span>
                      </div>
                    </div>
                    <div class="item-amount tabular" style="color: ${isInc ? 'var(--success)' : 'var(--danger)'};">
                      ${isInc ? '+' : '-'}${formatCLP(occ.amount)}
                    </div>
                  </div>
                  <div class="item-meta">
                    <span>Cuenta: ${escapeHtml(occ.associated_account || 'Cuenta Corriente')}</span>
                  </div>
                  <div class="item-actions">
                    <button class="btn btn-success btn-sm" type="button" data-action="confirm-occurrence" data-occurrence-id="${escapeHtml(occ.id)}">
                      Confirmar
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" data-action="skip-occurrence" data-occurrence-id="${escapeHtml(occ.id)}">
                      Omitir
                    </button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <section class="card" data-testid="recurring-rules-section">
      <h2 class="section-title" style="margin-bottom: 10px;">Reglas configuradas (${recurringRules.length})</h2>

      ${
        recurringRules.length === 0
          ? `
        <div class="empty-card">
          <h3>Sin movimientos recurrentes</h3>
          <p>Configura sueldos, dividendo, suscripciones, servicios o cuotas periódicas con frecuencia semanal, quincenal, mensual, anual o personalizada.</p>
        </div>
      `
          : `
        <div class="item-list" data-testid="recurring-rules-list">
          ${recurringRules
            .map((rule) => {
              const isInc = rule.movement_type === 'income';
              const freqLabel =
                rule.frequency === 'custom'
                  ? `Cada ${rule.custom_interval_days} días`
                  : RECURRING_FREQUENCIES[rule.frequency] || 'Mensual';

              return `
                <article class="item-card ${rule.is_active ? 'is-paid' : ''}" data-rule-id="${escapeHtml(rule.id)}">
                  <div class="item-top">
                    <div>
                      <h3 class="item-title">${escapeHtml(rule.description)}</h3>
                      <div class="item-meta">
                        <span class="badge ${rule.is_active ? 'badge-paid' : 'badge-neutral'}">${rule.is_active ? 'Activo' : 'Pausado'}</span>
                        <span class="badge ${isInc ? 'badge-primary' : 'badge-neutral'}">${isInc ? 'Ingreso' : 'Gasto'}</span>
                        <span class="badge badge-neutral">${escapeHtml(freqLabel)}</span>
                        <span class="badge ${rule.auto_register ? 'badge-primary' : 'badge-pending'}">
                          ${rule.auto_register ? 'Automático' : 'Requiere confirmación'}
                        </span>
                      </div>
                    </div>
                    <div class="item-amount tabular" style="color: ${isInc ? 'var(--success)' : 'var(--danger)'};">
                      ${isInc ? '+' : '-'}${formatCLP(rule.amount)}
                    </div>
                  </div>

                  <div class="item-meta">
                    <span>Categoría: ${escapeHtml(rule.category)}</span>
                    <span>· Cuenta: ${escapeHtml(rule.associated_account || 'Cuenta Corriente')}</span>
                    <span>· Próxima: ${formatDateCL(rule.next_run_date)}</span>
                    ${rule.end_date ? `<span>· Hasta: ${formatDateCL(rule.end_date)}</span>` : ''}
                  </div>

                  <div class="item-actions">
                    <button class="btn btn-secondary btn-sm" type="button" data-action="toggle-recurring-rule" data-rule-id="${escapeHtml(rule.id)}">
                      ${rule.is_active ? 'Pausar' : 'Activar'}
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" data-action="edit-recurring-rule" data-rule-id="${escapeHtml(rule.id)}">
                      Editar
                    </button>
                    <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-recurring-rule" data-rule-id="${escapeHtml(rule.id)}">
                      Eliminar
                    </button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
      }
    </section>
  `;
}
