import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { EXPENSE_CATEGORIES } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

export function renderGastosView({
  activePeriod,
  expenses = [],
  summary,
  expenseCategoryFilter = 'all',
}) {
  const filtered =
    expenseCategoryFilter === 'all'
      ? expenses
      : expenses.filter((e) => e.category === expenseCategoryFilter);

  const usedCategories = EXPENSE_CATEGORIES.filter((cat) =>
    expenses.some((e) => e.category === cat)
  );

  return `
    <section class="card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Gastos · ${escapeHtml(activePeriod?.label || '')}</h1>
          <p class="section-subtitle">Registro diario de gastos por categoría y medio de pago</p>
        </div>
      </div>

      <div style="margin-top: 12px;">
        <div class="kpi-label">Total gastos del período</div>
        <div class="hero-amount tabular" style="color: var(--danger); margin: 4px 0;" data-testid="expenses-total">
          ${formatCLP(summary.totalExpenses)}
        </div>
        <p class="field-hint">
          ${summary.expenseCount} ${summary.expenseCount === 1 ? 'gasto registrado' : 'gastos registrados'} en ${escapeHtml(activePeriod?.label || 'este mes')}.
        </p>
      </div>
    </section>

    <button class="btn btn-primary btn-block" type="button" data-action="open-add-expense" data-testid="btn-new-expense">
      + Registrar gasto
    </button>

    ${
      usedCategories.length > 0
        ? `
      <div class="filter-pills" role="tablist" aria-label="Filtrar gastos por categoría">
        <button class="pill-btn ${expenseCategoryFilter === 'all' ? 'is-active' : ''}" type="button" data-action="set-expense-filter" data-category="all">
          Todas (${expenses.length})
        </button>
        ${usedCategories
          .map(
            (cat) => `
          <button class="pill-btn ${expenseCategoryFilter === cat ? 'is-active' : ''}" type="button" data-action="set-expense-filter" data-category="${escapeHtml(cat)}">
            ${escapeHtml(cat)}
          </button>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }

    ${
      filtered.length === 0
        ? `
      <div class="empty-card">
        <h3>${expenses.length === 0 ? `Sin gastos registrados en ${escapeHtml(activePeriod?.label || 'este mes')}` : 'Sin gastos en esta categoría'}</h3>
        <p>Registra compras de supermercado, feria, transporte, combustible, salud u otros movimientos diarios.</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="expenses-list">
        ${filtered
          .map(
            (exp) => `
          <article class="item-card" data-expense-id="${escapeHtml(exp.id)}">
            <div class="item-top">
              <div>
                <h3 class="item-title">${escapeHtml(exp.description)}</h3>
                <div class="item-meta">
                  <span class="badge badge-primary">${escapeHtml(exp.category)}</span>
                  <span class="badge badge-neutral">${escapeHtml(exp.payment_method || 'Débito')}</span>
                  <span>Fecha: ${formatDateCL(exp.expense_date)}</span>
                </div>
              </div>
              <div class="item-amount tabular" style="color: var(--danger);">
                -${formatCLP(exp.amount)}
              </div>
            </div>
            <div class="item-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-action="edit-expense" data-expense-id="${escapeHtml(exp.id)}">
                Editar
              </button>
              <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-expense" data-expense-id="${escapeHtml(exp.id)}">
                Eliminar
              </button>
            </div>
          </article>
        `
          )
          .join('')}
      </div>
    `
    }
  `;
}
