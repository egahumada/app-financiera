import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { INCOME_CONCEPTS } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';

export function renderIngresosView({ activePeriod, incomes, summary }) {
  const activeConcepts = INCOME_CONCEPTS.filter(
    (concept) => (summary.incomeByConcept[concept]?.count || 0) > 0
  );

  return `
    <section class="card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Ingresos · ${escapeHtml(activePeriod?.label || '')}</h1>
          <p class="section-subtitle">Sueldo líquido variable e ingresos reales del período</p>
        </div>
      </div>

      <div style="margin-top: 12px;">
        <div class="kpi-label">Total de ingresos del período</div>
        <div class="hero-amount tabular" style="color: var(--success); margin: 4px 0;" data-testid="incomes-total">
          ${formatCLP(summary.totalIncome)}
        </div>
        <p class="field-hint">
          Cada mes es independiente: tu sueldo del mes anterior nunca se copia automáticamente como ingreso confirmado.
        </p>
      </div>

      ${
        activeConcepts.length > 0
          ? `
        <div class="filter-pills" style="margin-top: 12px;">
          ${activeConcepts
            .map(
              (c) => `
            <span class="badge badge-primary tabular">
              ${escapeHtml(c)}: ${formatCLP(summary.incomeByConcept[c].total, { showSuffix: false })}
            </span>
          `
            )
            .join('')}
        </div>
      `
          : ''
      }
    </section>

    <button class="btn btn-primary btn-block" type="button" data-action="open-add-income" data-testid="btn-new-income">
      + Registrar ingreso
    </button>

    ${
      incomes.length === 0
        ? `
      <div class="empty-card">
        <h3>Sin ingresos registrados en ${escapeHtml(activePeriod?.label || 'este mes')}</h3>
        <p>Registra tu sueldo líquido, horas extras, turnos nocturnos, aguinaldos, bonos u otros ingresos.</p>
      </div>
    `
        : `
      <div class="item-list" data-testid="incomes-list">
        ${incomes
          .map(
            (inc) => `
          <article class="item-card" data-income-id="${escapeHtml(inc.id)}">
            <div class="item-top">
              <div>
                <h3 class="item-title">${escapeHtml(inc.concept)}</h3>
                <div class="item-meta">
                  <span class="badge badge-paid">Confirmado</span>
                  <span>Fecha: ${formatDateCL(inc.income_date)}</span>
                </div>
              </div>
              <div class="item-amount tabular" style="color: var(--success);">
                ${formatCLP(inc.amount)}
              </div>
            </div>
            ${inc.description ? `<p class="item-desc">${escapeHtml(inc.description)}</p>` : ''}
            <div class="item-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-action="edit-income" data-income-id="${escapeHtml(inc.id)}">
                Editar
              </button>
              <button class="btn btn-danger-outline btn-sm" type="button" data-action="delete-income" data-income-id="${escapeHtml(inc.id)}">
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
