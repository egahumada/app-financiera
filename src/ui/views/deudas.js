import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { DEBT_STATUS, DEBT_STATUS_LABELS } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderDeudasView({
  debtSummary,
  debtFilter = 'active',
  expandedDebtId = null,
}) {
  const items = debtSummary?.items || [];
  const filtered = items.filter((d) => {
    if (debtFilter === 'active') return d.effectiveStatus === DEBT_STATUS.ACTIVE;
    if (debtFilter === 'closed') return d.effectiveStatus === DEBT_STATUS.CLOSED;
    return true;
  });

  return `
    ${renderPlanSubnav('deudas')}

    <section class="card" data-testid="debts-summary-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Control de Deudas</h1>
          <p class="section-subtitle">Créditos, tarjetas, préstamos y seguimiento de cuotas sin doble descuento</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Saldo total pendiente</span>
          <strong class="tabular" style="color: var(--danger);" data-testid="debts-total-remaining">
            ${formatCLP(debtSummary?.totalRemainingBalance || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Cuotas mensuales activas</span>
          <strong class="tabular" data-testid="debts-total-monthly">
            ${formatCLP(debtSummary?.totalMonthlyInstallments || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Pagado acumulado</span>
          <strong class="tabular" style="color: var(--success);">
            ${formatCLP(debtSummary?.totalPaidAmount || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Estado obligaciones</span>
          <strong class="tabular">
            ${debtSummary?.activeCount || 0} activas · ${debtSummary?.closedCount || 0} cerradas
          </strong>
        </div>
      </div>
    </section>

    <button class="btn btn-primary btn-block" type="button" data-action="open-add-debt" data-testid="btn-new-debt">
      + Registrar deuda o crédito
    </button>

    <div class="filter-pills" role="tablist" aria-label="Filtrar deudas">
      <button class="pill-btn ${debtFilter === 'active' ? 'is-active' : ''}" type="button" data-action="set-debt-filter" data-filter="active">
        Activas (${debtSummary?.activeCount || 0})
      </button>
      <button class="pill-btn ${debtFilter === 'closed' ? 'is-active' : ''}" type="button" data-action="set-debt-filter" data-filter="closed">
        Cerradas (${debtSummary?.closedCount || 0})
      </button>
      <button class="pill-btn ${debtFilter === 'all' ? 'is-active' : ''}" type="button" data-action="set-debt-filter" data-filter="all">
        Todas (${debtSummary?.debtCount || 0})
      </button>
    </div>

    ${
      filtered.length === 0
        ? `
      <div class="empty-card">
        <h3>${items.length === 0 ? 'Sin deudas registradas' : 'No hay deudas en este filtro'}</h3>
        <p>Registra créditos de consumo, tarjetas de crédito o préstamos para controlar tus cuotas, intereses y saldo pendiente.</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="debts-list">
        ${filtered
          .map((debt) => {
            const isClosed = debt.effectiveStatus === DEBT_STATUS.CLOSED;
            const isExpanded = expandedDebtId === debt.id;
            const cuotaSummary =
              debt.total_installments > 0
                ? `${debt.paid_installments} de ${debt.total_installments} (${debt.pendingInstallments} pend.)`
                : `${debt.paid_installments} pagadas`;

            return `
              <article class="item-card ${isClosed ? 'is-paid' : 'is-pending'}" data-debt-id="${escapeHtml(debt.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(debt.institution)} · ${escapeHtml(debt.description)}</h3>
                    <div class="item-meta">
                      <span class="badge ${isClosed ? 'badge-paid' : 'badge-pending'}">${DEBT_STATUS_LABELS[debt.effectiveStatus]}</span>
                      <span class="badge badge-neutral">${escapeHtml(debt.debt_type)}</span>
                      ${debt.included_in_bills ? '<span class="badge badge-primary">Ya en Cuentas</span>' : ''}
                      ${debt.interest_rate !== null && debt.interest_rate !== undefined ? `<span class="badge badge-neutral">Tasa ${debt.interest_rate}%</span>` : ''}
                    </div>
                  </div>
                  <div class="item-amount tabular">
                    <div style="color: ${isClosed ? 'var(--success)' : 'var(--danger)'};">${formatCLP(debt.remaining_balance)}</div>
                    <small style="color: var(--text-soft); font-weight: 500;">Original: ${formatCLP(debt.original_amount, { showSuffix: false })}</small>
                  </div>
                </div>

                <div class="category-bar-track" aria-hidden="true">
                  <div class="category-bar-fill is-success" style="width: ${Math.max(0, Math.min(100, debt.progressPercentage))}%"></div>
                </div>

                <div class="history-summary-grid">
                  <div class="history-stat">
                    <span>Cuota mensual</span>
                    <strong class="tabular">${formatCLP(debt.monthly_installment)}</strong>
                  </div>
                  <div class="history-stat">
                    <span>Cuotas</span>
                    <strong class="tabular">${escapeHtml(cuotaSummary)}</strong>
                  </div>
                  <div class="history-stat">
                    <span>Avance pagado</span>
                    <strong class="tabular">${formatPercentageCL(debt.progressPercentage)}</strong>
                  </div>
                  <div class="history-stat">
                    <span>Vencimiento</span>
                    <strong class="tabular">Día ${debt.due_day} · ${formatDateCL(debt.nextDueDate)}</strong>
                  </div>
                </div>

                ${debt.notes ? `<p class="item-desc">${escapeHtml(debt.notes)}</p>` : ''}

                <div class="item-actions">
                  ${
                    !isClosed
                      ? `
                    <button class="btn btn-success btn-sm" type="button" data-action="pay-debt" data-debt-id="${escapeHtml(debt.id)}">
                      Registrar pago
                    </button>
                  `
                      : ''
                  }
                  <button class="btn btn-soft btn-sm" type="button" data-action="toggle-debt-history" data-debt-id="${escapeHtml(debt.id)}">
                    ${isExpanded ? 'Ocultar pagos' : `Pagos (${debt.payments.length})`}
                  </button>
                  <button class="btn btn-secondary btn-sm" type="button" data-action="edit-debt" data-debt-id="${escapeHtml(debt.id)}">
                    Editar
                  </button>
                  ${
                    !isClosed
                      ? `
                    <button class="btn btn-secondary btn-sm" type="button" data-action="close-debt" data-debt-id="${escapeHtml(debt.id)}">
                      Cerrar
                    </button>
                  `
                      : debt.remaining_balance > 0
                      ? `
                    <button class="btn btn-secondary btn-sm" type="button" data-action="reopen-debt" data-debt-id="${escapeHtml(debt.id)}">
                      Reabrir
                    </button>
                  `
                      : ''
                  }
                  <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-debt" data-debt-id="${escapeHtml(debt.id)}">
                    Eliminar
                  </button>
                </div>

                ${
                  isExpanded
                    ? `
                  <div style="border-top: 1px solid var(--border); padding-top: 10px;">
                    <h4 style="margin: 0 0 8px; font-size: 0.9rem;">Historial de pagos</h4>
                    ${
                      debt.payments.length === 0
                        ? '<p class="field-hint">Aún no hay pagos registrados para esta deuda.</p>'
                        : `
                      <div style="overflow-x: auto;">
                        <table class="detail-table">
                          <thead>
                            <tr>
                              <th>Fecha</th>
                              <th>Detalle</th>
                              <th class="num">Monto</th>
                              <th class="num">Acción</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${debt.payments
                              .map(
                                (p) => `
                              <tr>
                                <td>${formatDateCL(p.payment_date)}</td>
                                <td>
                                  <div>${p.is_extra_payment ? 'Abono extraordinario' : p.installment_number ? `Cuota #${p.installment_number}` : 'Pago cuota'}</div>
                                  ${p.note ? `<small style="color: var(--text-soft);">${escapeHtml(p.note)}</small>` : ''}
                                </td>
                                <td class="num tabular">${formatCLP(p.amount, { showSuffix: false })}</td>
                                <td class="num">
                                  <button type="button" class="btn btn-danger-outline btn-xs" data-action="delete-debt-payment" data-payment-id="${escapeHtml(p.id)}">
                                    Eliminar
                                  </button>
                                </td>
                              </tr>
                            `
                              )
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
