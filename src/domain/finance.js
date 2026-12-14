// Lógica financiera centralizada — Etapa 1: Fundamentos de Mi Control Financiero.
// Prioridad absoluta: exactitud matemática, sin doble descuento, ingresos independientes por mes.

import { buildDueDateForMonth, getTodayISO } from './dates.js';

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
  periods = [],
} = {}) {
  const periodMap = new Map(periods.map((p) => [p.id, p]));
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
