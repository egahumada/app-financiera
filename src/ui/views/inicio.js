import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import {
  BILL_STATUS,
  BILL_STATUS_LABELS,
  BILL_TYPE_LABELS,
  getEffectiveBillStatus,
} from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

export function renderInicioView({ activePeriod, bills, summary }) {
  const heroClass = !summary.hasConfiguredIncome
    ? 'is-pending'
    : summary.isDeficit
    ? 'is-deficit'
    : '';

  const pctNum = summary.committedPercentage ?? 0;
  const clampedWidth = Math.max(0, Math.min(100, pctNum));

  const orderedBills = [...bills].sort((a, b) => {
    const sa = getEffectiveBillStatus(a);
    const sb = getEffectiveBillStatus(b);
    const rank = { overdue: 0, pending: 1, paid: 2 };
    if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
    return a.due_date.localeCompare(b.due_date);
  });

  return `
    <section class="card hero-card ${heroClass}" data-testid="hero-summary">
      <div class="hero-eyebrow">Dinero disponible · ${escapeHtml(activePeriod?.label || '')}</div>
      <div class="hero-amount tabular" data-testid="available-money">
        ${formatCLP(summary.availableMoney)}
      </div>
      <p class="hero-caption">
        ${
          !summary.hasConfiguredIncome
            ? 'Presupuesto pendiente de configurar: registra tus ingresos reales de este mes.'
            : summary.isDeficit
            ? `Déficit de ${formatCLP(summary.deficitAmount)}: tus compromisos superan tus ingresos.`
            : `Ingresos (${formatCLP(summary.totalIncome)}) menos compromisos del período (${formatCLP(summary.totalCommitments)}).`
        }
      </p>

      <div class="hero-progress-wrap">
        <div class="hero-progress-head">
          <span>Sueldo comprometido</span>
          <strong class="tabular" data-testid="committed-percentage">${
            summary.hasConfiguredIncome ? formatPercentageCL(summary.committedPercentage) : 'Sin ingresos'
          }</strong>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width: ${summary.hasConfiguredIncome ? clampedWidth : 0}%"></div>
        </div>
      </div>
    </section>

    ${
      !summary.hasConfiguredIncome
        ? `
      <div class="alert-banner is-warning" role="status" data-testid="pending-budget-banner">
        <p class="alert-title">Presupuesto pendiente de configurar</p>
        <p class="alert-text">
          Aún no has ingresado tu sueldo líquido u otros ingresos para ${escapeHtml(activePeriod?.label || 'este mes')}.
          La aplicación no inventa sueldos ni copia automáticamente el mes anterior.
        </p>
        <div>
          <button class="btn btn-primary btn-sm" type="button" data-action="open-add-income">
            + Registrar primer ingreso
          </button>
        </div>
      </div>
    `
        : ''
    }

    ${
      summary.hasConfiguredIncome && summary.isDeficit
        ? `
      <div class="alert-banner is-danger" role="alert" data-testid="deficit-banner">
        <p class="alert-title">Déficit detectado en el período</p>
        <p class="alert-text">
          Tus cuentas pagadas y pendientes suman ${formatCLP(summary.totalCommitments)}, superando tus ingresos por
          <strong>${formatCLP(summary.deficitAmount)}</strong>.
        </p>
      </div>
    `
        : ''
    }

    <div class="action-row">
      <button class="btn btn-primary" type="button" data-action="open-add-income" data-testid="btn-add-income">
        + Agregar ingreso
      </button>
      <button class="btn btn-secondary" type="button" data-action="open-add-bill" data-testid="btn-add-bill">
        + Crear cuenta
      </button>
    </div>

    <section class="kpi-grid" aria-label="Indicadores financieros del mes">
      <div class="kpi-card">
        <span class="kpi-label">Total ingresos del mes</span>
        <strong class="kpi-value tabular is-success" data-testid="kpi-total-income">${formatCLP(summary.totalIncome)}</strong>
        <span class="kpi-sub">${summary.incomeCount} ${summary.incomeCount === 1 ? 'registro' : 'registros'}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total cuentas del mes</span>
        <strong class="kpi-value tabular" data-testid="kpi-total-bills">${formatCLP(summary.totalCommitments)}</strong>
        <span class="kpi-sub">Presupuestado: ${formatCLP(summary.totalBudgetedBills)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Cuentas pagadas</span>
        <strong class="kpi-value tabular is-success" data-testid="kpi-paid-bills">${summary.paidCount} ${summary.paidCount === 1 ? 'cuenta' : 'cuentas'}</strong>
        <span class="kpi-sub">Pagado real: ${formatCLP(summary.totalPaid)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Cuentas pendientes</span>
        <strong class="kpi-value tabular ${summary.pendingCount > 0 ? 'is-warning' : ''}" data-testid="kpi-pending-bills">${summary.pendingCount} ${summary.pendingCount === 1 ? 'cuenta' : 'cuentas'}</strong>
        <span class="kpi-sub">Por pagar: ${formatCLP(summary.totalPending)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total efectivamente pagado</span>
        <strong class="kpi-value tabular" data-testid="kpi-total-paid">${formatCLP(summary.totalPaid)}</strong>
        <span class="kpi-sub">Movimientos confirmados</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Dinero disponible</span>
        <strong class="kpi-value tabular ${summary.isDeficit ? 'is-danger' : 'is-success'}" data-testid="kpi-available">${formatCLP(summary.availableMoney)}</strong>
        <span class="kpi-sub">${summary.isDeficit ? 'Saldo en déficit' : 'Saldo proyectado del mes'}</span>
      </div>
    </section>

    <div class="section-header">
      <div>
        <h2 class="section-title">Cuentas de ${escapeHtml(activePeriod?.label || 'este mes')}</h2>
        <p class="section-subtitle">Cada cuenta pendiente compromete saldo una sola vez al pagarse.</p>
      </div>
      <button class="btn btn-soft btn-sm" type="button" data-action="go-tab" data-tab="cuentas">
        Ver todas
      </button>
    </div>

    ${
      orderedBills.length === 0
        ? `
      <div class="empty-card">
        <h3>Sin cuentas registradas este mes</h3>
        <p>Puedes cargar las 9 cuentas de ejemplo (Mercadería, Dividendo, Servicios, etc.) o crear una cuenta manual.</p>
        <button class="btn btn-primary btn-sm" type="button" data-action="load-sample-bills">
          Cargar cuentas de ejemplo
        </button>
      </div>
    `
        : `
      <div class="item-list" data-testid="inicio-bills-list">
        ${orderedBills
          .map((bill) => {
            const status = getEffectiveBillStatus(bill);
            const isPaid = status === BILL_STATUS.PAID;
            const amountToShow = isPaid ? bill.paid_amount ?? bill.budgeted_amount : bill.budgeted_amount;
            return `
              <article class="item-card is-${status}" data-bill-id="${escapeHtml(bill.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(bill.name)}</h3>
                    <div class="item-meta">
                      <span class="badge badge-${status}">${BILL_STATUS_LABELS[status]}</span>
                      <span class="badge badge-neutral">${BILL_TYPE_LABELS[bill.bill_type] || 'Fija'}</span>
                      <span>Vence: ${formatDateCL(bill.due_date)}</span>
                    </div>
                  </div>
                  <div class="item-amount tabular">
                    ${formatCLP(amountToShow)}
                  </div>
                </div>
                ${
                  !isPaid
                    ? `
                  <div class="item-actions">
                    <button class="btn btn-success btn-sm" type="button" data-action="pay-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Marcar pagada
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" data-action="edit-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Editar
                    </button>
                  </div>
                `
                    : `
                  <div class="item-meta">
                    <span>Pagada el ${formatDateCL(bill.paid_date)} · Presupuestado: ${formatCLP(bill.budgeted_amount)}</span>
                  </div>
                `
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
