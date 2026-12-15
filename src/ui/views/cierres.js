import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

export function renderCierresView({
  periods = [],
  activePeriod = null,
  monthlyClosures = [],
  selectedClosureMonthKey = null,
}) {
  const targetMk = selectedClosureMonthKey || monthlyClosures[0]?.month_key || activePeriod?.month_key;
  const currentClosure =
    monthlyClosures.find((c) => c.month_key === targetMk) || monthlyClosures[0] || null;
  const s = currentClosure?.snapshot || null;

  return `
    ${renderPlanSubnav('cierres')}

    <section class="card" data-testid="closures-controls-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Cierre Mensual Automático</h1>
          <p class="section-subtitle">Resúmenes reproducibles de cada período sin alterar movimientos históricos</p>
        </div>
      </div>

      <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 12px;">
        <div class="field">
          <label for="closure-period-select">Período</label>
          <select id="closure-period-select" data-closure-control="monthKey">
            ${periods
              .map(
                (p) => `
              <option value="${escapeHtml(p.month_key)}" ${p.month_key === targetMk ? 'selected' : ''}>
                ${escapeHtml(p.label)}
              </option>
            `
              )
              .join('')}
          </select>
        </div>
        <div class="field" style="justify-content: flex-end;">
          <button type="button" class="btn btn-primary btn-sm" data-action="generate-closure" data-month-key="${escapeHtml(targetMk || '')}" data-testid="btn-generate-closure">
            ${currentClosure ? 'Actualizar resumen' : 'Generar cierre mensual'}
          </button>
        </div>
      </div>
    </section>

    ${
      !s
        ? `
      <div class="empty-card" data-testid="closures-empty">
        <h3>Aún no se ha generado el cierre para este mes</h3>
        <p>Presiona "Generar cierre mensual" para obtener una instantánea reproducible de ingresos, gastos, ahorro, presupuestos excedidos y compromisos pendientes.</p>
      </div>
    `
        : `
      <section class="card" data-testid="closure-detail-card">
        <div class="section-header">
          <div>
            <h2 class="section-title">Resumen de cierre · ${escapeHtml(s.label)}</h2>
            <p class="section-subtitle">
              ${currentClosure.is_auto_generated ? 'Cierre automático' : 'Cierre manual'} · Generado el ${formatDateCL(s.generatedAt)}
            </p>
          </div>
          <div class="action-row" style="gap: 6px;">
            <button type="button" class="btn btn-secondary btn-xs" data-action="export-closure-csv" data-month-key="${escapeHtml(s.monthKey)}" data-testid="btn-export-closure-csv">
              CSV
            </button>
            <button type="button" class="btn btn-soft btn-xs" data-action="export-closure-xlsx" data-month-key="${escapeHtml(s.monthKey)}" data-testid="btn-export-closure-xlsx">
              Excel
            </button>
          </div>
        </div>

        <div class="history-summary-grid" style="margin-top: 12px;">
          <div class="history-stat">
            <span>Total ingresos</span>
            <strong class="tabular" style="color: var(--success);" data-testid="closure-total-income">${formatCLP(s.totalIncome)}</strong>
          </div>
          <div class="history-stat">
            <span>Total gastos y cuentas</span>
            <strong class="tabular" style="color: var(--danger);">${formatCLP(s.totalExpensesAndCommitments)}</strong>
          </div>
          <div class="history-stat">
            <span>Diferencia ingresos - gastos</span>
            <strong class="tabular" style="color: ${s.incomeMinusExpenses < 0 ? 'var(--danger)' : 'var(--success)'};" data-testid="closure-diff">${formatCLP(s.incomeMinusExpenses)}</strong>
          </div>
          <div class="history-stat">
            <span>Ahorro del período</span>
            <strong class="tabular" style="color: var(--primary-ink);">${formatCLP(s.netSavings)} (${s.monthlySavingsRate !== null ? formatPercentageCL(s.monthlySavingsRate) : '—'})</strong>
          </div>
        </div>

        ${
          s.previousMonthComparison
            ? `
          <div class="alert-banner is-info" style="margin-top: 10px;">
            <p class="alert-title">Comparación vs ${escapeHtml(s.previousMonthComparison.previousLabel)}</p>
            <p class="alert-text">
              Ingresos: ${s.previousMonthComparison.incomeDelta >= 0 ? '+' : ''}${formatCLP(s.previousMonthComparison.incomeDelta)} ·
              Gastos diarios: ${s.previousMonthComparison.expensesDelta >= 0 ? '+' : ''}${formatCLP(s.previousMonthComparison.expensesDelta)} ·
              Disponible: ${s.previousMonthComparison.availableDelta >= 0 ? '+' : ''}${formatCLP(s.previousMonthComparison.availableDelta)}
            </p>
          </div>
        `
            : ''
        }

        <div style="margin-top: 12px;">
          <h3 style="margin: 0 0 6px; font-size: 0.92rem;">Gastos por categoría</h3>
          ${
            !s.expenseByCategory?.length
              ? '<p class="field-hint">Sin gastos registrados en este período.</p>'
              : `
            <div class="category-bars">
              ${s.expenseByCategory
                .map(
                  (c) => `
                <div class="category-bar-row">
                  <div class="category-bar-head">
                    <span><strong>${escapeHtml(c.category)}</strong></span>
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
        </div>

        ${
          s.exceededBudgets?.length > 0
            ? `
          <div style="margin-top: 12px;">
            <h3 style="margin: 0 0 6px; font-size: 0.92rem; color: var(--danger);">Presupuestos excedidos (${s.exceededBudgets.length})</h3>
            <div class="item-list">
              ${s.exceededBudgets
                .map(
                  (b) => `
                <div class="alert-banner is-danger">
                  <p class="alert-title">${escapeHtml(b.category)} (${formatPercentageCL(b.usagePercentage)})</p>
                  <p class="alert-text">Presupuestado: ${formatCLP(b.budgetAmount)} · Gastado: ${formatCLP(b.spentAmount)} (Exceso: ${formatCLP(b.excessAmount)})</p>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }

        <div style="margin-top: 12px;">
          <h3 style="margin: 0 0 6px; font-size: 0.92rem;">Deudas y compromisos pendientes</h3>
          <div class="history-summary-grid">
            <div class="history-stat">
              <span>Cuentas pendientes (${s.pendingBills?.length || 0})</span>
              <strong class="tabular">${formatCLP(s.totalPendingBillsAmount || 0)}</strong>
            </div>
            <div class="history-stat">
              <span>Saldo deudas activas (${s.pendingDebts?.length || 0})</span>
              <strong class="tabular">${formatCLP(s.totalPendingDebtBalance || 0)}</strong>
            </div>
          </div>
        </div>
      </section>
    `
    }

    ${
      monthlyClosures.length > 0
        ? `
      <section class="card" data-testid="closures-history-list">
        <h2 class="section-title" style="margin-bottom: 8px;">Historial de cierres guardados (${monthlyClosures.length})</h2>
        <div class="item-list">
          ${monthlyClosures
            .map(
              (c) => `
            <article class="item-card">
              <div class="item-top">
                <div>
                  <h3 class="item-title">${escapeHtml(c.label)}</h3>
                  <div class="item-meta">
                    <span class="badge badge-neutral">${c.is_auto_generated ? 'Automático' : 'Manual'}</span>
                    <span>Cerrado: ${formatDateCL(c.closed_at)}</span>
                  </div>
                </div>
                <div class="item-amount tabular" style="color: ${c.snapshot.incomeMinusExpenses < 0 ? 'var(--danger)' : 'var(--success)'};">
                  ${formatCLP(c.snapshot.incomeMinusExpenses)}
                </div>
              </div>
              <div class="item-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="select-closure-month" data-month-key="${escapeHtml(c.month_key)}">
                  Consultar resumen
                </button>
              </div>
            </article>
          `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }
  `;
}
