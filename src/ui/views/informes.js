import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { buildFinancialReport } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderInformesView({
  reportMode = 'monthly',
  reportMonthKey,
  reportYear,
  periods,
  allIncomes,
  allExpenses,
  allBills,
  debts,
  debtPayments,
  savingsGoals,
  savingsMovements,
}) {
  const report = buildFinancialReport({
    mode: reportMode,
    monthKey: reportMonthKey,
    year: reportYear,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
  });

  const availableYears = Array.from(
    new Set([
      Number(String(reportMonthKey || '').slice(0, 4)) || new Date().getFullYear(),
      ...periods.map((p) => p.year),
    ])
  ).sort((a, b) => b - a);

  const maxSeriesVal = Math.max(
    1,
    ...(report.monthlySeries || []).map((r) => Math.max(r.income, r.totalOutflows))
  );

  return `
    ${renderPlanSubnav('informes')}

    <section class="card" data-testid="reports-controls-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Informes Financieros</h1>
          <p class="section-subtitle">Resumen mensual y anual, evolución de deudas, ahorro y exportación</p>
        </div>
      </div>

      <div class="filter-grid" style="margin-top: 12px;">
        <div class="field">
          <label for="report-mode-select">Período</label>
          <select id="report-mode-select" data-report-filter="mode">
            <option value="monthly" ${reportMode === 'monthly' ? 'selected' : ''}>Mensual</option>
            <option value="annual" ${reportMode === 'annual' ? 'selected' : ''}>Anual</option>
          </select>
        </div>

        ${
          reportMode === 'monthly'
            ? `
          <div class="field">
            <label for="report-month-input">Mes del informe</label>
            <input
              id="report-month-input"
              type="month"
              value="${escapeHtml(report.monthKey)}"
              data-report-filter="monthKey"
            />
          </div>
        `
            : `
          <div class="field">
            <label for="report-year-select">Año del informe</label>
            <select id="report-year-select" data-report-filter="year">
              ${availableYears
                .map(
                  (y) => `
                <option value="${y}" ${Number(report.year) === Number(y) ? 'selected' : ''}>${y}</option>
              `
                )
                .join('')}
            </select>
          </div>
        `
        }
      </div>

      <div class="action-row" style="margin-top: 12px;">
        <button type="button" class="btn btn-primary btn-sm" data-action="export-report-csv" data-testid="btn-export-csv">
          Exportar CSV
        </button>
        <button type="button" class="btn btn-soft btn-sm" data-action="export-report-xlsx" data-testid="btn-export-xlsx">
          Exportar Excel (.xlsx)
        </button>
      </div>
    </section>

    <section class="card" data-testid="reports-summary-card">
      <h2 class="section-title" style="margin-bottom: 10px;">Resumen · ${escapeHtml(report.periodLabel)}</h2>
      <div class="history-summary-grid">
        <div class="history-stat">
          <span>Ingresos totales</span>
          <strong class="tabular" style="color: var(--success);">${formatCLP(report.totals.totalIncome)}</strong>
        </div>
        <div class="history-stat">
          <span>Egresos (Gastos + Cuentas + Deudas)</span>
          <strong class="tabular" style="color: var(--danger);">${formatCLP(report.totals.totalOutflows)}</strong>
        </div>
        <div class="history-stat">
          <span>Gastos diarios</span>
          <strong class="tabular">${formatCLP(report.totals.totalExpenses)}</strong>
        </div>
        <div class="history-stat">
          <span>Cuentas del período</span>
          <strong class="tabular">${formatCLP(report.totals.totalBills)}</strong>
        </div>
        <div class="history-stat">
          <span>Pagos de deudas</span>
          <strong class="tabular">${formatCLP(report.totals.totalDebtPayments)}</strong>
        </div>
        <div class="history-stat">
          <span>Ahorro neto</span>
          <strong class="tabular" style="color: var(--primary-ink);">${formatCLP(report.totals.netSavings)}</strong>
        </div>
      </div>

      <div class="history-stat" style="margin-top: 8px;">
        <span>Resultado neto del período</span>
        <strong class="tabular" style="font-size: 1.1rem; color: ${report.totals.netBalance < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="report-net-balance">
          ${formatCLP(report.totals.netBalance)}
        </strong>
      </div>
    </section>

    <section class="card" data-testid="report-income-vs-expense">
      <h2 class="section-title">Comparación de ingresos y egresos</h2>
      <p class="section-subtitle">Evolución mensual en ${escapeHtml(report.periodLabel)}</p>

      <div class="category-bars" style="margin-top: 12px;">
        ${report.monthlySeries
          .map((row) => {
            const incPct = Math.round((row.income / maxSeriesVal) * 100);
            const outPct = Math.round((row.totalOutflows / maxSeriesVal) * 100);
            return `
              <div class="category-bar-row">
                <div class="category-bar-head">
                  <strong>${escapeHtml(row.label)}</strong>
                  <span class="tabular" style="font-size: 0.78rem;">
                    Ing: ${formatCLP(row.income, { showSuffix: false })} · Egr: ${formatCLP(row.totalOutflows, { showSuffix: false })}
                  </span>
                </div>
                <div class="dual-bar-stack" aria-hidden="true">
                  <div class="category-bar-track">
                    <div class="category-bar-fill is-success" style="width: ${row.income > 0 ? Math.max(2, incPct) : 0}%"></div>
                  </div>
                  <div class="category-bar-track">
                    <div class="category-bar-fill is-danger" style="width: ${row.totalOutflows > 0 ? Math.max(2, outPct) : 0}%"></div>
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>

    <section class="card" data-testid="report-expense-categories">
      <h2 class="section-title">Distribución de gastos por categoría</h2>
      ${
        report.expenseByCategory.length === 0
          ? '<p class="field-hint" style="margin-top: 8px;">No hay gastos registrados en el período seleccionado.</p>'
          : `
        <div class="category-bars">
          ${report.expenseByCategory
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

    <section class="card" data-testid="report-debt-evolution">
      <h2 class="section-title">Evolución de deudas</h2>
      <p class="section-subtitle">
        Pagado en período: ${formatCLP(report.debtEvolution.paidInPeriod)} · Saldo pendiente total: ${formatCLP(report.debtEvolution.totalRemainingBalance)}
      </p>
      ${
        report.debtEvolution.items.length === 0
          ? '<p class="field-hint" style="margin-top: 8px;">No hay deudas registradas.</p>'
          : `
        <div style="margin-top: 10px; overflow-x: auto;">
          <table class="detail-table">
            <thead>
              <tr>
                <th>Deuda</th>
                <th class="num">Pagado per.</th>
                <th class="num">Saldo pend.</th>
                <th class="num">Avance</th>
              </tr>
            </thead>
            <tbody>
              ${report.debtEvolution.items
                .map(
                  (d) => `
                <tr>
                  <td>
                    <div><strong>${escapeHtml(d.institution)}</strong></div>
                    <small style="color: var(--text-soft);">${escapeHtml(d.description)}</small>
                  </td>
                  <td class="num tabular">${formatCLP(d.paidInPeriod, { showSuffix: false })}</td>
                  <td class="num tabular" style="color: ${d.remaining_balance === 0 ? 'var(--success)' : 'var(--danger)'};">${formatCLP(d.remaining_balance, { showSuffix: false })}</td>
                  <td class="num tabular">${formatPercentageCL(d.progressPercentage)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    </section>

    <section class="card" data-testid="report-savings-evolution">
      <h2 class="section-title">Evolución del ahorro</h2>
      <p class="section-subtitle">
        Aportes período: ${formatCLP(report.savingsEvolution.depositsInPeriod)} · Retiros: ${formatCLP(report.savingsEvolution.withdrawalsInPeriod)} · Total ahorrado: ${formatCLP(report.savingsEvolution.totalSavedAmount)}
      </p>
      ${
        report.savingsEvolution.items.length === 0
          ? '<p class="field-hint" style="margin-top: 8px;">No hay metas de ahorro registradas.</p>'
          : `
        <div style="margin-top: 10px; overflow-x: auto;">
          <table class="detail-table">
            <thead>
              <tr>
                <th>Meta</th>
                <th class="num">Aportes per.</th>
                <th class="num">Acumulado</th>
                <th class="num">Avance</th>
              </tr>
            </thead>
            <tbody>
              ${report.savingsEvolution.items
                .map(
                  (g) => `
                <tr>
                  <td>${escapeHtml(g.name)}</td>
                  <td class="num tabular" style="color: var(--success);">+${formatCLP(g.depositsInPeriod, { showSuffix: false })}</td>
                  <td class="num tabular">${formatCLP(g.currentAmount, { showSuffix: false })}</td>
                  <td class="num tabular">${formatPercentageCL(g.progressPercentage)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    </section>
  `;
}
