import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { compareTwoPeriods } from '../../domain/analytics.js';
import { renderTrendLineChartSVG } from '../charts.js';
import { escapeHtml } from '../utils.js';
import { renderAnalysisSubnav } from './analisis-nav.js';

const TREND_LABELS = {
  up: { label: 'Tendencia al alza', badge: 'badge-primary' },
  down: { label: 'Tendencia a la baja', badge: 'badge-pending' },
  stable: { label: 'Comportamiento estable', badge: 'badge-paid' },
  insufficient: { label: 'Datos insuficientes', badge: 'badge-neutral' },
};

export function renderAnalisisCompararView({
  periods = [],
  periodAId,
  periodBId,
  allIncomes,
  allExpenses,
  allBills,
  debtPayments,
  savingsMovements,
}) {
  const comparison = compareTwoPeriods({
    periodAId,
    periodBId,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    debtPayments,
    savingsMovements,
  });

  if (!comparison) {
    return `
      ${renderAnalysisSubnav('comparar')}
      <div class="empty-card">
        <h3>Sin períodos para comparar</h3>
        <p>Crea al menos dos períodos mensuales para comparar variaciones históricas.</p>
      </div>
    `;
  }

  const tInc = TREND_LABELS[comparison.trends.income] || TREND_LABELS.insufficient;
  const tExp = TREND_LABELS[comparison.trends.expenses] || TREND_LABELS.insufficient;
  const tSav = TREND_LABELS[comparison.trends.savings] || TREND_LABELS.insufficient;

  const chartSeries = comparison.historySeries.map((s) => ({
    label: s.period.label,
    income: s.totalIncome,
    expenses: s.totalExpenses,
    savings: s.netSavings,
  }));

  return `
    ${renderAnalysisSubnav('comparar')}

    <section class="card" data-testid="compare-controls-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Comparación Histórica</h1>
          <p class="section-subtitle">Compara cualquier mes con otro en CLP, porcentajes y tendencias</p>
        </div>
      </div>

      <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 12px;">
        <div class="field">
          <label for="compare-period-a">Mes A (Principal)</label>
          <select id="compare-period-a" data-compare-select="periodAId">
            ${periods
              .map(
                (p) => `
              <option value="${escapeHtml(p.id)}" ${p.id === comparison.periodA.period.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>
            `
              )
              .join('')}
          </select>
        </div>
        <div class="field">
          <label for="compare-period-b">Mes B (Referencia)</label>
          <select id="compare-period-b" data-compare-select="periodBId">
            ${periods
              .map(
                (p) => `
              <option value="${escapeHtml(p.id)}" ${p.id === comparison.periodB.period.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>
            `
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="filter-pills" style="margin-top: 10px;">
        <span class="badge ${tInc.badge}">Ingresos: ${tInc.label}</span>
        <span class="badge ${tExp.badge}">Gastos: ${tExp.label}</span>
        <span class="badge ${tSav.badge}">Ahorro: ${tSav.label}</span>
      </div>
    </section>

    <section class="card" data-testid="compare-metrics-table">
      <h2 class="section-title" style="margin-bottom: 10px;">
        ${escapeHtml(comparison.periodA.period.label)} vs ${escapeHtml(comparison.periodB.period.label)}
      </h2>

      <div style="overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Indicador</th>
              <th class="num">${escapeHtml(comparison.periodA.period.label)}</th>
              <th class="num">${escapeHtml(comparison.periodB.period.label)}</th>
              <th class="num">Variación</th>
            </tr>
          </thead>
          <tbody>
            ${comparison.metrics
              .map((m) => {
                const sign = m.delta > 0 ? '+' : '';
                const pct = m.percentage !== null ? ` (${sign}${formatPercentageCL(m.percentage)})` : '';
                const isGood = m.invertPolarity ? m.delta <= 0 : m.delta >= 0;
                const color = m.delta === 0 ? 'var(--text-soft)' : isGood ? 'var(--success)' : 'var(--danger)';
                return `
                  <tr>
                    <td><strong>${escapeHtml(m.label)}</strong></td>
                    <td class="num tabular">${formatCLP(m.valueA, { showSuffix: false })}</td>
                    <td class="num tabular">${formatCLP(m.valueB, { showSuffix: false })}</td>
                    <td class="num tabular" style="color: ${color}; font-weight: 700;">
                      ${sign}${formatCLP(m.delta, { showSuffix: false })}${pct}
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card" data-testid="compare-categories-table">
      <h2 class="section-title" style="margin-bottom: 8px;">Comparación de gastos por categoría</h2>
      ${
        comparison.categoryComparison.length === 0
          ? '<p class="field-hint">No hay gastos registrados en ninguno de los dos meses seleccionados.</p>'
          : `
        <div style="overflow-x: auto;">
          <table class="detail-table">
            <thead>
              <tr>
                <th>Categoría</th>
                <th class="num">${escapeHtml(comparison.periodA.period.label)}</th>
                <th class="num">${escapeHtml(comparison.periodB.period.label)}</th>
                <th class="num">Variación</th>
              </tr>
            </thead>
            <tbody>
              ${comparison.categoryComparison
                .map((c) => {
                  const sign = c.delta > 0 ? '+' : '';
                  const pct = c.percentage !== null ? ` (${sign}${formatPercentageCL(c.percentage)})` : '';
                  const color = c.delta === 0 ? 'var(--text-soft)' : c.delta > 0 ? 'var(--danger)' : 'var(--success)';
                  return `
                    <tr>
                      <td>${escapeHtml(c.category)}</td>
                      <td class="num tabular">${formatCLP(c.valueA, { showSuffix: false })}</td>
                      <td class="num tabular">${formatCLP(c.valueB, { showSuffix: false })}</td>
                      <td class="num tabular" style="color: ${color};">
                        ${sign}${formatCLP(c.delta, { showSuffix: false })}${pct}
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
    </section>

    <section class="card" data-testid="compare-history-chart">
      <h2 class="section-title">Gráfico histórico entre períodos</h2>
      <div style="margin-top: 10px;">
        ${renderTrendLineChartSVG({
          series: chartSeries,
          lines: [
            { key: 'income', label: 'Ingresos', color: '#34d399' },
            { key: 'expenses', label: 'Gastos diarios', color: '#fb7185' },
            { key: 'savings', label: 'Ahorro neto', color: '#38bdf8' },
          ],
          testId: 'historical-compare-svg',
        })}
      </div>
    </section>
  `;
}
