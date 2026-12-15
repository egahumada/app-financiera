// Automatización financiera inteligente — Etapa 5.
// Reglas recurrentes con ocurrencias únicas, detección de duplicados,
// recordatorios configurables, cierre mensual reproducible y proyección 30/60/90 días.

import { buildFinancialAlerts, calculateFinancialIndicators } from './analytics.js';
import { formatCLP } from './currency.js';
import {
  addDaysISO,
  addMonthsClampedISO,
  addYearsClampedISO,
  buildDueDateForMonth,
  diffDaysISO,
  formatDateCL,
  formatMonthLabel,
  getCurrentMonthKey,
  getTodayISO,
} from './dates.js';
import {
  BILL_STATUS,
  DEBT_STATUS,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  SAVINGS_MOVEMENT_TYPES,
  buildPeriodComparison,
  calculateCategoryBudgets,
  calculateDebtSummary,
  calculatePeriodSummary,
  recomputeDebtMetrics,
} from './finance.js';

export const ASSOCIATED_ACCOUNTS = [
  'Cuenta Corriente',
  'Cuenta Vista / RUT',
  'Débito',
  'Crédito',
  'Efectivo',
  'Transferencia',
  'Otro',
];

export const RECURRING_FREQUENCIES = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  annual: 'Anual',
  custom: 'Personalizada',
};

export const DEFAULT_REMINDER_PREFERENCES = {
  due_upcoming: true,
  due_overdue: true,
  budget_warning: true,
  budget_exceeded: true,
  negative_projection: true,
  recurring_pending: true,
  browser_notifications: false,
};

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

// ----------------------------------------------------------------------------
// 1. MOVIMIENTOS RECURRENTES Y CONTROL DE OCURRENCIAS ÚNICAS
// ----------------------------------------------------------------------------

export function computeNextRunDate(rule, currentRunDateISO = null) {
  const baseDate = currentRunDateISO || rule.next_run_date || rule.start_date;
  const anchorDay =
    rule.anchor_day || Number.parseInt(String(rule.start_date || baseDate).slice(8, 10), 10) || 1;

  if (rule.frequency === 'weekly') {
    return addDaysISO(baseDate, 7);
  }
  if (rule.frequency === 'biweekly') {
    return addDaysISO(baseDate, 14);
  }
  if (rule.frequency === 'annual') {
    return addYearsClampedISO(baseDate, 1, anchorDay);
  }
  if (rule.frequency === 'custom') {
    const interval = Math.max(1, Math.round(Number(rule.custom_interval_days) || 30));
    return addDaysISO(baseDate, interval);
  }
  return addMonthsClampedISO(baseDate, 1, anchorDay);
}

export function buildOccurrenceKey(ruleId, scheduledDate) {
  return `${ruleId}:${scheduledDate}`;
}

export function generateOccurrencesForRule({
  rule,
  existingOccurrences = [],
  upToDateISO = getTodayISO(),
  idGenerator,
} = {}) {
  if (!rule || rule.is_active === false) {
    return { newOccurrences: [], nextRunDate: rule?.next_run_date || null };
  }

  const existingKeys = new Set(existingOccurrences.map((o) => o.occurrence_key));
  let cursor = rule.next_run_date || rule.start_date;
  const newOccurrences = [];
  let guard = 0;

  while (cursor && cursor <= upToDateISO && guard < 120) {
    if (rule.end_date && cursor > rule.end_date) {
      break;
    }

    const occKey = buildOccurrenceKey(rule.id, cursor);
    if (!existingKeys.has(occKey)) {
      newOccurrences.push({
        id: idGenerator(),
        rule_id: rule.id,
        occurrence_key: occKey,
        scheduled_date: cursor,
        amount: Math.max(1, Math.round(Number(rule.amount) || 0)),
        movement_type: rule.movement_type === 'income' ? 'income' : 'expense',
        description: rule.description,
        category: rule.category,
        associated_account: rule.associated_account || 'Cuenta Corriente',
        status: 'pending',
        linked_record_id: null,
        confirmed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      existingKeys.add(occKey);
    }

    cursor = computeNextRunDate(rule, cursor);
    guard += 1;
  }

  return {
    newOccurrences,
    nextRunDate: cursor,
  };
}

export function projectRecurringRuleDatesInRange({
  rule,
  rangeStartISO,
  rangeEndISO,
  existingOccurrenceKeys = new Set(),
} = {}) {
  if (!rule || rule.is_active === false) return [];
  const dates = [];
  let cursor = rule.next_run_date || rule.start_date;
  let guard = 0;

  while (cursor && cursor <= rangeEndISO && guard < 240) {
    if (rule.end_date && cursor > rule.end_date) break;
    if (cursor >= rangeStartISO) {
      const key = buildOccurrenceKey(rule.id, cursor);
      if (!existingOccurrenceKeys.has(key)) {
        dates.push({
          occurrenceKey: key,
          scheduledDate: cursor,
          rule,
        });
      }
    }
    cursor = computeNextRunDate(rule, cursor);
    guard += 1;
  }
  return dates;
}

// ----------------------------------------------------------------------------
// 2. DETECCIÓN DE POSIBLES DUPLICADOS Y CATEGORÍAS SUGERIDAS
// ----------------------------------------------------------------------------

function descriptionSimilarity(descA, descB) {
  const a = normalizeText(descA);
  const b = normalizeText(descB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const tokensA = new Set(a.split(/\s+/).filter((t) => t.length >= 2));
  const tokensB = new Set(b.split(/\s+/).filter((t) => t.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let common = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) common += 1;
  }
  return common / Math.max(tokensA.size, tokensB.size);
}

export function detectDuplicateMovements(
  candidate = {},
  { expenses = [], incomes = [], maxDayDiff = 2 } = {}
) {
  const targetAmount = Math.round(Number(candidate.amount) || 0);
  const targetDate = String(candidate.date || '').slice(0, 10);
  const targetCategory = normalizeText(candidate.category);
  const targetDesc = String(candidate.description || '');
  const targetType = candidate.movementType === 'income' ? 'income' : 'expense';
  const excludeId = candidate.excludeId || null;

  if (targetAmount <= 0 || !targetDate) return [];

  const pool =
    targetType === 'income'
      ? dedupeById(incomes).map((i) => ({
          id: i.id,
          date: i.income_date,
          amount: Math.round(Number(i.amount) || 0),
          category: i.concept,
          description: i.description || i.concept,
        }))
      : dedupeById(expenses).map((e) => ({
          id: e.id,
          date: e.expense_date,
          amount: Math.round(Number(e.amount) || 0),
          category: e.category,
          description: e.description,
        }));

  const matches = [];
  for (const item of pool) {
    if (excludeId && item.id === excludeId) continue;
    if (item.amount !== targetAmount) continue;

    const daysApart = Math.abs(diffDaysISO(item.date, targetDate));
    if (daysApart > maxDayDiff) continue;

    const sameCategory = normalizeText(item.category) === targetCategory;
    const sim = descriptionSimilarity(targetDesc, item.description);

    if (sameCategory || sim >= 0.5) {
      const reasons = [
        `mismo monto (${formatCLP(item.amount)})`,
        daysApart === 0 ? 'misma fecha' : `${daysApart} ${daysApart === 1 ? 'día' : 'días'} de diferencia`,
      ];
      if (sameCategory) reasons.push(`misma categoría (${item.category})`);
      if (sim >= 0.5) reasons.push('descripción similar');

      matches.push({
        ...item,
        daysApart,
        similarity: sim,
        reason: reasons.join(', '),
      });
    }
  }

  return matches.sort((a, b) => a.daysApart - b.daysApart);
}

export function getSuggestedCategories({
  movementType = 'expense',
  expenses = [],
  incomes = [],
  limit = 4,
} = {}) {
  const defaults = movementType === 'income' ? INCOME_CONCEPTS : EXPENSE_CATEGORIES;
  const counts = new Map();
  const list = movementType === 'income' ? incomes : expenses;

  for (const item of list) {
    const cat = movementType === 'income' ? item.concept : item.category;
    if (!cat || !defaults.includes(cat)) continue;
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }

  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat);

  for (const d of defaults) {
    if (!ranked.includes(d)) ranked.push(d);
  }

  return ranked.slice(0, limit);
}

export function mapAccountToPaymentMethod(associatedAccount = '') {
  const clean = String(associatedAccount || '').trim();
  if (['Débito', 'Crédito', 'Efectivo', 'Transferencia', 'Otro'].includes(clean)) {
    return clean;
  }
  if (/crédito/i.test(clean)) return 'Crédito';
  if (/efectivo/i.test(clean)) return 'Efectivo';
  if (/transferencia/i.test(clean)) return 'Transferencia';
  return 'Débito';
}

// ----------------------------------------------------------------------------
// 3. RECORDATORIOS INTELIGENTES CONFIGURABLES Y SIN DUPLICADOS
// ----------------------------------------------------------------------------

export function buildSmartReminders({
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
  recurringOccurrences = [],
  preferences = DEFAULT_REMINDER_PREFERENCES,
  referenceDate = getTodayISO(),
} = {}) {
  const prefs = { ...DEFAULT_REMINDER_PREFERENCES, ...(preferences || {}) };
  const baseAlerts = buildFinancialAlerts({
    activePeriod,
    periods,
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

  const remindersByKey = new Map();

  for (const alert of baseAlerts) {
    let prefEnabled = true;
    if (alert.type === 'budget') {
      const isExceeded = alert.severity === 'danger' || /100%|superado/i.test(alert.title);
      prefEnabled = isExceeded ? prefs.budget_exceeded : prefs.budget_warning;
    } else if (alert.type === 'due') {
      const isOverdue = alert.severity === 'danger';
      prefEnabled = isOverdue ? prefs.due_overdue : prefs.due_upcoming;
    } else if (alert.type === 'projection' || alert.type === 'deficit') {
      prefEnabled = prefs.negative_projection;
    }

    if (prefEnabled && !remindersByKey.has(alert.key)) {
      remindersByKey.set(alert.key, alert);
    }
  }

  if (prefs.recurring_pending) {
    const pendingOccs = dedupeById(recurringOccurrences)
      .filter((o) => o.status === 'pending')
      .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date)));

    for (const occ of pendingOccs) {
      const key = `recurring_pending:${occ.occurrence_key || occ.id}`;
      if (remindersByKey.has(key)) continue;
      remindersByKey.set(key, {
        id: key,
        key,
        type: 'recurring_pending',
        severity: occ.scheduled_date < referenceDate ? 'warning' : 'info',
        title: `Recurrente pendiente: ${occ.description}`,
        message: `${occ.movement_type === 'income' ? 'Ingreso' : 'Gasto'} programado el ${formatDateCL(occ.scheduled_date)} por ${formatCLP(occ.amount)}. Confirma o ajusta su monto.`,
        actionTab: 'recurrentes',
        occurrenceId: occ.id,
      });
    }
  }

  const rank = { danger: 0, warning: 1, info: 2 };
  return Array.from(remindersByKey.values()).sort(
    (a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9)
  );
}

// ----------------------------------------------------------------------------
// 4. CIERRE MENSUAL AUTOMÁTICO Y REPRODUCIBLE
// ----------------------------------------------------------------------------

export function buildMonthlyClosureSnapshot({
  period,
  periods = [],
  allIncomes = [],
  allExpenses = [],
  allBills = [],
  allBudgets = [],
  debts = [],
  debtPayments = [],
  savingsGoals = [],
  savingsMovements = [],
  referenceDate = getTodayISO(),
} = {}) {
  if (!period) throw new Error('Se requiere un período para generar el cierre mensual.');

  const monthKey = period.month_key;
  const pIncomes = dedupeById(allIncomes).filter((i) => i.period_id === period.id);
  const pExpenses = dedupeById(allExpenses).filter((e) => e.period_id === period.id);
  const pBills = dedupeById(allBills).filter((b) => b.period_id === period.id);
  const pBudgets = dedupeById(allBudgets).filter((b) => b.period_id === period.id);
  const pDebtPayments = dedupeById(debtPayments).filter((dp) =>
    String(dp.payment_date || '').startsWith(`${monthKey}-`)
  );
  const pSavings = dedupeById(savingsMovements).filter((sm) =>
    String(sm.movement_date || '').startsWith(`${monthKey}-`)
  );

  const summary = calculatePeriodSummary({
    incomes: pIncomes,
    bills: pBills,
    expenses: pExpenses,
    referenceDate,
  });

  const budgetCalc = calculateCategoryBudgets({
    budgets: pBudgets,
    expenses: pExpenses,
  });
  const exceededBudgets = budgetCalc.items
    .filter((b) => b.alertLevel === 'exceeded')
    .map((b) => ({
      category: b.category,
      budgetAmount: b.budgetAmount,
      spentAmount: b.spentAmount,
      excessAmount: Math.abs(b.remainingAmount),
      usagePercentage: b.usagePercentage,
    }));

  const debtPaidTotal = pDebtPayments.reduce(
    (s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)),
    0
  );

  const debtSummary = calculateDebtSummary({ debts, debtPayments, referenceDate });
  const pendingDebts = debtSummary.items
    .filter((d) => d.effectiveStatus === DEBT_STATUS.ACTIVE)
    .map((d) => ({
      id: d.id,
      institution: d.institution,
      description: d.description,
      remainingBalance: d.remaining_balance,
      monthlyInstallment: d.monthly_installment,
      pendingInstallments: d.pendingInstallments,
    }));

  const pendingBills = pBills
    .filter((b) => b.status !== BILL_STATUS.PAID)
    .map((b) => ({
      id: b.id,
      name: b.name,
      budgetedAmount: b.budgeted_amount,
      dueDate: b.due_date,
    }));

  let savingsDeposits = 0;
  let savingsWithdrawals = 0;
  for (const sm of pSavings) {
    const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
    if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) savingsWithdrawals += amt;
    else savingsDeposits += amt;
  }
  const netSavings = savingsDeposits - savingsWithdrawals;

  const totalOutflowsWithDebts = summary.totalOutflows + debtPaidTotal;
  const incomeExpenseDiff = summary.totalIncome - totalOutflowsWithDebts;

  // Comparación reproducible con meses anteriores
  const periodSummaries = periods.map((p) => {
    const inc = dedupeById(allIncomes).filter((i) => i.period_id === p.id);
    const exp = dedupeById(allExpenses).filter((e) => e.period_id === p.id);
    const bil = dedupeById(allBills).filter((b) => b.period_id === p.id);
    return {
      period: p,
      summary: calculatePeriodSummary({ incomes: inc, bills: bil, expenses: exp, referenceDate }),
    };
  });
  const comp = buildPeriodComparison(periodSummaries, period.id);

  const indicators = calculateFinancialIndicators({
    period,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
    referenceDate,
  });

  return {
    periodId: period.id,
    monthKey,
    label: period.label,
    totalIncome: summary.totalIncome,
    totalDailyExpenses: summary.totalExpenses,
    totalBillsCommitments: summary.totalCommitments,
    totalDebtPayments: debtPaidTotal,
    totalExpensesAndCommitments: totalOutflowsWithDebts,
    incomeMinusExpenses: incomeExpenseDiff,
    savingsDeposits,
    savingsWithdrawals,
    netSavings,
    monthlySavingsRate: indicators.monthlySavingsRate,
    expenseByCategory: summary.expenseByCategory,
    exceededBudgets,
    pendingDebts,
    pendingBills,
    totalPendingDebtBalance: debtSummary.totalRemainingBalance,
    totalPendingBillsAmount: summary.totalPending,
    previousMonthComparison: comp?.previous
      ? {
          previousLabel: comp.previous.period.label,
          incomeDelta: comp.incomeComparison?.delta ?? 0,
          expensesDelta: comp.expensesComparison?.delta ?? 0,
          outflowsDelta: comp.outflowsComparison?.delta ?? 0,
          availableDelta: comp.availableComparison?.delta ?? 0,
        }
      : null,
    generatedAt: referenceDate,
  };
}

// ----------------------------------------------------------------------------
// 5. PROYECCIÓN DE DISPONIBILIDAD A 30, 60 Y 90 DÍAS
// ----------------------------------------------------------------------------

export function calculateAvailabilityHorizon({
  activePeriod = null,
  periods = [],
  allIncomes = [],
  allExpenses = [],
  allBills = [],
  billTemplates = [],
  debts = [],
  debtPayments = [],
  savingsMovements = [],
  recurringRules = [],
  recurringOccurrences = [],
  referenceDate = getTodayISO(),
} = {}) {
  const uniquePeriods = dedupeById(periods);
  const periodByMonth = new Map(uniquePeriods.map((p) => [p.month_key, p]));
  const currentMk = activePeriod?.month_key || getCurrentMonthKey();
  const currentPeriod = activePeriod || periodByMonth.get(currentMk) || null;

  // Saldo real actual (movimientos efectivamente confirmados hasta referenceDate en el período activo)
  const pIncomes = currentPeriod
    ? dedupeById(allIncomes).filter((i) => i.period_id === currentPeriod.id)
    : dedupeById(allIncomes).filter((i) => String(i.income_date || '').startsWith(`${currentMk}-`));
  const pExpenses = currentPeriod
    ? dedupeById(allExpenses).filter((e) => e.period_id === currentPeriod.id)
    : dedupeById(allExpenses).filter((e) => String(e.expense_date || '').startsWith(`${currentMk}-`));
  const pBills = currentPeriod
    ? dedupeById(allBills).filter((b) => b.period_id === currentPeriod.id)
    : [];

  const realConfirmedIncome = pIncomes
    .filter((i) => String(i.income_date) <= referenceDate)
    .reduce((s, i) => s + Math.max(0, Math.round(Number(i.amount) || 0)), 0);
  const realPaidBills = pBills
    .filter((b) => b.status === BILL_STATUS.PAID)
    .reduce((s, b) => s + Math.max(0, Math.round(Number(b.paid_amount ?? b.budgeted_amount) || 0)), 0);
  const realExpenses = pExpenses
    .filter((e) => String(e.expense_date) <= referenceDate)
    .reduce((s, e) => s + Math.max(0, Math.round(Number(e.amount) || 0)), 0);
  const realDebtPaid = dedupeById(debtPayments)
    .filter(
      (dp) =>
        String(dp.payment_date || '').startsWith(`${currentMk}-`) &&
        String(dp.payment_date) <= referenceDate
    )
    .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);
  let realSavNet = 0;
  for (const sm of dedupeById(savingsMovements)) {
    if (
      String(sm.movement_date || '').startsWith(`${currentMk}-`) &&
      String(sm.movement_date) <= referenceDate
    ) {
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      realSavNet += sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL ? -amt : amt;
    }
  }

  const realBalance =
    realConfirmedIncome - realPaidBills - realExpenses - realDebtPaid - realSavNet;

  const existingOccKeys = new Set(
    dedupeById(recurringOccurrences).map((o) => o.occurrence_key)
  );
  const activeRules = dedupeById(recurringRules).filter((r) => r.is_active !== false);

  const horizons = [30, 60, 90].map((days) => {
    const endDate = addDaysISO(referenceDate, days);
    let expectedIncome = 0;
    let expectedExpenses = 0;

    // 1. Ingresos y gastos ya registrados con fecha futura en ventana (referenceDate, endDate]
    for (const inc of dedupeById(allIncomes)) {
      if (inc.income_date > referenceDate && inc.income_date <= endDate) {
        expectedIncome += Math.max(0, Math.round(Number(inc.amount) || 0));
      }
    }
    for (const exp of dedupeById(allExpenses)) {
      if (exp.expense_date > referenceDate && exp.expense_date <= endDate) {
        expectedExpenses += Math.max(0, Math.round(Number(exp.amount) || 0));
      }
    }

    // 2. Ocurrencias recurrentes pendientes (incluyendo vencidas pendientes de confirmación o en ventana)
    for (const occ of dedupeById(recurringOccurrences)) {
      if (occ.status !== 'pending') continue;
      if (occ.scheduled_date <= endDate) {
        const amt = Math.max(0, Math.round(Number(occ.amount) || 0));
        if (occ.movement_type === 'income') expectedIncome += amt;
        else expectedExpenses += amt;
      }
    }

    // 3. Reglas recurrentes proyectadas dentro de [referenceDate, endDate] sin duplicar ocurrencias existentes
    for (const rule of activeRules) {
      const projectedDates = projectRecurringRuleDatesInRange({
        rule,
        rangeStartISO: referenceDate,
        rangeEndISO: endDate,
        existingOccurrenceKeys: existingOccKeys,
      });
      for (const item of projectedDates) {
        const amt = Math.max(0, Math.round(Number(rule.amount) || 0));
        if (rule.movement_type === 'income') expectedIncome += amt;
        else expectedExpenses += amt;
      }
    }

    // 4. Cuentas pendientes (instancias existentes + plantillas recurrentes para meses futuros sin período)
    const monthsInWindow = new Set();
    let mCursor = referenceDate.slice(0, 7);
    const endMk = endDate.slice(0, 7);
    while (mCursor <= endMk) {
      monthsInWindow.add(mCursor);
      mCursor = addMonthsClampedISO(`${mCursor}-01`, 1, 1).slice(0, 7);
    }

    for (const mk of monthsInWindow) {
      const p = periodByMonth.get(mk);
      if (p) {
        for (const b of dedupeById(allBills).filter((x) => x.period_id === p.id)) {
          if (b.status !== BILL_STATUS.PAID && b.due_date <= endDate) {
            expectedExpenses += Math.max(0, Math.round(Number(b.budgeted_amount) || 0));
          }
        }
      } else {
        for (const tpl of dedupeById(billTemplates)) {
          if (!tpl.is_recurring || tpl.is_active === false) continue;
          const due = buildDueDateForMonth(mk, tpl.due_day ?? 5);
          if (due > referenceDate && due <= endDate) {
            expectedExpenses += Math.max(0, Math.round(Number(tpl.default_amount) || 0));
          }
        }
      }
    }

    // 5. Cuotas de deudas activas dentro de la ventana (sin duplicar pagadas ni included_in_bills)
    for (const rawDebt of dedupeById(debts)) {
      const debt = recomputeDebtMetrics(rawDebt, debtPayments, referenceDate);
      if (debt.effectiveStatus !== DEBT_STATUS.ACTIVE) continue;
      if (debt.included_in_bills) continue;
      let simBal = debt.remaining_balance;
      for (const mk of monthsInWindow) {
        if (simBal <= 0) break;
        const alreadyPaidMonth = dedupeById(debtPayments).some(
          (dp) => dp.debt_id === debt.id && String(dp.payment_date || '').startsWith(`${mk}-`)
        );
        if (alreadyPaidMonth) continue;
        const due = buildDueDateForMonth(mk, debt.due_day ?? 5);
        const startMk = String(debt.due_date || debt.created_at || mk).slice(0, 7);
        if (mk < startMk) continue;
        if (due <= endDate) {
          const quota =
            debt.monthly_installment > 0
              ? Math.min(debt.monthly_installment, simBal)
              : simBal;
          expectedExpenses += quota;
          simBal = Math.max(0, simBal - quota);
        }
      }
    }

    const projectedBalance = realBalance + expectedIncome - expectedExpenses;
    return {
      days,
      label: `Próximos ${days} días`,
      endDate,
      realBalance,
      expectedIncome,
      expectedExpenses,
      projectedBalance,
      isDeficit: projectedBalance < 0,
    };
  });

  return {
    referenceDate,
    periodLabel: currentPeriod?.label || formatMonthLabel(currentMk),
    realBalance,
    horizons,
  };
}
