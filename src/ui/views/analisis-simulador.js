import { formatCLP, formatCLPNumber } from '../../domain/currency.js';
import { simulateFinancialScenario } from '../../domain/analytics.js';
import { renderGroupedBarChartSVG } from '../charts.js';
import { escapeHtml } from '../utils.js';
import { renderAnalysisSubnav } from './analisis-nav.js';

export function renderAnalisisSimuladorView({
  targetMonthKey,
  scenario = {
    expenseReductionAmount: 0,
    extraMonthlySavings: 0,
    debtPrepaymentAmount: 0,
    incomeChangeAmount: 0,
  },
  periods,
  allIncomes,
  allBills,
  templates,
  allExpenses,
  allBudgets,
  debts,
  debtPayments,
  savingsMovements,
}) {
  const sim = simulateFinancialScenario({
    targetMonthKey,
    horizonMonths: 6,
    periods,
    incomes: allIncomes,
    bills: allBills,
    billTemplates: templates,
    expenses: allExpenses,
    categoryBudgets: allBudgets,
    debts,
    debtPayments,
    savingsMovements,
    scenario,
  });

  const impact = sim.summaryImpact;
  const chartSeries = sim.simulatedTimeline.map((m) => ({
    label: m.label,
    baseBalance: m.baseClosingBalance,
    simBalance: m.projectedClosingBalance,
  }));

  return `
    ${renderAnalysisSubnav('simulador')}

    <div class="alert-banner is-info" data-testid="simulator-isolation-banner">
      <p class="alert-title">Simulador independiente (modo seguro)</p>
      <p class="alert-text">
        Ajusta escenarios hipotéticos libremente. Ninguna simulación modifica tus ingresos, gastos, deudas o metas reales.
      </p>
    </div>

    <section class="card" data-testid="simulator-controls-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Simulador Financiero</h1>
          <p class="section-subtitle">Evalúa el impacto a 6 meses desde ${escapeHtml(sim.simulatedTimeline[0]?.label || targetMonthKey)}</p>
        </div>
        <button type="button" class="btn btn-soft btn-sm" data-action="reset-simulator" data-testid="btn-reset-simulator">
          Restablecer
        </button>
      </div>

      <div class="form-stack" style="margin-top: 12px;">
        <div class="field">
          <label for="sim-expense-reduction">Reducción mensual de gastos variables (CLP)</label>
          <input
            id="sim-expense-reduction"
            type="number"
            min="0"
            step="5000"
            value="${scenario.expenseReductionAmount || 0}"
            data-simulator-input="expenseReductionAmount"
          />
          <p class="field-hint">Aplica sobre gastos diarios y presupuestos estimados del período.</p>
        </div>

        <div class="field">
          <label for="sim-extra-savings">Aumento mensual del ahorro (CLP)</label>
          <input
            id="sim-extra-savings"
            type="number"
            min="0"
            step="10000"
            value="${scenario.extraMonthlySavings || 0}"
            data-simulator-input="extraMonthlySavings"
          />
        </div>

        <div class="field">
          <label for="sim-debt-prepayment">Pago anticipado único de deudas (CLP hoy)</label>
          <input
            id="sim-debt-prepayment"
            type="number"
            min="0"
            step="10000"
            value="${scenario.debtPrepaymentAmount || 0}"
            data-simulator-input="debtPrepaymentAmount"
          />
          <p class="field-hint">Se aplica prioritariamente a deudas activas con mayor tasa de interés (efecto en saldo y cuotas futuras).</p>
        </div>

        <div class="field">
          <label for="sim-income-change">Cambio mensual en ingresos (CLP, positivo o negativo)</label>
          <input
            id="sim-income-change"
            type="number"
            step="10000"
            value="${scenario.incomeChangeAmount || 0}"
            data-simulator-input="incomeChangeAmount"
          />
          <div class="filter-pills" style="margin-top: 4px;">
            <button type="button" class="pill-btn" data-action="apply-sim-preset" data-preset="cut-expenses">Ahorrar $50k en gastos</button>
            <button type="button" class="pill-btn" data-action="apply-sim-preset" data-preset="boost-income">+$150k ingresos</button>
            <button type="button" class="pill-btn" data-action="apply-sim-preset" data-preset="prepay-debt">Abonar $200k deuda</button>
          </div>
        </div>
      </div>
    </section>

    <section class="kpi-grid" data-testid="simulator-impact-kpis">
      <div class="kpi-card">
        <span class="kpi-label">Saldo mes 1 (Simulado)</span>
        <strong class="kpi-value tabular ${impact.month1SimBalance < 0 ? 'is-danger' : 'is-success'}" data-testid="sim-month1-balance">
          ${formatCLP(impact.month1SimBalance)}
        </strong>
        <span class="kpi-sub">Base: ${formatCLP(impact.month1BaseBalance, { showSuffix: false })} (${impact.month1BalanceDelta >= 0 ? '+' : ''}${formatCLPNumber(impact.month1BalanceDelta)})</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Saldo mes 6 (Simulado)</span>
        <strong class="kpi-value tabular ${impact.horizonSimBalance < 0 ? 'is-danger' : 'is-success'}" data-testid="sim-horizon-balance">
          ${formatCLP(impact.horizonSimBalance)}
        </strong>
        <span class="kpi-sub">Diferencia: ${impact.horizonBalanceDelta >= 0 ? '+' : ''}${formatCLP(impact.horizonBalanceDelta)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Ahorro extra acumulado</span>
        <strong class="kpi-value tabular is-success" data-testid="sim-extra-saved">
          ${formatCLP(impact.totalExtraSaved)}
        </strong>
        <span class="kpi-sub">En horizonte de 6 meses</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Deuda final simulada</span>
        <strong class="kpi-value tabular">
          ${formatCLP(impact.finalSimulatedDebt)}
        </strong>
        <span class="kpi-sub">Reducción extra: ${formatCLP(impact.debtReducedExtra)}</span>
      </div>
    </section>

    <section class="card" data-testid="simulator-chart-card">
      <h2 class="section-title">Efecto en el saldo futuro: Base vs Simulado</h2>
      <div style="margin-top: 10px;">
        ${renderGroupedBarChartSVG({
          series: chartSeries,
          bars: [
            { key: 'baseBalance', label: 'Escenario base', color: '#94a3b8' },
            { key: 'simBalance', label: 'Escenario simulado', color: '#38bdf8' },
          ],
          testId: 'simulator-bar-svg',
        })}
      </div>

      <div style="margin-top: 12px; overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th class="num">Base</th>
              <th class="num">Simulado</th>
              <th class="num">Variación</th>
            </tr>
          </thead>
          <tbody>
            ${sim.simulatedTimeline
              .map(
                (m) => `
              <tr>
                <td>${escapeHtml(m.label)}</td>
                <td class="num tabular">${formatCLP(m.baseClosingBalance, { showSuffix: false })}</td>
                <td class="num tabular" style="color: ${m.projectedClosingBalance < 0 ? 'var(--danger)' : 'var(--success)'};">
                  <strong>${formatCLP(m.projectedClosingBalance, { showSuffix: false })}</strong>
                </td>
                <td class="num tabular" style="color: ${m.balanceDelta >= 0 ? 'var(--success)' : 'var(--danger)'};">
                  ${m.balanceDelta >= 0 ? '+' : ''}${formatCLP(m.balanceDelta, { showSuffix: false })}
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
