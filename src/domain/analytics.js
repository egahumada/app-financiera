// Motor de Análisis Financiero Inteligente — Etapa 4.
// Funciones 100% puras sobre los datos reales sincronizados de Etapas 1, 2 y 3.
// Nunca modifican movimientos reales ni almacenan estados simulados en la base de datos.

import { formatCLP, formatPercentageCL } from './currency.js';
import { addMonthsToMonthKey, formatDateCL, formatMonthLabel, getCurrentMonthKey, getTodayISO } from './dates.js';
import {
  BILL_STATUS,
  BILL_TYPES,
  DEBT_STATUS,
  EXPENSE_CATEGORIES,
  SAVINGS_MOVEMENT_TYPES,
  buildFinancialCalendar,
  calculateCategoryBudgets,
  calculateDebtSummary,
  calculateFinancialProjection,
  calculatePeriodSummary,
  calculateSavingsSummary,
  getBillEffectiveCommitment,
  recomputeDebtMetrics,
} from './finance.js';

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function dedupeById(items = []) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item) continue;
    const key = item.id ? String(item.id) : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(item);
  }
  return out;
}

function diffDaysISO(fromISO, toISO) {
  const a = new Date(`${String(fromISO).slice(0, 10)}T00:00:00Z`);
  const b = new Date(`${String(toISO).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

// ----------------------------------------------------------------------------
// 1. ALERTAS FINANCIERAS DEDUPLICADAS
// ----------------------------------------------------------------------------

export function buildFinancialAlerts({
  activePeriod = null,
  periods = [],
  incomes = [],
  expenses = [],
  bills = [],
  billTemplates = [],
  budgets = [],
  debts = [],
  debtPayments = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const alertsByKey = new Map();
  const addAlert = (alert) => {
    if (!alert?.key || alertsByKey.has(alert.key)) return;
    alertsByKey.set(alert.key, alert);
  };

  const activeMonthKey = activePeriod?.month_key || getCurrentMonthKey();
  const periodIncomes = activePeriod
    ? incomes.filter((i) => i.period_id === activePeriod.id)
    : incomes.filter((i) => String(i.income_date || '').startsWith(`${activeMonthKey}-`));
  const periodExpenses = activePeriod
    ? expenses.filter((e) => e.period_id === activePeriod.id)
    : expenses.filter((e) => String(e.expense_date || '').startsWith(`${activeMonthKey}-`));
  const periodBills = activePeriod
    ? bills.filter((b) => b.period_id === activePeriod.id)
    : [];
  const periodBudgets = activePeriod
    ? budgets.filter((b) => b.period_id === activePeriod.id)
    : [];

  // A. Presupuestos al 80%, 100% o superados (una sola alerta por categoría)
  const budgetCalc = calculateCategoryBudgets({
    budgets: periodBudgets,
    expenses: periodExpenses,
  });
  for (const b of budgetCalc.alerts) {
    const key = `budget:${activeMonthKey}:${b.category}`;
    if (b.alertLevel === 'exceeded') {
      addAlert({
        id: key,
        key,
        type: 'budget',
        severity: 'danger',
        title: `Presupuesto superado: ${b.category}`,
        message: `Gastaste ${formatCLP(b.spentAmount)} de ${formatCLP(b.budgetAmount)} (${formatPercentageCL(b.usagePercentage)}).`,
        actionTab: 'presupuesto',
      });
    } else if (b.alertLevel === 'reached') {
      addAlert({
        id: key,
        key,
        type: 'budget',
        severity: 'warning',
        title: `Presupuesto alcanzado (100%): ${b.category}`,
        message: `Llegaste al límite exacto de ${formatCLP(b.budgetAmount)} en ${b.category}.`,
        actionTab: 'presupuesto',
      });
    } else if (b.alertLevel === 'warning') {
      addAlert({
        id: key,
        key,
        type: 'budget',
        severity: 'warning',
        title: `Presupuesto al ${formatPercentageCL(b.usagePercentage)}: ${b.category}`,
        message: `Te quedan ${formatCLP(b.remainingAmount)} disponibles en ${b.category}.`,
        actionTab: 'presupuesto',
      });
    }
  }

  // B. Próximos vencimientos y pagos atrasados (mes actual y siguiente dentro de 7 días)
  const monthsToCheck = Array.from(
    new Set([activeMonthKey, addMonthsToMonthKey(activeMonthKey, 1)])
  );
  for (const mk of monthsToCheck) {
    const cal = buildFinancialCalendar({
      monthKey: mk,
      periods,
      incomes,
      bills,
      billTemplates,
      expenses,
      debts,
      debtPayments,
      savingsMovements,
      referenceDate,
    });

    for (const ev of cal.upcomingDueItems) {
      const daysUntil = diffDaysISO(referenceDate, ev.date);
      if (ev.status === 'overdue') {
        const key = `due:${ev.eventType}:${ev.sourceId}:${ev.date}`;
        addAlert({
          id: key,
          key,
          type: 'due',
          severity: 'danger',
          title: `Vencimiento atrasado: ${ev.title}`,
          message: `Venció el ${formatDateCL(ev.date)} por ${formatCLP(ev.amount)}.`,
          actionTab: ev.eventType === 'debt_due' ? 'deudas' : 'cuentas',
        });
      } else if (daysUntil >= 0 && daysUntil <= 7) {
        const key = `due:${ev.eventType}:${ev.sourceId}:${ev.date}`;
        addAlert({
          id: key,
          key,
          type: 'due',
          severity: 'warning',
          title: `Próximo vencimiento: ${ev.title}`,
          message:
            daysUntil === 0
              ? `Vence hoy (${formatDateCL(ev.date)}) por ${formatCLP(ev.amount)}.`
              : `Vence en ${daysUntil} ${daysUntil === 1 ? 'día' : 'días'} (${formatDateCL(ev.date)}) por ${formatCLP(ev.amount)}.`,
          actionTab: ev.eventType === 'debt_due' ? 'deudas' : 'cuentas',
        });
      }
    }
  }

  // C. Gastos/egresos superan ingresos del período
  const summary = calculatePeriodSummary({
    incomes: periodIncomes,
    bills: periodBills,
    expenses: periodExpenses,
    referenceDate,
  });

  const periodDebtPaid = dedupeById(debtPayments)
    .filter((dp) => String(dp.payment_date || '').startsWith(`${activeMonthKey}-`))
    .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);

  const totalPeriodOutflows = summary.totalOutflows + periodDebtPaid;
  const hasDeficitAlert = summary.hasConfiguredIncome && totalPeriodOutflows > summary.totalIncome;

  if (hasDeficitAlert) {
    const diff = totalPeriodOutflows - summary.totalIncome;
    const key = `deficit:${activeMonthKey}`;
    addAlert({
      id: key,
      key,
      type: 'deficit',
      severity: 'danger',
      title: `Egresos superan ingresos en ${activePeriod?.label || formatMonthLabel(activeMonthKey)}`,
      message: `Tus gastos, cuentas y cuotas (${formatCLP(totalPeriodOutflows)}) superan tus ingresos (${formatCLP(summary.totalIncome)}) por ${formatCLP(diff)}.`,
      actionTab: 'gastos',
    });
  }

  // D. Meses con saldo proyectado negativo (evitando redundancia con déficit del mismo mes sin arrastre)
  const projection = calculateFinancialProjection({
    targetMonthKey: activeMonthKey,
    periods,
    incomes,
    bills,
    billTemplates,
    expenses,
    categoryBudgets: budgets,
    debts,
    debtPayments,
    savingsMovements,
    horizonMonths: 4,
    referenceDate,
  });

  for (const m of projection.futureTimeline) {
    if (m.projectedClosingBalance >= 0) continue;
    // Si es el mes activo y ya existe alerta de déficit con saldo inicial 0, no duplicar aviso equivalente
    if (m.monthKey === activeMonthKey && hasDeficitAlert && m.openingBalance === 0) {
      continue;
    }
    // Para meses futuros sin ingresos registrados aún, informar solo si existen compromisos que causan saldo negativo
    const key = `negative_proj:${m.monthKey}`;
    addAlert({
      id: key,
      key,
      type: 'projection',
      severity: m.hasIncomeRegistered ? 'danger' : 'warning',
      title: `Saldo proyectado negativo en ${m.label}`,
      message: m.hasIncomeRegistered
        ? `Proyección de cierre en ${formatCLP(m.projectedClosingBalance)}.`
        : `Proyección de ${formatCLP(m.projectedClosingBalance)} (aún no registras ingresos para ${m.label}).`,
      actionTab: 'proyeccion',
    });
  }

  const severityRank = { danger: 0, warning: 1, info: 2 };
  return Array.from(alertsByKey.values()).sort(
    (a, b) => (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9)
  );
}

// ----------------------------------------------------------------------------
// 2. INDICADORES FINANCIEROS Y EVOLUCIÓN DEL PATRIMONIO
// ----------------------------------------------------------------------------

export function calculateFinancialIndicators({
  period = null,
  periods = [],
  incomes = [],
  expenses = [],
  bills = [],
  debts = [],
  debtPayments = [],
  savingsGoals = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const monthKey = period?.month_key || getCurrentMonthKey();
  const periodIncomes = period
    ? dedupeById(incomes).filter((i) => i.period_id === period.id)
    : dedupeById(incomes).filter((i) => String(i.income_date || '').startsWith(`${monthKey}-`));
  const periodExpenses = period
    ? dedupeById(expenses).filter((e) => e.period_id === period.id)
    : dedupeById(expenses).filter((e) => String(e.expense_date || '').startsWith(`${monthKey}-`));
  const periodBills = period
    ? dedupeById(bills).filter((b) => b.period_id === period.id)
    : [];
  const periodDebtPayments = dedupeById(debtPayments).filter((dp) =>
    String(dp.payment_date || '').startsWith(`${monthKey}-`)
  );
  const periodSavingsMovements = dedupeById(savingsMovements).filter((sm) =>
    String(sm.movement_date || '').startsWith(`${monthKey}-`)
  );

  const summary = calculatePeriodSummary({
    incomes: periodIncomes,
    bills: periodBills,
    expenses: periodExpenses,
    referenceDate,
  });

  // Fijos vs Variables
  let fixedBillsAmount = 0;
  let variableBillsAmount = 0;
  for (const bill of periodBills) {
    const amt = getBillEffectiveCommitment(bill, referenceDate);
    if (bill.bill_type === BILL_TYPES.VARIABLE) {
      variableBillsAmount += amt;
    } else {
      fixedBillsAmount += amt;
    }
  }

  const debtPaidAmount = periodDebtPayments.reduce(
    (s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)),
    0
  );

  // Cuotas de deudas activas aún no pagadas en el período (sin duplicar las pagadas ni las incluidas en Cuentas)
  const paidDebtIds = new Set(periodDebtPayments.map((dp) => dp.debt_id));
  let pendingDebtInstallments = 0;
  for (const rawDebt of dedupeById(debts)) {
    const d = recomputeDebtMetrics(rawDebt, debtPayments, referenceDate);
    if (d.effectiveStatus !== DEBT_STATUS.ACTIVE) continue;
    if (d.included_in_bills) continue;
    if (paidDebtIds.has(d.id)) continue;
    const startMk = String(d.due_date || d.created_at || monthKey).slice(0, 7);
    if (monthKey < startMk) continue;
    pendingDebtInstallments += d.nextDueAmount;
  }

  const totalDebtCommitments = debtPaidAmount + pendingDebtInstallments;
  const fixedOutflows = fixedBillsAmount + totalDebtCommitments;
  const variableOutflows = variableBillsAmount + summary.totalExpenses;
  const combinedOutflows = fixedOutflows + variableOutflows;

  const fixedPercentage =
    combinedOutflows > 0 ? Math.round((fixedOutflows / combinedOutflows) * 1000) / 10 : 0;
  const variablePercentage =
    combinedOutflows > 0 ? Math.round((variableOutflows / combinedOutflows) * 1000) / 10 : 0;

  // Ahorro mensual
  let savingsDeposits = 0;
  let savingsWithdrawals = 0;
  for (const sm of periodSavingsMovements) {
    const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
    if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) {
      savingsWithdrawals += amt;
    } else {
      savingsDeposits += amt;
    }
  }
  const monthlySavingsNet = savingsDeposits - savingsWithdrawals;
  const monthlySavingsRate =
    summary.totalIncome > 0
      ? Math.round((monthlySavingsNet / summary.totalIncome) * 1000) / 10
      : null;

  // Compromisos y capacidad de ahorro
  const totalCommitmentsWithDebts = summary.totalCommitments + totalDebtCommitments;
  const committedIncomePercentage =
    summary.totalIncome > 0
      ? Math.round((totalCommitmentsWithDebts / summary.totalIncome) * 1000) / 10
      : null;
  const totalOutflowsWithDebts = summary.totalOutflows + totalDebtCommitments;
  const totalOutflowPercentage =
    summary.totalIncome > 0
      ? Math.round((totalOutflowsWithDebts / summary.totalIncome) * 1000) / 10
      : null;

  const availableAfterCommitments = summary.totalIncome - totalCommitmentsWithDebts;
  const savingsCapacity = summary.totalIncome - totalOutflowsWithDebts;
  const savingsCapacityRate =
    summary.totalIncome > 0
      ? Math.round((savingsCapacity / summary.totalIncome) * 1000) / 10
      : null;
  const realAvailableBalance = savingsCapacity - monthlySavingsNet;

  // Evolución del patrimonio (únicamente si hay >= 2 períodos y datos de ahorro o deudas)
  const netWorth = calculateNetWorthEvolution({
    periods,
    incomes,
    expenses,
    bills,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
    referenceDate,
  });

  return {
    monthKey,
    periodLabel: period?.label || formatMonthLabel(monthKey),
    totalIncome: summary.totalIncome,
    hasIncome: summary.totalIncome > 0,
    monthlySavingsNet,
    savingsDeposits,
    savingsWithdrawals,
    monthlySavingsRate,
    totalCommitmentsWithDebts,
    committedIncomePercentage,
    totalOutflowsWithDebts,
    totalOutflowPercentage,
    fixedOutflows,
    variableOutflows,
    fixedPercentage,
    variablePercentage,
    savingsCapacity,
    savingsCapacityRate,
    availableAfterCommitments,
    realAvailableBalance,
    netWorth,
  };
}

export function calculateNetWorthEvolution({
  periods = [],
  incomes = [],
  expenses = [],
  bills = [],
  debts = [],
  debtPayments = [],
  savingsGoals = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const uniquePeriods = dedupeById(periods).sort((a, b) =>
    a.month_key.localeCompare(b.month_key)
  );
  const uniqueDebts = dedupeById(debts);
  const uniqueDebtPayments = dedupeById(debtPayments);
  const uniqueGoals = dedupeById(savingsGoals);
  const uniqueSavingsMovements = dedupeById(savingsMovements);

  if (uniquePeriods.length < 2) {
    return {
      hasSufficientData: false,
      reason: 'Se necesitan al menos 2 períodos mensuales registrados para calcular la evolución del patrimonio.',
      series: [],
    };
  }

  if (uniqueGoals.length === 0 && uniqueDebts.length === 0) {
    return {
      hasSufficientData: false,
      reason: 'Registra al menos una meta de ahorro o una deuda para medir patrimonio (activos y pasivos).',
      series: [],
    };
  }

  const debtSummaryNow = calculateDebtSummary({
    debts: uniqueDebts,
    debtPayments: uniqueDebtPayments,
    referenceDate,
  });
  const savingsSummaryNow = calculateSavingsSummary({
    goals: uniqueGoals,
    movements: uniqueSavingsMovements,
    referenceDate,
  });

  // Reconstrucción exacta hacia atrás por mes
  let runningCash = 0;
  const series = uniquePeriods.map((period) => {
    const mk = period.month_key;
    const pIncomes = dedupeById(incomes).filter((i) => i.period_id === period.id);
    const pExpenses = dedupeById(expenses).filter((e) => e.period_id === period.id);
    const pBills = dedupeById(bills).filter((b) => b.period_id === period.id);
    const pDebtPay = uniqueDebtPayments.filter((dp) =>
      String(dp.payment_date || '').startsWith(`${mk}-`)
    );
    const pSav = uniqueSavingsMovements.filter((sm) =>
      String(sm.movement_date || '').startsWith(`${mk}-`)
    );

    const incSum = pIncomes.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0);
    const expSum = pExpenses.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0);
    const billSum = pBills
      .filter((b) => b.status === BILL_STATUS.PAID)
      .reduce((s, b) => s + Math.max(0, Math.round(Number(b.paid_amount ?? b.budgeted_amount) || 0)), 0);
    const debtPaySum = pDebtPay.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0);
    let savNet = 0;
    for (const sm of pSav) {
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      savNet += sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL ? -amt : amt;
    }

    runningCash += incSum - expSum - billSum - debtPaySum - savNet;

    // Ahorro acumulado hasta el fin del mes mk (reconstruido desde saldo actual menos movimientos posteriores a mk)
    let savingsAfterMonth = 0;
    for (const sm of uniqueSavingsMovements) {
      if (String(sm.movement_date || '').slice(0, 7) > mk) {
        const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
        savingsAfterMonth += sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL ? -amt : amt;
      }
    }
    const savingsAtMonth = Math.max(0, savingsSummaryNow.totalSavedAmount - savingsAfterMonth);

    // Pasivos (deuda pendiente) al fin del mes mk
    let debtAtMonth = 0;
    for (const d of debtSummaryNow.items) {
      const debtStartMk = String(d.created_at || d.due_date || mk).slice(0, 7);
      if (mk < debtStartMk) continue;
      const paymentsAfterMonth = uniqueDebtPayments
        .filter((dp) => dp.debt_id === d.id && String(dp.payment_date || '').slice(0, 7) > mk)
        .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);
      debtAtMonth += d.remaining_balance + paymentsAfterMonth;
    }

    const totalAssets = savingsAtMonth + runningCash;
    const netWorth = totalAssets - debtAtMonth;

    return {
      monthKey: mk,
      label: period.label,
      savingsAssets: savingsAtMonth,
      cashSurplus: runningCash,
      totalAssets,
      totalLiabilities: debtAtMonth,
      netWorth,
    };
  });

  const latest = series[series.length - 1];
  const previous = series[series.length - 2];

  return {
    hasSufficientData: true,
    latestNetWorth: latest.netWorth,
    deltaVsPrevious: latest.netWorth - previous.netWorth,
    series,
  };
}

// ----------------------------------------------------------------------------
// 3. DASHBOARD FINANCIERO AVANZADO
// ----------------------------------------------------------------------------

export function buildAdvancedDashboard({
  selectedPeriodId = null,
  periods = [],
  incomes = [],
  expenses = [],
  bills = [],
  billTemplates = [],
  budgets = [],
  debts = [],
  debtPayments = [],
  savingsGoals = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const ascPeriods = dedupeById(periods).sort((a, b) =>
    a.month_key.localeCompare(b.month_key)
  );
  const selectedPeriod =
    ascPeriods.find((p) => p.id === selectedPeriodId) ||
    ascPeriods[ascPeriods.length - 1] ||
    null;

  const monthlySeries = ascPeriods.map((p) => {
    const pIncomes = dedupeById(incomes).filter((i) => i.period_id === p.id);
    const pExpenses = dedupeById(expenses).filter((e) => e.period_id === p.id);
    const pBills = dedupeById(bills).filter((b) => b.period_id === p.id);
    const pSummary = calculatePeriodSummary({
      incomes: pIncomes,
      bills: pBills,
      expenses: pExpenses,
      referenceDate,
    });
    const pDebtPaid = dedupeById(debtPayments)
      .filter((dp) => String(dp.payment_date || '').startsWith(`${p.month_key}-`))
      .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);
    let pSavNet = 0;
    for (const sm of dedupeById(savingsMovements)) {
      if (!String(sm.movement_date || '').startsWith(`${p.month_key}-`)) continue;
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      pSavNet += sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL ? -amt : amt;
    }

    return {
      periodId: p.id,
      monthKey: p.month_key,
      label: p.label,
      income: pSummary.totalIncome,
      expenses: pSummary.totalExpenses,
      bills: pSummary.totalCommitments,
      debtPayments: pDebtPaid,
      totalOutflows: pSummary.totalOutflows + pDebtPaid,
      netSavings: pSavNet,
      availableMoney: pSummary.availableMoney - pDebtPaid - Math.max(0, pSavNet),
      stage12Available: pSummary.availableMoney,
    };
  });

  const selIdx = selectedPeriod
    ? monthlySeries.findIndex((m) => m.periodId === selectedPeriod.id)
    : monthlySeries.length - 1;
  const currentPoint = monthlySeries[selIdx] || null;
  const previousPoint = selIdx > 0 ? monthlySeries[selIdx - 1] : null;

  function makeDelta(curr, prev) {
    if (prev === null || prev === undefined) return null;
    const delta = curr - prev;
    const pct = prev > 0 ? Math.round((delta / prev) * 1000) / 10 : null;
    return { current: curr, previous: prev, delta, percentage: pct };
  }

  const comparisons =
    currentPoint && previousPoint
      ? {
          previousLabel: previousPoint.label,
          income: makeDelta(currentPoint.income, previousPoint.income),
          expenses: makeDelta(currentPoint.expenses, previousPoint.expenses),
          totalOutflows: makeDelta(currentPoint.totalOutflows, previousPoint.totalOutflows),
          netSavings: makeDelta(currentPoint.netSavings, previousPoint.netSavings),
          availableMoney: makeDelta(currentPoint.availableMoney, previousPoint.availableMoney),
        }
      : null;

  const indicators = calculateFinancialIndicators({
    period: selectedPeriod,
    periods: ascPeriods,
    incomes,
    expenses,
    bills,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
    referenceDate,
  });

  const alerts = buildFinancialAlerts({
    activePeriod: selectedPeriod,
    periods: ascPeriods,
    incomes,
    expenses,
    bills,
    billTemplates,
    budgets,
    debts,
    debtPayments,
    savingsMovements,
    referenceDate,
  });

  return {
    selectedPeriod,
    currentPoint,
    previousPoint,
    comparisons,
    monthlySeries,
    indicators,
    alerts,
  };
}

// ----------------------------------------------------------------------------
// 4. ANÁLISIS PROFUNDO DE GASTOS
// ----------------------------------------------------------------------------

export function analyzeExpenses({
  periods = [],
  expenses = [],
  bills = [],
  selectedPeriodId = 'all',
  selectedCategory = 'all',
} = {}) {
  const ascPeriods = dedupeById(periods).sort((a, b) =>
    a.month_key.localeCompare(b.month_key)
  );
  const periodMap = new Map(ascPeriods.map((p) => [p.id, p]));
  const uniqueExpenses = dedupeById(expenses);

  // Detectar recurrencia por descripción normalizada presente en >= 2 meses distintos
  const monthsByDesc = new Map();
  for (const exp of uniqueExpenses) {
    const normDesc = normalizeText(exp.description);
    if (!normDesc) continue;
    const mk = periodMap.get(exp.period_id)?.month_key || String(exp.expense_date || '').slice(0, 7);
    if (!monthsByDesc.has(normDesc)) monthsByDesc.set(normDesc, new Set());
    monthsByDesc.get(normDesc).add(mk);
  }

  // Promedio por categoría para detectar gastos extraordinarios por monto atípico (>= 2x promedio)
  const categoryStats = new Map();
  for (const exp of uniqueExpenses) {
    const cat = exp.category || 'Otros';
    if (!categoryStats.has(cat)) categoryStats.set(cat, { sum: 0, count: 0 });
    const st = categoryStats.get(cat);
    st.sum += Math.max(0, Math.round(Number(exp.amount) || 0));
    st.count += 1;
  }

  const scopedExpenses = uniqueExpenses.filter((exp) => {
    if (selectedPeriodId !== 'all' && exp.period_id !== selectedPeriodId) return false;
    if (selectedCategory !== 'all' && exp.category !== selectedCategory) return false;
    return true;
  });

  let totalAmount = 0;
  let recurringTotal = 0;
  let extraordinaryTotal = 0;
  const recurringItems = [];
  const extraordinaryItems = [];

  const catTotals = {};
  for (const c of EXPENSE_CATEGORIES) {
    catTotals[c] = { category: c, count: 0, total: 0 };
  }

  for (const exp of scopedExpenses) {
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    totalAmount += amt;
    const cat = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Otros';
    catTotals[cat].count += 1;
    catTotals[cat].total += amt;

    const normDesc = normalizeText(exp.description);
    const monthsCount = monthsByDesc.get(normDesc)?.size || 1;
    const catAvg = categoryStats.get(cat)?.count
      ? categoryStats.get(cat).sum / categoryStats.get(cat).count
      : amt;

    const isRecurring = monthsCount >= 2;
    const enriched = {
      ...exp,
      classification: isRecurring ? 'recurring' : 'extraordinary',
      reason: isRecurring
        ? `Repetido en ${monthsCount} meses`
        : catAvg > 0 && amt >= catAvg * 2 && (categoryStats.get(cat)?.count || 0) >= 3
        ? 'Monto atípico (>2x promedio)'
        : 'Gasto puntual del período',
    };

    if (isRecurring) {
      recurringTotal += amt;
      recurringItems.push(enriched);
    } else {
      extraordinaryTotal += amt;
      extraordinaryItems.push(enriched);
    }
  }

  // También sumar cuentas recurrentes vs únicas del alcance si se desea referencia
  const scopedBills = dedupeById(bills).filter((b) =>
    selectedPeriodId === 'all' ? true : b.period_id === selectedPeriodId
  );
  const recurringBillsTotal = scopedBills
    .filter((b) => b.is_recurring)
    .reduce((s, b) => s + getBillEffectiveCommitment(b), 0);
  const oneOffBillsTotal = scopedBills
    .filter((b) => !b.is_recurring)
    .reduce((s, b) => s + getBillEffectiveCommitment(b), 0);

  const byCategory = Object.values(catTotals)
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .map((c) => ({
      ...c,
      percentage: totalAmount > 0 ? Math.round((c.total / totalAmount) * 1000) / 10 : 0,
    }));

  // Detectar aumentos importantes respecto del mes anterior
  const targetPeriod =
    selectedPeriodId !== 'all'
      ? ascPeriods.find((p) => p.id === selectedPeriodId)
      : ascPeriods[ascPeriods.length - 1] || null;
  const targetIdx = targetPeriod
    ? ascPeriods.findIndex((p) => p.id === targetPeriod.id)
    : -1;
  const prevPeriod = targetIdx > 0 ? ascPeriods[targetIdx - 1] : null;

  const significantIncreases = [];
  if (targetPeriod && prevPeriod) {
    const currCatMap = {};
    const prevCatMap = {};
    for (const exp of uniqueExpenses) {
      if (selectedCategory !== 'all' && exp.category !== selectedCategory) continue;
      const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
      if (exp.period_id === targetPeriod.id) {
        currCatMap[exp.category] = (currCatMap[exp.category] || 0) + amt;
      } else if (exp.period_id === prevPeriod.id) {
        prevCatMap[exp.category] = (prevCatMap[exp.category] || 0) + amt;
      }
    }

    for (const cat of EXPENSE_CATEGORIES) {
      const currAmt = currCatMap[cat] || 0;
      const prevAmt = prevCatMap[cat] || 0;
      const delta = currAmt - prevAmt;
      if (delta <= 0) continue;

      const pct = prevAmt > 0 ? Math.round((delta / prevAmt) * 1000) / 10 : null;
      const isSignificant =
        (prevAmt > 0 && pct >= 20 && delta >= 10000) ||
        (prevAmt === 0 && currAmt >= 20000);

      if (isSignificant) {
        significantIncreases.push({
          category: cat,
          currentAmount: currAmt,
          previousAmount: prevAmt,
          delta,
          percentage: pct,
          currentLabel: targetPeriod.label,
          previousLabel: prevPeriod.label,
        });
      }
    }
    significantIncreases.sort((a, b) => b.delta - a.delta);
  }

  return {
    selectedPeriod: targetPeriod,
    previousPeriod: prevPeriod,
    count: scopedExpenses.length,
    totalAmount,
    averageAmount: scopedExpenses.length > 0 ? Math.round(totalAmount / scopedExpenses.length) : 0,
    topCategory: byCategory[0] || null,
    byCategory,
    significantIncreases,
    recurringTotal,
    extraordinaryTotal,
    recurringPercentage:
      totalAmount > 0 ? Math.round((recurringTotal / totalAmount) * 1000) / 10 : 0,
    extraordinaryPercentage:
      totalAmount > 0 ? Math.round((extraordinaryTotal / totalAmount) * 1000) / 10 : 0,
    recurringItems: recurringItems.sort((a, b) => b.amount - a.amount),
    extraordinaryItems: extraordinaryItems.sort((a, b) => b.amount - a.amount),
    recurringBillsTotal,
    oneOffBillsTotal,
  };
}

// ----------------------------------------------------------------------------
// 5. SIMULADOR FINANCIERO INDEPENDIENTE (SIN MUTAR DATOS REALES)
// ----------------------------------------------------------------------------

export function simulateFinancialScenario({
  targetMonthKey = getCurrentMonthKey(),
  horizonMonths = 6,
  periods = [],
  incomes = [],
  bills = [],
  billTemplates = [],
  expenses = [],
  categoryBudgets = [],
  debts = [],
  debtPayments = [],
  savingsMovements = [],
  scenario = {},
  referenceDate = getTodayISO(),
} = {}) {
  const expenseReductionAmount = Math.max(
    0,
    Math.round(Number(scenario.expenseReductionAmount) || 0)
  );
  const extraMonthlySavings = Math.max(
    0,
    Math.round(Number(scenario.extraMonthlySavings) || 0)
  );
  const debtPrepaymentAmount = Math.max(
    0,
    Math.round(Number(scenario.debtPrepaymentAmount) || 0)
  );
  const incomeChangeAmount = Math.round(Number(scenario.incomeChangeAmount) || 0);

  const baseProjection = calculateFinancialProjection({
    targetMonthKey,
    periods,
    incomes,
    bills,
    billTemplates,
    expenses,
    categoryBudgets,
    debts,
    debtPayments,
    savingsMovements,
    horizonMonths,
    carryOverBalance: true,
    includeBudgetRemaining: true,
    referenceDate,
  });

  // Simular deudas clonadas si hay pago anticipado de deudas
  const clonedDebts = structuredClone(dedupeById(debts));
  const debtSummaryBase = calculateDebtSummary({
    debts: clonedDebts,
    debtPayments,
    referenceDate,
  });

  // Aplicar pago anticipado en clones ordenados por mayor tasa de interés (estrategia avalancha) o menor saldo
  let prepaymentRemaining = debtPrepaymentAmount;
  const activeClones = debtSummaryBase.items
    .filter((d) => d.effectiveStatus === DEBT_STATUS.ACTIVE && !d.included_in_bills && d.remaining_balance > 0)
    .sort((a, b) => (b.interest_rate ?? 0) - (a.interest_rate ?? 0) || a.remaining_balance - b.remaining_balance);

  const simTrackers = new Map();
  for (const d of debtSummaryBase.items) {
    simTrackers.set(d.id, {
      debt: d,
      simulatedRemaining: d.remaining_balance,
      simulatedPaidInstallments: d.paid_installments,
    });
  }

  let appliedPrepayment = 0;
  for (const active of activeClones) {
    if (prepaymentRemaining <= 0) break;
    const tracker = simTrackers.get(active.id);
    const apply = Math.min(prepaymentRemaining, tracker.simulatedRemaining);
    tracker.simulatedRemaining -= apply;
    prepaymentRemaining -= apply;
    appliedPrepayment += apply;
  }

  const baseTimeline = baseProjection.futureTimeline;
  let simRunningBalance = baseTimeline[0]?.openingBalance ?? 0;
  let cumulativeExtraSavings = 0;

  const simulatedTimeline = baseTimeline.map((baseMonth, index) => {
    const openingBalance = simRunningBalance;
    const baseIncome = baseMonth.realBreakdown.totalIncome;
    const simIncome = Math.max(0, baseIncome + incomeChangeAmount);

    // Gastos & remanente reducibles (no bajar debajo de 0)
    const baseVariableExpenses =
      baseMonth.realBreakdown.expenses + baseMonth.estimatedBreakdown.remainingBudgets;
    const adjustedExpenses = Math.max(0, baseVariableExpenses - expenseReductionAmount);
    const realizedExpenseReduction = baseVariableExpenses - adjustedExpenses;

    // Deudas simuladas para este mes (tras pago anticipado en mes 0)
    const monthDebtPayments = dedupeById(debtPayments).filter((dp) =>
      String(dp.payment_date || '').startsWith(`${baseMonth.monthKey}-`)
    );
    const paidDebtIds = new Set(monthDebtPayments.map((dp) => dp.debt_id));
    let simEstimatedDebt = 0;
    for (const tracker of simTrackers.values()) {
      const { debt } = tracker;
      if (debt.effectiveStatus !== DEBT_STATUS.ACTIVE) continue;
      if (debt.included_in_bills) continue;
      if (paidDebtIds.has(debt.id)) continue;
      const startMk = String(debt.due_date || debt.created_at || baseMonth.monthKey).slice(0, 7);
      if (baseMonth.monthKey < startMk) continue;
      if (tracker.simulatedRemaining <= 0) continue;
      if (debt.total_installments > 0 && tracker.simulatedPaidInstallments >= debt.total_installments) {
        continue;
      }
      const quota =
        debt.monthly_installment > 0
          ? Math.min(debt.monthly_installment, tracker.simulatedRemaining)
          : tracker.simulatedRemaining;
      simEstimatedDebt += quota;
      tracker.simulatedRemaining = Math.max(0, tracker.simulatedRemaining - quota);
      tracker.simulatedPaidInstallments += 1;
    }

    const debtPrepaymentOutflowThisMonth = index === 0 ? appliedPrepayment : 0;
    const totalDebtOutflow =
      baseMonth.realBreakdown.debtPayments + simEstimatedDebt + debtPrepaymentOutflowThisMonth;

    const totalBillsOutflow =
      baseMonth.realBreakdown.paidBills + baseMonth.estimatedBreakdown.pendingBills;
    const totalSavingsOutflow = baseMonth.realBreakdown.savingsNet + extraMonthlySavings;
    cumulativeExtraSavings += extraMonthlySavings;

    const totalOutflows =
      totalBillsOutflow + adjustedExpenses + totalDebtOutflow + totalSavingsOutflow;
    const netMonthResult = simIncome - totalOutflows;
    const projectedClosingBalance = openingBalance + netMonthResult;
    simRunningBalance = projectedClosingBalance;

    const remainingDebtAfterMonth = Array.from(simTrackers.values()).reduce(
      (s, t) => s + t.simulatedRemaining,
      0
    );

    return {
      monthKey: baseMonth.monthKey,
      label: baseMonth.label,
      openingBalance,
      simIncome,
      adjustedExpenses,
      realizedExpenseReduction,
      totalBillsOutflow,
      totalDebtOutflow,
      totalSavingsOutflow,
      netMonthResult,
      projectedClosingBalance,
      baseClosingBalance: baseMonth.projectedClosingBalance,
      balanceDelta: projectedClosingBalance - baseMonth.projectedClosingBalance,
      remainingDebtAfterMonth,
      cumulativeExtraSavings,
    };
  });

  const firstSim = simulatedTimeline[0] || null;
  const lastSim = simulatedTimeline[simulatedTimeline.length - 1] || null;

  // Saldo deuda base al final del horizonte
  const debtEndBase = Math.max(
    0,
    debtSummaryBase.totalRemainingBalance -
      baseTimeline.reduce(
        (s, m) => s + m.realBreakdown.debtPayments + m.estimatedBreakdown.pendingDebtInstallments,
        0
      )
  );
  const debtEndSim = lastSim?.remainingDebtAfterMonth ?? debtSummaryBase.totalRemainingBalance;

  return {
    scenario: {
      expenseReductionAmount,
      extraMonthlySavings,
      debtPrepaymentAmount,
      appliedPrepayment,
      incomeChangeAmount,
    },
    baseTimeline,
    simulatedTimeline,
    summaryImpact: {
      month1BaseBalance: firstSim?.baseClosingBalance ?? 0,
      month1SimBalance: firstSim?.projectedClosingBalance ?? 0,
      month1BalanceDelta: firstSim?.balanceDelta ?? 0,
      horizonBaseBalance: lastSim?.baseClosingBalance ?? 0,
      horizonSimBalance: lastSim?.projectedClosingBalance ?? 0,
      horizonBalanceDelta: lastSim?.balanceDelta ?? 0,
      totalExtraSaved: cumulativeExtraSavings,
      debtReducedExtra: Math.max(0, debtEndBase - debtEndSim),
      finalSimulatedDebt: debtEndSim,
    },
  };
}

// ----------------------------------------------------------------------------
// 6. COMPARACIÓN HISTÓRICA ENTRE DOS MESES CUALESQUIERA
// ----------------------------------------------------------------------------

export function compareTwoPeriods({
  periodAId,
  periodBId,
  periods = [],
  incomes = [],
  expenses = [],
  bills = [],
  debtPayments = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const ascPeriods = dedupeById(periods).sort((a, b) =>
    a.month_key.localeCompare(b.month_key)
  );
  if (ascPeriods.length === 0) return null;

  const periodA = ascPeriods.find((p) => p.id === periodAId) || ascPeriods[ascPeriods.length - 1];
  const fallbackB =
    ascPeriods.length > 1
      ? ascPeriods.find((p) => p.id !== periodA.id) || ascPeriods[0]
      : periodA;
  const periodB = ascPeriods.find((p) => p.id === periodBId) || fallbackB;

  const buildSnapshot = (p) => {
    const pInc = dedupeById(incomes).filter((i) => i.period_id === p.id);
    const pExp = dedupeById(expenses).filter((e) => e.period_id === p.id);
    const pBil = dedupeById(bills).filter((b) => b.period_id === p.id);
    const summary = calculatePeriodSummary({
      incomes: pInc,
      bills: pBil,
      expenses: pExp,
      referenceDate,
    });
    const debtPaid = dedupeById(debtPayments)
      .filter((dp) => String(dp.payment_date || '').startsWith(`${p.month_key}-`))
      .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);
    let savNet = 0;
    for (const sm of dedupeById(savingsMovements)) {
      if (!String(sm.movement_date || '').startsWith(`${p.month_key}-`)) continue;
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      savNet += sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL ? -amt : amt;
    }

    return {
      period: p,
      totalIncome: summary.totalIncome,
      totalExpenses: summary.totalExpenses,
      totalBills: summary.totalCommitments,
      totalDebtPayments: debtPaid,
      netSavings: savNet,
      totalOutflows: summary.totalOutflows + debtPaid,
      availableMoney: summary.availableMoney - debtPaid - Math.max(0, savNet),
      expenseByCategoryMap: summary.expenseByCategoryMap,
    };
  };

  const snapA = buildSnapshot(periodA);
  const snapB = buildSnapshot(periodB);

  const metricDiff = (label, valA, valB, invertPolarity = false) => {
    const delta = valA - valB;
    const percentage = valB !== 0 ? Math.round((delta / Math.abs(valB)) * 1000) / 10 : null;
    return { label, valueA: valA, valueB: valB, delta, percentage, invertPolarity };
  };

  const metrics = [
    metricDiff('Ingresos', snapA.totalIncome, snapB.totalIncome, false),
    metricDiff('Gastos diarios', snapA.totalExpenses, snapB.totalExpenses, true),
    metricDiff('Cuentas mensuales', snapA.totalBills, snapB.totalBills, true),
    metricDiff('Pagos de deudas', snapA.totalDebtPayments, snapB.totalDebtPayments, true),
    metricDiff('Ahorro neto', snapA.netSavings, snapB.netSavings, false),
    metricDiff('Egresos totales', snapA.totalOutflows, snapB.totalOutflows, true),
    metricDiff('Saldo disponible', snapA.availableMoney, snapB.availableMoney, false),
  ];

  const categoryComparison = EXPENSE_CATEGORIES.map((cat) => {
    const valA = snapA.expenseByCategoryMap[cat]?.total || 0;
    const valB = snapB.expenseByCategoryMap[cat]?.total || 0;
    const delta = valA - valB;
    const percentage = valB > 0 ? Math.round((delta / valB) * 1000) / 10 : null;
    return { category: cat, valueA: valA, valueB: valB, delta, percentage };
  })
    .filter((c) => c.valueA > 0 || c.valueB > 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  // Tendencia general multi-mes (al alza / a la baja / estable)
  const historySeries = ascPeriods.map(buildSnapshot);
  const calcTrend = (arr, field) => {
    if (arr.length < 2) return 'insufficient';
    const first = arr[0][field];
    const last = arr[arr.length - 1][field];
    if (last > first * 1.05 && last - first >= 5000) return 'up';
    if (last < first * 0.95 && first - last >= 5000) return 'down';
    return 'stable';
  };

  return {
    periodA: snapA,
    periodB: snapB,
    metrics,
    categoryComparison,
    historySeries,
    trends: {
      income: calcTrend(historySeries, 'totalIncome'),
      expenses: calcTrend(historySeries, 'totalExpenses'),
      savings: calcTrend(historySeries, 'netSavings'),
    },
  };
}
