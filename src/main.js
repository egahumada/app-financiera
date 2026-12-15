import { getSupabaseConfig, saveRuntimeSupabaseConfig } from './config.js';
import { IndexedDBAdapter } from './data/indexeddb-adapter.js';
import { FinanceRepository } from './data/repository.js';
import { SupabaseClient } from './data/supabase-client.js';
import {
  addDaysISO,
  getCurrentMonthKey,
  getNextMonthKey,
  getPreviousMonthKey,
  getTodayISO,
} from './domain/dates.js';
import {
  buildClosureCSV,
  buildClosureXLSX,
  buildReportCSV,
  buildReportXLSX,
} from './domain/export.js';
import {
  SAVINGS_MOVEMENT_TYPES,
  buildFinancialReport,
} from './domain/finance.js';
import {
  answerAssistantQuery,
  buildAssistantFinancialContext,
  parseWhatIfFromQuery,
  sanitizeUserQuery,
} from './domain/assistant.js';
import {
  closeModal,
  openAccountModal,
  openBillModal,
  openBudgetModal,
  openConfirmOccurrenceModal,
  openDebtModal,
  openExpenseModal,
  openIncomeModal,
  openMonthModal,
  openPatternSetupModal,
  openPayBillModal,
  openPayDebtModal,
  openQuickMovementModal,
  openRecurringRuleModal,
  openSavingsGoalModal,
  openSavingsMovementModal,
} from './ui/modals.js';
import { mountPatternGrid, verifyPattern } from './security/pattern-lock.js';
import { SecurityManager } from './security/security-manager.js';
import { characterAnimator } from './ui/character.js';
import { showToast } from './ui/toast.js';
import { renderAhorroView } from './ui/views/ahorro.js';
import { renderAnalisisCompararView } from './ui/views/analisis-comparar.js';
import { renderAnalisisGastosView } from './ui/views/analisis-gastos.js';
import { renderAnalisisResumenView } from './ui/views/analisis-resumen.js';
import { renderAnalisisSimuladorView } from './ui/views/analisis-simulador.js';
import { renderCalendarioView } from './ui/views/calendario.js';
import { renderCierresView } from './ui/views/cierres.js';
import { renderCuentasView } from './ui/views/cuentas.js';
import { renderDeudasView } from './ui/views/deudas.js';
import { renderGastosView } from './ui/views/gastos.js';
import { renderHistorialView } from './ui/views/historial.js';
import { renderInformesView } from './ui/views/informes.js';
import { renderIngresosView } from './ui/views/ingresos.js';
import { renderInicioView } from './ui/views/inicio.js';
import { renderLockScreen } from './ui/views/lock-screen.js';
import { renderPresupuestoView } from './ui/views/presupuesto.js';
import { renderProyeccionView } from './ui/views/proyeccion.js';
import { renderRecordatoriosView } from './ui/views/recordatorios.js';
import { renderRecurrentesView } from './ui/views/recurrentes.js';
import { renderSeguridadView } from './ui/views/seguridad.js';
import { renderAsistenteView } from './ui/views/asistente.js';

const initialMonthKey = getCurrentMonthKey();

const uiState = {
  tab: 'inicio',
  planTab: 'deudas',
  analysisTab: 'resumen',
  analysisPeriodId: null,
  expenseAnalysisPeriodId: 'all',
  expenseAnalysisCategory: 'all',
  simulatorScenario: {
    expenseReductionAmount: 0,
    extraMonthlySavings: 0,
    debtPrepaymentAmount: 0,
    incomeChangeAmount: 0,
  },
  comparePeriodAId: null,
  comparePeriodBId: null,
  billFilter: 'all',
  expenseCategoryFilter: 'all',
  debtFilter: 'active',
  expandedDebtId: null,
  expandedGoalId: null,
  calendarMonthKey: initialMonthKey,
  calendarSelectedDate: null,
  calendarFilter: 'all',
  calendarViewMode: 'month',
  selectedClosureMonthKey: null,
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
  securityStatus: null,
  assistantSubTab: 'chat',
  assistantActiveConvId: null,
  assistantIsAnalyzing: false,
  assistantWhatIfInput: {
    horizonMonths: 6,
    expenseReductionAmount: 0,
    extraMonthlySavings: 0,
    debtPrepaymentAmount: 0,
    incomeChangeAmount: 0,
    oneTimeIncomeAmount: 0,
    unexpectedExpenseAmount: 0,
    notes: [],
  },
  state: null,
};

let deferredInstallPrompt = null;

function getPwaStatus() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isStandalone =
    (typeof window !== 'undefined' &&
      window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean(typeof navigator !== 'undefined' && navigator.standalone);
  return {
    isIOS,
    isAndroid,
    isStandalone,
    canPromptInstall: Boolean(deferredInstallPrompt),
  };
}

const config = getSupabaseConfig();
const supabase = new SupabaseClient({
  url: config.SUPABASE_URL,
  anonKey: config.SUPABASE_ANON_KEY,
});
supabase.restoreSession();

const storage = new IndexedDBAdapter();
const repo = new FinanceRepository({ storage, supabase });

const lockUI = {
  showRecoveryForm: false,
  errorMessage: '',
  unmountPattern: null,
  cooldownTimerId: null,
};

const security = new SecurityManager({
  supabase,
  onLockChange: () => {
    renderSecurityGate();
  },
});

// Exponer solo para diagnóstico/pruebas automatizadas en entorno controlado
if (typeof window !== 'undefined') {
  window.__MCF_APP__ = {
    repo,
    security,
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
    ['deudas', 'ahorro', 'recurrentes', 'calendario', 'proyeccion', 'cierres', 'informes'].includes(uiState.tab)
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

  const secBtn = document.getElementById('security-header-btn');
  if (secBtn) {
    secBtn.classList.toggle('is-active', uiState.tab === 'seguridad');
  }

  const quickFab = document.getElementById('quick-add-fab');
  if (quickFab) {
    quickFab.hidden = Boolean(security.isLocked) || uiState.tab === 'asistente';
  }
}

async function renderSecurityGate() {
  if (lockUI.unmountPattern) {
    lockUI.unmountPattern();
    lockUI.unmountPattern = null;
  }
  if (lockUI.cooldownTimerId) {
    clearTimeout(lockUI.cooldownTimerId);
    lockUI.cooldownTimerId = null;
  }

  const gate = document.getElementById('security-gate');
  const appShell = document.getElementById('app');
  const quickFab = document.getElementById('quick-add-fab');
  const main = document.getElementById('app-main');
  if (!gate) return;

  if (!security.isLocked) {
    lockUI.showRecoveryForm = false;
    lockUI.errorMessage = '';
    gate.hidden = true;
    gate.innerHTML = '';
    if (appShell) appShell.hidden = false;
    if (quickFab) quickFab.hidden = uiState.tab === 'asistente';
    if (uiState.state && main && !main.innerHTML.trim()) {
      renderActiveView();
    }
    return;
  }

  // Ocultar y limpiar DOM financiero mientras la app está bloqueada
  closeModal();
  if (main) main.innerHTML = '';
  if (appShell) appShell.hidden = true;
  if (quickFab) quickFab.hidden = true;
  gate.hidden = false;

  const securityStatus = await security.getStatus();
  uiState.securityStatus = securityStatus;

  if (!security.isLocked) return;

  gate.innerHTML = renderLockScreen({
    securityStatus,
    showRecoveryForm: lockUI.showRecoveryForm,
    errorMessage: lockUI.errorMessage,
  });

  const patternEl = gate.querySelector('#unlock-pattern-grid');
  const cooldownSecs = securityStatus.lockout?.remainingMs
    ? Math.ceil(securityStatus.lockout.remainingMs / 1000)
    : 0;

  if (patternEl) {
    lockUI.unmountPattern = mountPatternGrid(patternEl, {
      disabled: cooldownSecs > 0,
      onComplete: async (nodes) => {
        const res = await security.unlockWithPattern(nodes);
        if (res.valid) {
          lockUI.errorMessage = '';
          lockUI.showRecoveryForm = false;
          uiState.securityStatus = await security.getStatus();
          await renderSecurityGate();
          if (uiState.state) renderActiveView();
        } else {
          lockUI.errorMessage = res.message || 'Patrón incorrecto.';
          await renderSecurityGate();
        }
      },
    });
  }

  gate.querySelector('[data-action="unlock-passkey"]')?.addEventListener('click', async () => {
    try {
      const res = await security.unlockWithPasskey();
      if (res?.verified) {
        lockUI.errorMessage = '';
        lockUI.showRecoveryForm = false;
        uiState.securityStatus = await security.getStatus();
        await renderSecurityGate();
        if (uiState.state) renderActiveView();
      }
    } catch (err) {
      lockUI.errorMessage = err.message || 'No se pudo verificar Passkey.';
      await renderSecurityGate();
    }
  });

  gate.querySelector('[data-action="lock-show-recovery"]')?.addEventListener('click', () => {
    lockUI.showRecoveryForm = true;
    lockUI.errorMessage = '';
    renderSecurityGate();
  });

  gate.querySelector('[data-action="lock-back-to-pattern"]')?.addEventListener('click', () => {
    lockUI.showRecoveryForm = false;
    lockUI.errorMessage = '';
    renderSecurityGate();
  });

  gate.querySelector('#lock-supabase-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    try {
      await security.recoverAccessWithSupabase({ email, password, resetPattern: true });
      lockUI.errorMessage = '';
      lockUI.showRecoveryForm = false;
      await repo.syncWithSupabase();
      uiState.state = await repo.getState();
      uiState.securityStatus = await security.getStatus();
      await renderSecurityGate();
      renderActiveView();
      showToast('Acceso verificado con Supabase.', { type: 'success' });
    } catch (err) {
      lockUI.errorMessage = err.message || 'Credenciales inválidas en Supabase.';
      await renderSecurityGate();
    }
  });

  if (cooldownSecs > 0) {
    lockUI.cooldownTimerId = setTimeout(() => {
      if (security.isLocked) renderSecurityGate();
    }, 1000);
  }
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function renderActiveView({ preserveSearchFocus = false, preserveFocusId = null } = {}) {
  const main = document.getElementById('app-main');
  if (!main || !uiState.state) return;

  const activeEl = document.activeElement;
  const searchSelStart =
    preserveSearchFocus && activeEl?.id === 'history-search' ? activeEl.selectionStart : null;
  const searchSelEnd =
    preserveSearchFocus && activeEl?.id === 'history-search' ? activeEl.selectionEnd : null;
  const focusElId = preserveFocusId || null;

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
    recurringRules,
    recurringOccurrences,
    pendingOccurrencesCount,
    monthlyClosures,
    reminderPreferences,
    smartReminders,
    movements,
    periodComparison,
    summary,
    allPeriodSummaries,
    cloudStatus,
  } = uiState.state;

  const activePlanView =
    uiState.tab === 'planificacion'
      ? uiState.planTab
      : ['deudas', 'ahorro', 'recurrentes', 'calendario', 'proyeccion', 'cierres', 'informes'].includes(uiState.tab)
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
      pendingOccurrencesCount,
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
  } else if (activePlanView === 'recurrentes') {
    main.innerHTML = renderRecurrentesView({
      recurringRules,
      recurringOccurrences,
    });
  } else if (activePlanView === 'calendario') {
    main.innerHTML = renderCalendarioView({
      monthKey: uiState.calendarMonthKey,
      selectedDate: uiState.calendarSelectedDate,
      calendarFilter: uiState.calendarFilter,
      calendarViewMode: uiState.calendarViewMode,
      periods,
      allIncomes,
      allBills,
      templates,
      allExpenses,
      debts,
      debtPayments,
      savingsMovements,
      savingsGoals,
      recurringRules,
      recurringOccurrences,
      monthlyClosures,
    });
  } else if (activePlanView === 'proyeccion') {
    main.innerHTML = renderProyeccionView({
      targetMonthKey: uiState.projectionMonthKey,
      carryOverBalance: uiState.projectionCarryOver,
      includeBudgetRemaining: uiState.projectionIncludeBudgets,
      activePeriod,
      periods,
      allIncomes,
      allBills,
      templates,
      allExpenses,
      allBudgets,
      debts,
      debtPayments,
      savingsMovements,
      recurringRules,
      recurringOccurrences,
    });
  } else if (activePlanView === 'cierres') {
    main.innerHTML = renderCierresView({
      periods,
      activePeriod,
      monthlyClosures,
      selectedClosureMonthKey: uiState.selectedClosureMonthKey,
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
  } else if (uiState.tab === 'analisis') {
    if (uiState.analysisTab === 'resumen') {
      main.innerHTML = renderAnalisisResumenView({
        selectedPeriodId: uiState.analysisPeriodId || activePeriod?.id,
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
        recurringOccurrences,
        reminderPreferences,
      });
    } else if (uiState.analysisTab === 'gastos') {
      main.innerHTML = renderAnalisisGastosView({
        periods,
        allExpenses,
        allBills,
        selectedPeriodId: uiState.expenseAnalysisPeriodId,
        selectedCategory: uiState.expenseAnalysisCategory,
      });
    } else if (uiState.analysisTab === 'recordatorios') {
      main.innerHTML = renderRecordatoriosView({
        smartReminders,
        reminderPreferences,
      });
    } else if (uiState.analysisTab === 'simulador') {
      main.innerHTML = renderAnalisisSimuladorView({
        targetMonthKey: activePeriod?.month_key || initialMonthKey,
        scenario: uiState.simulatorScenario,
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
      if (focusElId) {
        const el = document.getElementById(focusElId);
        if (el) {
          el.focus();
        }
      }
    } else if (uiState.analysisTab === 'comparar') {
      main.innerHTML = renderAnalisisCompararView({
        periods,
        periodAId: uiState.comparePeriodAId || activePeriod?.id,
        periodBId: uiState.comparePeriodBId,
        allIncomes,
        allExpenses,
        allBills,
        debtPayments,
        savingsMovements,
      });
    }
  } else if (uiState.tab === 'seguridad') {
    const secStatus = uiState.securityStatus || {
      patternEnabled: security.hasLocalLockConfigured(),
      passkeys: [],
      biometricSupported: false,
      biometricReason: 'Comprobando compatibilidad del dispositivo...',
      inactivityMinutes: security.getSettings().inactivityMinutes,
      authenticated: Boolean(supabase.getUser()),
      userEmail: supabase.getUser()?.email || '',
      sessionRemainingMs: supabase.getSessionRemainingMs?.() || 0,
    };
    main.innerHTML = renderSeguridadView({
      securityStatus: secStatus,
      cloudStatus,
      pwaStatus: getPwaStatus(),
    });
  } else if (uiState.tab === 'asistente') {
    main.innerHTML = renderAsistenteView({
      state: uiState.state,
      subTab: uiState.assistantSubTab,
      activeConversationId: uiState.assistantActiveConvId,
      isAnalyzing: uiState.assistantIsAnalyzing,
      whatIfInput: uiState.assistantWhatIfInput,
    });
    if (focusElId) {
      const el = document.getElementById(focusElId);
      el?.focus();
    }
  }
}

async function runAssistantQuestion(rawText) {
  if (security.isLocked) {
    throw new Error('Desbloquea la aplicación para consultar al asistente.');
  }
  const cleanUserText = sanitizeUserQuery(rawText);
  uiState.tab = 'asistente';
  uiState.assistantSubTab = 'chat';
  uiState.assistantIsAnalyzing = true;
  renderActiveView();

  try {
    const reply = answerAssistantQuery({
      query: cleanUserText,
      state: uiState.state,
      security,
    });
    const saved = await repo.appendAssistantExchange({
      conversationId: uiState.assistantActiveConvId,
      userText: cleanUserText,
      assistantReply: reply,
    });
    uiState.assistantActiveConvId = saved.conversation.id;
    uiState.state = await repo.getState();
  } finally {
    uiState.assistantIsAnalyzing = false;
    renderActiveView();
    const box = document.querySelector('[data-testid="assistant-messages"]');
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }
}

function maybeSendBrowserNotifications(state) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (!state?.reminderPreferences?.browser_notifications) return;
  if (Notification.permission !== 'granted') return;

  const today = getTodayISO();
  const storageKey = `mcf_notified_${today}`;
  let sentSet = new Set();
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) sentSet = new Set(JSON.parse(raw));
  } catch {
    sentSet = new Set();
  }

  let updated = false;
  for (const r of state.smartReminders || []) {
    if (sentSet.has(r.key)) continue;
    try {
      new Notification(r.title, { body: r.message });
      sentSet.add(r.key);
      updated = true;
    } catch {
      // Ignorar restricciones de entorno
    }
  }

  if (updated) {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...sentSet]));
    } catch {
      // Ignorar si almacenamiento restringido
    }
  }
}

async function refreshAndRender() {
  uiState.state = await repo.getState();
  renderActiveView();
  maybeSendBrowserNotifications(uiState.state);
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

    if (action === 'go-analysis-tab') {
      uiState.tab = 'analisis';
      uiState.analysisTab = target.dataset.analysisTab || 'resumen';
      renderActiveView();
      return;
    }

    if (action === 'reset-simulator') {
      uiState.simulatorScenario = {
        expenseReductionAmount: 0,
        extraMonthlySavings: 0,
        debtPrepaymentAmount: 0,
        incomeChangeAmount: 0,
      };
      renderActiveView();
      return;
    }

    if (action === 'apply-sim-preset') {
      const preset = target.dataset.preset;
      if (preset === 'cut-expenses') {
        uiState.simulatorScenario.expenseReductionAmount = 50000;
      } else if (preset === 'boost-income') {
        uiState.simulatorScenario.incomeChangeAmount = 150000;
      } else if (preset === 'prepay-debt') {
        uiState.simulatorScenario.debtPrepaymentAmount = 200000;
      }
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

    if (action === 'set-calendar-view') {
      uiState.calendarViewMode = target.dataset.view || 'month';
      renderActiveView();
      return;
    }

    if (action === 'calendar-prev-day' || action === 'calendar-next-day') {
      const current = target.dataset.date || getTodayISO();
      const next = addDaysISO(current, action === 'calendar-next-day' ? 1 : -1);
      uiState.calendarSelectedDate = next;
      uiState.calendarMonthKey = next.slice(0, 7);
      renderActiveView();
      return;
    }

    // ------------------------------------------------------------------------
    // ETAPA 5: REGISTRO RÁPIDO, RECURRENTES Y CIERRES MENSUALES
    // ------------------------------------------------------------------------
    if (action === 'open-quick-add') {
      openQuickMovementModal({
        allExpenses: uiState.state.allExpenses,
        allIncomes: uiState.state.allIncomes,
        checkDuplicate: (candidate) => repo.checkDuplicateMovement(candidate),
        onSubmit: async (payload) => {
          if (payload.movementType === 'income') {
            const p = await repo._resolvePeriodForDate(payload.date, activePeriod?.id);
            await repo.addIncome({
              periodId: p.id,
              concept: payload.category,
              amount: payload.amount,
              incomeDate: payload.date,
              description: payload.rawDescription
                ? `${payload.rawDescription} (${payload.associatedAccount})`
                : payload.associatedAccount,
            });
            showToast('Ingreso registrado rápidamente.', { type: 'success' });
          } else {
            await repo.addExpense({
              expenseDate: payload.date,
              description: payload.description,
              category: payload.category,
              amount: payload.amount,
              paymentMethod: payload.paymentMethod,
            });
            showToast('Gasto registrado rápidamente.', { type: 'success' });
          }
          await refreshAndRender();
        },
      });
      return;
    }

    if (action === 'open-add-recurring') {
      openRecurringRuleModal({
        onSubmit: async (payload) => {
          await repo.addRecurringRule(payload);
          await refreshAndRender();
          showToast('Movimiento recurrente creado.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'edit-recurring-rule') {
      const rule = uiState.state.recurringRules.find((r) => r.id === target.dataset.ruleId);
      if (!rule) return;
      openRecurringRuleModal({
        rule,
        onSubmit: async (payload) => {
          await repo.updateRecurringRule(rule.id, payload);
          await refreshAndRender();
          showToast('Regla recurrente actualizada.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'toggle-recurring-rule') {
      const rule = uiState.state.recurringRules.find((r) => r.id === target.dataset.ruleId);
      if (!rule) return;
      await repo.updateRecurringRule(rule.id, { isActive: !rule.is_active });
      await refreshAndRender();
      showToast(rule.is_active ? 'Regla pausada.' : 'Regla activada.', { type: 'info' });
      return;
    }

    if (action === 'delete-recurring-rule') {
      const rule = uiState.state.recurringRules.find((r) => r.id === target.dataset.ruleId);
      if (!rule) return;
      if (!confirm(`¿Eliminar el movimiento recurrente "${rule.description}"?`)) return;
      await repo.deleteRecurringRule(rule.id);
      await refreshAndRender();
      showToast('Movimiento recurrente eliminado.', { type: 'info' });
      return;
    }

    if (action === 'confirm-occurrence') {
      const occ = uiState.state.recurringOccurrences.find(
        (o) => o.id === target.dataset.occurrenceId
      );
      if (!occ) return;
      openConfirmOccurrenceModal({
        occurrence: occ,
        onSubmit: async (payload) => {
          await repo.confirmRecurringOccurrence(occ.id, payload);
          await refreshAndRender();
          showToast('Movimiento recurrente confirmado y registrado.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'skip-occurrence') {
      const occId = target.dataset.occurrenceId;
      if (!occId) return;
      await repo.skipRecurringOccurrence(occId);
      await refreshAndRender();
      showToast('Ocurrencia omitida para este período.', { type: 'info' });
      return;
    }

    if (action === 'generate-closure') {
      const mk = target.dataset.monthKey || activePeriod?.month_key;
      const period = periods.find((p) => p.month_key === mk) || activePeriod;
      if (!period) return;
      await repo.generateMonthlyClosure(period.id, { isAutoGenerated: false });
      uiState.selectedClosureMonthKey = period.month_key;
      await refreshAndRender();
      showToast(`Cierre mensual de ${period.label} generado.`, { type: 'success' });
      return;
    }

    if (action === 'select-closure-month') {
      uiState.selectedClosureMonthKey = target.dataset.monthKey;
      renderActiveView();
      return;
    }

    if (action === 'export-closure-csv' || action === 'export-closure-xlsx') {
      const mk = target.dataset.monthKey;
      const closure = uiState.state.monthlyClosures.find((c) => c.month_key === mk);
      if (!closure) return;
      if (action === 'export-closure-csv') {
        const csv = buildClosureCSV(closure);
        triggerBlobDownload(
          new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
          `cierre-mensual-${closure.month_key}.csv`
        );
        showToast('Cierre exportado a CSV.', { type: 'success' });
      } else {
        const xlsx = buildClosureXLSX(closure);
        triggerBlobDownload(
          new Blob([xlsx], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          `cierre-mensual-${closure.month_key}.xlsx`
        );
        showToast('Cierre exportado a Excel (.xlsx).', { type: 'success' });
      }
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
        checkDuplicate: (candidate) => repo.checkDuplicateMovement(candidate),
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
        checkDuplicate: (candidate) => repo.checkDuplicateMovement(candidate),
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
      return;
    }

    if (action === 'open-seguridad') {
      uiState.tab = 'seguridad';
      uiState.securityStatus = await security.getStatus();
      renderActiveView();
      return;
    }

    if (action === 'setup-pattern' || action === 'change-pattern') {
      openPatternSetupModal({
        mode: action === 'change-pattern' ? 'change' : 'setup',
        onVerifyCurrent: (nodes) => verifyPattern(nodes, security.storage),
        onSaveNew: async (nodes) => {
          await security.enableOrChangePattern(nodes);
          uiState.securityStatus = await security.getStatus();
          renderActiveView();
          showToast('Patrón 3×3 guardado correctamente.', { type: 'success' });
        },
      });
      return;
    }

    if (action === 'disable-pattern') {
      openPatternSetupModal({
        mode: 'disable',
        onVerifyCurrent: (nodes) => verifyPattern(nodes, security.storage),
        onDisable: async () => {
          security.disablePattern();
          uiState.securityStatus = await security.getStatus();
          renderActiveView();
          showToast('Bloqueo por patrón desactivado.', { type: 'info' });
        },
      });
      return;
    }

    if (action === 'register-passkey') {
      const label =
        window.prompt('Nombre para este dispositivo (ej. Mi iPhone / Android / Windows):', 'Este dispositivo') ||
        'Este dispositivo';
      await security.registerDevicePasskey(label.trim());
      uiState.securityStatus = await security.getStatus();
      renderActiveView();
      showToast('Passkey registrada en este dispositivo.', { type: 'success' });
      return;
    }

    if (action === 'delete-passkey') {
      const credId = target.dataset.passkeyId;
      if (!credId) return;
      if (!confirm('¿Eliminar esta Passkey registrada en este dispositivo?')) return;
      security.deleteDevicePasskey(credId);
      uiState.securityStatus = await security.getStatus();
      renderActiveView();
      showToast('Passkey eliminada.', { type: 'info' });
      return;
    }

    if (action === 'lock-now') {
      security.lock('manual');
      return;
    }

    if (action === 'security-sign-out') {
      await supabase.signOut();
      await refreshAndRender();
      uiState.securityStatus = await security.getStatus();
      renderActiveView();
      showToast('Sesión cerrada. Sigues operando en modo local.', { type: 'info' });
      return;
    }

    if (action === 'install-pwa') {
      if (!deferredInstallPrompt) {
        showToast('Usa el menú de tu navegador para agregar esta app a la pantalla de inicio.', {
          type: 'info',
        });
        return;
      }
      await deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      renderActiveView();
      return;
    }

    if (action === 'assistant-subtab') {
      uiState.tab = 'asistente';
      uiState.assistantSubTab = target.dataset.assistantSubtab || 'chat';
      renderActiveView();
      return;
    }

    if (action === 'assistant-new-conversation') {
      if (security.isLocked) return;
      const conv = await repo.createAssistantConversation({ title: 'Nueva consulta financiera' });
      uiState.assistantActiveConvId = conv.id;
      uiState.assistantSubTab = 'chat';
      uiState.state = await repo.getState();
      renderActiveView();
      return;
    }

    if (action === 'assistant-select-conversation') {
      uiState.assistantActiveConvId = target.dataset.conversationId || null;
      uiState.assistantSubTab = 'chat';
      renderActiveView();
      return;
    }

    if (action === 'assistant-delete-conversation') {
      const convId = target.dataset.conversationId;
      if (!convId) return;
      if (!confirm('¿Eliminar esta conversación del historial?')) return;
      await repo.deleteAssistantConversation(convId);
      if (uiState.assistantActiveConvId === convId) {
        uiState.assistantActiveConvId = null;
      }
      uiState.state = await repo.getState();
      renderActiveView();
      showToast('Conversación eliminada.', { type: 'info' });
      return;
    }

    if (action === 'assistant-faq') {
      const q = target.dataset.faqQuery;
      if (!q) return;
      await runAssistantQuestion(q);
      return;
    }

    if (action === 'assistant-whatif-preset') {
      const presetQuery = target.dataset.presetQuery || '';
      const ctx = buildAssistantFinancialContext(uiState.state);
      const parsed = parseWhatIfFromQuery(presetQuery, ctx);
      uiState.assistantWhatIfInput = {
        horizonMonths: parsed.horizonMonths || 6,
        expenseReductionAmount: parsed.expenseReductionAmount || 0,
        extraMonthlySavings: parsed.extraMonthlySavings || 0,
        debtPrepaymentAmount: parsed.debtPrepaymentAmount || 0,
        incomeChangeAmount: parsed.incomeChangeAmount || 0,
        oneTimeIncomeAmount: parsed.oneTimeIncomeAmount || 0,
        unexpectedExpenseAmount: parsed.unexpectedExpenseAmount || 0,
        extraDebtMonthlyPayment: parsed.extraDebtMonthlyPayment || 0,
        notes: parsed.notes || [],
      };
      uiState.assistantSubTab = 'whatif';
      renderActiveView();
      return;
    }

    if (action === 'assistant-whatif-reset') {
      uiState.assistantWhatIfInput = {
        horizonMonths: 6,
        expenseReductionAmount: 0,
        extraMonthlySavings: 0,
        debtPrepaymentAmount: 0,
        incomeChangeAmount: 0,
        oneTimeIncomeAmount: 0,
        unexpectedExpenseAmount: 0,
        extraDebtMonthlyPayment: 0,
        notes: [],
      };
      renderActiveView();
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

  document.getElementById('security-header-btn')?.addEventListener('click', async () => {
    uiState.tab = 'seguridad';
    uiState.securityStatus = await security.getStatus();
    renderActiveView();
  });

  document.getElementById('quick-add-fab')?.addEventListener('click', () => {
    const dummy = { dataset: { action: 'open-quick-add' } };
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
      return;
    }

    const simField = event.target?.dataset?.simulatorInput;
    if (simField) {
      const raw = Number(event.target.value);
      uiState.simulatorScenario[simField] = Number.isFinite(raw) ? raw : 0;
      renderActiveView({ preserveFocusId: event.target.id });
      return;
    }

    const wiField = event.target?.dataset?.whatifInput;
    if (wiField) {
      const raw = Number(event.target.value);
      uiState.assistantWhatIfInput[wiField] = Number.isFinite(raw) ? raw : 0;
      uiState.assistantWhatIfInput.notes = [];
      renderActiveView({ preserveFocusId: event.target.id });
    }
  });

  appMain?.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form?.id === 'assistant-chat-form') {
      event.preventDefault();
      const input = form.querySelector('#assistant-query-input');
      const rawQuery = input?.value || '';
      try {
        await runAssistantQuestion(rawQuery);
      } catch (err) {
        showToast(err.message || 'No se pudo procesar tu consulta.', { type: 'error' });
      }
    }
  });

  appMain?.addEventListener('change', (event) => {
    const filterKey = event.target?.dataset?.historyFilter;
    if (filterKey && filterKey !== 'query') {
      uiState.historyFilters[filterKey] = event.target.value;
      renderActiveView();
      return;
    }

    const analysisCtrl = event.target?.dataset?.analysisControl;
    if (analysisCtrl === 'periodId') {
      uiState.analysisPeriodId = event.target.value;
      renderActiveView();
      return;
    }

    const expFilter = event.target?.dataset?.expenseAnalysisFilter;
    if (expFilter === 'periodId') {
      uiState.expenseAnalysisPeriodId = event.target.value;
      renderActiveView();
      return;
    }
    if (expFilter === 'category') {
      uiState.expenseAnalysisCategory = event.target.value;
      renderActiveView();
      return;
    }

    const cmpField = event.target?.dataset?.compareSelect;
    if (cmpField === 'periodAId') {
      uiState.comparePeriodAId = event.target.value;
      renderActiveView();
      return;
    }
    if (cmpField === 'periodBId') {
      uiState.comparePeriodBId = event.target.value;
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
      return;
    }

    const closureCtrl = event.target?.dataset?.closureControl;
    if (closureCtrl === 'monthKey') {
      uiState.selectedClosureMonthKey = event.target.value;
      renderActiveView();
      return;
    }

    const remPref = event.target?.dataset?.reminderPref;
    if (remPref) {
      const checked = Boolean(event.target.checked);
      if (remPref === 'browser_notifications' && checked && typeof Notification !== 'undefined') {
        Notification.requestPermission().then(async (perm) => {
          await repo.saveReminderPreferences({
            browser_notifications: perm === 'granted',
          });
          await refreshAndRender();
          if (perm !== 'granted') {
            showToast('Permiso no concedido; las alertas seguirán visibles dentro de la app.', {
              type: 'info',
            });
          }
        });
        return;
      }
      repo.saveReminderPreferences({ [remPref]: checked }).then(() => refreshAndRender());
      return;
    }

    const secCtrl = event.target?.dataset?.securityControl;
    if (secCtrl === 'inactivityMinutes') {
      security.setInactivityMinutes(Number(event.target.value));
      security.getStatus().then((status) => {
        uiState.securityStatus = status;
        renderActiveView();
        showToast(`Bloqueo automático configurado en ${status.inactivityMinutes} minutos.`, {
          type: 'success',
        });
      });
      return;
    }

    const wiSelect = event.target?.dataset?.whatifSelect;
    if (wiSelect === 'horizonMonths') {
      uiState.assistantWhatIfInput.horizonMonths = Number(event.target.value) || 6;
      renderActiveView();
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (uiState.tab === 'seguridad') renderActiveView();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (uiState.tab === 'seguridad') renderActiveView();
      showToast('Mi Control Financiero instalada como aplicación.', { type: 'success' });
    });

    const syncKeyboardState = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const keyboardVisible = window.innerHeight - vv.height > 150;
      document.body.classList.toggle('is-keyboard-open', keyboardVisible);
    };

    window.visualViewport?.addEventListener('resize', syncKeyboardState);
    document.addEventListener('focusin', (event) => {
      const target = event.target;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) {
        const insideSheet = target.closest('.modal-sheet, .lock-card');
        if (insideSheet) {
          setTimeout(() => {
            target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          }, 180);
        }
      }
    });
    document.addEventListener('focusout', () => {
      setTimeout(() => {
        const activeTag = document.activeElement?.tagName || '';
        if (!/^(INPUT|SELECT|TEXTAREA)$/.test(activeTag)) {
          document.body.classList.remove('is-keyboard-open');
        }
      }, 120);
    });
  }
}

async function bootstrap() {
  characterAnimator.start();
  security.evaluateInitialLock();
  await renderSecurityGate();

  bindEvents();
  uiState.state = await repo.init({ seedSamplesOnFirstRun: true });
  security.startMonitoring();
  uiState.securityStatus = await security.getStatus();

  if (uiState.state?.activePeriod?.month_key) {
    uiState.calendarMonthKey = uiState.state.activePeriod.month_key;
    uiState.projectionMonthKey = uiState.state.activePeriod.month_key;
    uiState.reportMonthKey = uiState.state.activePeriod.month_key;
    uiState.reportYear = uiState.state.activePeriod.year;
  }

  if (!security.isLocked) {
    renderActiveView();
  } else if (!document.getElementById('security-gate')?.querySelector('[data-testid="lock-screen"]')) {
    await renderSecurityGate();
  }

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
