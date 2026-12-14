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
  referenceDate = getTodayISO(),
} = {}) {
  const uniqueIncomes = dedupeById(incomes);
  const uniqueBills = dedupeById(bills);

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

  const hasConfiguredIncome = uniqueIncomes.length > 0 && totalIncome > 0;
  const availableMoney = totalIncome - totalCommitments;
  const isDeficit = availableMoney < 0;
  const deficitAmount = isDeficit ? Math.abs(availableMoney) : 0;
  const committedPercentage =
    totalIncome > 0 ? Math.round((totalCommitments / totalIncome) * 1000) / 10 : null;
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
