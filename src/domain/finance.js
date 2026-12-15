// Lógica financiera centralizada — Etapa 1: Fundamentos de Mi Control Financiero.
// Prioridad absoluta: exactitud matemática, sin doble descuento, ingresos independientes por mes.

import {
  addDaysISO,
  addMonthsClampedISO,
  addMonthsToMonthKey,
  addYearsClampedISO,
  buildDueDateForMonth,
  formatMonthLabel,
  getCurrentMonthKey,
  getDaysInMonth,
  getLastDayOfMonthISO,
  getMonthRange,
  getMonthWeekdayOffset,
  getTodayISO,
  monthsBetween,
} from './dates.js';

export const INCOME_CONCEPTS = [
  'Sueldo líquido',
  'Horas extras',
  'Turnos nocturnos',
  'Aguinaldos',
  'Bonos',
  'Otros ingresos',
];

export const BILL_CATEGORIES = [
  'Vivienda',
  'Servicios básicos',
  'Telecomunicaciones',
  'Alimentación',
  'Familia',
  'Créditos y líneas',
  'Otros',
];

export const EXPENSE_CATEGORIES = [
  'Vivienda',
  'Alimentación',
  'Supermercado',
  'Feria/Verduras',
  'Transporte',
  'Combustible',
  'Servicios básicos',
  'Salud',
  'Deudas',
  'Entretención',
  'Otros',
];

export const PAYMENT_METHODS = [
  'Débito',
  'Crédito',
  'Efectivo',
  'Transferencia',
  'Otro',
];

export const BILL_STATUS = {
  PENDING: 'pending',
  PAID: 'paid',
  OVERDUE: 'overdue',
};

export const BILL_STATUS_LABELS = {
  pending: 'Pendiente',
  paid: 'Pagada',
  overdue: 'Vencida',
};

export const BILL_TYPES = {
  FIXED: 'fixed',
  VARIABLE: 'variable',
};

export const BILL_TYPE_LABELS = {
  fixed: 'Fija',
  variable: 'Variable',
};

export const SAMPLE_BILL_DEFINITIONS = [
  {
    key: 'mercaderia',
    name: 'Mercadería',
    default_amount: 150000,
    due_day: 5,
    category: 'Alimentación',
    bill_type: BILL_TYPES.VARIABLE,
    is_recurring: true,
    description: 'Presupuesto mensual estimado de supermercado y alimentos',
    sort_order: 1,
  },
  {
    key: 'pension_samuel',
    name: 'Pensión Samuel',
    default_amount: 0,
    due_day: 5,
    category: 'Familia',
    bill_type: BILL_TYPES.FIXED,
    is_recurring: true,
    description: 'Monto editable según acuerdo del período',
    sort_order: 2,
  },
  {
    key: 'dividendo',
    name: 'Dividendo',
    default_amount: 372000,
    due_day: 5,
    category: 'Vivienda',
    bill_type: BILL_TYPES.FIXED,
    is_recurring: true,
    description: 'Cuota mensual hipotecaria',
    sort_order: 3,
  },
  {
    key: 'linea_credito',
    name: 'Línea de crédito',
    default_amount: 0,
    due_day: 10,
    category: 'Créditos y líneas',
    bill_type: BILL_TYPES.VARIABLE,
    is_recurring: true,
    description: 'Monto editable según facturación mensual',
    sort_order: 4,
  },
  {
    key: 'gas',
    name: 'Gas',
    default_amount: 100000,
    due_day: 12,
    category: 'Servicios básicos',
    bill_type: BILL_TYPES.VARIABLE,
    is_recurring: true,
    description: 'Consumo mensual de gas',
    sort_order: 5,
  },
  {
    key: 'agua',
    name: 'Agua',
    default_amount: 47500,
    due_day: 15,
    category: 'Servicios básicos',
    bill_type: BILL_TYPES.VARIABLE,
    is_recurring: true,
    description: 'Cuenta mensual de agua potable',
    sort_order: 6,
  },
  {
    key: 'luz',
    name: 'Luz',
    default_amount: 28800,
    due_day: 18,
    category: 'Servicios básicos',
    bill_type: BILL_TYPES.VARIABLE,
    is_recurring: true,
    description: 'Cuenta mensual de electricidad',
    sort_order: 7,
  },
  {
    key: 'internet',
    name: 'Internet',
    default_amount: 21990,
    due_day: 20,
    category: 'Telecomunicaciones',
    bill_type: BILL_TYPES.FIXED,
    is_recurring: true,
    description: 'Servicio de internet hogar',
    sort_order: 8,
  },
  {
    key: 'celular',
    name: 'Celular',
    default_amount: 31034,
    due_day: 22,
    category: 'Telecomunicaciones',
    bill_type: BILL_TYPES.FIXED,
    is_recurring: true,
    description: 'Plan de telefonía móvil',
    sort_order: 9,
  },
];

export function getEffectiveBillStatus(bill, referenceDate = getTodayISO()) {
  if (!bill) return BILL_STATUS.PENDING;
  if (bill.status === BILL_STATUS.PAID) {
    return BILL_STATUS.PAID;
  }
  if (bill.status === BILL_STATUS.OVERDUE) {
    return BILL_STATUS.OVERDUE;
  }
  if (bill.due_date && referenceDate && String(bill.due_date) < String(referenceDate)) {
    return BILL_STATUS.OVERDUE;
  }
  return BILL_STATUS.PENDING;
}

export function getBillEffectiveCommitment(bill, referenceDate = getTodayISO()) {
  const status = getEffectiveBillStatus(bill, referenceDate);
  if (status === BILL_STATUS.PAID) {
    const paid = Number(bill.paid_amount);
    if (Number.isFinite(paid) && paid >= 0) {
      return Math.round(paid);
    }
  }
  const budgeted = Number(bill.budgeted_amount);
  return Number.isFinite(budgeted) && budgeted >= 0 ? Math.round(budgeted) : 0;
}

function dedupeById(items = []) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item) continue;
    const key = item.id ? String(item.id) : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Cálculo financiero centralizado para un período mensual.
 *
 * Fórmula de Etapa 1:
 *   Dinero disponible = ingresos recibidos - compromisos del período
 *
 * Donde cada cuenta participa EXACTAMENTE UNA VEZ:
 *   - Si está pagada: aporta su monto realmente pagado (`paid_amount`).
 *   - Si está pendiente o vencida: aporta su monto presupuestado (`budgeted_amount`).
 *
 * De este modo, al pagar una cuenta deja de estar pendiente y pasa a pagada
 * sin duplicar jamás su descuento sobre el dinero disponible.
 */
export function calculatePeriodSummary({
  incomes = [],
  bills = [],
  expenses = [],
  referenceDate = getTodayISO(),
} = {}) {
  const uniqueIncomes = dedupeById(incomes);
  const uniqueBills = dedupeById(bills);
  const uniqueExpenses = dedupeById(expenses);

  let totalIncome = 0;
  const incomeByConcept = {};
  for (const concept of INCOME_CONCEPTS) {
    incomeByConcept[concept] = { count: 0, total: 0 };
  }

  for (const inc of uniqueIncomes) {
    const amount = Math.max(0, Math.round(Number(inc.amount) || 0));
    totalIncome += amount;
    const concept = INCOME_CONCEPTS.includes(inc.concept) ? inc.concept : 'Otros ingresos';
    incomeByConcept[concept].count += 1;
    incomeByConcept[concept].total += amount;
  }

  let totalBudgetedBills = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalCommitments = 0;

  const paidBills = [];
  const pendingBills = [];
  const overdueBills = [];

  for (const bill of uniqueBills) {
    const status = getEffectiveBillStatus(bill, referenceDate);
    const budgeted = Math.max(0, Math.round(Number(bill.budgeted_amount) || 0));
    totalBudgetedBills += budgeted;

    if (status === BILL_STATUS.PAID) {
      const actualPaid = Math.max(0, Math.round(Number(bill.paid_amount ?? budgeted) || 0));
      paidBills.push({ ...bill, effective_status: status });
      totalPaid += actualPaid;
      totalCommitments += actualPaid;
    } else {
      pendingBills.push({ ...bill, effective_status: status });
      if (status === BILL_STATUS.OVERDUE) {
        overdueBills.push({ ...bill, effective_status: status });
      }
      totalPending += budgeted;
      totalCommitments += budgeted;
    }
  }

  let totalExpenses = 0;
  const categoryTotalsMap = {};
  for (const cat of EXPENSE_CATEGORIES) {
    categoryTotalsMap[cat] = { category: cat, count: 0, total: 0 };
  }

  for (const exp of uniqueExpenses) {
    const amount = Math.max(0, Math.round(Number(exp.amount) || 0));
    totalExpenses += amount;
    const cat = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Otros';
    categoryTotalsMap[cat].count += 1;
    categoryTotalsMap[cat].total += amount;
  }

  const expenseByCategory = Object.values(categoryTotalsMap)
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total)
    .map((item) => ({
      ...item,
      percentage:
        totalExpenses > 0 ? Math.round((item.total / totalExpenses) * 1000) / 10 : 0,
    }));

  const totalOutflows = totalCommitments + totalExpenses;
  const hasConfiguredIncome = uniqueIncomes.length > 0 && totalIncome > 0;
  const availableMoney = totalIncome - totalOutflows;
  const isDeficit = availableMoney < 0;
  const deficitAmount = isDeficit ? Math.abs(availableMoney) : 0;
  const committedPercentage =
    totalIncome > 0 ? Math.round((totalOutflows / totalIncome) * 1000) / 10 : null;
  const budgetVariance = totalCommitments - totalBudgetedBills;

  return {
    totalIncome,
    incomeCount: uniqueIncomes.length,
    hasConfiguredIncome,
    incomeByConcept,

    billCount: uniqueBills.length,
    totalBudgetedBills,
    totalPaid,
    totalPending,
    totalCommitments,
    budgetVariance,

    paidCount: paidBills.length,
    pendingCount: pendingBills.length,
    overdueCount: overdueBills.length,

    expenseCount: uniqueExpenses.length,
    totalExpenses,
    expenseByCategory,
    expenseByCategoryMap: categoryTotalsMap,
    totalOutflows,

    availableMoney,
    isDeficit,
    deficitAmount,
    committedPercentage,
    configurationState: !hasConfiguredIncome
      ? 'pending_income'
      : isDeficit
      ? 'deficit'
      : 'balanced',
  };
}

export function calculateCategoryBudgets({ budgets = [], expenses = [] } = {}) {
  const uniqueExpenses = dedupeById(expenses);
  const spentMap = {};
  for (const cat of EXPENSE_CATEGORIES) {
    spentMap[cat] = 0;
  }
  for (const exp of uniqueExpenses) {
    const cat = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Otros';
    spentMap[cat] += Math.max(0, Math.round(Number(exp.amount) || 0));
  }

  const budgetByCategory = new Map();
  for (const b of budgets) {
    if (!b?.category) continue;
    budgetByCategory.set(b.category, b);
  }

  let totalBudgeted = 0;
  let totalSpentInBudgeted = 0;

  const items = EXPENSE_CATEGORIES.map((category) => {
    const budgetRecord = budgetByCategory.get(category) || null;
    const budgetAmount = budgetRecord
      ? Math.max(0, Math.round(Number(budgetRecord.budget_amount) || 0))
      : null;
    const spentAmount = spentMap[category] || 0;
    const hasBudget = budgetRecord !== null && budgetAmount !== null;

    let remainingAmount = null;
    let usagePercentage = null;
    let alertLevel = 'unset';

    if (hasBudget) {
      totalBudgeted += budgetAmount;
      totalSpentInBudgeted += spentAmount;
      remainingAmount = budgetAmount - spentAmount;

      if (budgetAmount === 0) {
        usagePercentage = spentAmount > 0 ? 100 : 0;
        alertLevel = spentAmount > 0 ? 'exceeded' : 'unset';
      } else {
        usagePercentage = Math.round((spentAmount / budgetAmount) * 1000) / 10;
        if (spentAmount > budgetAmount) {
          alertLevel = 'exceeded';
        } else if (spentAmount === budgetAmount) {
          alertLevel = 'reached';
        } else if (spentAmount >= budgetAmount * 0.8) {
          alertLevel = 'warning';
        } else {
          alertLevel = 'ok';
        }
      }
    }

    return {
      category,
      budgetId: budgetRecord?.id || null,
      hasBudget,
      budgetAmount,
      spentAmount,
      remainingAmount,
      usagePercentage,
      alertLevel,
    };
  });

  const alerts = items.filter(
    (item) =>
      item.alertLevel === 'exceeded' ||
      item.alertLevel === 'reached' ||
      item.alertLevel === 'warning'
  );

  return {
    items,
    alerts,
    totalBudgeted,
    totalSpentInBudgeted,
  };
}

export function buildUnifiedMovements({
  incomes = [],
  expenses = [],
  bills = [],
  debtPayments = [],
  debts = [],
  savingsMovements = [],
  savingsGoals = [],
  periods = [],
} = {}) {
  const periodMap = new Map(periods.map((p) => [p.id, p]));
  const debtMap = new Map(debts.map((d) => [d.id, d]));
  const goalMap = new Map(savingsGoals.map((g) => [g.id, g]));
  const movements = [];

  for (const inc of dedupeById(incomes)) {
    const period = periodMap.get(inc.period_id);
    movements.push({
      id: inc.id,
      movementType: 'income',
      typeLabel: 'Ingreso',
      date: inc.income_date,
      title: inc.concept,
      category: inc.concept,
      description: inc.description || '',
      amount: Math.max(0, Math.round(Number(inc.amount) || 0)),
      sign: 1,
      paymentMethod: null,
      periodId: inc.period_id,
      monthKey: period?.month_key || String(inc.income_date || '').slice(0, 7),
      createdAt: inc.created_at || '',
      raw: inc,
    });
  }

  for (const exp of dedupeById(expenses)) {
    const period = periodMap.get(exp.period_id);
    movements.push({
      id: exp.id,
      movementType: 'expense',
      typeLabel: 'Gasto',
      date: exp.expense_date,
      title: exp.description,
      category: exp.category,
      description: exp.description,
      amount: Math.max(0, Math.round(Number(exp.amount) || 0)),
      sign: -1,
      paymentMethod: exp.payment_method || 'Débito',
      periodId: exp.period_id,
      monthKey: period?.month_key || String(exp.expense_date || '').slice(0, 7),
      createdAt: exp.created_at || '',
      raw: exp,
    });
  }

  for (const bill of dedupeById(bills)) {
    if (bill.status !== BILL_STATUS.PAID) continue;
    const period = periodMap.get(bill.period_id);
    const payDate = bill.paid_date || bill.due_date;
    movements.push({
      id: bill.id,
      movementType: 'bill_payment',
      typeLabel: 'Pago cuenta',
      date: payDate,
      title: bill.name,
      category: bill.category || 'Otros',
      description: bill.description || bill.name,
      amount: Math.max(0, Math.round(Number(bill.paid_amount ?? bill.budgeted_amount) || 0)),
      sign: -1,
      paymentMethod: 'Cuenta mensual',
      periodId: bill.period_id,
      monthKey: period?.month_key || String(payDate || '').slice(0, 7),
      createdAt: bill.updated_at || bill.created_at || '',
      raw: bill,
    });
  }

  for (const dp of dedupeById(debtPayments)) {
    const debt = debtMap.get(dp.debt_id);
    const label = debt ? `${debt.institution} · ${debt.description}` : 'Pago de deuda';
    const cuotaText = dp.installment_number ? `Cuota #${dp.installment_number}` : 'Abono deuda';
    movements.push({
      id: dp.id,
      movementType: 'debt_payment',
      typeLabel: 'Pago deuda',
      date: dp.payment_date,
      title: label,
      category: 'Deudas',
      description: dp.note ? `${cuotaText} · ${dp.note}` : cuotaText,
      amount: Math.max(0, Math.round(Number(dp.amount) || 0)),
      sign: -1,
      paymentMethod: debt?.debt_type || 'Deuda',
      periodId: dp.period_id || null,
      monthKey: String(dp.payment_date || '').slice(0, 7),
      createdAt: dp.created_at || '',
      raw: dp,
    });
  }

  for (const sm of dedupeById(savingsMovements)) {
    const goal = goalMap.get(sm.goal_id);
    const isDeposit = sm.movement_type !== 'withdrawal';
    movements.push({
      id: sm.id,
      movementType: isDeposit ? 'savings_deposit' : 'savings_withdrawal',
      typeLabel: isDeposit ? 'Aporte ahorro' : 'Retiro ahorro',
      date: sm.movement_date,
      title: goal ? goal.name : 'Meta de ahorro',
      category: 'Ahorro',
      description: sm.note || (isDeposit ? 'Aporte a meta de ahorro' : 'Retiro desde meta'),
      amount: Math.max(0, Math.round(Number(sm.amount) || 0)),
      sign: isDeposit ? -1 : 1,
      paymentMethod: 'Meta de ahorro',
      periodId: sm.period_id || null,
      monthKey: String(sm.movement_date || '').slice(0, 7),
      createdAt: sm.created_at || '',
      raw: sm,
    });
  }

  movements.sort(
    (a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  return movements;
}

export function filterMovements(
  movements = [],
  { month = 'all', year = 'all', category = 'all', type = 'all', query = '' } = {}
) {
  const cleanQuery = String(query ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return movements.filter((m) => {
    const dateStr = String(m.date || '');
    const mYear = dateStr.slice(0, 4);
    const mMonth = dateStr.slice(5, 7);

    if (year !== 'all' && mYear !== String(year)) return false;
    if (month !== 'all' && mMonth !== String(month)) return false;
    if (type !== 'all' && m.movementType !== type) return false;
    if (category !== 'all' && m.category !== category) return false;

    if (cleanQuery) {
      const searchable = `${m.title} ${m.description} ${m.category} ${m.paymentMethod || ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      if (!searchable.includes(cleanQuery)) return false;
    }

    return true;
  });
}

export function buildPeriodComparison(allPeriodSummaries = [], activePeriodId = null) {
  if (!allPeriodSummaries.length) return null;
  const asc = [...allPeriodSummaries].sort((a, b) =>
    a.period.month_key.localeCompare(b.period.month_key)
  );
  const idx = activePeriodId
    ? asc.findIndex((item) => item.period.id === activePeriodId)
    : asc.length - 1;
  const currentIndex = idx >= 0 ? idx : asc.length - 1;
  const current = asc[currentIndex];
  const previous = currentIndex > 0 ? asc[currentIndex - 1] : null;

  function calcDelta(currVal, prevVal) {
    const delta = currVal - prevVal;
    const pct =
      prevVal > 0 ? Math.round((delta / prevVal) * 1000) / 10 : null;
    return { current: currVal, previous: prevVal, delta, percentage: pct };
  }

  return {
    current,
    previous,
    incomeComparison: previous
      ? calcDelta(current.summary.totalIncome, previous.summary.totalIncome)
      : null,
    expensesComparison: previous
      ? calcDelta(current.summary.totalExpenses, previous.summary.totalExpenses)
      : null,
    outflowsComparison: previous
      ? calcDelta(current.summary.totalOutflows, previous.summary.totalOutflows)
      : null,
    availableComparison: previous
      ? calcDelta(current.summary.availableMoney, previous.summary.availableMoney)
      : null,
    recentPeriods: [...asc].reverse().slice(0, 6),
  };
}

export function buildBillInstanceFromTemplate({ template, periodId, monthKey, idGenerator }) {
  const dueDate = buildDueDateForMonth(monthKey, template.due_day ?? 5);
  return {
    id: idGenerator(),
    period_id: periodId,
    template_id: template.id,
    name: template.name,
    budgeted_amount: Math.max(0, Math.round(Number(template.default_amount) || 0)),
    paid_amount: null,
    due_date: dueDate,
    paid_date: null,
    category: template.category || 'Otros',
    bill_type: template.bill_type === BILL_TYPES.VARIABLE ? BILL_TYPES.VARIABLE : BILL_TYPES.FIXED,
    is_recurring: Boolean(template.is_recurring),
    status: BILL_STATUS.PENDING,
    description: template.description || '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}


// ============================================================================
// ETAPA 3: DEUDAS, METAS DE AHORRO, CALENDARIO, PROYECCIÓN E INFORMES
// ============================================================================

export const DEBT_TYPES = [
  'Crédito de consumo',
  'Tarjeta de crédito',
  'Préstamo',
  'Otro',
];

export const DEBT_STATUS = {
  ACTIVE: 'active',
  CLOSED: 'closed',
};

export const DEBT_STATUS_LABELS = {
  active: 'Activa',
  closed: 'Cerrada',
};

export const SAVINGS_GOAL_STATUS = {
  ACTIVE: 'active',
  COMPLETED: 'completed',
};

export const SAVINGS_MOVEMENT_TYPES = {
  DEPOSIT: 'deposit',
  WITHDRAWAL: 'withdrawal',
};

export function recomputeDebtMetrics(debt, payments = [], referenceDate = getTodayISO()) {
  const uniquePayments = dedupeById(payments)
    .filter((p) => p.debt_id === debt.id)
    .sort((a, b) => String(b.payment_date || '').localeCompare(String(a.payment_date || '')));

  const originalAmount = Math.max(0, Math.round(Number(debt.original_amount) || 0));
  const initialBalance = Math.max(
    0,
    Math.round(Number(debt.initial_balance ?? debt.remaining_balance ?? originalAmount) || 0)
  );
  const paidFromPayments = uniquePayments.reduce(
    (sum, p) => sum + Math.max(0, Math.round(Number(p.amount) || 0)),
    0
  );
  const remainingBalance = Math.max(0, initialBalance - paidFromPayments);

  const totalInstallments = Math.max(0, Math.round(Number(debt.total_installments) || 0));
  const initialPaidInstallments = Math.max(
    0,
    Math.round(Number(debt.initial_paid_installments) || 0)
  );
  const coveredFromPayments = uniquePayments.reduce(
    (sum, p) => sum + Math.max(0, Math.round(Number(p.installments_covered ?? 1) || 0)),
    0
  );
  const rawPaidInstallments = initialPaidInstallments + coveredFromPayments;
  const paidInstallments =
    totalInstallments > 0 ? Math.min(totalInstallments, rawPaidInstallments) : rawPaidInstallments;
  const pendingInstallments =
    totalInstallments > 0 ? Math.max(0, totalInstallments - paidInstallments) : null;

  const totalPaid = Math.max(0, originalAmount - remainingBalance);
  const progressPercentage =
    originalAmount > 0
      ? Math.min(100, Math.round((totalPaid / originalAmount) * 1000) / 10)
      : remainingBalance === 0
      ? 100
      : 0;

  const isClosed = debt.status === DEBT_STATUS.CLOSED || remainingBalance === 0;
  const effectiveStatus = isClosed ? DEBT_STATUS.CLOSED : DEBT_STATUS.ACTIVE;
  const monthlyInstallment = Math.max(0, Math.round(Number(debt.monthly_installment) || 0));
  const nextDueAmount =
    effectiveStatus === DEBT_STATUS.CLOSED
      ? 0
      : monthlyInstallment > 0
      ? Math.min(monthlyInstallment, remainingBalance)
      : remainingBalance;

  const usedNumbers = new Set(
    uniquePayments
      .map((p) => Number(p.installment_number))
      .filter((n) => Number.isInteger(n) && n > 0)
  );

  let nextInstallmentNumber = null;
  if (effectiveStatus === DEBT_STATUS.ACTIVE) {
    if (totalInstallments === 0 || paidInstallments < totalInstallments) {
      let candidate = paidInstallments + 1;
      while (usedNumbers.has(candidate)) {
        candidate += 1;
      }
      if (totalInstallments === 0 || candidate <= totalInstallments) {
        nextInstallmentNumber = candidate;
      }
    }
  }

  const refMonthKey = String(referenceDate || getTodayISO()).slice(0, 7);
  const hasPaidCurrentMonth = uniquePayments.some(
    (p) => !p.is_extra_payment && String(p.payment_date || '').slice(0, 7) === refMonthKey
  );
  const nextDueDate = buildDueDateForMonth(refMonthKey, debt.due_day ?? 5);

  return {
    ...debt,
    original_amount: originalAmount,
    initial_balance: initialBalance,
    remaining_balance: remainingBalance,
    monthly_installment: monthlyInstallment,
    total_installments: totalInstallments,
    initial_paid_installments: initialPaidInstallments,
    paid_installments: paidInstallments,
    pendingInstallments,
    totalPaid,
    paidFromPayments,
    progressPercentage,
    effectiveStatus,
    nextDueAmount,
    nextInstallmentNumber,
    hasPaidCurrentMonth,
    nextDueDate,
    payments: uniquePayments,
  };
}

export function calculateDebtSummary({
  debts = [],
  debtPayments = [],
  referenceDate = getTodayISO(),
} = {}) {
  const uniqueDebts = dedupeById(debts);
  const uniquePayments = dedupeById(debtPayments);
  const refMonthKey = String(referenceDate || getTodayISO()).slice(0, 7);

  const items = uniqueDebts
    .map((d) => recomputeDebtMetrics(d, uniquePayments, referenceDate))
    .sort((a, b) => {
      if (a.effectiveStatus !== b.effectiveStatus) {
        return a.effectiveStatus === DEBT_STATUS.ACTIVE ? -1 : 1;
      }
      return (a.due_day ?? 31) - (b.due_day ?? 31) || a.institution.localeCompare(b.institution);
    });

  let activeCount = 0;
  let closedCount = 0;
  let totalOriginalAmount = 0;
  let totalRemainingBalance = 0;
  let totalMonthlyInstallments = 0;
  let totalPaidAmount = 0;

  for (const item of items) {
    totalOriginalAmount += item.original_amount;
    totalRemainingBalance += item.remaining_balance;
    totalPaidAmount += item.totalPaid;
    if (item.effectiveStatus === DEBT_STATUS.ACTIVE) {
      activeCount += 1;
      totalMonthlyInstallments += item.nextDueAmount;
    } else {
      closedCount += 1;
    }
  }

  const currentMonthPaidAmount = uniquePayments
    .filter((p) => String(p.payment_date || '').slice(0, 7) === refMonthKey)
    .reduce((sum, p) => sum + Math.max(0, Math.round(Number(p.amount) || 0)), 0);

  return {
    debtCount: items.length,
    activeCount,
    closedCount,
    totalOriginalAmount,
    totalRemainingBalance,
    totalMonthlyInstallments,
    totalPaidAmount,
    currentMonthPaidAmount,
    items,
  };
}

export function recomputeSavingsGoalMetrics(
  goal,
  movements = [],
  referenceDate = getTodayISO()
) {
  const uniqueMovements = dedupeById(movements)
    .filter((m) => m.goal_id === goal.id)
    .sort(
      (a, b) =>
        String(b.movement_date || '').localeCompare(String(a.movement_date || '')) ||
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
    );

  let totalDeposits = 0;
  let totalWithdrawals = 0;
  for (const m of uniqueMovements) {
    const amt = Math.max(0, Math.round(Number(m.amount) || 0));
    if (m.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) {
      totalWithdrawals += amt;
    } else {
      totalDeposits += amt;
    }
  }

  const targetAmount = Math.max(1, Math.round(Number(goal.target_amount) || 0));
  const currentAmount =
    uniqueMovements.length > 0
      ? Math.max(0, totalDeposits - totalWithdrawals)
      : Math.max(0, Math.round(Number(goal.current_amount) || 0));
  const remainingAmount = Math.max(0, targetAmount - currentAmount);
  const progressPercentage = Math.min(
    100,
    Math.round((currentAmount / targetAmount) * 1000) / 10
  );
  const effectiveStatus =
    currentAmount >= targetAmount || goal.status === SAVINGS_GOAL_STATUS.COMPLETED
      ? SAVINGS_GOAL_STATUS.COMPLETED
      : SAVINGS_GOAL_STATUS.ACTIVE;

  const monthsRemaining = Math.max(0, monthsBetween(referenceDate, goal.target_date));
  const suggestedMonthlySaving =
    remainingAmount <= 0
      ? 0
      : monthsRemaining > 0
      ? Math.ceil(remainingAmount / monthsRemaining)
      : remainingAmount;

  return {
    ...goal,
    target_amount: targetAmount,
    currentAmount,
    current_amount: currentAmount,
    remainingAmount,
    progressPercentage,
    effectiveStatus,
    totalDeposits,
    totalWithdrawals,
    monthsRemaining,
    suggestedMonthlySaving,
    movements: uniqueMovements,
  };
}

export function calculateSavingsSummary({
  goals = [],
  movements = [],
  referenceDate = getTodayISO(),
} = {}) {
  const uniqueGoals = dedupeById(goals);
  const uniqueMovements = dedupeById(movements);

  const items = uniqueGoals
    .map((g) => recomputeSavingsGoalMetrics(g, uniqueMovements, referenceDate))
    .sort((a, b) => {
      if (a.effectiveStatus !== b.effectiveStatus) {
        return a.effectiveStatus === SAVINGS_GOAL_STATUS.ACTIVE ? -1 : 1;
      }
      return String(a.target_date || '').localeCompare(String(b.target_date || ''));
    });

  let activeCount = 0;
  let completedCount = 0;
  let totalTargetAmount = 0;
  let totalSavedAmount = 0;
  let totalRemainingAmount = 0;

  for (const item of items) {
    totalTargetAmount += item.target_amount;
    totalSavedAmount += item.currentAmount;
    totalRemainingAmount += item.remainingAmount;
    if (item.effectiveStatus === SAVINGS_GOAL_STATUS.COMPLETED) {
      completedCount += 1;
    } else {
      activeCount += 1;
    }
  }

  const globalProgressPercentage =
    totalTargetAmount > 0
      ? Math.min(100, Math.round((totalSavedAmount / totalTargetAmount) * 1000) / 10)
      : 0;

  return {
    goalCount: items.length,
    activeCount,
    completedCount,
    totalTargetAmount,
    totalSavedAmount,
    totalRemainingAmount,
    globalProgressPercentage,
    items,
  };
}

function getBillEventsForMonth({
  monthKey,
  period,
  bills = [],
  billTemplates = [],
  referenceDate = getTodayISO(),
}) {
  if (period) {
    return dedupeById(bills)
      .filter((b) => b.period_id === period.id)
      .map((bill) => {
        const status = getEffectiveBillStatus(bill, referenceDate);
        const isPaid = status === BILL_STATUS.PAID;
        return {
          id: `bill-${bill.id}`,
          sourceId: bill.id,
          eventType: 'bill',
          typeLabel: 'Cuenta mensual',
          title: bill.name,
          subtitle: bill.category || 'Otros',
          date: bill.due_date,
          paidDate: bill.paid_date || null,
          amount: Math.max(
            0,
            Math.round(Number(isPaid ? bill.paid_amount ?? bill.budgeted_amount : bill.budgeted_amount) || 0)
          ),
          status,
          isPaid,
          isEstimated: false,
          sign: -1,
        };
      });
  }

  return dedupeById(billTemplates)
    .filter((t) => t.is_recurring && t.is_active !== false)
    .map((tpl) => {
      const dueDate = buildDueDateForMonth(monthKey, tpl.due_day ?? 5);
      const status = dueDate < referenceDate ? BILL_STATUS.OVERDUE : BILL_STATUS.PENDING;
      return {
        id: `tpl-${tpl.id}-${monthKey}`,
        sourceId: tpl.id,
        eventType: 'bill',
        typeLabel: 'Cuenta recurrente (est.)',
        title: tpl.name,
        subtitle: tpl.category || 'Otros',
        date: dueDate,
        paidDate: null,
        amount: Math.max(0, Math.round(Number(tpl.default_amount) || 0)),
        status,
        isPaid: false,
        isEstimated: true,
        sign: -1,
      };
    });
}

function getDebtEventsForMonth({
  monthKey,
  debts = [],
  debtPayments = [],
  referenceDate = getTodayISO(),
}) {
  const uniquePayments = dedupeById(debtPayments);
  const uniqueDebts = dedupeById(debts);
  const debtMap = new Map(uniqueDebts.map((d) => [d.id, d]));
  const events = [];

  const monthPayments = uniquePayments.filter(
    (p) => String(p.payment_date || '').slice(0, 7) === monthKey
  );
  const paidDebtIdsInMonth = new Set();

  for (const dp of monthPayments) {
    paidDebtIdsInMonth.add(dp.debt_id);
    const debt = debtMap.get(dp.debt_id);
    events.push({
      id: `debt-pay-${dp.id}`,
      sourceId: dp.id,
      debtId: dp.debt_id,
      eventType: 'debt_payment',
      typeLabel: 'Cuota pagada',
      title: debt ? `${debt.institution} · ${debt.description}` : 'Pago de deuda',
      subtitle: dp.installment_number ? `Cuota #${dp.installment_number}` : 'Abono deuda',
      date: dp.payment_date,
      paidDate: dp.payment_date,
      amount: Math.max(0, Math.round(Number(dp.amount) || 0)),
      status: 'paid',
      isPaid: true,
      isEstimated: false,
      sign: -1,
    });
  }

  const refMonthKey = String(referenceDate || getTodayISO()).slice(0, 7);
  for (const rawDebt of uniqueDebts) {
    const debt = recomputeDebtMetrics(rawDebt, uniquePayments, referenceDate);
    if (debt.effectiveStatus !== DEBT_STATUS.ACTIVE) continue;
    if (debt.included_in_bills) continue;
    if (paidDebtIdsInMonth.has(debt.id)) continue;
    if (debt.remaining_balance <= 0) continue;

    const startMonthKey = String(debt.due_date || debt.created_at || monthKey).slice(0, 7);
    if (monthKey < startMonthKey) continue;

    const monthsAhead = Math.max(0, monthsBetween(`${refMonthKey}-01`, `${monthKey}-01`));
    if (debt.pendingInstallments !== null && monthsAhead >= debt.pendingInstallments) {
      continue;
    }

    const monthlyQuota = debt.monthly_installment || debt.remaining_balance;
    const estimatedRemaining = Math.max(0, debt.remaining_balance - monthsAhead * monthlyQuota);
    if (estimatedRemaining <= 0) continue;

    const dueDate = buildDueDateForMonth(monthKey, debt.due_day ?? 5);
    const status = dueDate < referenceDate ? 'overdue' : 'pending';
    events.push({
      id: `debt-due-${debt.id}-${monthKey}`,
      sourceId: debt.id,
      debtId: debt.id,
      eventType: 'debt_due',
      typeLabel: 'Vencimiento deuda',
      title: `${debt.institution} · ${debt.description}`,
      subtitle: debt.nextInstallmentNumber
        ? `Cuota est. #${debt.nextInstallmentNumber + monthsAhead}`
        : debt.debt_type,
      date: dueDate,
      paidDate: null,
      amount: Math.min(monthlyQuota, estimatedRemaining),
      status,
      isPaid: false,
      isEstimated: monthKey > refMonthKey,
      sign: -1,
    });
  }

  return events;
}

function advanceRuleDateForCalendar(rule, dateISO) {
  const anchorDay =
    rule.anchor_day || Number.parseInt(String(rule.start_date || dateISO).slice(8, 10), 10) || 1;
  if (rule.frequency === 'weekly') return addDaysISO(dateISO, 7);
  if (rule.frequency === 'biweekly') return addDaysISO(dateISO, 14);
  if (rule.frequency === 'annual') return addYearsClampedISO(dateISO, 1, anchorDay);
  if (rule.frequency === 'custom') {
    return addDaysISO(dateISO, Math.max(1, Math.round(Number(rule.custom_interval_days) || 30)));
  }
  return addMonthsClampedISO(dateISO, 1, anchorDay);
}

export function buildFinancialCalendar({
  monthKey = getCurrentMonthKey(),
  periods = [],
  incomes = [],
  bills = [],
  billTemplates = [],
  expenses = [],
  debts = [],
  debtPayments = [],
  savingsMovements = [],
  savingsGoals = [],
  recurringRules = [],
  recurringOccurrences = [],
  monthlyClosures = [],
  referenceDate = getTodayISO(),
} = {}) {
  const period = periods.find((p) => p.month_key === monthKey) || null;
  const events = [];

  for (const inc of dedupeById(incomes)) {
    if (!String(inc.income_date || '').startsWith(`${monthKey}-`)) continue;
    const isConfirmed = String(inc.income_date) <= String(referenceDate);
    events.push({
      id: `inc-${inc.id}`,
      sourceId: inc.id,
      eventType: 'income',
      typeLabel: isConfirmed ? 'Ingreso recibido' : 'Ingreso esperado',
      title: inc.concept,
      subtitle: inc.description || 'Ingreso registrado',
      date: inc.income_date,
      paidDate: isConfirmed ? inc.income_date : null,
      amount: Math.max(0, Math.round(Number(inc.amount) || 0)),
      status: isConfirmed ? 'paid' : 'expected',
      isPaid: isConfirmed,
      isEstimated: !isConfirmed,
      sign: 1,
    });
  }

  events.push(
    ...getBillEventsForMonth({ monthKey, period, bills, billTemplates, referenceDate }),
    ...getDebtEventsForMonth({ monthKey, debts, debtPayments, referenceDate })
  );

  // Ocurrencias recurrentes pendientes en este mes + proyección futura de reglas recurrentes
  const monthStartISO = `${monthKey}-01`;
  const monthEndISO = getLastDayOfMonthISO(monthKey);
  const existingOccKeys = new Set(
    dedupeById(recurringOccurrences).map((o) => o.occurrence_key)
  );

  for (const occ of dedupeById(recurringOccurrences)) {
    if (occ.status !== 'pending') continue;
    if (!String(occ.scheduled_date || '').startsWith(`${monthKey}-`)) continue;
    const isIncomeOcc = occ.movement_type === 'income';
    events.push({
      id: `occ-${occ.id}`,
      sourceId: occ.id,
      ruleId: occ.rule_id,
      eventType: 'recurring_occurrence',
      movementType: occ.movement_type,
      typeLabel: isIncomeOcc ? 'Ingreso recurrente (pend.)' : 'Gasto recurrente (pend.)',
      title: occ.description,
      subtitle: `${occ.category} · ${occ.associated_account || 'Cuenta Corriente'}`,
      date: occ.scheduled_date,
      paidDate: null,
      amount: Math.max(0, Math.round(Number(occ.amount) || 0)),
      status: occ.scheduled_date < referenceDate && !isIncomeOcc ? 'overdue' : isIncomeOcc ? 'expected' : 'pending',
      isPaid: false,
      isEstimated: true,
      canConfirm: true,
      sign: isIncomeOcc ? 1 : -1,
    });
  }

  for (const rule of dedupeById(recurringRules)) {
    if (rule.is_active === false) continue;
    let cursor = rule.next_run_date || rule.start_date;
    let guard = 0;
    while (cursor && cursor <= monthEndISO && guard < 120) {
      if (rule.end_date && cursor > rule.end_date) break;
      const occKey = `${rule.id}:${cursor}`;
      if (cursor >= monthStartISO && !existingOccKeys.has(occKey)) {
        const isIncomeRule = rule.movement_type === 'income';
        events.push({
          id: `rproj-${rule.id}-${cursor}`,
          sourceId: rule.id,
          ruleId: rule.id,
          eventType: 'recurring_projected',
          movementType: rule.movement_type,
          typeLabel: isIncomeRule ? 'Ingreso previsto' : 'Gasto recurrente previsto',
          title: rule.description,
          subtitle: `${rule.category} · ${rule.associated_account || 'Cuenta Corriente'}`,
          date: cursor,
          paidDate: null,
          amount: Math.max(0, Math.round(Number(rule.amount) || 0)),
          status: isIncomeRule ? 'expected' : 'pending',
          isPaid: false,
          isEstimated: true,
          sign: isIncomeRule ? 1 : -1,
        });
      }
      cursor = advanceRuleDateForCalendar(rule, cursor);
      guard += 1;
    }
  }

  for (const exp of dedupeById(expenses)) {
    if (!String(exp.expense_date || '').startsWith(`${monthKey}-`)) continue;
    events.push({
      id: `exp-${exp.id}`,
      sourceId: exp.id,
      eventType: 'expense',
      typeLabel: 'Gasto',
      title: exp.description,
      subtitle: `${exp.category} · ${exp.payment_method || 'Débito'}`,
      date: exp.expense_date,
      paidDate: exp.expense_date,
      amount: Math.max(0, Math.round(Number(exp.amount) || 0)),
      status: 'paid',
      isPaid: true,
      isEstimated: false,
      sign: -1,
    });
  }

  const goalMap = new Map(dedupeById(savingsGoals).map((g) => [g.id, g]));
  for (const sm of dedupeById(savingsMovements)) {
    if (!String(sm.movement_date || '').startsWith(`${monthKey}-`)) continue;
    const goal = goalMap.get(sm.goal_id);
    const isDeposit = sm.movement_type !== SAVINGS_MOVEMENT_TYPES.WITHDRAWAL;
    events.push({
      id: `sav-${sm.id}`,
      sourceId: sm.id,
      eventType: 'savings_movement',
      typeLabel: isDeposit ? 'Aporte ahorro' : 'Retiro ahorro',
      title: goal ? goal.name : 'Meta de ahorro',
      subtitle: sm.note || (isDeposit ? 'Aporte registrado' : 'Retiro registrado'),
      date: sm.movement_date,
      paidDate: sm.movement_date,
      amount: Math.max(0, Math.round(Number(sm.amount) || 0)),
      status: 'paid',
      isPaid: true,
      isEstimated: false,
      sign: isDeposit ? -1 : 1,
    });
  }

  if (recurringRules.length > 0 || recurringOccurrences.length > 0 || monthlyClosures.length > 0 || monthKey === getCurrentMonthKey()) {
    const closure = monthlyClosures.find((c) => c.month_key === monthKey) || null;
    events.push({
      id: `closure-${monthKey}`,
      sourceId: closure?.id || monthKey,
      eventType: 'monthly_closure',
      typeLabel: 'Cierre mensual',
      title: closure ? `Cierre ${formatMonthLabel(monthKey)} generado` : `Fecha de cierre ${formatMonthLabel(monthKey)}`,
      subtitle: closure ? 'Resumen mensual guardado sin modificar históricos' : 'Fin de período mensual',
      date: monthEndISO,
      paidDate: closure ? monthEndISO : null,
      amount: 0,
      status: closure ? 'paid' : 'expected',
      isPaid: Boolean(closure),
      isEstimated: !closure,
      sign: 0,
    });
  }

  events.sort(
    (a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      a.typeLabel.localeCompare(b.typeLabel)
  );

  const daysInMonth = getDaysInMonth(monthKey);
  const leadingEmptyDays = getMonthWeekdayOffset(monthKey);
  const daysMap = {};
  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${monthKey}-${String(d).padStart(2, '0')}`;
    daysMap[iso] = [];
  }
  for (const ev of events) {
    if (daysMap[ev.date]) {
      daysMap[ev.date].push(ev);
    }
  }

  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const dayNum = i + 1;
    const iso = `${monthKey}-${String(dayNum).padStart(2, '0')}`;
    const dayEvents = daysMap[iso] || [];
    return {
      day: dayNum,
      date: iso,
      isToday: iso === referenceDate,
      events: dayEvents,
      hasIncome: dayEvents.some((e) => e.eventType === 'income'),
      hasPaid: dayEvents.some((e) => e.isPaid && e.eventType !== 'income'),
      hasPending: dayEvents.some((e) => !e.isPaid && e.status === 'pending'),
      hasOverdue: dayEvents.some((e) => !e.isPaid && e.status === 'overdue'),
    };
  });

  const dueEvents = events.filter(
    (e) =>
      e.eventType === 'bill' ||
      e.eventType === 'debt_due' ||
      e.eventType === 'debt_payment' ||
      ((e.eventType === 'recurring_occurrence' || e.eventType === 'recurring_projected') &&
        e.movementType === 'expense')
  );
  const upcomingDueItems = dueEvents
    .filter((e) => !e.isPaid)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const totalExpectedIncome = events
    .filter(
      (e) =>
        e.eventType === 'income' ||
        ((e.eventType === 'recurring_occurrence' || e.eventType === 'recurring_projected') &&
          e.movementType === 'income')
    )
    .reduce((sum, e) => sum + e.amount, 0);
  const totalPaidCommitments = dueEvents
    .filter((e) => e.isPaid)
    .reduce((sum, e) => sum + e.amount, 0);
  const totalPendingCommitments = dueEvents
    .filter((e) => !e.isPaid)
    .reduce((sum, e) => sum + e.amount, 0);
  const overdueCount = dueEvents.filter((e) => e.status === 'overdue').length;

  return {
    monthKey,
    label: formatMonthLabel(monthKey),
    leadingEmptyDays,
    daysInMonth,
    days,
    daysMap,
    events,
    upcomingDueItems,
    totals: {
      totalExpectedIncome,
      totalPaidCommitments,
      totalPendingCommitments,
      overdueCount,
    },
  };
}

export function calculateFinancialProjection({
  targetMonthKey = getCurrentMonthKey(),
  periods = [],
  incomes = [],
  bills = [],
  billTemplates = [],
  expenses = [],
  categoryBudgets = [],
  debts = [],
  debtPayments = [],
  savingsMovements = [],
  includeBudgetRemaining = true,
  carryOverBalance = true,
  manualOpeningBalance = null,
  horizonMonths = 6,
  referenceDate = getTodayISO(),
} = {}) {
  const uniquePeriods = dedupeById(periods);
  const periodByMonth = new Map(uniquePeriods.map((p) => [p.month_key, p]));
  const uniqueIncomes = dedupeById(incomes);
  const uniqueBills = dedupeById(bills);
  const uniqueTemplates = dedupeById(billTemplates);
  const uniqueExpenses = dedupeById(expenses);
  const uniqueBudgets = dedupeById(categoryBudgets);
  const uniqueDebts = dedupeById(debts);
  const uniqueDebtPayments = dedupeById(debtPayments);
  const uniqueSavingsMovements = dedupeById(savingsMovements);

  const sortedPeriodMonths = uniquePeriods.map((p) => p.month_key).sort();
  const earliestMonth =
    sortedPeriodMonths.length > 0 && sortedPeriodMonths[0] < targetMonthKey
      ? sortedPeriodMonths[0]
      : targetMonthKey;
  const horizonList = getMonthRange(targetMonthKey, Math.max(1, horizonMonths));
  const lastHorizonMonth = horizonList[horizonList.length - 1];

  const monthsSequence = [];
  let cursor = earliestMonth;
  let guard = 0;
  while (cursor <= lastHorizonMonth && guard < 120) {
    monthsSequence.push(cursor);
    cursor = addMonthsToMonthKey(cursor, 1);
    guard += 1;
  }

  // Estado simulado de saldo de cada deuda activa para proyecciones futuras sin doble descuento
  const debtTrackers = new Map();
  for (const rawDebt of uniqueDebts) {
    const metrics = recomputeDebtMetrics(rawDebt, uniqueDebtPayments, referenceDate);
    debtTrackers.set(rawDebt.id, {
      debt: metrics,
      simulatedRemaining: metrics.remaining_balance,
      simulatedPaidInstallments: metrics.paid_installments,
    });
  }

  const refMonthKey = String(referenceDate || getTodayISO()).slice(0, 7);
  let runningBalance =
    manualOpeningBalance !== null && manualOpeningBalance !== undefined
      ? Math.round(Number(manualOpeningBalance) || 0)
      : 0;

  const monthlyProjections = [];

  for (const monthKey of monthsSequence) {
    const openingBalance = carryOverBalance
      ? runningBalance
      : Math.round(Number(manualOpeningBalance) || 0);
    const period = periodByMonth.get(monthKey) || null;
    const isFutureMonth = monthKey > refMonthKey;

    // Ingresos reales registrados exclusivamente en este mes (nunca se inventa sueldo fijo)
    const monthIncomes = uniqueIncomes.filter((i) =>
      String(i.income_date || '').startsWith(`${monthKey}-`)
    );
    const realConfirmedIncome = monthIncomes
      .filter((i) => String(i.income_date) <= String(referenceDate))
      .reduce((sum, i) => sum + Math.max(0, Math.round(Number(i.amount) || 0)), 0);
    const registeredFutureIncome = monthIncomes
      .filter((i) => String(i.income_date) > String(referenceDate))
      .reduce((sum, i) => sum + Math.max(0, Math.round(Number(i.amount) || 0)), 0);
    const totalIncome = realConfirmedIncome + registeredFutureIncome;

    // Cuentas: si el período ya existe usa instancias; si no existe, estima con plantillas recurrentes
    let realPaidBills = 0;
    let estimatedPendingBills = 0;
    if (period) {
      const periodBills = uniqueBills.filter((b) => b.period_id === period.id);
      for (const b of periodBills) {
        if (b.status === BILL_STATUS.PAID) {
          realPaidBills += Math.max(0, Math.round(Number(b.paid_amount ?? b.budgeted_amount) || 0));
        } else {
          estimatedPendingBills += Math.max(0, Math.round(Number(b.budgeted_amount) || 0));
        }
      }
    } else {
      for (const tpl of uniqueTemplates) {
        if (tpl.is_recurring && tpl.is_active !== false) {
          estimatedPendingBills += Math.max(0, Math.round(Number(tpl.default_amount) || 0));
        }
      }
    }

    // Gastos reales del mes + remanente presupuestado (solo si no ha sido gastado)
    const monthExpenses = uniqueExpenses.filter((e) =>
      String(e.expense_date || '').startsWith(`${monthKey}-`)
    );
    const realExpenses = monthExpenses.reduce(
      (sum, e) => sum + Math.max(0, Math.round(Number(e.amount) || 0)),
      0
    );

    let estimatedRemainingBudgets = 0;
    if (includeBudgetRemaining && period) {
      const periodBudgets = uniqueBudgets.filter((b) => b.period_id === period.id);
      if (periodBudgets.length > 0) {
        const calc = calculateCategoryBudgets({
          budgets: periodBudgets,
          expenses: monthExpenses,
        });
        for (const item of calc.items) {
          if (item.hasBudget && item.remainingAmount > 0) {
            estimatedRemainingBudgets += item.remainingAmount;
          }
        }
      }
    }

    // Deudas: pagos reales en el mes + cuotas estimadas pendientes (sin duplicar si ya pagó en el mes)
    const monthDebtPayments = uniqueDebtPayments.filter((dp) =>
      String(dp.payment_date || '').startsWith(`${monthKey}-`)
    );
    const realDebtPayments = monthDebtPayments.reduce(
      (sum, dp) => sum + Math.max(0, Math.round(Number(dp.amount) || 0)),
      0
    );
    const paidDebtIds = new Set(monthDebtPayments.map((dp) => dp.debt_id));

    let estimatedDebtInstallments = 0;
    for (const tracker of debtTrackers.values()) {
      const { debt } = tracker;
      if (debt.effectiveStatus !== DEBT_STATUS.ACTIVE) continue;
      if (debt.included_in_bills) continue;
      if (paidDebtIds.has(debt.id)) continue;

      const startMonthKey = String(debt.due_date || debt.created_at || monthKey).slice(0, 7);
      if (monthKey < startMonthKey) continue;
      if (monthKey < refMonthKey) continue; // No proyectar deuda pendiente retroactivamente en meses pasados

      if (tracker.simulatedRemaining <= 0) continue;
      if (
        debt.total_installments > 0 &&
        tracker.simulatedPaidInstallments >= debt.total_installments
      ) {
        continue;
      }

      const quota =
        debt.monthly_installment > 0
          ? Math.min(debt.monthly_installment, tracker.simulatedRemaining)
          : tracker.simulatedRemaining;

      estimatedDebtInstallments += quota;
      tracker.simulatedRemaining = Math.max(0, tracker.simulatedRemaining - quota);
      tracker.simulatedPaidInstallments += 1;
    }

    // Ahorro real en el mes
    const monthSavings = uniqueSavingsMovements.filter((sm) =>
      String(sm.movement_date || '').startsWith(`${monthKey}-`)
    );
    let realSavingsDeposits = 0;
    let realSavingsWithdrawals = 0;
    for (const sm of monthSavings) {
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) {
        realSavingsWithdrawals += amt;
      } else {
        realSavingsDeposits += amt;
      }
    }
    const realSavingsNet = realSavingsDeposits - realSavingsWithdrawals;

    const totalRealOutflows =
      realPaidBills + realExpenses + realDebtPayments + realSavingsNet;
    const totalEstimatedOutflows =
      estimatedPendingBills + estimatedDebtInstallments + estimatedRemainingBudgets;
    const totalProjectedOutflows = totalRealOutflows + totalEstimatedOutflows;
    const netMonthResult = totalIncome - totalProjectedOutflows;
    const projectedClosingBalance = openingBalance + netMonthResult;

    runningBalance = projectedClosingBalance;

    monthlyProjections.push({
      monthKey,
      label: formatMonthLabel(monthKey),
      periodExists: Boolean(period),
      isFutureMonth,
      hasIncomeRegistered: totalIncome > 0,
      openingBalance,
      realBreakdown: {
        confirmedIncome: realConfirmedIncome,
        registeredFutureIncome,
        totalIncome,
        paidBills: realPaidBills,
        expenses: realExpenses,
        debtPayments: realDebtPayments,
        savingsDeposits: realSavingsDeposits,
        savingsWithdrawals: realSavingsWithdrawals,
        savingsNet: realSavingsNet,
        totalRealOutflows,
      },
      estimatedBreakdown: {
        pendingBills: estimatedPendingBills,
        pendingDebtInstallments: estimatedDebtInstallments,
        remainingBudgets: estimatedRemainingBudgets,
        totalEstimatedOutflows,
      },
      totalProjectedOutflows,
      netMonthResult,
      projectedClosingBalance,
      isDeficit: projectedClosingBalance < 0,
    });
  }

  const selected =
    monthlyProjections.find((m) => m.monthKey === targetMonthKey) ||
    monthlyProjections[0];
  const futureTimeline = monthlyProjections.filter((m) => m.monthKey >= targetMonthKey);

  return {
    selected,
    futureTimeline,
    carryOverBalance,
    includeBudgetRemaining,
  };
}

export function buildFinancialReport({
  mode = 'monthly',
  monthKey = getCurrentMonthKey(),
  year = Number(String(getCurrentMonthKey()).slice(0, 4)),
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
  const uniquePeriods = dedupeById(periods);
  const periodById = new Map(uniquePeriods.map((p) => [p.id, p]));
  const periodByMonth = new Map(uniquePeriods.map((p) => [p.month_key, p]));

  const targetYearStr = String(mode === 'annual' ? year : monthKey.slice(0, 4));
  const matchesPeriodScope = (dateStr, periodId = null) => {
    const mk =
      periodById.get(periodId)?.month_key || String(dateStr || '').slice(0, 7);
    if (mode === 'annual') {
      return mk.startsWith(`${targetYearStr}-`);
    }
    return mk === monthKey;
  };

  const scopedIncomes = dedupeById(incomes).filter((i) =>
    matchesPeriodScope(i.income_date, i.period_id)
  );
  const scopedExpenses = dedupeById(expenses).filter((e) =>
    matchesPeriodScope(e.expense_date, e.period_id)
  );
  const scopedBills = dedupeById(bills).filter((b) =>
    matchesPeriodScope(b.due_date, b.period_id)
  );
  const scopedDebtPayments = dedupeById(debtPayments).filter((dp) =>
    String(dp.payment_date || '').startsWith(
      mode === 'annual' ? `${targetYearStr}-` : `${monthKey}-`
    )
  );
  const scopedSavingsMovements = dedupeById(savingsMovements).filter((sm) =>
    String(sm.movement_date || '').startsWith(
      mode === 'annual' ? `${targetYearStr}-` : `${monthKey}-`
    )
  );

  const totalIncome = scopedIncomes.reduce(
    (sum, i) => sum + Math.max(0, Math.round(Number(i.amount) || 0)),
    0
  );
  const totalExpenses = scopedExpenses.reduce(
    (sum, e) => sum + Math.max(0, Math.round(Number(e.amount) || 0)),
    0
  );
  const totalBills = scopedBills.reduce(
    (sum, b) => sum + getBillEffectiveCommitment(b, referenceDate),
    0
  );
  const totalDebtPayments = scopedDebtPayments.reduce(
    (sum, dp) => sum + Math.max(0, Math.round(Number(dp.amount) || 0)),
    0
  );

  let totalSavingsDeposits = 0;
  let totalSavingsWithdrawals = 0;
  for (const sm of scopedSavingsMovements) {
    const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
    if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) {
      totalSavingsWithdrawals += amt;
    } else {
      totalSavingsDeposits += amt;
    }
  }
  const netSavings = totalSavingsDeposits - totalSavingsWithdrawals;
  const totalOutflows = totalExpenses + totalBills + totalDebtPayments;
  const netBalance = totalIncome - totalOutflows - netSavings;

  // Distribución de gastos por categoría en el alcance
  const catMap = {};
  for (const cat of EXPENSE_CATEGORIES) {
    catMap[cat] = { category: cat, count: 0, total: 0 };
  }
  for (const exp of scopedExpenses) {
    const cat = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Otros';
    catMap[cat].count += 1;
    catMap[cat].total += Math.max(0, Math.round(Number(exp.amount) || 0));
  }
  const expenseByCategory = Object.values(catMap)
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .map((c) => ({
      ...c,
      percentage: totalExpenses > 0 ? Math.round((c.total / totalExpenses) * 1000) / 10 : 0,
    }));

  // Serie mensual (12 meses del año para anual, o últimos meses disponibles/actual para mensual)
  const monthKeysForSeries =
    mode === 'annual'
      ? Array.from({ length: 12 }, (_, idx) => `${targetYearStr}-${String(idx + 1).padStart(2, '0')}`)
      : Array.from(
          new Set([
            ...uniquePeriods.map((p) => p.month_key),
            monthKey,
          ])
        )
          .sort()
          .slice(-6);

  const monthlySeries = monthKeysForSeries.map((mk) => {
    const p = periodByMonth.get(mk) || null;
    const mIncomes = dedupeById(incomes).filter(
      (i) => (p && i.period_id === p.id) || String(i.income_date || '').startsWith(`${mk}-`)
    );
    const mExpenses = dedupeById(expenses).filter(
      (e) => (p && e.period_id === p.id) || String(e.expense_date || '').startsWith(`${mk}-`)
    );
    const mBills = p ? dedupeById(bills).filter((b) => b.period_id === p.id) : [];
    const mDebts = dedupeById(debtPayments).filter((dp) =>
      String(dp.payment_date || '').startsWith(`${mk}-`)
    );
    const mSavings = dedupeById(savingsMovements).filter((sm) =>
      String(sm.movement_date || '').startsWith(`${mk}-`)
    );

    const inc = mIncomes.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0);
    const exp = mExpenses.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0);
    const bil = mBills.reduce((s, b) => s + getBillEffectiveCommitment(b, referenceDate), 0);
    const deb = mDebts.reduce((s, d) => s + Math.max(0, Math.round(Number(d.amount) || 0)), 0);
    let savDep = 0;
    let savWit = 0;
    for (const sm of mSavings) {
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) savWit += amt;
      else savDep += amt;
    }
    const savNet = savDep - savWit;
    return {
      monthKey: mk,
      label: formatMonthLabel(mk),
      income: inc,
      expenses: exp,
      bills: bil,
      debtPayments: deb,
      savingsDeposits: savDep,
      savingsWithdrawals: savWit,
      netSavings: savNet,
      totalOutflows: exp + bil + deb,
      netBalance: inc - (exp + bil + deb + savNet),
    };
  });

  // Evolución de deudas
  const debtSummary = calculateDebtSummary({ debts, debtPayments, referenceDate });
  const debtEvolutionItems = debtSummary.items.map((d) => {
    const paidInPeriod = scopedDebtPayments
      .filter((dp) => dp.debt_id === d.id)
      .reduce((s, dp) => s + Math.max(0, Math.round(Number(dp.amount) || 0)), 0);
    return { ...d, paidInPeriod };
  });

  // Evolución de ahorro
  const savingsSummary = calculateSavingsSummary({
    goals: savingsGoals,
    movements: savingsMovements,
    referenceDate,
  });
  const savingsEvolutionItems = savingsSummary.items.map((g) => {
    let depositsInPeriod = 0;
    let withdrawalsInPeriod = 0;
    for (const sm of scopedSavingsMovements.filter((m) => m.goal_id === g.id)) {
      const amt = Math.max(0, Math.round(Number(sm.amount) || 0));
      if (sm.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) withdrawalsInPeriod += amt;
      else depositsInPeriod += amt;
    }
    return { ...g, depositsInPeriod, withdrawalsInPeriod };
  });

  const movementsInPeriod = buildUnifiedMovements({
    incomes: scopedIncomes,
    expenses: scopedExpenses,
    bills: scopedBills,
    debtPayments: scopedDebtPayments,
    debts,
    savingsMovements: scopedSavingsMovements,
    savingsGoals,
    periods: uniquePeriods,
  });

  return {
    mode,
    monthKey,
    year: Number(targetYearStr),
    periodLabel: mode === 'annual' ? `Año ${targetYearStr}` : formatMonthLabel(monthKey),
    generatedAt: referenceDate,
    totals: {
      totalIncome,
      totalExpenses,
      totalBills,
      totalDebtPayments,
      totalSavingsDeposits,
      totalSavingsWithdrawals,
      netSavings,
      totalOutflows,
      netBalance,
    },
    monthlySeries,
    expenseByCategory,
    debtEvolution: {
      totalOriginalAmount: debtSummary.totalOriginalAmount,
      totalRemainingBalance: debtSummary.totalRemainingBalance,
      totalPaidAmount: debtSummary.totalPaidAmount,
      paidInPeriod: totalDebtPayments,
      items: debtEvolutionItems,
    },
    savingsEvolution: {
      totalTargetAmount: savingsSummary.totalTargetAmount,
      totalSavedAmount: savingsSummary.totalSavedAmount,
      globalProgressPercentage: savingsSummary.globalProgressPercentage,
      depositsInPeriod: totalSavingsDeposits,
      withdrawalsInPeriod: totalSavingsWithdrawals,
      items: savingsEvolutionItems,
    },
    movementsInPeriod,
  };
}
