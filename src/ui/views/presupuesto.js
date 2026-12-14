import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { escapeHtml } from '../utils.js';

const ALERT_BADGES = {
  exceeded: { label: 'Superado', badgeClass: 'badge-overdue', fillClass: 'is-danger' },
  reached: { label: 'Alcanzado (100%)', badgeClass: 'badge-pending', fillClass: 'is-warning' },
  warning: { label: 'Cerca del límite', badgeClass: 'badge-pending', fillClass: 'is-warning' },
  ok: { label: 'En rango', badgeClass: 'badge-paid', fillClass: 'is-success' },
  unset: { label: 'Sin presupuesto', badgeClass: 'badge-neutral', fillClass: '' },
};

export function renderPresupuestoView({ activePeriod, categoryBudgets, periods = [] }) {
  const { items, alerts, totalBudgeted, totalSpentInBudgeted } = categoryBudgets;
  const totalRemaining = totalBudgeted - totalSpentInBudgeted;
  const hasPreviousPeriod = periods.length > 1;

  return `
    <section class="card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Presupuesto · ${escapeHtml(activePeriod?.label || '')}</h1>
          <p class="section-subtitle">Límites mensuales por categoría y control de gasto real</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Total presupuestado</span>
          <strong class="tabular" data-testid="budget-total-configured">${formatCLP(totalBudgeted)}</strong>
        </div>
        <div class="history-stat">
          <span>Gastado en categorías</span>
          <strong class="tabular" data-testid="budget-total-spent">${formatCLP(totalSpentInBudgeted)}</strong>
        </div>
        <div class="history-stat">
          <span>Disponible global</span>
          <strong class="tabular" style="color: ${totalRemaining < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="budget-total-remaining">
            ${formatCLP(totalRemaining)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Alertas activas</span>
          <strong class="tabular" style="color: ${alerts.length > 0 ? 'var(--warning)' : 'var(--text)'};" data-testid="budget-alerts-count">
            ${alerts.length}
          </strong>
        </div>
      </div>

      ${
        hasPreviousPeriod
          ? `
        <div style="margin-top: 12px;">
          <button class="btn btn-soft btn-sm btn-block" type="button" data-action="copy-prev-budgets" data-testid="btn-copy-prev-budgets">
            Copiar presupuestos del mes anterior
          </button>
        </div>
      `
          : ''
      }
    </section>

    ${
      alerts.length > 0
        ? `
      <div class="alert-banner ${alerts.some((a) => a.alertLevel === 'exceeded') ? 'is-danger' : 'is-warning'}" role="alert" data-testid="budget-alerts-banner">
        <p class="alert-title">Alertas de presupuesto (${alerts.length})</p>
        ${alerts
          .map((a) => {
            if (a.alertLevel === 'exceeded') {
              return `<p class="alert-text">• <strong>${escapeHtml(a.category)}</strong> superó el presupuesto por <strong>${formatCLP(Math.abs(a.remainingAmount))}</strong> (${formatPercentageCL(a.usagePercentage)}).</p>`;
            }
            if (a.alertLevel === 'reached') {
              return `<p class="alert-text">• <strong>${escapeHtml(a.category)}</strong> alcanzó el 100% de su presupuesto (${formatCLP(a.budgetAmount)}).</p>`;
            }
            return `<p class="alert-text">• <strong>${escapeHtml(a.category)}</strong> lleva ${formatPercentageCL(a.usagePercentage)} usado; quedan ${formatCLP(a.remainingAmount)}.</p>`;
          })
          .join('')}
      </div>
    `
        : ''
    }

    <div class="item-list" data-testid="budgets-list">
      ${items
        .map((item) => {
          const meta = ALERT_BADGES[item.alertLevel] || ALERT_BADGES.unset;
          const barWidth = item.hasBudget
            ? Math.max(0, Math.min(100, item.usagePercentage ?? 0))
            : 0;

          return `
            <article class="item-card budget-card is-${item.alertLevel}" data-budget-category="${escapeHtml(item.category)}">
              <div class="item-top">
                <div>
                  <h3 class="item-title">${escapeHtml(item.category)}</h3>
                  <div class="item-meta">
                    <span class="badge ${meta.badgeClass}">${meta.label}</span>
                    ${
                      item.hasBudget
                        ? `<span class="tabular">${formatPercentageCL(item.usagePercentage)} usado</span>`
                        : '<span>Sin tope definido</span>'
                    }
                  </div>
                </div>
                <div class="item-amount tabular">
                  ${
                    item.hasBudget
                      ? `<div>${formatCLP(item.budgetAmount)}</div><small style="color: var(--text-soft); font-weight: 500;">Gastado: ${formatCLP(item.spentAmount, { showSuffix: false })}</small>`
                      : `<div>${formatCLP(item.spentAmount)}</div><small style="color: var(--text-soft); font-weight: 500;">Gastado sin tope</small>`
                  }
                </div>
              </div>

              ${
                item.hasBudget
                  ? `
                <div class="category-bar-track" aria-hidden="true">
                  <div class="category-bar-fill ${meta.fillClass}" style="width: ${barWidth}%"></div>
                </div>
                <div class="item-meta">
                  <span>
                    ${
                      item.remainingAmount < 0
                        ? `<strong style="color: var(--danger);">Excedido por ${formatCLP(Math.abs(item.remainingAmount))}</strong>`
                        : `Disponible: <strong style="color: var(--success);">${formatCLP(item.remainingAmount)}</strong>`
                    }
                  </span>
                </div>
              `
                  : ''
              }

              <div class="item-actions">
                <button
                  class="btn ${item.hasBudget ? 'btn-secondary' : 'btn-primary'} btn-sm"
                  type="button"
                  data-action="edit-budget"
                  data-category="${escapeHtml(item.category)}"
                >
                  ${item.hasBudget ? 'Editar presupuesto' : 'Definir presupuesto'}
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}
