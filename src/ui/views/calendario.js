import { formatCLP } from '../../domain/currency.js';
import { formatDateCL } from '../../domain/dates.js';
import { buildFinancialCalendar } from '../../domain/finance.js';
import { escapeHtml } from '../utils.js';
import { renderPlanSubnav } from './plan-nav.js';

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const EVENT_STATUS_META = {
  paid: { label: 'Realizado', badgeClass: 'badge-paid' },
  confirmed: { label: 'Confirmado', badgeClass: 'badge-paid' },
  expected: { label: 'Esperado', badgeClass: 'badge-primary' },
  pending: { label: 'Pendiente', badgeClass: 'badge-pending' },
  overdue: { label: 'Vencido', badgeClass: 'badge-overdue' },
};

export function renderCalendarioView({
  monthKey,
  selectedDate = null,
  calendarFilter = 'all',
  periods,
  allIncomes,
  allBills,
  templates,
  allExpenses,
  debts,
  debtPayments,
  savingsMovements,
  savingsGoals,
}) {
  const calendar = buildFinancialCalendar({
    monthKey,
    periods,
    incomes: allIncomes,
    bills: allBills,
    billTemplates: templates,
    expenses: allExpenses,
    debts,
    debtPayments,
    savingsMovements,
    savingsGoals,
  });

  const filterEvent = (ev) => {
    if (calendarFilter === 'pending') return !ev.isPaid && ev.eventType !== 'income';
    if (calendarFilter === 'paid') return ev.isPaid && ev.eventType !== 'income';
    if (calendarFilter === 'income') return ev.eventType === 'income';
    return true;
  };

  const filteredEvents = calendar.events.filter(filterEvent);
  const activeDayIso =
    selectedDate && selectedDate.startsWith(`${monthKey}-`) ? selectedDate : null;
  const selectedDayEvents = activeDayIso
    ? (calendar.daysMap[activeDayIso] || []).filter(filterEvent)
    : [];

  return `
    ${renderPlanSubnav('calendario')}

    <section class="card" data-testid="calendar-header-card">
      <div class="section-header">
        <div>
          <h1 class="section-title">Calendario Financiero</h1>
          <p class="section-subtitle">Vencimientos de cuentas, cuotas de deudas e ingresos del mes</p>
        </div>
      </div>

      <div class="calendar-nav-row" style="margin-top: 12px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="calendar-prev-month" data-testid="calendar-prev">
          ← Anterior
        </button>
        <div class="calendar-month-label" data-testid="calendar-month-label">
          ${escapeHtml(calendar.label)}
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="calendar-next-month" data-testid="calendar-next">
          Siguiente →
        </button>
      </div>

      <div class="history-summary-grid" style="margin-top: 12px;">
        <div class="history-stat">
          <span>Ingresos registrados</span>
          <strong class="tabular" style="color: var(--success);">${formatCLP(calendar.totals.totalExpectedIncome)}</strong>
        </div>
        <div class="history-stat">
          <span>Compromisos pagados</span>
          <strong class="tabular" style="color: var(--success);">${formatCLP(calendar.totals.totalPaidCommitments)}</strong>
        </div>
        <div class="history-stat">
          <span>Por vencer / pendientes</span>
          <strong class="tabular" style="color: var(--warning);">${formatCLP(calendar.totals.totalPendingCommitments)}</strong>
        </div>
        <div class="history-stat">
          <span>Vencidos</span>
          <strong class="tabular" style="color: ${calendar.totals.overdueCount > 0 ? 'var(--danger)' : 'var(--text)'};">
            ${calendar.totals.overdueCount} ${calendar.totals.overdueCount === 1 ? 'vencimiento' : 'vencimientos'}
          </strong>
        </div>
      </div>
    </section>

    ${
      calendar.upcomingDueItems.length > 0
        ? `
      <div class="alert-banner ${calendar.totals.overdueCount > 0 ? 'is-danger' : 'is-warning'}" data-testid="calendar-upcoming-banner">
        <p class="alert-title">Próximos vencimientos y pendientes (${calendar.upcomingDueItems.length})</p>
        <p class="alert-text">
          ${calendar.upcomingDueItems
            .slice(0, 4)
            .map(
              (ev) =>
                `${formatDateCL(ev.date)}: <strong>${escapeHtml(ev.title)}</strong> (${formatCLP(ev.amount, { showSuffix: false })}${ev.status === 'overdue' ? ' · Vencido' : ''})`
            )
            .join(' · ')}
        </p>
      </div>
    `
        : ''
    }

    <section class="card">
      <div class="calendar-grid-head">
        ${WEEKDAYS.map((w) => `<div>${w}</div>`).join('')}
      </div>
      <div class="calendar-grid" data-testid="calendar-grid">
        ${Array.from({ length: calendar.leadingEmptyDays }, () => `<div class="calendar-cell is-empty"></div>`).join('')}
        ${calendar.days
          .map((d) => {
            const isSelected = activeDayIso === d.date;
            return `
              <button
                type="button"
                class="calendar-cell ${d.isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''} ${d.hasOverdue ? 'has-overdue' : d.hasPending ? 'has-pending' : ''}"
                data-action="select-calendar-day"
                data-date="${d.date}"
              >
                <span class="calendar-day-num tabular">${d.day}</span>
                <span class="calendar-dots" aria-hidden="true">
                  ${d.hasIncome ? '<span class="cal-dot is-income"></span>' : ''}
                  ${d.hasOverdue ? '<span class="cal-dot is-overdue"></span>' : ''}
                  ${d.hasPending ? '<span class="cal-dot is-pending"></span>' : ''}
                  ${d.hasPaid ? '<span class="cal-dot is-paid"></span>' : ''}
                </span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="calendar-legend">
        <span><span class="cal-dot is-income"></span> Ingreso</span>
        <span><span class="cal-dot is-paid"></span> Pagado</span>
        <span><span class="cal-dot is-pending"></span> Pendiente</span>
        <span><span class="cal-dot is-overdue"></span> Vencido</span>
      </div>
    </section>

    ${
      activeDayIso
        ? `
      <section class="card" data-testid="calendar-selected-day">
        <div class="section-header">
          <div>
            <h2 class="section-title">Movimientos del ${formatDateCL(activeDayIso)}</h2>
          </div>
          <button type="button" class="btn btn-soft btn-sm" data-action="clear-calendar-day">Ver todo el mes</button>
        </div>
        ${
          selectedDayEvents.length === 0
            ? '<p class="field-hint" style="margin-top: 8px;">Sin movimientos ni vencimientos en esta fecha.</p>'
            : renderCalendarEventRows(selectedDayEvents)
        }
      </section>
    `
        : ''
    }

    <div class="filter-pills" role="tablist" aria-label="Filtrar eventos del calendario">
      <button class="pill-btn ${calendarFilter === 'all' ? 'is-active' : ''}" type="button" data-action="set-calendar-filter" data-filter="all">
        Todos (${calendar.events.length})
      </button>
      <button class="pill-btn ${calendarFilter === 'pending' ? 'is-active' : ''}" type="button" data-action="set-calendar-filter" data-filter="pending">
        Pendientes
      </button>
      <button class="pill-btn ${calendarFilter === 'paid' ? 'is-active' : ''}" type="button" data-action="set-calendar-filter" data-filter="paid">
        Pagados
      </button>
      <button class="pill-btn ${calendarFilter === 'income' ? 'is-active' : ''}" type="button" data-action="set-calendar-filter" data-filter="income">
        Ingresos
      </button>
    </div>

    <section class="card" data-testid="calendar-agenda-list">
      <h2 class="section-title" style="margin-bottom: 10px;">Agenda de ${escapeHtml(calendar.label)}</h2>
      ${
        filteredEvents.length === 0
          ? '<p class="field-hint">No hay eventos registrados para este filtro en el mes seleccionado.</p>'
          : renderCalendarEventRows(filteredEvents)
      }
    </section>
  `;
}

function renderCalendarEventRows(events) {
  return `
    <div class="item-list" style="margin-top: 8px;">
      ${events
        .map((ev) => {
          const meta = EVENT_STATUS_META[ev.status] || EVENT_STATUS_META.pending;
          const isPositive = ev.sign > 0;
          return `
            <article class="item-card ${ev.isPaid ? 'is-paid' : ev.status === 'overdue' ? 'is-overdue' : 'is-pending'}">
              <div class="item-top">
                <div>
                  <h3 class="item-title">${escapeHtml(ev.title)}</h3>
                  <div class="item-meta">
                    <span class="badge ${meta.badgeClass}">${meta.label}</span>
                    <span class="badge badge-neutral">${escapeHtml(ev.typeLabel)}</span>
                    ${ev.isEstimated ? '<span class="badge badge-primary">Estimado</span>' : ''}
                    <span>${formatDateCL(ev.date)}</span>
                  </div>
                </div>
                <div class="item-amount tabular" style="color: ${isPositive ? 'var(--success)' : 'var(--text)'};">
                  ${isPositive ? '+' : '-'}${formatCLP(ev.amount)}
                </div>
              </div>
              ${ev.subtitle ? `<p class="item-desc">${escapeHtml(ev.subtitle)}</p>` : ''}
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}
