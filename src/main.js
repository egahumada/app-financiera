import { getSupabaseConfig, saveRuntimeSupabaseConfig } from './config.js';
import { IndexedDBAdapter } from './data/indexeddb-adapter.js';
import { FinanceRepository } from './data/repository.js';
import { SupabaseClient } from './data/supabase-client.js';
import {
  openAccountModal,
  openBillModal,
  openBudgetModal,
  openExpenseModal,
  openIncomeModal,
  openMonthModal,
  openPayBillModal,
} from './ui/modals.js';
import { showToast } from './ui/toast.js';
import { renderCuentasView } from './ui/views/cuentas.js';
import { renderGastosView } from './ui/views/gastos.js';
import { renderHistorialView } from './ui/views/historial.js';
import { renderIngresosView } from './ui/views/ingresos.js';
import { renderInicioView } from './ui/views/inicio.js';
import { renderPresupuestoView } from './ui/views/presupuesto.js';

const uiState = {
  tab: 'inicio',
  billFilter: 'all',
  expenseCategoryFilter: 'all',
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
  document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
    const isActive = btn.dataset.tab === uiState.tab;
    btn.classList.toggle('is-active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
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
    movements,
    periodComparison,
    summary,
    allPeriodSummaries,
    cloudStatus,
  } = uiState.state;

  if (uiState.tab === 'inicio') {
    main.innerHTML = renderInicioView({
      activePeriod,
      bills,
      summary,
      categoryBudgets,
      periodComparison,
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
  }
}

async function refreshAndRender() {
  uiState.state = await repo.getState();
  renderActiveView();
}

async function handleAction(target) {
  const action = target.dataset.action;
  if (!action || !uiState.state) return;

  const { activePeriod, incomes, bills, periods, cloudStatus } = uiState.state;

  try {
    if (action === 'go-tab') {
      uiState.tab = target.dataset.tab || 'inicio';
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
          await refreshAndRender();
          showToast('Período cambiado.', { type: 'info' });
        },
        onCreatePeriod: async (monthKey, options) => {
          const res = await repo.createPeriod(monthKey, options);
          uiState.expandedHistoryPeriodId = res.period.id;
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
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `respaldo-finanzas-${uiState.state.activePeriod?.month_key || 'actual'}.json`;
          a.click();
          URL.revokeObjectURL(url);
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
    }
  });
}

async function bootstrap() {
  bindEvents();
  uiState.state = await repo.init({ seedSamplesOnFirstRun: true });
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
