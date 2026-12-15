import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { buildAdvancedDashboard } from '../../domain/analytics.js';
import { buildSmartReminders } from '../../domain/automation.js';
import { renderTrendLineChartSVG } from '../charts.js';
import { escapeHtml } from '../utils.js';
import { renderAnalysisSubnav } from './analisis-nav.js';

function formatDeltaBadge(comp, { invertPolarity = false } = {}) {
  if (!comp) return '<span class="field-hint">Sin mes previo para comparar</span>';
  if (comp.delta === 0) return '<span class="field-hint">Sin variación vs mes anterior</span>';
  const sign = comp.delta > 0 ? '+' : '';
  const pct = comp.percentage !== null ? ` (${sign}${formatPercentageCL(comp.percentage)})` : '';
  let cls = comp.delta > 0 ? 'delta-positive' : 'delta-negative';
  if (invertPolarity) {
    cls = comp.delta > 0 ? 'delta-up' : 'delta-down';
  }
  return `<span class="${cls} tabular">${sign}${formatCLP(comp.delta)}${pct}</span>`;
}

export function renderAnalisisResumenView({
  selectedPeriodId,
  periods,
  allIncomes,
  allExpenses,
  allBills,
  templates,
  allBudgets,
  debts,
  debtPayments,
  savingsGoals,
  savingsMovements,
  recurringOccurrences = [],
  reminderPreferences = null,
}) {
  const dash = buildAdvancedDashboard({
    selectedPeriodId,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    billTemplates: templates,
    budgets: allBudgets,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
  });

  const ind = dash.indicators;
  const curr = dash.currentPoint;
  const comp = dash.comparisons;
  const alerts = reminderPreferences
    ? buildSmartReminders({
        activePeriod: dash.selectedPeriod,
        periods,
        incomes: allIncomes,
        expenses: allExpenses,
        bills: allBills,
        billTemplates: templates,
        budgets: allBudgets,
        debts,
        debtPayments,
        savingsMovements,
        recurringOccurrences,
        preferences: reminderPreferences,
      })
    : dash.alerts || [];

  return `
    ${renderAnalysisSubnav('resumen')}

    <section class="card" data-testid="analysis-dashboard-header">
      <div class="section-header">
        <div>
          <h1 class="section-title">Dashboard Financiero Inteligente</h1>
          <p class="section-subtitle">Tendencias, alertas consolidadas e indicadores clave en CLP</p>
        </div>
      </div>

      <div class="field" style="margin-top: 12px;">
        <label for="analysis-period-select">Período histórico consultado</label>
        <select id="analysis-period-select" data-analysis-control="periodId">
          ${periods
            .map(
              (p) => `
            <option value="${escapeHtml(p.id)}" ${p.id === dash.selectedPeriod?.id ? 'selected' : ''}>
              ${escapeHtml(p.label)}
            </option>
          `
            )
            .join('')}
        </select>
      </div>
    </section>

    <section class="card hero-card ${(curr?.availableMoney ?? 0) < 0 ? 'is-deficit' : !ind.hasIncome ? 'is-pending' : ''}" data-testid="analysis-real-balance">
      <div class="hero-eyebrow">Saldo disponible real · ${escapeHtml(ind.periodLabel)}</div>
      <div class="hero-amount tabular" data-testid="analysis-available-value">
        ${formatCLP(ind.realAvailableBalance)}
      </div>
      <p class="hero-caption">
        Ingresos (${formatCLP(ind.totalIncome)}) menos cuentas, gastos diarios, cuotas de deudas pagadas/activas y ahorro neto (${formatCLP(ind.monthlySavingsNet)}).
      </p>
      ${
        comp
          ? `
        <div class="hero-progress-wrap" style="font-size: 0.84rem; opacity: 0.95;">
          Comparación vs ${escapeHtml(comp.previousLabel)}:
          <strong>${comp.availableMoney.delta >= 0 ? '+' : ''}${formatCLP(comp.availableMoney.delta)}</strong>
        </div>
      `
          : ''
      }
    </section>

    ${
      curr
        ? `
      <section class="kpi-grid" aria-label="Evolución comparativa del período">
        <div class="kpi-card">
          <span class="kpi-label">Ingresos del período</span>
          <strong class="kpi-value tabular is-success">${formatCLP(curr.income)}</strong>
          <span class="kpi-sub">${formatDeltaBadge(comp?.income)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Gastos + cuentas + deudas</span>
          <strong class="kpi-value tabular is-danger">${formatCLP(curr.totalOutflows)}</strong>
          <span class="kpi-sub">${formatDeltaBadge(comp?.totalOutflows, { invertPolarity: true })}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Ahorro neto del mes</span>
          <strong class="kpi-value tabular">${formatCLP(curr.netSavings)}</strong>
          <span class="kpi-sub">${formatDeltaBadge(comp?.netSavings)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Gastos diarios</span>
          <strong class="kpi-value tabular">${formatCLP(curr.expenses)}</strong>
          <span class="kpi-sub">${formatDeltaBadge(comp?.expenses, { invertPolarity: true })}</span>
        </div>
      </section>
    `
        : ''
    }

    <section class="card" data-testid="analysis-trend-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Tendencia mensual: Ingresos, Egresos y Ahorro</h2>
          <p class="section-subtitle">Evolución histórica consolidada entre períodos</p>
        </div>
      </div>
      <div style="margin-top: 10px;">
        ${renderTrendLineChartSVG({
          series: dash.monthlySeries,
          lines: [
            { key: 'income', label: 'Ingresos', color: '#34d399' },
            { key: 'totalOutflows', label: 'Egresos', color: '#fb7185' },
            { key: 'netSavings', label: 'Ahorro neto', color: '#38bdf8' },
          ],
          testId: 'dashboard-trend-svg',
        })}
      </div>
    </section>

    <section class="card" data-testid="analysis-alerts-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Alertas financieras (${alerts.length})</h2>
          <p class="section-subtitle">Presupuestos, vencimientos próximos, déficit y proyecciones negativas sin duplicados</p>
        </div>
      </div>

      ${
        alerts.length === 0
          ? `
        <div class="alert-banner is-info" style="margin-top: 10px;" data-testid="analysis-alerts-empty">
          <p class="alert-title">Todo en orden</p>
          <p class="alert-text">No hay alertas de presupuesto, vencimientos atrasados ni proyecciones negativas en este período.</p>
        </div>
      `
          : `
        <div class="item-list" style="margin-top: 10px;" data-testid="analysis-alerts-list">
          ${alerts
            .map(
              (a) => `
            <div class="alert-banner ${a.severity === 'danger' ? 'is-danger' : 'is-warning'}" data-alert-key="${escapeHtml(a.key)}">
              <div class="item-top" style="align-items: center;">
                <div>
                  <p class="alert-title">${escapeHtml(a.title)}</p>
                  <p class="alert-text">${escapeHtml(a.message)}</p>
                </div>
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  data-action="${['deudas', 'proyeccion', 'recurrentes'].includes(a.actionTab) ? 'go-plan-tab' : 'go-tab'}"
                  ${['deudas', 'proyeccion', 'recurrentes'].includes(a.actionTab) ? `data-plan-tab="${escapeHtml(a.actionTab)}"` : `data-tab="${escapeHtml(a.actionTab)}"`}
                >
                  Revisar
                </button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
      }
    </section>

    <section class="card" data-testid="financial-indicators-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Indicadores financieros</h2>
          <p class="section-subtitle">Diagnóstico automático de ${escapeHtml(ind.periodLabel)}</p>
        </div>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>% Ahorro mensual</span>
          <strong class="tabular" style="color: ${(ind.monthlySavingsRate ?? 0) > 0 ? 'var(--success)' : 'var(--text)'};" data-testid="ind-savings-rate">
            ${ind.hasIncome ? formatPercentageCL(ind.monthlySavingsRate) : 'Sin ingresos'}
          </strong>
        </div>
        <div class="history-stat">
          <span>% Ingresos comprometidos</span>
          <strong class="tabular" style="color: ${(ind.committedIncomePercentage ?? 0) > 60 ? 'var(--warning)' : 'var(--text)'};" data-testid="ind-committed-rate">
            ${ind.hasIncome ? formatPercentageCL(ind.committedIncomePercentage) : 'Sin ingresos'}
          </strong>
        </div>
        <div class="history-stat">
          <span>Capacidad de ahorro</span>
          <strong class="tabular" style="color: ${ind.savingsCapacity < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="ind-savings-capacity">
            ${formatCLP(ind.savingsCapacity)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Disponible tras compromisos</span>
          <strong class="tabular" style="color: ${ind.availableAfterCommitments < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="ind-after-commitments">
            ${formatCLP(ind.availableAfterCommitments)}
          </strong>
        </div>
      </div>

      <div style="margin-top: 12px;" data-testid="ind-fixed-vs-variable">
        <div class="category-bar-head">
          <span><strong>Gastos fijos vs variables</strong></span>
          <span class="tabular">Fijos: ${formatCLP(ind.fixedOutflows, { showSuffix: false })} (${formatPercentageCL(ind.fixedPercentage)}) · Variables: ${formatCLP(ind.variableOutflows, { showSuffix: false })} (${formatPercentageCL(ind.variablePercentage)})</span>
        </div>
        <div class="split-bar-track" aria-hidden="true" style="margin-top: 6px;">
          <div class="split-bar-fixed" style="width: ${ind.fixedPercentage}%"></div>
          <div class="split-bar-variable" style="width: ${ind.variablePercentage}%"></div>
        </div>
        <div class="calendar-legend" style="margin-top: 6px;">
          <span><span class="cal-dot" style="background: var(--primary);"></span> Fijos (cuentas fijas + cuotas deudas)</span>
          <span><span class="cal-dot" style="background: var(--warning);"></span> Variables (cuentas variables + gastos diarios)</span>
        </div>
      </div>
    </section>

    <section class="card" data-testid="net-worth-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Evolución del patrimonio neto</h2>
          <p class="section-subtitle">Activos financieros acumulados menos saldo pendiente de deudas</p>
        </div>
      </div>

      ${
        !ind.netWorth.hasSufficientData
          ? `<p class="field-hint" style="margin-top: 10px;" data-testid="net-worth-insufficient">${escapeHtml(ind.netWorth.reason)}</p>`
          : `
        <div class="history-summary-grid" style="margin-top: 10px;">
          <div class="history-stat">
            <span>Patrimonio neto actual</span>
            <strong class="tabular" style="color: ${ind.netWorth.latestNetWorth < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="net-worth-value">
              ${formatCLP(ind.netWorth.latestNetWorth)}
            </strong>
          </div>
          <div class="history-stat">
            <span>Variación vs mes anterior</span>
            <strong class="tabular" style="color: ${ind.netWorth.deltaVsPrevious < 0 ? 'var(--danger)' : 'var(--success)'};">
              ${ind.netWorth.deltaVsPrevious >= 0 ? '+' : ''}${formatCLP(ind.netWorth.deltaVsPrevious)}
            </strong>
          </div>
        </div>

        <div style="margin-top: 10px;">
          ${renderTrendLineChartSVG({
            series: ind.netWorth.series,
            lines: [
              { key: 'totalAssets', label: 'Activos (Ahorro + Saldo)', color: '#34d399' },
              { key: 'totalLiabilities', label: 'Pasivos (Deudas)', color: '#fb7185' },
              { key: 'netWorth', label: 'Patrimonio neto', color: '#a78bfa' },
            ],
            testId: 'net-worth-svg',
          })}
        </div>
      `
      }
    </section>
  `;
}
