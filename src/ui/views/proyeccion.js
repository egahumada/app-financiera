import { formatCLP } from '../../domain/currency.js';
import { calculateAvailabilityHorizon } from '../../domain/automation.js';
import { calculateFinancialProjection } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderProyeccionView({
  targetMonthKey,
  carryOverBalance = true,
  includeBudgetRemaining = true,
  activePeriod = null,
  periods,
  allIncomes,
  allBills,
  templates,
  allExpenses,
  allBudgets,
  debts,
  debtPayments,
  savingsMovements,
  recurringRules = [],
  recurringOccurrences = [],
}) {
  const availability = calculateAvailabilityHorizon({
    activePeriod,
    periods,
    allIncomes,
    allExpenses,
    allBills,
    billTemplates: templates,
    debts,
    debtPayments,
    savingsMovements,
    recurringRules,
    recurringOccurrences,
  });

  const projection = calculateFinancialProjection({
    targetMonthKey,
    periods,
    incomes: allIncomes,
    bills: allBills,
    billTemplates: templates,
    expenses: allExpenses,
    categoryBudgets: allBudgets,
    debts,
    debtPayments,
    savingsMovements,
    carryOverBalance,
    includeBudgetRemaining,
    horizonMonths: 6,
  });

  const sel = projection.selected;
  const real = sel.realBreakdown;
  const est = sel.estimatedBreakdown;

  return `
    ${renderPlanSubnav('proyeccion')}

    <section class="card" data-testid="projection-controls-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Proyección Financiera</h1>
          <p class="section-subtitle">Saldo proyectado al fin de mes diferenciando valores reales vs estimados</p>
        </div>
      </div>

      <div class="calendar-nav-row" style="margin-top: 12px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="projection-prev-month" data-testid="projection-prev">
          ← Anterior
        </button>
        <div class="field" style="flex: 1; max-width: 220px;">
          <input
            id="projection-month-input"
            type="month"
            value="${escapeHtml(sel.monthKey)}"
            data-projection-control="monthKey"
            aria-label="Seleccionar mes a proyectar"
          />
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="projection-next-month" data-testid="projection-next">
          Siguiente →
        </button>
      </div>

      <div class="form-stack" style="margin-top: 10px; gap: 8px;">
        <label class="checkbox-row">
          <input
            type="checkbox"
            data-projection-control="carryOverBalance"
            ${carryOverBalance ? 'checked' : ''}
          />
          <span>Considerar saldo inicial arrastrado de meses anteriores</span>
        </label>
        <label class="checkbox-row">
          <input
            type="checkbox"
            data-projection-control="includeBudgetRemaining"
            ${includeBudgetRemaining ? 'checked' : ''}
          />
          <span>Incluir remanente de presupuestos por categoría como gasto estimado</span>
        </label>
      </div>
    </section>

    <section class="card hero-card ${sel.isDeficit ? 'is-deficit' : !sel.hasIncomeRegistered ? 'is-pending' : ''}" data-testid="projection-hero">
      <div class="hero-eyebrow">Saldo proyectado al fin de ${escapeHtml(sel.label)}</div>
      <div class="hero-amount tabular" data-testid="projected-closing-balance">
        ${formatCLP(sel.projectedClosingBalance)}
      </div>
      <p class="hero-caption">
        Saldo inicial (${formatCLP(sel.openingBalance)}) + resultado proyectado del mes (${sel.netMonthResult >= 0 ? '+' : ''}${formatCLP(sel.netMonthResult)}).
      </p>
    </section>

    ${
      !sel.hasIncomeRegistered
        ? `
      <div class="alert-banner is-warning" data-testid="projection-no-income-banner">
        <p class="alert-title">Sin ingresos registrados para ${escapeHtml(sel.label)}</p>
        <p class="alert-text">
          La proyección nunca inventa ni asume un sueldo fijo. Se consideran únicamente los ingresos reales que registres para cada mes.
        </p>
      </div>
    `
        : ''
    }

    <section class="card" data-testid="projection-breakdown">
      <h2 class="section-title" style="margin-bottom: 10px;">Detalle de cálculo: Real vs Estimado</h2>

      <div style="overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Concepto</th>
              <th>Tipo</th>
              <th class="num">Monto</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Saldo inicial del período</td>
              <td><span class="badge badge-neutral">Base</span></td>
              <td class="num tabular">${formatCLP(sel.openingBalance, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Ingresos confirmados (fecha ≤ hoy)</td>
              <td><span class="badge badge-paid">Real</span></td>
              <td class="num tabular" style="color: var(--success);">+${formatCLP(real.confirmedIncome, { showSuffix: false })}</td>
            </tr>
            ${
              real.registeredFutureIncome > 0
                ? `
              <tr>
                <td>Ingresos registrados con fecha futura</td>
                <td><span class="badge badge-primary">Real prog.</span></td>
                <td class="num tabular" style="color: var(--success);">+${formatCLP(real.registeredFutureIncome, { showSuffix: false })}</td>
              </tr>
            `
                : ''
            }
            <tr>
              <td>Cuentas ya pagadas</td>
              <td><span class="badge badge-paid">Real</span></td>
              <td class="num tabular">-${formatCLP(real.paidBills, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Gastos diarios registrados</td>
              <td><span class="badge badge-paid">Real</span></td>
              <td class="num tabular">-${formatCLP(real.expenses, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Cuotas de deudas pagadas</td>
              <td><span class="badge badge-paid">Real</span></td>
              <td class="num tabular">-${formatCLP(real.debtPayments, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Aportes netos a metas de ahorro</td>
              <td><span class="badge badge-paid">Real</span></td>
              <td class="num tabular">${real.savingsNet >= 0 ? '-' : '+'}${formatCLP(Math.abs(real.savingsNet), { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>${sel.periodExists ? 'Cuentas pendientes / vencidas' : 'Cuentas recurrentes (plantillas)'}</td>
              <td><span class="badge badge-pending">Estimado</span></td>
              <td class="num tabular" style="color: var(--warning);">-${formatCLP(est.pendingBills, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Cuotas de deuda por vencer</td>
              <td><span class="badge badge-pending">Estimado</span></td>
              <td class="num tabular" style="color: var(--warning);">-${formatCLP(est.pendingDebtInstallments, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td>Remanente de presupuestos por categoría</td>
              <td><span class="badge badge-pending">Estimado</span></td>
              <td class="num tabular" style="color: var(--warning);">-${formatCLP(est.remainingBudgets, { showSuffix: false })}</td>
            </tr>
            <tr>
              <td><strong>Saldo proyectado fin de mes</strong></td>
              <td><span class="badge ${sel.isDeficit ? 'badge-overdue' : 'badge-primary'}">Proyección</span></td>
              <td class="num tabular" style="color: ${sel.isDeficit ? 'var(--danger)' : 'var(--success)'};">
                <strong>${formatCLP(sel.projectedClosingBalance)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card" data-testid="availability-horizon-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Disponibilidad a 30, 60 y 90 días</h2>
          <p class="section-subtitle">Saldo real actual separado de ingresos y gastos previstos (incluye recurrentes)</p>
        </div>
      </div>

      <div class="history-stat" style="margin-top: 10px;">
        <span>Saldo real confirmado hoy (${escapeHtml(availability.periodLabel)})</span>
        <strong class="tabular" style="font-size: 1.08rem; color: ${availability.realBalance < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="availability-real-balance">
          ${formatCLP(availability.realBalance)}
        </strong>
      </div>

      <div style="margin-top: 10px; overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Horizonte</th>
              <th class="num">Ing. previstos</th>
              <th class="num">Gastos prev.</th>
              <th class="num">Proyectado</th>
            </tr>
          </thead>
          <tbody>
            ${availability.horizons
              .map(
                (h) => `
              <tr data-horizon-days="${h.days}">
                <td><strong>${h.days} días</strong></td>
                <td class="num tabular" style="color: var(--success);">+${formatCLP(h.expectedIncome, { showSuffix: false })}</td>
                <td class="num tabular" style="color: var(--warning);">-${formatCLP(h.expectedExpenses, { showSuffix: false })}</td>
                <td class="num tabular" style="color: ${h.isDeficit ? 'var(--danger)' : 'var(--success)'};">
                  <strong>${formatCLP(h.projectedBalance, { showSuffix: false })}</strong>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card" data-testid="projection-future-table">
      <div class="section-header">
        <div>
          <h2 class="section-title">Proyección próximos 6 meses</h2>
          <p class="section-subtitle">Compromisos recurrentes y cuotas de deuda activas hasta liquidarse</p>
        </div>
      </div>

      <div style="margin-top: 10px; overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th class="num">Saldo inic.</th>
              <th class="num">Ingresos</th>
              <th class="num">Real</th>
              <th class="num">Estimado</th>
              <th class="num">Proyectado</th>
            </tr>
          </thead>
          <tbody>
            ${projection.futureTimeline
              .map(
                (m) => `
              <tr>
                <td>
                  <strong>${escapeHtml(m.label)}</strong>
                  ${!m.hasIncomeRegistered ? '<small style="display:block; color:var(--text-soft);">Sin sueldo reg.</small>' : ''}
                </td>
                <td class="num tabular">${formatCLP(m.openingBalance, { showSuffix: false })}</td>
                <td class="num tabular" style="color: var(--success);">${formatCLP(m.realBreakdown.totalIncome, { showSuffix: false })}</td>
                <td class="num tabular">${formatCLP(m.realBreakdown.totalRealOutflows, { showSuffix: false })}</td>
                <td class="num tabular" style="color: var(--warning);">${formatCLP(m.estimatedBreakdown.totalEstimatedOutflows, { showSuffix: false })}</td>
                <td class="num tabular" style="color: ${m.isDeficit ? 'var(--danger)' : 'var(--success)'};">
                  <strong>${formatCLP(m.projectedClosingBalance, { showSuffix: false })}</strong>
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
