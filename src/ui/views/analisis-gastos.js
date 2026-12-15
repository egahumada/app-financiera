import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { analyzeExpenses } from '../../domain/analytics.js';
import { EXPENSE_CATEGORIES } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderAnalysisSubnav } from './analisis-nav.js';

export function renderAnalisisGastosView({
  periods,
  allExpenses,
  allBills,
  selectedPeriodId = 'all',
  selectedCategory = 'all',
}) {
  const analysis = analyzeExpenses({
    periods,
    expenses: allExpenses,
    bills: allBills,
    selectedPeriodId,
    selectedCategory,
  });

  return `
    ${renderAnalysisSubnav('gastos')}

    <section class="card" data-testid="expense-analysis-filters">
      <div class="section-header">
        <div>
          <h1 class="section-title">Análisis Inteligente de Gastos</h1>
          <p class="section-subtitle">Categorías principales, aumentos relevantes y gastos recurrentes vs extraordinarios</p>
        </div>
      </div>

      <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 12px;">
        <div class="field">
          <label for="exp-analysis-period">Período</label>
          <select id="exp-analysis-period" data-expense-analysis-filter="periodId">
            <option value="all" ${selectedPeriodId === 'all' ? 'selected' : ''}>Todos los períodos</option>
            ${periods
              .map(
                (p) => `
              <option value="${escapeHtml(p.id)}" ${selectedPeriodId === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>
            `
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label for="exp-analysis-category">Categoría</label>
          <select id="exp-analysis-category" data-expense-analysis-filter="category">
            <option value="all" ${selectedCategory === 'all' ? 'selected' : ''}>Todas las categorías</option>
            ${EXPENSE_CATEGORIES.map(
              (cat) => `
              <option value="${escapeHtml(cat)}" ${selectedCategory === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>
            `
            ).join('')}
          </select>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Total analizado</span>
          <strong class="tabular" data-testid="expense-analysis-total">${formatCLP(analysis.totalAmount)}</strong>
        </div>
        <div class="history-stat">
          <span>Movimientos / Promedio</span>
          <strong class="tabular">${analysis.count} · ${formatCLP(analysis.averageAmount, { showSuffix: false })}</strong>
        </div>
      </div>
    </section>

    <section class="card" data-testid="analysis-top-categories">
      <h2 class="section-title">Categorías con mayor gasto</h2>
      <p class="section-subtitle">
        ${analysis.topCategory ? `Mayor concentración: ${escapeHtml(analysis.topCategory.category)} (${formatPercentageCL(analysis.topCategory.percentage)})` : 'Sin gastos en este filtro'}
      </p>

      ${
        analysis.byCategory.length === 0
          ? '<p class="field-hint" style="margin-top: 8px;">No hay gastos registrados para los filtros seleccionados.</p>'
          : `
        <div class="category-bars">
          ${analysis.byCategory
            .map(
              (c) => `
            <div class="category-bar-row">
              <div class="category-bar-head">
                <span><strong>${escapeHtml(c.category)}</strong> (${c.count})</span>
                <span class="tabular">${formatCLP(c.total)} · ${formatPercentageCL(c.percentage)}</span>
              </div>
              <div class="category-bar-track" aria-hidden="true">
                <div class="category-bar-fill" style="width: ${Math.max(2, Math.min(100, c.percentage))}%"></div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
      }
    </section>

    <section class="card" data-testid="analysis-expense-increases">
      <h2 class="section-title">Aumentos importantes vs mes anterior</h2>
      <p class="section-subtitle">
        ${
          analysis.previousPeriod && analysis.selectedPeriod
            ? `Comparando ${escapeHtml(analysis.selectedPeriod.label)} vs ${escapeHtml(analysis.previousPeriod.label)}`
            : 'Se requieren al menos 2 períodos mensuales para detectar variaciones'
        }
      </p>

      ${
        analysis.significantIncreases.length === 0
          ? '<p class="field-hint" style="margin-top: 8px;">No se detectaron aumentos significativos (≥20% y ≥$10.000 CLP) respecto del mes anterior.</p>'
          : `
        <div class="item-list" style="margin-top: 10px;">
          ${analysis.significantIncreases
            .map(
              (inc) => `
            <div class="alert-banner is-warning">
              <div class="item-top">
                <div>
                  <p class="alert-title">${escapeHtml(inc.category)}</p>
                  <p class="alert-text">
                    Subió de ${formatCLP(inc.previousAmount)} a ${formatCLP(inc.currentAmount)}
                    (+${formatCLP(inc.delta)}${inc.percentage !== null ? ` · +${formatPercentageCL(inc.percentage)}` : ''}).
                  </p>
                </div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
      }
    </section>

    <section class="card" data-testid="analysis-recurring-vs-extra">
      <h2 class="section-title">Gastos recurrentes vs extraordinarios</h2>
      <p class="section-subtitle">Clasificación automática según repetición mensual y comportamiento del gasto</p>

      <div class="history-summary-grid" style="margin-top: 10px;">
        <div class="history-stat">
          <span>Habituales / recurrentes (${analysis.recurringItems.length})</span>
          <strong class="tabular">${formatCLP(analysis.recurringTotal)}</strong>
          <small class="field-hint">${formatPercentageCL(analysis.recurringPercentage)} del total</small>
        </div>
        <div class="history-stat">
          <span>Puntuales / extraordinarios (${analysis.extraordinaryItems.length})</span>
          <strong class="tabular" style="color: var(--warning);">${formatCLP(analysis.extraordinaryTotal)}</strong>
          <small class="field-hint">${formatPercentageCL(analysis.extraordinaryPercentage)} del total</small>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 8px;">
        <div class="history-stat">
          <span>Cuentas recurrentes (ref.)</span>
          <strong class="tabular">${formatCLP(analysis.recurringBillsTotal)}</strong>
        </div>
        <div class="history-stat">
          <span>Cuentas únicas (ref.)</span>
          <strong class="tabular">${formatCLP(analysis.oneOffBillsTotal)}</strong>
        </div>
      </div>

      ${
        analysis.extraordinaryItems.length > 0
          ? `
        <div style="margin-top: 12px; overflow-x: auto;">
          <h3 style="margin: 0 0 6px; font-size: 0.9rem;">Principales gastos puntuales / extraordinarios</h3>
          <table class="detail-table">
            <thead>
              <tr>
                <th>Descripción</th>
                <th>Categoría</th>
                <th class="num">Monto</th>
              </tr>
            </thead>
            <tbody>
              ${analysis.extraordinaryItems
                .slice(0, 8)
                .map(
                  (e) => `
                <tr>
                  <td>
                    <div>${escapeHtml(e.description)}</div>
                    <small style="color: var(--text-soft);">${formatDateCL(e.expense_date)} · ${escapeHtml(e.reason)}</small>
                  </td>
                  <td>${escapeHtml(e.category)}</td>
                  <td class="num tabular">${formatCLP(e.amount, { showSuffix: false })}</td>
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
    </section>
  `;
}
