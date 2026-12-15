import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { SAVINGS_GOAL_STATUS, SAVINGS_MOVEMENT_TYPES } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderAhorroView({ savingsSummary, expandedGoalId = null }) {
  const items = savingsSummary?.items || [];

  return `
    ${renderPlanSubnav('ahorro')}

    <section class="card" data-testid="savings-summary-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Metas de Ahorro</h1>
          <p class="section-subtitle">Objetivos simultáneos, aportes, retiros y seguimiento de avance</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Total ahorrado</span>
          <strong class="tabular" style="color: var(--success);" data-testid="savings-total-saved">
            ${formatCLP(savingsSummary?.totalSavedAmount || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Objetivo total</span>
          <strong class="tabular">
            ${formatCLP(savingsSummary?.totalTargetAmount || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Por ahorrar</span>
          <strong class="tabular">
            ${formatCLP(savingsSummary?.totalRemainingAmount || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Avance global</span>
          <strong class="tabular">
            ${formatPercentageCL(savingsSummary?.globalProgressPercentage || 0)} (${savingsSummary?.completedCount || 0}/${savingsSummary?.goalCount || 0})
          </strong>
        </div>
      </div>
    </section>

    <button class="btn btn-primary btn-block" type="button" data-action="open-add-goal" data-testid="btn-new-goal">
      + Nueva meta de ahorro
    </button>

    ${
      items.length === 0
        ? `
      <div class="empty-card">
        <h3>Sin metas de ahorro definidas</h3>
        <p>Crea objetivos como fondo de emergencia, pie vivienda, vacaciones o vehículo y registra aportes y retiros.</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="goals-list">
        ${items
          .map((goal) => {
            const isCompleted = goal.effectiveStatus === SAVINGS_GOAL_STATUS.COMPLETED;
            const isExpanded = expandedGoalId === goal.id;

            return `
              <article class="item-card ${isCompleted ? 'is-paid' : 'is-pending'}" data-goal-id="${escapeHtml(goal.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(goal.name)}</h3>
                    <div class="item-meta">
                      <span class="badge ${isCompleted ? 'badge-paid' : 'badge-primary'}">
                        ${isCompleted ? 'Meta alcanzada' : 'En progreso'}
                      </span>
                      <span>Objetivo: ${formatDateCL(goal.target_date)}</span>
                      <span class="tabular">${formatPercentageCL(goal.progressPercentage)}</span>
                    </div>
                  </div>
                  <div class="item-amount tabular">
                    <div style="color: var(--success);">${formatCLP(goal.currentAmount)}</div>
                    <small style="color: var(--text-soft); font-weight: 500;">de ${formatCLP(goal.target_amount, { showSuffix: false })}</small>
                  </div>
                </div>

                <div class="category-bar-track" aria-hidden="true">
                  <div class="category-bar-fill is-success" style="width: ${Math.max(0, Math.min(100, goal.progressPercentage))}%"></div>
                </div>

                <div class="history-summary-grid">
                  <div class="history-stat">
                    <span>Falta para la meta</span>
                    <strong class="tabular">${formatCLP(goal.remainingAmount)}</strong>
                  </div>
                  <div class="history-stat">
                    <span>Ahorro mensual sugerido</span>
                    <strong class="tabular">${isCompleted ? '$0 CLP' : formatCLP(goal.suggestedMonthlySaving)}</strong>
                  </div>
                </div>

                ${goal.description ? `<p class="item-desc">${escapeHtml(goal.description)}</p>` : ''}

                <div class="item-actions">
                  <button class="btn btn-success btn-sm" type="button" data-action="add-goal-deposit" data-goal-id="${escapeHtml(goal.id)}">
                    + Aporte
                  </button>
                  <button class="btn btn-secondary btn-sm" type="button" data-action="add-goal-withdrawal" data-goal-id="${escapeHtml(goal.id)}">
                    - Retiro
                  </button>
                  <button class="btn btn-soft btn-sm" type="button" data-action="toggle-goal-history" data-goal-id="${escapeHtml(goal.id)}">
                    ${isExpanded ? 'Ocultar historial' : `Movimientos (${goal.movements.length})`}
                  </button>
                  <button class="btn btn-secondary btn-sm" type="button" data-action="edit-goal" data-goal-id="${escapeHtml(goal.id)}">
                    Editar
                  </button>
                  <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-goal" data-goal-id="${escapeHtml(goal.id)}">
                    Eliminar
                  </button>
                </div>

                ${
                  isExpanded
                    ? `
                  <div style="border-top: 1px solid var(--border); padding-top: 10px;">
                    <h4 style="margin: 0 0 8px; font-size: 0.9rem;">Historial de aportes y retiros</h4>
                    ${
                      goal.movements.length === 0
                        ? '<p class="field-hint">Aún no hay movimientos registrados en esta meta.</p>'
                        : `
                      <div style="overflow-x: auto;">
                        <table class="detail-table">
                          <thead>
                            <tr>
                              <th>Fecha</th>
                              <th>Tipo</th>
                              <th class="num">Monto</th>
                              <th class="num">Acción</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${goal.movements
                              .map((m) => {
                                const isWithdrawal =
                                  m.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL;
                                return `
                                  <tr>
                                    <td>${formatDateCL(m.movement_date)}</td>
                                    <td>
                                      <div>${isWithdrawal ? 'Retiro' : 'Aporte'}</div>
                                      ${m.note ? `<small style="color: var(--text-soft);">${escapeHtml(m.note)}</small>` : ''}
                                    </td>
                                    <td class="num tabular" style="color: ${isWithdrawal ? 'var(--danger)' : 'var(--success)'};">
                                      ${isWithdrawal ? '-' : '+'}${formatCLP(m.amount, { showSuffix: false })}
                                    </td>
                                    <td class="num">
                                      <button type="button" class="btn btn-danger-outline btn-xs" data-action="delete-savings-movement" data-movement-id="${escapeHtml(m.id)}">
                                        Eliminar
                                      </button>
                                    </td>
                                  </tr>
                                `;
                              })
                              .join('')}
                          </tbody>
                        </table>
                      </div>
                    `
                    }
                  </div>
                `
                    : ''
                }
              </article>
            `;
          })
          .join('')}
      </div>
    `
    }
  `;
}
