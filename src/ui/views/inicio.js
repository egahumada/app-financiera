import { formatCLP, formatPercentageCL } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import {
  BILL_STATUS,
  BILL_STATUS_LABELS,
  BILL_TYPE_LABELS,
  getEffectiveBillStatus,
} from '../../domain/finance.js';
import { renderCharacterSprite } from '../character.js';
import { escapeHtml } from '../utils.js';

function formatDeltaText(comparison, { invertPolarity = false } = {}) {
  if (!comparison) return '';
  const { delta, percentage } = comparison;
  if (delta === 0) return '<span class="field-hint">Sin variación vs mes anterior</span>';
  const sign = delta > 0 ? '+' : '';
  const pctStr = percentage !== null ? ` (${sign}${formatPercentageCL(percentage)})` : '';
  let cls = delta > 0 ? 'delta-positive' : 'delta-negative';
  if (invertPolarity) {
    cls = delta > 0 ? 'delta-up' : 'delta-down';
  }
  return `<span class="${cls} tabular">${sign}${formatCLP(delta)}${pctStr} vs mes anterior</span>`;
}

export function renderInicioView({
  activePeriod,
  bills,
  summary,
  categoryBudgets,
  periodComparison,
  debtSummary,
  savingsSummary,
  pendingOccurrencesCount = 0,
  cloudStatus,
}) {
  const heroClass = !summary.hasConfiguredIncome
    ? 'is-pending'
    : summary.isDeficit
    ? 'is-deficit'
    : '';

  const pctNum = summary.committedPercentage ?? 0;
  const clampedWidth = Math.max(0, Math.min(100, pctNum));

  const orderedBills = [...bills].sort((a, b) => {
    const sa = getEffectiveBillStatus(a);
    const sb = getEffectiveBillStatus(b);
    const rank = { overdue: 0, pending: 1, paid: 2 };
    if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
    return a.due_date.localeCompare(b.due_date);
  });

  const alerts = categoryBudgets?.alerts || [];
  const expenseCategories = summary.expenseByCategory || [];
  const prevComp = periodComparison;

  let cloudBannerHtml = '';
  if (cloudStatus?.state === 'not_configured') {
    cloudBannerHtml = `
      <div class="alert-banner is-info" role="status" data-testid="cloud-status-banner">
        <p class="alert-title">Almacenamiento local (Supabase no configurado)</p>
        <p class="alert-text">
          La conexión real con Supabase todavía no está configurada. Configúrala desde el botón de cuenta para sincronizar en la nube.
        </p>
      </div>
    `;
  } else if (cloudStatus?.state === 'unauthenticated') {
    cloudBannerHtml = `
      <div class="alert-banner is-info" role="status" data-testid="cloud-status-banner">
        <p class="alert-title">Modo local · Sincronización en pausa</p>
        <p class="alert-text">
          Supabase está configurado, pero aún no inicias sesión. Inicia sesión desde el botón superior para sincronizar tus datos entre dispositivos.
        </p>
      </div>
    `;
  } else if (cloudStatus?.state === 'error') {
    cloudBannerHtml = `
      <div class="alert-banner is-warning" role="status" data-testid="cloud-status-banner">
        <p class="alert-title">Sincronización Supabase pendiente</p>
        <p class="alert-text">${escapeHtml(cloudStatus.lastSyncError || 'No se pudo sincronizar con Supabase.')}</p>
      </div>
    `;
  }

  return `
    <section class="card hero-card ${heroClass}" data-testid="hero-summary">
      <div class="hero-eyebrow">Dinero disponible · ${escapeHtml(activePeriod?.label || '')}</div>
      <div class="hero-amount tabular" data-testid="available-money">
        ${formatCLP(summary.availableMoney)}
      </div>
      <p class="hero-caption">
        ${
          !summary.hasConfiguredIncome
            ? 'Presupuesto pendiente de configurar: registra tus ingresos reales de este mes.'
            : summary.isDeficit
            ? `Déficit de ${formatCLP(summary.deficitAmount)}: tus compromisos y gastos superan tus ingresos.`
            : summary.totalExpenses > 0
            ? `Ingresos (${formatCLP(summary.totalIncome)}) menos cuentas (${formatCLP(summary.totalCommitments)}) y gastos (${formatCLP(summary.totalExpenses)}).`
            : `Ingresos (${formatCLP(summary.totalIncome)}) menos compromisos del período (${formatCLP(summary.totalCommitments)}).`
        }
      </p>

      <div class="hero-progress-wrap">
        <div class="hero-progress-head">
          <span>Ingreso comprometido + gastado</span>
          <strong class="tabular" data-testid="committed-percentage">${
            summary.hasConfiguredIncome ? formatPercentageCL(summary.committedPercentage) : 'Sin ingresos'
          }</strong>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width: ${summary.hasConfiguredIncome ? clampedWidth : 0}%"></div>
        </div>
      </div>
    </section>

    <section class="card hero-card-anime" data-testid="inicio-character-card">
      <div class="companion-row">
        ${renderCharacterSprite({
          state:
            summary.isDeficit || alerts.length > 0 || summary.overdueCount > 0
              ? 'worried'
              : !summary.hasConfiguredIncome
              ? 'thinking'
              : summary.paidCount > 0 && summary.pendingCount === 0
              ? 'celebrating'
              : 'greeting',
          heightPx: 108,
          testId: 'inicio-character-sprite',
        })}
        <div class="companion-copy">
          <div class="item-meta">
            <span class="badge badge-primary">Asistente Personal</span>
            ${pendingOccurrencesCount > 0 ? `<span class="badge badge-pending">${pendingOccurrencesCount} recurrentes pend.</span>` : ''}
          </div>
          <strong style="font-size: 0.96rem;">
            ${
              summary.isDeficit
                ? 'Atención: este mes presenta déficit'
                : alerts.length > 0
                ? `Tienes ${alerts.length} ${alerts.length === 1 ? 'alerta activa' : 'alertas activas'}`
                : !summary.hasConfiguredIncome
                ? 'Configura tus ingresos reales del período'
                : '¡Tus finanzas van bajo control!'
            }
          </strong>
          <p class="field-hint">
            ${
              cloudStatus?.authenticated
                ? `Sesión protegida (${escapeHtml(cloudStatus.userEmail || '')})`
                : 'Modo local activo · Configura patrón o Passkey para mayor seguridad.'
            }
          </p>
          <div style="margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary btn-xs" data-action="go-tab" data-tab="asistente" data-testid="btn-inicio-asistente">
              Asistente financiero
            </button>
            <button type="button" class="btn btn-soft btn-xs" data-action="go-tab" data-tab="seguridad">
              Seguridad y bloqueo
            </button>
            <button type="button" class="btn btn-secondary btn-xs" data-action="go-tab" data-tab="analisis">
              Análisis inteligente
            </button>
          </div>
        </div>
      </div>
    </section>

    ${cloudBannerHtml}

    ${
      !summary.hasConfiguredIncome
        ? `
      <div class="alert-banner is-warning" role="status" data-testid="pending-budget-banner">
        <p class="alert-title">Presupuesto pendiente de configurar</p>
        <p class="alert-text">
          Aún no has ingresado tu sueldo líquido u otros ingresos para ${escapeHtml(activePeriod?.label || 'este mes')}.
          La aplicación no inventa sueldos ni copia automáticamente el mes anterior.
        </p>
        <div>
          <button class="btn btn-primary btn-sm" type="button" data-action="open-add-income">
            + Registrar primer ingreso
          </button>
        </div>
      </div>
    `
        : ''
    }

    ${
      summary.hasConfiguredIncome && summary.isDeficit
        ? `
      <div class="alert-banner is-danger" role="alert" data-testid="deficit-banner">
        <p class="alert-title">Déficit detectado en el período</p>
        <p class="alert-text">
          Tus cuentas y gastos suman ${formatCLP(summary.totalOutflows)}, superando tus ingresos por
          <strong>${formatCLP(summary.deficitAmount)}</strong>.
        </p>
      </div>
    `
        : ''
    }

    ${
      alerts.length > 0
        ? `
      <div class="alert-banner ${alerts.some((a) => a.alertLevel === 'exceeded') ? 'is-danger' : 'is-warning'}" role="alert" data-testid="inicio-budget-alerts">
        <p class="alert-title">Alertas de presupuesto (${alerts.length})</p>
        <p class="alert-text">
          ${alerts
            .slice(0, 3)
            .map((a) =>
              a.alertLevel === 'exceeded'
                ? `${escapeHtml(a.category)} superado (${formatPercentageCL(a.usagePercentage)})`
                : `${escapeHtml(a.category)} al ${formatPercentageCL(a.usagePercentage)}`
            )
            .join(' · ')}
        </p>
        <div>
          <button class="btn btn-secondary btn-sm" type="button" data-action="go-tab" data-tab="presupuesto">
            Revisar presupuestos
          </button>
        </div>
      </div>
    `
        : ''
    }

    <div class="action-row-3">
      <button class="btn btn-primary" type="button" data-action="open-add-income" data-testid="btn-add-income">
        + Agregar ingreso
      </button>
      <button class="btn btn-primary" type="button" data-action="open-add-expense" data-testid="btn-add-expense">
        + Registrar gasto
      </button>
      <button class="btn btn-secondary" type="button" data-action="open-add-bill" data-testid="btn-add-bill">
        + Crear cuenta
      </button>
    </div>

    <section class="kpi-grid" aria-label="Indicadores financieros del mes">
      <div class="kpi-card">
        <span class="kpi-label">Total ingresos del mes</span>
        <strong class="kpi-value tabular is-success" data-testid="kpi-total-income">${formatCLP(summary.totalIncome)}</strong>
        <span class="kpi-sub">${summary.incomeCount} ${summary.incomeCount === 1 ? 'registro' : 'registros'}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Gastos registrados</span>
        <strong class="kpi-value tabular is-danger" data-testid="kpi-total-expenses">${formatCLP(summary.totalExpenses)}</strong>
        <span class="kpi-sub">${summary.expenseCount} ${summary.expenseCount === 1 ? 'movimiento' : 'movimientos'}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total cuentas del mes</span>
        <strong class="kpi-value tabular" data-testid="kpi-total-bills">${formatCLP(summary.totalCommitments)}</strong>
        <span class="kpi-sub">Presupuestado: ${formatCLP(summary.totalBudgetedBills)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Cuentas pagadas</span>
        <strong class="kpi-value tabular is-success" data-testid="kpi-paid-bills">${summary.paidCount} ${summary.paidCount === 1 ? 'cuenta' : 'cuentas'}</strong>
        <span class="kpi-sub">Pagado real: ${formatCLP(summary.totalPaid)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Cuentas pendientes</span>
        <strong class="kpi-value tabular ${summary.pendingCount > 0 ? 'is-warning' : ''}" data-testid="kpi-pending-bills">${summary.pendingCount} ${summary.pendingCount === 1 ? 'cuenta' : 'cuentas'}</strong>
        <span class="kpi-sub">Por pagar: ${formatCLP(summary.totalPending)}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total efectivamente pagado</span>
        <strong class="kpi-value tabular" data-testid="kpi-total-paid">${formatCLP(summary.totalPaid)}</strong>
        <span class="kpi-sub">Cuentas confirmadas</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total egresos período</span>
        <strong class="kpi-value tabular" data-testid="kpi-total-outflows">${formatCLP(summary.totalOutflows)}</strong>
        <span class="kpi-sub">Cuentas + gastos</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Dinero disponible</span>
        <strong class="kpi-value tabular ${summary.isDeficit ? 'is-danger' : 'is-success'}" data-testid="kpi-available">${formatCLP(summary.availableMoney)}</strong>
        <span class="kpi-sub">${summary.isDeficit ? 'Saldo en déficit' : 'Saldo disponible del mes'}</span>
      </div>
    </section>

    <section class="card" data-testid="expense-distribution">
      <div class="section-header">
        <div>
          <h2 class="section-title">Distribución de gastos por categoría</h2>
          <p class="section-subtitle">Movimientos registrados en ${escapeHtml(activePeriod?.label || 'este período')}</p>
        </div>
        <button class="btn btn-soft btn-sm" type="button" data-action="go-tab" data-tab="gastos">
          Ir a Gastos
        </button>
      </div>

      ${
        expenseCategories.length === 0
          ? '<p class="field-hint" style="margin-top: 10px;">Aún no registras gastos en este período.</p>'
          : `
        <div class="category-bars">
          ${expenseCategories
            .map(
              (item) => `
            <div class="category-bar-row">
              <div class="category-bar-head">
                <span><strong>${escapeHtml(item.category)}</strong> (${item.count})</span>
                <span class="tabular">${formatCLP(item.total)} · ${formatPercentageCL(item.percentage)}</span>
              </div>
              <div class="category-bar-track" aria-hidden="true">
                <div class="category-bar-fill" style="width: ${Math.max(2, Math.min(100, item.percentage))}%"></div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
      }
    </section>

    ${
      prevComp && prevComp.recentPeriods.length > 0
        ? `
      <section class="card" data-testid="period-comparison">
        <div class="section-header">
          <div>
            <h2 class="section-title">Comparación con meses anteriores</h2>
            <p class="section-subtitle">
              ${
                prevComp.previous
                  ? `Comparando ${escapeHtml(prevComp.current.period.label)} vs ${escapeHtml(prevComp.previous.period.label)}`
                  : 'Crea o registra otro mes para comparar evolución mensual'
              }
            </p>
          </div>
        </div>

        ${
          prevComp.previous
            ? `
          <div class="comparison-grid">
            <div class="history-stat">
              <span>Ingresos</span>
              <strong class="tabular">${formatCLP(prevComp.current.summary.totalIncome)}</strong>
              <div>${formatDeltaText(prevComp.incomeComparison)}</div>
            </div>
            <div class="history-stat">
              <span>Gastos diarios</span>
              <strong class="tabular">${formatCLP(prevComp.current.summary.totalExpenses)}</strong>
              <div>${formatDeltaText(prevComp.expensesComparison, { invertPolarity: true })}</div>
            </div>
            <div class="history-stat">
              <span>Egresos + cuentas</span>
              <strong class="tabular">${formatCLP(prevComp.current.summary.totalOutflows)}</strong>
              <div>${formatDeltaText(prevComp.outflowsComparison, { invertPolarity: true })}</div>
            </div>
            <div class="history-stat">
              <span>Saldo disponible</span>
              <strong class="tabular">${formatCLP(prevComp.current.summary.availableMoney)}</strong>
              <div>${formatDeltaText(prevComp.availableComparison)}</div>
            </div>
          </div>
        `
            : ''
        }

        <div style="margin-top: 10px; overflow-x: auto;">
          <table class="detail-table">
            <thead>
              <tr>
                <th>Mes</th>
                <th class="num">Ingresos</th>
                <th class="num">Gastos</th>
                <th class="num">Disponible</th>
              </tr>
            </thead>
            <tbody>
              ${prevComp.recentPeriods
                .map(
                  (item) => `
                <tr>
                  <td>${escapeHtml(item.period.label)}</td>
                  <td class="num tabular">${formatCLP(item.summary.totalIncome, { showSuffix: false })}</td>
                  <td class="num tabular">${formatCLP(item.summary.totalExpenses + item.summary.totalCommitments, { showSuffix: false })}</td>
                  <td class="num tabular" style="color: ${item.summary.isDeficit ? 'var(--danger)' : 'var(--success)'};">${formatCLP(item.summary.availableMoney, { showSuffix: false })}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `
        : ''
    }

    <div class="section-header">
      <div>
        <h2 class="section-title">Cuentas de ${escapeHtml(activePeriod?.label || 'este mes')}</h2>
        <p class="section-subtitle">Cada cuenta pendiente compromete saldo una sola vez al pagarse.</p>
      </div>
      <button class="btn btn-soft btn-sm" type="button" data-action="go-tab" data-tab="cuentas">
        Ver todas
      </button>
    </div>

    ${
      orderedBills.length === 0
        ? `
      <div class="empty-card">
        <h3>Sin cuentas registradas este mes</h3>
        <p>Puedes cargar las 9 cuentas de ejemplo (Mercadería, Dividendo, Servicios, etc.) o crear una cuenta manual.</p>
        <button class="btn btn-primary btn-sm" type="button" data-action="load-sample-bills">
          Cargar cuentas de ejemplo
        </button>
      </div>
    `
        : `
      <div class="item-list" data-testid="inicio-bills-list">
        ${orderedBills
          .map((bill) => {
            const status = getEffectiveBillStatus(bill);
            const isPaid = status === BILL_STATUS.PAID;
            const amountToShow = isPaid ? bill.paid_amount ?? bill.budgeted_amount : bill.budgeted_amount;
            return `
              <article class="item-card is-${status}" data-bill-id="${escapeHtml(bill.id)}">
                <div class="item-top">
                  <div>
                    <h3 class="item-title">${escapeHtml(bill.name)}</h3>
                    <div class="item-meta">
                      <span class="badge badge-${status}">${BILL_STATUS_LABELS[status]}</span>
                      <span class="badge badge-neutral">${BILL_TYPE_LABELS[bill.bill_type] || 'Fija'}</span>
                      <span>Vence: ${formatDateCL(bill.due_date)}</span>
                    </div>
                  </div>
                  <div class="item-amount tabular">
                    ${formatCLP(amountToShow)}
                  </div>
                </div>
                ${
                  !isPaid
                    ? `
                  <div class="item-actions">
                    <button class="btn btn-success btn-sm" type="button" data-action="pay-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Marcar pagada
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" data-action="edit-bill" data-bill-id="${escapeHtml(bill.id)}">
                      Editar
                    </button>
                  </div>
                `
                    : `
                  <div class="item-meta">
                    <span>Pagada el ${formatDateCL(bill.paid_date)} · Presupuestado: ${formatCLP(bill.budgeted_amount)}</span>
                  </div>
                `
                }
              </article>
            `;
          })
          .join('')}
      </div>
    `
    }

    <section class="card" data-testid="inicio-planning-card">
      <div class="section-header">
        <div>
          <h2 class="section-title">Planificación financiera</h2>
          <p class="section-subtitle">Deudas, metas de ahorro, calendario, proyección e informes</p>
        </div>
        <button class="btn btn-soft btn-sm" type="button" data-action="go-plan-tab" data-plan-tab="deudas">
          Abrir
        </button>
      </div>

      <div class="history-summary-grid" style="margin-top: 10px;">
        <div class="history-stat">
          <span>Deuda pendiente (${debtSummary?.activeCount || 0})</span>
          <strong class="tabular" style="color: ${(debtSummary?.totalRemainingBalance || 0) > 0 ? 'var(--danger)' : 'var(--text)'};">
            ${formatCLP(debtSummary?.totalRemainingBalance || 0)}
          </strong>
        </div>
        <div class="history-stat">
          <span>Ahorro acumulado (${savingsSummary?.goalCount || 0})</span>
          <strong class="tabular" style="color: var(--success);">
            ${formatCLP(savingsSummary?.totalSavedAmount || 0)}
          </strong>
        </div>
      </div>

      <div class="filter-pills" style="margin-top: 10px;">
        <button type="button" class="pill-btn" data-action="go-tab" data-tab="analisis">Análisis inteligente</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="recurrentes">Recurrentes${pendingOccurrencesCount > 0 ? ` (${pendingOccurrencesCount})` : ''}</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="deudas">Deudas</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="ahorro">Ahorro</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="calendario">Calendario</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="proyeccion">Proyección</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="cierres">Cierres</button>
        <button type="button" class="pill-btn" data-action="go-plan-tab" data-plan-tab="informes">Informes</button>
      </div>
    </section>
  `;
}
