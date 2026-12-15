import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import {
  BILL_STATUS,
  BILL_STATUS_LABELS,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  filterMovements,
  getEffectiveBillStatus,
} from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

const MONTH_OPTIONS = [
  ['01', 'Enero'],
  ['02', 'Febrero'],
  ['03', 'Marzo'],
  ['04', 'Abril'],
  ['05', 'Mayo'],
  ['06', 'Junio'],
  ['07', 'Julio'],
  ['08', 'Agosto'],
  ['09', 'Septiembre'],
  ['10', 'Octubre'],
  ['11', 'Noviembre'],
  ['12', 'Diciembre'],
];

export function renderHistorialView({
  activePeriod,
  allPeriodSummaries,
  movements = [],
  expandedHistoryPeriodId = null,
  historyFilters = {
    month: 'all',
    year: 'all',
    category: 'all',
    type: 'all',
    query: '',
  },
}) {
  const expandedId = expandedHistoryPeriodId || activePeriod?.id;

  const availableYears = Array.from(
    new Set(
      movements
        .map((m) => String(m.date || '').slice(0, 4))
        .filter((y) => /^\d{4}$/.test(y))
    )
  ).sort((a, b) => b.localeCompare(a));

  const allCategories = Array.from(
    new Set([
      ...EXPENSE_CATEGORIES,
      ...INCOME_CONCEPTS,
      ...movements.map((m) => m.category).filter(Boolean),
    ])
  );

  const filteredMovements = filterMovements(movements, historyFilters);

  return `
    <section class="card" data-testid="movements-history-section">
      <div class="section-header">
        <div>
          <h1 class="section-title">Historial de movimientos</h1>
          <p class="section-subtitle">Todos tus ingresos, gastos y pagos ordenados por fecha</p>
        </div>
      </div>

      <div class="field" style="margin-top: 12px;">
        <label for="history-search">Buscar por descripción</label>
        <input
          id="history-search"
          type="search"
          placeholder="Ej: supermercado, sueldo, dividendo, bencina..."
          value="${escapeHtml(historyFilters.query || '')}"
          data-history-filter="query"
        />
      </div>

      <div class="filter-grid" style="margin-top: 8px;">
        <div class="field">
          <label for="history-filter-type">Tipo</label>
          <select id="history-filter-type" data-history-filter="type">
            <option value="all" ${historyFilters.type === 'all' ? 'selected' : ''}>Todos</option>
            <option value="income" ${historyFilters.type === 'income' ? 'selected' : ''}>Ingresos</option>
            <option value="expense" ${historyFilters.type === 'expense' ? 'selected' : ''}>Gastos</option>
            <option value="bill_payment" ${historyFilters.type === 'bill_payment' ? 'selected' : ''}>Pagos de cuentas</option>
            <option value="debt_payment" ${historyFilters.type === 'debt_payment' ? 'selected' : ''}>Pagos de deudas</option>
            <option value="savings_deposit" ${historyFilters.type === 'savings_deposit' ? 'selected' : ''}>Aportes ahorro</option>
            <option value="savings_withdrawal" ${historyFilters.type === 'savings_withdrawal' ? 'selected' : ''}>Retiros ahorro</option>
          </select>
        </div>

        <div class="field">
          <label for="history-filter-month">Mes</label>
          <select id="history-filter-month" data-history-filter="month">
            <option value="all" ${historyFilters.month === 'all' ? 'selected' : ''}>Todos</option>
            ${MONTH_OPTIONS.map(
              ([num, label]) => `
              <option value="${num}" ${historyFilters.month === num ? 'selected' : ''}>${label}</option>
            `
            ).join('')}
          </select>
        </div>

        <div class="field">
          <label for="history-filter-year">Año</label>
          <select id="history-filter-year" data-history-filter="year">
            <option value="all" ${historyFilters.year === 'all' ? 'selected' : ''}>Todos</option>
            ${availableYears
              .map(
                (y) => `
              <option value="${y}" ${historyFilters.year === y ? 'selected' : ''}>${y}</option>
            `
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label for="history-filter-category">Categoría</label>
          <select id="history-filter-category" data-history-filter="category">
            <option value="all" ${historyFilters.category === 'all' ? 'selected' : ''}>Todas</option>
            ${allCategories
              .map(
                (cat) => `
              <option value="${escapeHtml(cat)}" ${historyFilters.category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>
            `
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="item-meta" style="margin-top: 10px; justify-content: space-between;">
        <span data-testid="movements-count">${filteredMovements.length} ${filteredMovements.length === 1 ? 'movimiento' : 'movimientos'}</span>
        ${
          historyFilters.month !== 'all' ||
          historyFilters.year !== 'all' ||
          historyFilters.category !== 'all' ||
          historyFilters.type !== 'all' ||
          historyFilters.query
            ? `<button type="button" class="btn btn-soft btn-sm" data-action="reset-history-filters">Limpiar filtros</button>`
            : ''
        }
      </div>
    </section>

    ${
      filteredMovements.length === 0
        ? `
      <div class="empty-card">
        <h3>Sin movimientos para estos filtros</h3>
        <p>Prueba cambiando el mes, año, categoría o texto de búsqueda.</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="movements-list">
        ${filteredMovements
          .map((m) => {
            const isPositive = m.sign > 0;
            const badgeClass =
              m.movementType === 'income' || m.movementType === 'savings_withdrawal'
                ? 'badge-paid'
                : m.movementType === 'expense'
                ? 'badge-overdue'
                : 'badge-primary';
            const editAction =
              m.movementType === 'income'
                ? 'edit-income'
                : m.movementType === 'expense'
                ? 'edit-expense'
                : m.movementType === 'bill_payment'
                ? 'pay-bill'
                : null;
            const attrName =
              m.movementType === 'income'
                ? `data-income-id="${escapeHtml(m.id)}"`
                : m.movementType === 'expense'
                ? `data-expense-id="${escapeHtml(m.id)}"`
                : m.movementType === 'bill_payment'
                ? `data-bill-id="${escapeHtml(m.id)}"`
                : m.movementType === 'debt_payment'
                ? `data-payment-id="${escapeHtml(m.id)}"`
                : `data-movement-id="${escapeHtml(m.id)}"`;
            const deleteAction =
              m.movementType === 'income'
                ? 'delete-income'
                : m.movementType === 'expense'
                ? 'delete-expense'
                : m.movementType === 'bill_payment'
                ? 'unpay-bill'
                : m.movementType === 'debt_payment'
                ? 'delete-debt-payment'
                : 'delete-savings-movement';
            const deleteLabel = m.movementType === 'bill_payment' ? 'Revertir pago' : 'Eliminar';

            return `
              <article class="item-card" data-movement-type="${escapeHtml(m.movementType)}" data-movement-id="${escapeHtml(m.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(m.title)}</h3>
                    <div class="item-meta">
                      <span class="badge ${badgeClass}">${escapeHtml(m.typeLabel)}</span>
                      <span class="badge badge-neutral">${escapeHtml(m.category)}</span>
                      ${m.paymentMethod ? `<span class="badge badge-neutral">${escapeHtml(m.paymentMethod)}</span>` : ''}
                      <span>${formatDateCL(m.date)}</span>
                    </div>
                  </div>
                  <div class="item-amount tabular" style="color: ${isPositive ? 'var(--success)' : 'var(--danger)'};">
                    ${isPositive ? '+' : '-'}${formatCLP(m.amount)}
                  </div>
                </div>
                ${
                  m.description && m.description !== m.title
                    ? `<p class="item-desc">${escapeHtml(m.description)}</p>`
                    : ''
                }
                <div class="item-actions">
                  ${
                    editAction
                      ? `<button class="btn btn-secondary btn-sm" type="button" data-action="${editAction}" ${attrName}>Editar</button>`
                      : `<button class="btn btn-secondary btn-sm" type="button" data-action="go-plan-tab" data-plan-tab="${m.movementType === 'debt_payment' ? 'deudas' : 'ahorro'}">Ir al módulo</button>`
                  }
                  <button class="btn btn-danger-outline btn-sm" type="button" data-action="${deleteAction}" ${attrName}>
                    ${deleteLabel}
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `
    }

    <section class="card" style="margin-top: 8px;">
      <div class="section-header">
        <div>
          <h2 class="section-title">Cierres y períodos mensuales</h2>
          <p class="section-subtitle">Cada mes conserva íntegramente sus ingresos, gastos, cuentas y saldo final.</p>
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
        .map(({ period, incomes, expenses = [], bills, summary }) => {
          const isCurrent = period.id === activePeriod?.id;
          const isExpanded = period.id === expandedId;
          return `
            <article class="history-card" data-history-period-id="${escapeHtml(period.id)}">
              <div class="item-top">
                <div>
                  <h2 class="item-title">${escapeHtml(period.label)}</h2>
                  <div class="item-meta">
                    ${isCurrent ? '<span class="badge badge-primary">Mes activo</span>' : '<span class="badge badge-neutral">Histórico</span>'}
                    <span>${summary.billCount} cuentas · ${summary.incomeCount} ingresos · ${summary.expenseCount} gastos</span>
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
                  <span>Gastos registrados</span>
                  <strong class="tabular" style="color: var(--danger);">${formatCLP(summary.totalExpenses)}</strong>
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
                <div class="history-stat">
                  <span>Saldo final calculado</span>
                  <strong class="tabular" style="color: ${summary.isDeficit ? 'var(--danger)' : 'var(--success)'};">${formatCLP(summary.availableMoney)}</strong>
                </div>
              </div>

              <div class="item-meta">
                <span>Comprometido + gastado: ${summary.hasConfiguredIncome ? formatPercentageCL(summary.committedPercentage) : 'Sin ingresos'}</span>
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

                  ${
                    expenses.length > 0
                      ? `
                    <div>
                      <h3 style="margin: 0 0 6px; font-size: 0.9rem;">Gastos registrados</h3>
                      <table class="detail-table">
                        <thead>
                          <tr>
                            <th>Descripción</th>
                            <th>Categoría</th>
                            <th class="num">Monto</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${expenses
                            .map(
                              (exp) => `
                            <tr>
                              <td>
                                <div>${escapeHtml(exp.description)}</div>
                                <small style="color: var(--text-soft);">${formatDateCL(exp.expense_date)} · ${escapeHtml(exp.payment_method || 'Débito')}</small>
                              </td>
                              <td>${escapeHtml(exp.category)}</td>
                              <td class="num tabular">${formatCLP(exp.amount, { showSuffix: false })}</td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  `
                      : ''
                  }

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
