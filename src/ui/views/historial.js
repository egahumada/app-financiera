import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import {
  BILL_STATUS,
  BILL_STATUS_LABELS,
  getEffectiveBillStatus,
} from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

export function renderHistorialView({
  activePeriod,
  allPeriodSummaries,
  expandedHistoryPeriodId = null,
}) {
  const expandedId = expandedHistoryPeriodId || activePeriod?.id;

  return `
    <section class="card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Historial mensual</h1>
          <p class="section-subtitle">Cada mes conserva íntegramente sus ingresos, cuentas y saldo final.</p>
        </div>
      </div>

      <div style="margin-top: 12px;">
        <button class="btn btn-primary btn-block" type="button" data-action="open-new-month" data-testid="btn-new-month">
          + Crear nuevo mes
        </button>
      </div>
    </section>

    <div class="item-list" data-testid="history-list">
      ${allPeriodSummaries
        .map(({ period, incomes, bills, summary }) => {
          const isCurrent = period.id === activePeriod?.id;
          const isExpanded = period.id === expandedId;
          return `
            <article class="history-card" data-history-period-id="${escapeHtml(period.id)}">
              <div class="item-top">
                <div>
                  <h2 class="item-title">${escapeHtml(period.label)}</h2>
                  <div class="item-meta">
                    ${isCurrent ? '<span class="badge badge-primary">Mes activo</span>' : '<span class="badge badge-neutral">Histórico</span>'}
                    <span>${summary.billCount} cuentas · ${summary.incomeCount} ingresos</span>
                  </div>
                </div>
                <div class="item-amount tabular" style="color: ${summary.isDeficit ? 'var(--danger)' : 'var(--success)'};">
                  ${formatCLP(summary.availableMoney)}
                </div>
              </div>

              <div class="history-summary-grid">
                <div class="history-stat">
                  <span>Ingresos registrados</span>
                  <strong class="tabular">${formatCLP(summary.totalIncome)}</strong>
                </div>
                <div class="history-stat">
                  <span>Cuentas presupuestadas</span>
                  <strong class="tabular">${formatCLP(summary.totalBudgetedBills)}</strong>
                </div>
                <div class="history-stat">
                  <span>Importe realmente pagado</span>
                  <strong class="tabular" style="color: var(--success);">${formatCLP(summary.totalPaid)}</strong>
                </div>
                <div class="history-stat">
                  <span>Cuentas pendientes (${summary.pendingCount})</span>
                  <strong class="tabular" style="color: var(--warning);">${formatCLP(summary.totalPending)}</strong>
                </div>
              </div>

              <div class="item-meta">
                <span>Saldo final calculado: <strong class="tabular">${formatCLP(summary.availableMoney)}</strong></span>
                <span>· Comprometido: ${summary.hasConfiguredIncome ? formatPercentageCL(summary.committedPercentage) : 'Sin ingresos'}</span>
              </div>

              <div class="item-actions">
                <button class="btn btn-secondary btn-sm" type="button" data-action="toggle-history-detail" data-period-id="${escapeHtml(period.id)}">
                  ${isExpanded ? 'Ocultar detalle' : 'Consultar detalle'}
                </button>
                ${
                  !isCurrent
                    ? `
                  <button class="btn btn-soft btn-sm" type="button" data-action="switch-period" data-period-id="${escapeHtml(period.id)}">
                    Abrir este mes
                  </button>
                `
                    : ''
                }
              </div>

              ${
                isExpanded
                  ? `
                <div style="border-top: 1px solid var(--border); padding-top: 12px; display: flex; flex-direction: column; gap: 12px;">
                  <div>
                    <h3 style="margin: 0 0 6px; font-size: 0.9rem;">Ingresos registrados</h3>
                    ${
                      incomes.length === 0
                        ? '<p class="field-hint">Sin ingresos registrados en este período.</p>'
                        : `
                      <table class="detail-table">
                        <thead>
                          <tr>
                            <th>Concepto</th>
                            <th>Fecha</th>
                            <th class="num">Monto</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${incomes
                            .map(
                              (inc) => `
                            <tr>
                              <td>${escapeHtml(inc.concept)}</td>
                              <td>${formatDateCL(inc.income_date)}</td>
                              <td class="num tabular">${formatCLP(inc.amount, { showSuffix: false })}</td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>
                    `
                    }
                  </div>

                  <div>
                    <h3 style="margin: 0 0 6px; font-size: 0.9rem;">Detalle de cuentas del mes</h3>
                    ${
                      bills.length === 0
                        ? '<p class="field-hint">Sin cuentas registradas en este período.</p>'
                        : `
                      <table class="detail-table">
                        <thead>
                          <tr>
                            <th>Cuenta</th>
                            <th>Estado</th>
                            <th class="num">Presup.</th>
                            <th class="num">Pagado</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${bills
                            .map((bill) => {
                              const st = getEffectiveBillStatus(bill);
                              const isPaid = st === BILL_STATUS.PAID;
                              return `
                                <tr>
                                  <td>
                                    <div>${escapeHtml(bill.name)}</div>
                                    <small style="color: var(--text-soft);">${
                                      isPaid ? `Pago: ${formatDateCL(bill.paid_date)}` : `Vence: ${formatDateCL(bill.due_date)}`
                                    }</small>
                                  </td>
                                  <td><span class="badge badge-${st}">${BILL_STATUS_LABELS[st]}</span></td>
                                  <td class="num tabular">${formatCLP(bill.budgeted_amount, { showSuffix: false })}</td>
                                  <td class="num tabular">${isPaid ? formatCLP(bill.paid_amount ?? 0, { showSuffix: false }) : '—'}</td>
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                      </table>
                    `
                    }
                  </div>
                </div>
              `
                  : ''
              }
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}
