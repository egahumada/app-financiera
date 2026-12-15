import { getSupabaseConfig, saveRuntimeSupabaseConfig } from './config.js';
import { IndexedDBAdapter } from './data/indexeddb-adapter.js';
import { FinanceRepository } from './data/repository.js';
import { SupabaseClient } from './data/supabase-client.js';
import {
  getCurrentMonthKey,
  getNextMonthKey,
  getPreviousMonthKey,
} from './domain/dates.js';
import { buildReportCSV, buildReportXLSX } from './domain/export.js';
import {
  SAVINGS_MOVEMENT_TYPES,
  buildFinancialReport,
} from './domain/finance.js';
import {
  openAccountModal,
  openBillModal,
  openBudgetModal,
  openDebtModal,
  openExpenseModal,
  openIncomeModal,
  openMonthModal,
  openPayBillModal,
  openPayDebtModal,
  openSavingsGoalModal,
  openSavingsMovementModal,
} from './ui/modals.js';
import { showToast } from './ui/toast.js';
import { renderAhorroView } from './ui/views/ahorro.js';
import { renderCalendarioView } from './ui/views/calendario.js';
import { renderCuentasView } from './ui/views/cuentas.js';
import { renderDeudasView } from './ui/views/deudas.js';
import { renderGastosView } from './ui/views/gastos.js';
import { renderHistorialView } from './ui/views/historial.js';
import { renderInformesView } from './ui/views/informes.js';
import { renderIngresosView } from './ui/views/ingresos.js';
import { renderInicioView } from './ui/views/inicio.js';
import { renderPresupuestoView } from './ui/views/presupuesto.js';
import { renderProyeccionView } from './ui/views/proyeccion.js';

const initialMonthKey = getCurrentMonthKey();

const uiState = {
  tab: 'inicio',
  planTab: 'deudas',
  billFilter: 'all',
  expenseCategoryFilter: 'all',
  debtFilter: 'active',
  expandedDebtId: null,
  expandedGoalId: null,
  calendarMonthKey: initialMonthKey,
  calendarSelectedDate: null,
  calendarFilter: 'all',
  projectionMonthKey: initialMonthKey,
  projectionCarryOver: true,
  projectionIncludeBudgets: true,
  reportMode: 'monthly',
  reportMonthKey: initialMonthKey,
  reportYear: Number(initialMonthKey.slice(0, 4)),
  historyFilters: {
    month: 'all',
    year: 'all',
    category: 'all',
    type: 'all',
    query: '',
  },
  expandedHistoryPeriodId: null,
  state: null,
};

const config = getSupabaseConfig();
const supabase = new SupabaseClient({
  url: config.SUPABASE_URL,
  anonKey: config.SUPABASE_ANON_KEY,
});
supabase.restoreSession();

const storage = new IndexedDBAdapter();
const repo = new FinanceRepository({ storage, supabase });

// Exponer solo para diagnóstico/pruebas automatizadas en entorno controlado
if (typeof window !== 'undefined') {
  window.__MCF_APP__ = {
    repo,
    getState: () => uiState.state,
  };
}

function updateHeader() {
  const monthLabel = document.getElementById('active-month-label');
  if (monthLabel) {
    monthLabel.textContent = uiState.state?.activePeriod?.label || 'Sin período';
  }

  const dot = document.getElementById('account-status-dot');
  if (dot) {
    const cloud = uiState.state?.cloudStatus;
    dot.className = 'account-dot';
    if (cloud?.state === 'synced') {
      dot.classList.add('is-online');
    } else if (cloud?.state === 'error' || cloud?.state === 'unauthenticated') {
      dot.classList.add('is-warning');
    }
  }
}

function updateNav() {
  const effectiveTab =
    ['deudas', 'ahorro', 'calendario', 'proyeccion', 'informes'].includes(uiState.tab)
      ? 'planificacion'
      : uiState.tab;

  document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
    const isActive = btn.dataset.tab === effectiveTab;
    btn.classList.toggle('is-active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function renderActiveView({ preserveSearchFocus = false } = {}) {
  const main = document.getElementById('app-main');
  if (!main || !uiState.state) return;

  const activeEl = document.activeElement;
  const searchSelStart =
    preserveSearchFocus && activeEl?.id === 'history-search' ? activeEl.selectionStart : null;
  const searchSelEnd =
    preserveSearchFocus && activeEl?.id === 'history-search' ? activeEl.selectionEnd : null;

  updateHeader();
  updateNav();

  const {
    activePeriod,
    periods,
    incomes,
    expenses,
    categoryBudgets,
    bills,
    templates,
    allIncomes,
    allExpenses,
    allBills,
    allBudgets,
    debts,
    debtPayments,
    debtSummary,
    savingsGoals,
    savingsMovements,
    savingsSummary,
    movements,
    periodComparison,
    summary,
    allPeriodSummaries,
    cloudStatus,
  } = uiState.state;

  const activePlanView =
    uiState.tab === 'planificacion'
      ? uiState.planTab
      : ['deudas', 'ahorro', 'calendario', 'proyeccion', 'informes'].includes(uiState.tab)
      ? uiState.tab
      : null;

  if (uiState.tab === 'inicio') {
    main.innerHTML = renderInicioView({
      activePeriod,
      bills,
      summary,
      categoryBudgets,
      periodComparison,
      debtSummary,
      savingsSummary,
      cloudStatus,
    });
  } else if (uiState.tab === 'ingresos') {
    main.innerHTML = renderIngresosView({ activePeriod, incomes, summary });
  } else if (uiState.tab === 'gastos') {
    main.innerHTML = renderGastosView({
      activePeriod,
      expenses,
      summary,
      expenseCategoryFilter: uiState.expenseCategoryFilter,
    });
  } else if (uiState.tab === 'cuentas') {
    main.innerHTML = renderCuentasView({
      activePeriod,
      bills,
      summary,
      billFilter: uiState.billFilter,
    });
  } else if (uiState.tab === 'presupuesto') {
    main.innerHTML = renderPresupuestoView({
      activePeriod,
      categoryBudgets,
      periods,
    });
  } else if (uiState.tab === 'historial') {
    main.innerHTML = renderHistorialView({
      activePeriod,
      allPeriodSummaries,
      movements,
      expandedHistoryPeriodId: uiState.expandedHistoryPeriodId,
      historyFilters: uiState.historyFilters,
    });
    if (preserveSearchFocus) {
      const searchInput = document.getElementById('history-search');
      if (searchInput) {
        searchInput.focus();
        if (searchSelStart !== null && searchSelEnd !== null) {
          searchInput.setSelectionRange(searchSelStart, searchSelEnd);
        }
      }
    }
  } else if (activePlanView === 'deudas') {
    main.innerHTML = renderDeudasView({
      debtSummary,
      debtFilter: uiState.debtFilter,
      expandedDebtId: uiState.expandedDebtId,
    });
  } else if (activePlanView === 'ahorro') {
    main.innerHTML = renderAhorroView({
      savingsSummary,
      expandedGoalId: uiState.expandedGoalId,
    });
  } else if (activePlanView === 'calendario') {
    main.innerHTML = renderCalendarioView({
      monthKey: uiState.calendarMonthKey,
      selectedDate: uiState.calendarSelectedDate,
      calendarFilter: uiState.calendarFilter,
      periods,
      allIncomes,
      allBills,
      templates,
      allExpenses,
      debts,
      debtPayments,
      savingsMovements,
      savingsGoals,
    });
  } else if (activePlanView === 'proyeccion') {
    main.innerHTML = renderProyeccionView({
      targetMonthKey: uiState.projectionMonthKey,
      carryOverBalance: uiState.projectionCarryOver,
      includeBudgetRemaining: uiState.projectionIncludeBudgets,
      periods,
      allIncomes,
      allBills,
      templates,
      allExpenses,
      allBudgets,
      debts,
      debtPayments,
      savingsMovements,
    });
  } else if (activePlanView === 'informes') {
    main.innerHTML = renderInformesView({
      reportMode: uiState.reportMode,
      reportMonthKey: uiState.reportMonthKey,
      reportYear: uiState.reportYear,
      periods,
      allIncomes,
      allExpenses,
      allBills,
      debts,
      debtPayments,
      savingsGoals,
      savingsMovements,
    });
  }
}

async function refreshAndRender() {
  uiState.state = await repo.getState();
  renderActiveView();
}

async function handleAction(target) {
  const action = target.dataset.action;
  if (!action || !uiState.state) return;

  const { activePeriod, incomes, bills, periods, debts, savingsGoals, cloudStatus } = uiState.state;

  try {
    if (action === 'go-tab') {
      uiState.tab = target.dataset.tab || 'inicio';
      renderActiveView();
      return;
    }

    if (action === 'go-plan-tab') {
      uiState.tab = 'planificacion';
      uiState.planTab = target.dataset.planTab || 'deudas';
      renderActiveView();
      return;
    }

    if (action === 'set-bill-filter') {
      uiState.billFilter = target.dataset.filter || 'all';
      renderActiveView();
      return;
    }

    if (action === 'set-expense-filter') {
      uiState.expenseCategoryFilter = target.dataset.category || 'all';
      renderActiveView();
      return;
    }

    if (action === 'reset-history-filters') {
      uiState.historyFilters = {
        month: 'all',
        year: 'all',
        category: 'all',
        type: 'all',
        query: '',
      };
      renderActiveView();
      return;
    }

    // ------------------------------------------------------------------------
    // DEUDAS (ETAPA 3)
    // ------------------------------------------------------------------------
    if (action === 'set-debt-filter') {
      uiState.debtFilter = target.dataset.filter || 'active';
      renderActiveView();
      return;
    }

    if (action === 'toggle-debt-history') {
      const debtId = target.dataset.debtId;
      uiState.expandedDebtId = uiState.expandedDebtId === debtId ? null : debtId;
      renderActiveView();
      return;
    }

    if (action === 'open-add-debt') {
      openDebtModal({
        onSubmit: async (payload) => {
          await repo.addDebt(payload);
          await refreshAndRender();
          showToast('Deuda registrada correctamente.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-debt') {
      const debt = debts.find((d) => d.id === target.dataset.debtId);
      if (!debt) return;
      openDebtModal({
        debt,
        onSubmit: async (payload) => {
          await repo.updateDebt(debt.id, payload);
          await refreshAndRender();
          showToast('Deuda actualizada.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'pay-debt') {
      const debt = debts.find((d) => d.id === target.dataset.debtId);
      if (!debt) return;
      openPayDebtModal({
        debt,
        onSubmit: async (payload) => {
          await repo.payDebt(debt.id, payload);
          uiState.expandedDebtId = debt.id;
          await refreshAndRender();
          showToast('Pago de deuda registrado.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'close-debt') {
      const debt = debts.find((d) => d.id === target.dataset.debtId);
      if (!debt) return;
      if (!confirm(`¿Cerrar la deuda "${debt.institution} · ${debt.description}"?`)) return;
      await repo.closeDebt(debt.id);
      await refreshAndRender();
      showToast('Deuda marcada como cerrada.', { type: 'info' });
      return;
    }

    if (action === 'reopen-debt') {
      const debt = debts.find((d) => d.id === target.dataset.debtId);
      if (!debt) return;
      await repo.reopenDebt(debt.id);
      await refreshAndRender();
      showToast('Deuda reabierta.', { type: 'info' });
      return;
    }

    if (action === 'delete-debt-payment') {
      const paymentId = target.dataset.paymentId;
      if (!paymentId) return;
      if (!confirm('¿Eliminar este pago de deuda y recalcular el saldo pendiente?')) return;
      await repo.deleteDebtPayment(paymentId);
      await refreshAndRender();
      showToast('Pago de deuda eliminado y saldo recalculado.', { type: 'info' });
      return;
    }

    if (action === 'delete-debt') {
      const debt = debts.find((d) => d.id === target.dataset.debtId);
      if (!debt) return;
      if (!confirm(`¿Eliminar la deuda "${debt.institution} · ${debt.description}" y todo su historial?`)) return;
      await repo.deleteDebt(debt.id);
      await refreshAndRender();
      showToast('Deuda eliminada.', { type: 'info' });
      return;
    }

    // ------------------------------------------------------------------------
    // METAS DE AHORRO (ETAPA 3)
    // ------------------------------------------------------------------------
    if (action === 'toggle-goal-history') {
      const goalId = target.dataset.goalId;
      uiState.expandedGoalId = uiState.expandedGoalId === goalId ? null : goalId;
      renderActiveView();
      return;
    }

    if (action === 'open-add-goal') {
      openSavingsGoalModal({
        onSubmit: async (payload) => {
          await repo.addSavingsGoal(payload);
          await refreshAndRender();
          showToast('Meta de ahorro creada.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-goal') {
      const goal = savingsGoals.find((g) => g.id === target.dataset.goalId);
      if (!goal) return;
      openSavingsGoalModal({
        goal,
        onSubmit: async (payload) => {
          await repo.updateSavingsGoal(goal.id, payload);
          await refreshAndRender();
          showToast('Meta de ahorro actualizada.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'add-goal-deposit' || action === 'add-goal-withdrawal') {
      const goal = savingsGoals.find((g) => g.id === target.dataset.goalId);
      if (!goal) return;
      const movementType =
        action === 'add-goal-withdrawal'
          ? SAVINGS_MOVEMENT_TYPES.WITHDRAWAL
          : SAVINGS_MOVEMENT_TYPES.DEPOSIT;
      openSavingsMovementModal({
        goal,
        movementType,
        onSubmit: async (payload) => {
          await repo.addSavingsMovement(goal.id, payload);
          uiState.expandedGoalId = goal.id;
          await refreshAndRender();
          showToast(
            movementType === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL
              ? 'Retiro registrado.'
              : 'Aporte registrado en tu meta.',
            { type: 'success' }
          );
        },
      });
      return;
    }

    if (action === 'delete-savings-movement') {
      const movementId = target.dataset.movementId;
      if (!movementId) return;
      if (!confirm('¿Eliminar este movimiento de ahorro?')) return;
      await repo.deleteSavingsMovement(movementId);
      await refreshAndRender();
      showToast('Movimiento de ahorro eliminado.', { type: 'info' });
      return;
    }

    if (action === 'delete-goal') {
      const goal = savingsGoals.find((g) => g.id === target.dataset.goalId);
      if (!goal) return;
      if (!confirm(`¿Eliminar la meta "${goal.name}" y todos sus movimientos?`)) return;
      await repo.deleteSavingsGoal(goal.id);
      await refreshAndRender();
      showToast('Meta de ahorro eliminada.', { type: 'info' });
      return;
    }

    // ------------------------------------------------------------------------
    // CALENDARIO Y PROYECCIÓN (ETAPA 3)
    // ------------------------------------------------------------------------
    if (action === 'calendar-prev-month') {
      uiState.calendarMonthKey = getPreviousMonthKey(uiState.calendarMonthKey);
      uiState.calendarSelectedDate = null;
      renderActiveView();
      return;
    }

    if (action === 'calendar-next-month') {
      uiState.calendarMonthKey = getNextMonthKey(uiState.calendarMonthKey);
      uiState.calendarSelectedDate = null;
      renderActiveView();
      return;
    }

    if (action === 'select-calendar-day') {
      const dateStr = target.dataset.date;
      uiState.calendarSelectedDate =
        uiState.calendarSelectedDate === dateStr ? null : dateStr;
      renderActiveView();
      return;
    }

    if (action === 'clear-calendar-day') {
      uiState.calendarSelectedDate = null;
      renderActiveView();
      return;
    }

    if (action === 'set-calendar-filter') {
      uiState.calendarFilter = target.dataset.filter || 'all';
      renderActiveView();
      return;
    }

    if (action === 'projection-prev-month') {
      uiState.projectionMonthKey = getPreviousMonthKey(uiState.projectionMonthKey);
      renderActiveView();
      return;
    }

    if (action === 'projection-next-month') {
      uiState.projectionMonthKey = getNextMonthKey(uiState.projectionMonthKey);
      renderActiveView();
      return;
    }

    // ------------------------------------------------------------------------
    // EXPORTACIÓN DE INFORMES (ETAPA 3)
    // ------------------------------------------------------------------------
    if (action === 'export-report-csv' || action === 'export-report-xlsx') {
      const report = buildFinancialReport({
        mode: uiState.reportMode,
        monthKey: uiState.reportMonthKey,
        year: uiState.reportYear,
        periods,
        incomes: uiState.state.allIncomes,
        expenses: uiState.state.allExpenses,
        bills: uiState.state.allBills,
        debts,
        debtPayments: uiState.state.debtPayments,
        savingsGoals,
        savingsMovements: uiState.state.savingsMovements,
      });

      const slug = uiState.reportMode === 'annual' ? `${report.year}` : report.monthKey;
      if (action === 'export-report-csv') {
        const csv = buildReportCSV(report);
        triggerBlobDownload(
          new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
          `informe-financiero-${slug}.csv`
        );
        showToast('Informe CSV exportado.', { type: 'success' });
      } else {
        const xlsxBytes = buildReportXLSX(report);
        triggerBlobDownload(
          new Blob([xlsxBytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          `informe-financiero-${slug}.xlsx`
        );
        showToast('Informe Excel (.xlsx) exportado.', { type: 'success' });
      }
      return;
    }

    // ------------------------------------------------------------------------
    // ETAPAS 1 Y 2 (GASTOS, PRESUPUESTOS, INGRESOS, CUENTAS, MESES, CUENTA)
    // ------------------------------------------------------------------------
    if (action === 'open-add-expense') {
      openExpenseModal({
        activePeriod,
        onSubmit: async (payload) => {
          await repo.addExpense(payload);
          await refreshAndRender();
          showToast('Gasto registrado correctamente.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-expense') {
      const expense = await repo.storage.getByKey('expenses', target.dataset.expenseId);
      if (!expense) return;
      openExpenseModal({
        activePeriod,
        expense,
        onSubmit: async (payload) => {
          await repo.updateExpense(expense.id, payload);
          await refreshAndRender();
          showToast('Gasto actualizado.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'delete-expense') {
      const expense = await repo.storage.getByKey('expenses', target.dataset.expenseId);
      if (!expense) return;
      if (!confirm(`¿Eliminar el gasto "${expense.description}"?`)) return;
      await repo.deleteExpense(expense.id);
      await refreshAndRender();
      showToast('Gasto eliminado.', { type: 'info' });
      return;
    }

    if (action === 'edit-budget') {
      const category = target.dataset.category;
      const item = uiState.state.categoryBudgets?.items?.find((i) => i.category === category);
      const currentBudget = uiState.state.budgets?.find((b) => b.category === category) || null;
      openBudgetModal({
        category,
        currentBudget,
        spentAmount: item?.spentAmount || 0,
        onSubmit: async ({ category: cat, budgetAmount }) => {
          await repo.setCategoryBudget({
            periodId: activePeriod.id,
            category: cat,
            budgetAmount,
          });
          await refreshAndRender();
          showToast(`Presupuesto de ${cat} guardado.`, { type: 'success' });
        },
        onDelete: async (budgetId) => {
          await repo.deleteCategoryBudget(budgetId);
          await refreshAndRender();
          showToast(`Límite de ${category} eliminado.`, { type: 'info' });
        },
      });
      return;
    }

    if (action === 'copy-prev-budgets') {
      const count = await repo.copyPreviousMonthBudgets({ targetPeriodId: activePeriod.id });
      await refreshAndRender();
      showToast(`Se copiaron ${count} presupuestos del mes anterior.`, { type: 'success' });
      return;
    }

    if (action === 'open-add-income') {
      openIncomeModal({
        activePeriod,
        onSubmit: async (payload) => {
          await repo.addIncome({ periodId: activePeriod.id, ...payload });
          await refreshAndRender();
          showToast('Ingreso registrado correctamente.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-income') {
      const income =
        incomes.find((i) => i.id === target.dataset.incomeId) ||
        (await repo.storage.getByKey('incomes', target.dataset.incomeId));
      if (!income) return;
      openIncomeModal({
        activePeriod,
        income,
        onSubmit: async (payload) => {
          await repo.updateIncome(income.id, payload);
          await refreshAndRender();
          showToast('Ingreso actualizado.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'delete-income') {
      const income =
        incomes.find((i) => i.id === target.dataset.incomeId) ||
        (await repo.storage.getByKey('incomes', target.dataset.incomeId));
      if (!income) return;
      if (!confirm(`¿Eliminar el ingreso "${income.concept}"?`)) return;
      await repo.deleteIncome(income.id);
      await refreshAndRender();
      showToast('Ingreso eliminado.', { type: 'info' });
      return;
    }

    if (action === 'open-add-bill') {
      openBillModal({
        activePeriod,
        onSubmit: async (payload) => {
          await repo.addBill({ periodId: activePeriod.id, ...payload });
          await refreshAndRender();
          showToast('Cuenta creada correctamente.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-bill') {
      const bill = bills.find((b) => b.id === target.dataset.billId);
      if (!bill) return;
      openBillModal({
        activePeriod,
        bill,
        onSubmit: async (payload, options) => {
          await repo.updateBill(bill.id, payload, options);
          await refreshAndRender();
          showToast('Cuenta actualizada.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'delete-bill') {
      const bill = bills.find((b) => b.id === target.dataset.billId);
      if (!bill) return;
      if (!confirm(`¿Eliminar la cuenta "${bill.name}" de este mes?`)) return;
      await repo.deleteBill(bill.id);
      await refreshAndRender();
      showToast('Cuenta eliminada.', { type: 'info' });
      return;
    }

    if (action === 'pay-bill') {
      const bill =
        bills.find((b) => b.id === target.dataset.billId) ||
        (await repo.storage.getByKey('bill_instances', target.dataset.billId));
      if (!bill) return;
      openPayBillModal({
        bill,
        onSubmit: async ({ paidAmount, paidDate, note }) => {
          await repo.payBill(bill.id, { paidAmount, paidDate, note });
          await refreshAndRender();
          showToast(`Pago registrado para "${bill.name}".`, { type: 'success' });
        },
      });
      return;
    }

    if (action === 'unpay-bill') {
      const bill =
        bills.find((b) => b.id === target.dataset.billId) ||
        (await repo.storage.getByKey('bill_instances', target.dataset.billId));
      if (!bill) return;
      if (!confirm(`¿Revertir el pago de "${bill.name}" y volverla a pendiente?`)) return;
      await repo.unpayBill(bill.id);
      await refreshAndRender();
      showToast('Pago revertido a pendiente.', { type: 'info' });
      return;
    }

    if (action === 'load-sample-bills') {
      const result = await repo.loadSampleBills({ periodId: activePeriod.id });
      await refreshAndRender();
      if (result.addedBills > 0) {
        showToast(`Se cargaron ${result.addedBills} cuentas de ejemplo.`, { type: 'success' });
      } else {
        showToast('Todas las cuentas de ejemplo ya están en este mes.', { type: 'info' });
      }
      return;
    }

    if (action === 'open-new-month') {
      openMonthModal({
        periods,
        activePeriod,
        onSelectPeriod: async (periodId) => {
          await repo.setActivePeriod(periodId);
          const selected = periods.find((p) => p.id === periodId);
          if (selected) {
            uiState.calendarMonthKey = selected.month_key;
            uiState.projectionMonthKey = selected.month_key;
            uiState.reportMonthKey = selected.month_key;
          }
          await refreshAndRender();
          showToast('Período cambiado.', { type: 'info' });
        },
        onCreatePeriod: async (monthKey, options) => {
          const res = await repo.createPeriod(monthKey, options);
          uiState.expandedHistoryPeriodId = res.period.id;
          uiState.calendarMonthKey = res.period.month_key;
          uiState.projectionMonthKey = res.period.month_key;
          uiState.reportMonthKey = res.period.month_key;
          await refreshAndRender();
          if (res.created) {
            showToast(
              `Mes creado con ${res.generatedBillsCount} cuentas recurrentes.`,
              { type: 'success' }
            );
          } else {
            showToast('Ese mes ya existía; se abrió el período guardado.', { type: 'info' });
          }
        },
      });
      return;
    }

    if (action === 'toggle-history-detail') {
      const periodId = target.dataset.periodId;
      uiState.expandedHistoryPeriodId =
        uiState.expandedHistoryPeriodId === periodId ? null : periodId;
      renderActiveView();
      return;
    }

    if (action === 'switch-period') {
      const periodId = target.dataset.periodId;
      await repo.setActivePeriod(periodId);
      uiState.tab = 'inicio';
      await refreshAndRender();
      showToast(`Mes activo: ${uiState.state.activePeriod?.label}`, { type: 'success' });
      return;
    }

    if (action === 'open-account-modal') {
      openAccountModal({
        config: getSupabaseConfig(),
        cloudStatus,
        onSaveConfig: async (cfg) => {
          const next = saveRuntimeSupabaseConfig(cfg);
          supabase.configure({ url: next.SUPABASE_URL, anonKey: next.SUPABASE_ANON_KEY });
          await refreshAndRender();
          showToast('Configuración de Supabase guardada.', { type: 'success' });
        },
        onSignIn: async ({ email, password }) => {
          await supabase.signInWithPassword({ email, password });
          await repo.syncWithSupabase();
          await refreshAndRender();
          showToast('Sesión iniciada y datos sincronizados.', { type: 'success' });
        },
        onSignUp: async ({ email, password }) => {
          const res = await supabase.signUp({ email, password });
          if (res.requiresEmailConfirmation) {
            showToast('Cuenta creada. Revisa tu correo para confirmarla.', { type: 'info' });
          } else {
            await repo.syncWithSupabase();
            await refreshAndRender();
            showToast('Cuenta creada y sincronizada.', { type: 'success' });
          }
        },
        onSignOut: async () => {
          await supabase.signOut();
          await refreshAndRender();
          showToast('Sesión cerrada. Sigues operando en modo local.', { type: 'info' });
        },
        onSyncNow: async () => {
          await repo.syncWithSupabase();
          await refreshAndRender();
          showToast('Sincronización con Supabase completada.', { type: 'success' });
        },
        onExportBackup: async () => {
          const json = await repo.exportBackupJSON();
          triggerBlobDownload(
            new Blob([json], { type: 'application/json' }),
            `respaldo-finanzas-${uiState.state.activePeriod?.month_key || 'actual'}.json`
          );
          showToast('Respaldo JSON descargado.', { type: 'success' });
        },
      });
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || 'Ocurrió un error al procesar la acción.', { type: 'error' });
  }
}

function bindEvents() {
  document.getElementById('bottom-nav')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.nav-item');
    if (!btn) return;
    uiState.tab = btn.dataset.tab || 'inicio';
    renderActiveView();
  });

  document.getElementById('month-switcher-btn')?.addEventListener('click', () => {
    const dummy = { dataset: { action: 'open-new-month' } };
    handleAction(dummy);
  });

  document.getElementById('account-header-btn')?.addEventListener('click', () => {
    const dummy = { dataset: { action: 'open-account-modal' } };
    handleAction(dummy);
  });

  const appMain = document.getElementById('app-main');
  appMain?.addEventListener('click', (event) => {
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    handleAction(actionEl);
  });

  appMain?.addEventListener('input', (event) => {
    const filterKey = event.target?.dataset?.historyFilter;
    if (filterKey === 'query') {
      uiState.historyFilters.query = event.target.value;
      renderActiveView({ preserveSearchFocus: true });
    }
  });

  appMain?.addEventListener('change', (event) => {
    const filterKey = event.target?.dataset?.historyFilter;
    if (filterKey && filterKey !== 'query') {
      uiState.historyFilters[filterKey] = event.target.value;
      renderActiveView();
      return;
    }

    const projCtrl = event.target?.dataset?.projectionControl;
    if (projCtrl === 'monthKey' && event.target.value) {
      uiState.projectionMonthKey = event.target.value;
      renderActiveView();
      return;
    }
    if (projCtrl === 'carryOverBalance') {
      uiState.projectionCarryOver = Boolean(event.target.checked);
      renderActiveView();
      return;
    }
    if (projCtrl === 'includeBudgetRemaining') {
      uiState.projectionIncludeBudgets = Boolean(event.target.checked);
      renderActiveView();
      return;
    }

    const reportFilter = event.target?.dataset?.reportFilter;
    if (reportFilter === 'mode') {
      uiState.reportMode = event.target.value;
      renderActiveView();
      return;
    }
    if (reportFilter === 'monthKey' && event.target.value) {
      uiState.reportMonthKey = event.target.value;
      renderActiveView();
      return;
    }
    if (reportFilter === 'year' && event.target.value) {
      uiState.reportYear = Number(event.target.value);
      renderActiveView();
    }
  });
}

async function bootstrap() {
  bindEvents();
  uiState.state = await repo.init({ seedSamplesOnFirstRun: true });
  if (uiState.state?.activePeriod?.month_key) {
    uiState.calendarMonthKey = uiState.state.activePeriod.month_key;
    uiState.projectionMonthKey = uiState.state.activePeriod.month_key;
    uiState.reportMonthKey = uiState.state.activePeriod.month_key;
    uiState.reportYear = uiState.state.activePeriod.year;
  }
  renderActiveView();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignorar si el navegador restringe SW en entorno de pruebas
    });
  }
}

bootstrap().catch((err) => {
  console.error('Error al inicializar la aplicación:', err);
  const main = document.getElementById('app-main');
  if (main) {
    main.innerHTML = `
      <div class="alert-banner is-danger">
        <p class="alert-title">No se pudo iniciar la aplicación</p>
        <p class="alert-text">${err.message || 'Error inesperado.'}</p>
      </div>
    `;
  }
});
