import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import {
  BILL_STATUS,
  BILL_STATUS_LABELS,
  BILL_TYPE_LABELS,
  getEffectiveBillStatus,
} from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

export function renderCuentasView({ activePeriod, bills, summary, billFilter = 'all' }) {
  const filtered = bills.filter((bill) => {
    const status = getEffectiveBillStatus(bill);
    if (billFilter === 'pending') return status === BILL_STATUS.PENDING || status === BILL_STATUS.OVERDUE;
    if (billFilter === 'paid') return status === BILL_STATUS.PAID;
    if (billFilter === 'overdue') return status === BILL_STATUS.OVERDUE;
    return true;
  });

  return `
    <section class="card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Cuentas · ${escapeHtml(activePeriod?.label || '')}</h1>
          <p class="section-subtitle">Cuentas fijas, variables y pagos del período</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Presupuestado</span>
          <strong class="tabular">${formatCLP(summary.totalBudgetedBills)}</strong>
        </div>
        <div class="history-stat">
          <span>Pagado real</span>
          <strong class="tabular" style="color: var(--success);">${formatCLP(summary.totalPaid)}</strong>
        </div>
        <div class="history-stat">
          <span>Pendiente por pagar</span>
          <strong class="tabular" style="color: var(--warning);">${formatCLP(summary.totalPending)}</strong>
        </div>
        <div class="history-stat">
          <span>Compromiso total</span>
          <strong class="tabular">${formatCLP(summary.totalCommitments)}</strong>
        </div>
      </div>
    </section>

    <div class="action-row">
      <button class="btn btn-primary" type="button" data-action="open-add-bill" data-testid="btn-new-bill">
        + Nueva cuenta
      </button>
      <button class="btn btn-secondary" type="button" data-action="load-sample-bills" data-testid="btn-load-samples">
        Cargar ejemplo
      </button>
    </div>

    <div class="filter-pills" role="tablist" aria-label="Filtrar cuentas por estado">
      <button class="pill-btn ${billFilter === 'all' ? 'is-active' : ''}" type="button" data-action="set-bill-filter" data-filter="all">
        Todas (${bills.length})
      </button>
      <button class="pill-btn ${billFilter === 'pending' ? 'is-active' : ''}" type="button" data-action="set-bill-filter" data-filter="pending">
        Pendientes (${summary.pendingCount})
      </button>
      <button class="pill-btn ${billFilter === 'paid' ? 'is-active' : ''}" type="button" data-action="set-bill-filter" data-filter="paid">
        Pagadas (${summary.paidCount})
      </button>
      <button class="pill-btn ${billFilter === 'overdue' ? 'is-active' : ''}" type="button" data-action="set-bill-filter" data-filter="overdue">
        Vencidas (${summary.overdueCount})
      </button>
    </div>

    ${
      filtered.length === 0
        ? `
      <div class="empty-card">
        <h3>${bills.length === 0 ? 'No hay cuentas en este mes' : 'Sin cuentas en este filtro'}</h3>
        <p>${
          bills.length === 0
            ? 'Crea una cuenta nueva o carga las 9 cuentas de ejemplo para comenzar.'
            : 'Prueba seleccionando otro filtro arriba.'
        }</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="bills-list">
        ${filtered
          .map((bill) => {
            const status = getEffectiveBillStatus(bill);
            const isPaid = status === BILL_STATUS.PAID;
            const paidAmount = bill.paid_amount ?? bill.budgeted_amount;
            const diff = isPaid ? paidAmount - bill.budgeted_amount : 0;

            return `
              <article class="item-card is-${status}" data-bill-id="${escapeHtml(bill.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(bill.name)}</h3>
                    <div class="item-meta">
                      <span class="badge badge-${status}">${BILL_STATUS_LABELS[status]}</span>
                      <span class="badge badge-neutral">${escapeHtml(bill.category || 'Otros')}</span>
                      <span class="badge badge-neutral">${BILL_TYPE_LABELS[bill.bill_type] || 'Fija'}</span>
                      ${
                        bill.is_recurring
                          ? '<span class="badge badge-primary">Mensual</span>'
                          : '<span class="badge badge-neutral">Única</span>'
                      }
                    </div>
                  </div>
                  <div class="item-amount tabular">
                    ${
                      isPaid
                        ? `<div>${formatCLP(paidAmount)}</div><small style="color: var(--text-soft); font-weight: 500;">Presup: ${formatCLP(bill.budgeted_amount, { showSuffix: false })}</small>`
                        : `<div>${formatCLP(bill.budgeted_amount)}</div>${
                            bill.budgeted_amount === 0
                              ? '<small style="color: var(--warning); font-weight: 600;">Monto editable</small>'
                              : ''
                          }`
                    }
                  </div>
                </div>

                <div class="item-meta">
                  <span>Vencimiento: ${formatDateCL(bill.due_date)}</span>
                  ${
                    isPaid
                      ? `<span>· Pagada el ${formatDateCL(bill.paid_date)}${
                          diff !== 0
                            ? ` (${diff > 0 ? '+' : ''}${formatCLP(diff, { showSuffix: false })} vs presupuesto)`
                            : ''
                        }</span>`
                      : ''
                  }
                </div>

                ${bill.description ? `<p class="item-desc">${escapeHtml(bill.description)}</p>` : ''}

                <div class="item-actions">
                  ${
                    !isPaid
                      ? `
                    <button class="btn btn-success btn-sm" type="button" data-action="pay-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Marcar pagada
                    </button>
                  `
                      : `
                    <button class="btn btn-soft btn-sm" type="button" data-action="pay-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Editar pago
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" data-action="unpay-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Revertir
                    </button>
                  `
                  }
                  <button class="btn btn-secondary btn-sm" type="button" data-action="edit-bill" data-bill-id="${escapeHtml(bill.id)}">
                    Editar
                  </button>
                  <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-bill" data-bill-id="${escapeHtml(bill.id)}">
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
  `;
}
