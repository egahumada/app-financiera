// Motor del Asistente Financiero Inteligente — Etapa 7 (Solo lectura, 100% conectado a datos reales).
// Reutiliza los cálculos de finance.js, analytics.js y automation.js para evitar cifras divergentes.
// Funciona sin APIs pagadas obligatorias y deja preparada una interfaz modular para backend futuro.

import {
  analyzeExpenses,
  buildAdvancedDashboard,
  buildFinancialAlerts,
  calculateFinancialIndicators,
  compareTwoPeriods,
  simulateFinancialScenario,
} from './analytics.js';
import { calculateAvailabilityHorizon } from './automation.js';
import { formatCLP, formatPercentageCL, parseCLP } from './currency.js';
import { diffDaysISO, formatDateCL, formatMonthLabel, getCurrentMonthKey, getTodayISO } from './dates.js';
import {
  BILL_STATUS,
  DEBT_STATUS,
  EXPENSE_CATEGORIES,
  buildFinancialCalendar,
  calculateFinancialProjection,
  getBillEffectiveCommitment,
} from './finance.js';

export const ASSISTANT_FAQ_PROMPTS = [
  '¿Cuánto dinero tengo disponible actualmente?',
  '¿Cuánto gasté este mes?',
  '¿En qué categoría estoy gastando más?',
  '¿Cuánto dinero me queda después de pagar mis compromisos?',
  '¿Cómo estoy respecto al mes pasado?',
  '¿Cuáles son mis próximos pagos?',
  '¿Estoy gastando más de lo que gano?',
  '¿Cuánto podría ahorrar este mes?',
  '¿Qué gastos aumentaron?',
  '¿Cuánto dinero necesito para llegar tranquilo a fin de mes?',
  '¿Qué deudas debería priorizar?',
  '¿Cómo se ve mi situación financiera durante los próximos tres meses?',
];

export const WHAT_IF_PRESETS = [
  {
    id: 'cut-food-15',
    label: 'Reducir 15% alimentación',
    query: '¿Qué pasa si reduzco mis gastos de alimentación un 15%?',
  },
  {
    id: 'extra-save-50k',
    label: 'Ahorrar +$50.000/mes',
    query: '¿Qué pasa si ahorro $50.000 adicionales al mes?',
  },
  {
    id: 'prepay-debt',
    label: 'Adelantar 1 cuota de deuda',
    query: '¿Qué pasa si adelanto una cuota de una deuda?',
  },
  {
    id: 'unexpected-200k',
    label: 'Gasto inesperado -$200.000',
    query: '¿Qué pasa si tengo un gasto inesperado de $200.000?',
  },
  {
    id: 'save-6-months',
    label: 'Proyectar ahorro en 6 meses',
    query: '¿Cuánto podría ahorrar en seis meses?',
  },
];

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const INJECTION_PATTERNS = [
  /<script/i,
  /javascript:/i,
  /\b(drop|truncate|alter|delete)\s+table\b/i,
  /\bunion\s+select\b/i,
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /\b(service_role|anon_key|secret_key|system\s+prompt)\b/i,
];

export function sanitizeUserQuery(rawText) {
  const normalizedInput = String(rawText ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalizedInput) {
    throw new Error('Escribe una consulta para que pueda analizar tus finanzas.');
  }
  if (normalizedInput.length > 400) {
    throw new Error('La consulta supera el máximo de 400 caracteres.');
  }
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(normalizedInput)) {
      throw new Error(
        'Consulta rechazada por validación de seguridad. Formula tu pregunta financiera sin instrucciones de sistema ni código.'
      );
    }
  }
  const cleaned = normalizedInput.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    throw new Error('Escribe una consulta válida para analizar tus finanzas.');
  }
  return cleaned;
}

function extractAmountCLP(text) {
  const norm = String(text ?? '');
  const moneyMatch = norm.match(/\$\s*([\d.]+)|(\d{1,3}(?:\.\d{3})+|\d{4,9})\b/);
  if (!moneyMatch) return 0;
  const raw = moneyMatch[1] || moneyMatch[2];
  return parseCLP(raw, { allowZero: true });
}

function extractPercentage(text) {
  const m = String(text ?? '').match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (!m) return 0;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function extractHorizonMonths(normalizedQuery, fallback = 6) {
  if (/un\s+ano|12\s+mes/.test(normalizedQuery)) return 12;
  if (/seis\s+mes|6\s+mes/.test(normalizedQuery)) return 6;
  if (/tres\s+mes|3\s+mes/.test(normalizedQuery)) return 3;
  const m = normalizedQuery.match(/(\d+)\s+mes/);
  if (m) {
    return Math.max(1, Math.min(12, Number.parseInt(m[1], 10)));
  }
  return fallback;
}

function matchExpenseCategory(normalizedQuery) {
  for (const cat of EXPENSE_CATEGORIES) {
    const normCat = normalizeText(cat);
    if (normalizedQuery.includes(normCat)) return cat;
    const words = normCat.split(/\s+/).filter((w) => w.length >= 4);
    if (words.some((w) => normalizedQuery.includes(w))) return cat;
  }
  if (normalizedQuery.includes('comida') || normalizedQuery.includes('supermercado')) {
    return 'Alimentación';
  }
  if (normalizedQuery.includes('bencina') || normalizedQuery.includes('metro') || normalizedQuery.includes('uber')) {
    return 'Transporte';
  }
  if (normalizedQuery.includes('luz') || normalizedQuery.includes('agua') || normalizedQuery.includes('internet')) {
    return 'Servicios básicos';
  }
  return null;
}

// ----------------------------------------------------------------------------
// 1. CONTEXTO FINANCIERO CONSOLIDADO (MISMA FUENTE QUE EL RESTO DE LA APP)
// ----------------------------------------------------------------------------

export function buildAssistantFinancialContext(state = {}, referenceDate = getTodayISO()) {
  const activePeriod = state.activePeriod || state.periods?.[0] || null;
  const periods = state.periods || [];
  const allIncomes = state.allIncomes || state.incomes || [];
  const allExpenses = state.allExpenses || state.expenses || [];
  const allBills = state.allBills || state.bills || [];
  const allBudgets = state.allBudgets || state.budgets || [];
  const templates = state.templates || [];
  const debts = state.debts || [];
  const debtPayments = state.debtPayments || [];
  const savingsGoals = state.savingsGoals || [];
  const savingsMovements = state.savingsMovements || [];
  const recurringRules = state.recurringRules || [];
  const recurringOccurrences = state.recurringOccurrences || [];

  const summary = state.summary || {
    totalIncome: 0,
    totalPaidBills: 0,
    totalPendingBills: 0,
    totalCommitments: 0,
    totalExpenses: 0,
    availableMoney: 0,
    hasConfiguredIncome: false,
    isDeficit: false,
    deficitAmount: 0,
    committedPercentage: null,
    paidCount: 0,
    pendingCount: 0,
    overdueCount: 0,
    expenseByCategory: [],
  };

  const monthKey = activePeriod?.month_key || getCurrentMonthKey();

  const dashboard = buildAdvancedDashboard({
    selectedPeriodId: activePeriod?.id,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    billTemplates: templates,
    budgets: allBudgets,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
    referenceDate,
  });

  const indicators = calculateFinancialIndicators({
    period: activePeriod,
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

  const expenseAnalysis = analyzeExpenses({
    periods,
    expenses: allExpenses,
    bills: allBills,
    selectedPeriodId: activePeriod?.id || 'all',
    referenceDate,
  });

  const alerts = buildFinancialAlerts({
    activePeriod,
    periods,
    incomes: allIncomes,
    expenses: allExpenses,
    bills: allBills,
    billTemplates: templates,
    budgets: allBudgets,
    debts,
    debtPayments,
    savingsMovements,
    referenceDate,
  });

  const calendar = buildFinancialCalendar({
    monthKey,
    incomes: allIncomes,
    bills: allBills,
    periods,
    debts,
    debtPayments,
    savingsMovements,
    recurringRules,
    recurringOccurrences,
    referenceDate,
  });

  const projection3m = calculateFinancialProjection({
    targetMonthKey: monthKey,
    periods,
    incomes: allIncomes,
    bills: allBills,
    billTemplates: templates,
    expenses: allExpenses,
    categoryBudgets: allBudgets,
    debts,
    debtPayments,
    savingsMovements,
    horizonMonths: 3,
    carryOverBalance: true,
    includeBudgetRemaining: true,
    referenceDate,
  });

  const horizon = calculateAvailabilityHorizon({
    activePeriod,
    periods,
    allIncomes,
    allExpenses,
    allBills,
    billTemplates: templates,
    debts,
    debtPayments,
    savingsMovements,
    recurringRules,
    recurringOccurrences,
    referenceDate,
  });

  const sortedPeriods = [...periods].sort((a, b) => a.month_key.localeCompare(b.month_key));
  const prevPeriod =
    sortedPeriods.length >= 2
      ? sortedPeriods[sortedPeriods.length - 2]
      : null;

  const periodComparison =
    prevPeriod && activePeriod && prevPeriod.id !== activePeriod.id
      ? compareTwoPeriods({
          periodAId: activePeriod.id,
          periodBId: prevPeriod.id,
          periods,
          incomes: allIncomes,
          expenses: allExpenses,
          bills: allBills,
          debtPayments,
          savingsMovements,
          referenceDate,
        })
      : null;

  const summariesWithData = (state.allPeriodSummaries || []).filter(
    (ps) => ps.summary.totalIncome > 0 || ps.summary.totalExpenses > 0 || ps.summary.totalPaidBills > 0
  );
  const avgExpenses = summariesWithData.length
    ? Math.round(
        summariesWithData.reduce((s, p) => s + p.summary.totalExpenses + p.summary.totalCommitments, 0) /
          summariesWithData.length
      )
    : 0;
  const avgIncome = summariesWithData.length
    ? Math.round(summariesWithData.reduce((s, p) => s + p.summary.totalIncome, 0) / summariesWithData.length)
    : 0;

  return {
    referenceDate,
    monthKey,
    periodLabel: activePeriod?.label || formatMonthLabel(monthKey),
    activePeriod,
    periods,
    allIncomes,
    allExpenses,
    allBills,
    templates,
    allBudgets,
    budgets: state.budgets || [],
    categoryBudgets: state.categoryBudgets || { items: [], alerts: [] },
    bills: state.bills || [],
    expenses: state.expenses || [],
    incomes: state.incomes || [],
    debts,
    debtPayments,
    debtSummary: state.debtSummary || { items: [], totalRemainingBalance: 0, totalMonthlyInstallments: 0, activeCount: 0 },
    savingsGoals,
    savingsMovements,
    savingsSummary: state.savingsSummary || { items: [], totalAccumulated: 0 },
    recurringRules,
    recurringOccurrences,
    summary,
    dashboard,
    indicators,
    expenseAnalysis,
    alerts,
    calendar,
    projection3m,
    horizon,
    periodComparison,
    historicalTrends: {
      periodsAnalyzed: summariesWithData.length,
      avgIncome,
      avgExpenses,
      monthlySeries: dashboard.monthlySeries || [],
    },
    completeness: {
      hasIncome: summary.totalIncome > 0,
      hasExpenses: summary.totalExpenses > 0 || summary.totalCommitments > 0,
      hasMultiplePeriods: Boolean(periodComparison),
      hasDebts: (state.debtSummary?.activeCount || 0) > 0,
      hasBudgets: (state.budgets || []).length > 0,
      hasRecurring: recurringRules.length > 0 || recurringOccurrences.length > 0,
    },
  };
}

// ----------------------------------------------------------------------------
// 2. RECOMENDACIONES FUNDAMENTADAS EN DATOS REALES
// ----------------------------------------------------------------------------

export function buildAssistantRecommendations(context) {
  const recs = [];
  const {
    summary,
    categoryBudgets,
    expenseAnalysis,
    indicators,
    horizon,
    debtSummary,
    calendar,
    periodLabel,
    completeness,
  } = context;

  // 1. Aumentos inusuales de categorías
  for (const inc of (expenseAnalysis.significantIncreases || []).slice(0, 2)) {
    const pctText = inc.percentage != null ? ` (${formatPercentageCL(inc.percentage)})` : '';
    recs.push({
      id: `inc-${inc.category}`,
      severity: (inc.percentage ?? 100) >= 40 ? 'danger' : 'warning',
      certainty: 'Basado en tus registros',
      title: `Alza importante en ${inc.category}`,
      detected: `${inc.category} subió ${formatCLP(inc.delta)}${pctText} respecto del mes anterior.`,
      dataUsed: `Mes actual: ${formatCLP(inc.currentAmount)} vs mes previo: ${formatCLP(inc.previousAmount)}.`,
      whyImportant: 'Un salto repentino en una categoría variable reduce tu margen disponible de fin de mes.',
      suggestedAction: `Definir un tope semanal o reducir ${inc.category} en un 15% el próximo ciclo.`,
      estimatedImpactCLP: Math.round(inc.delta * 0.5),
    });
  }

  // 2. Categoría con alta concentración
  const topCat = expenseAnalysis.byCategory?.[0];
  if (topCat && topCat.percentage >= 35 && expenseAnalysis.totalAmount > 0) {
    recs.push({
      id: `conc-${topCat.category}`,
      severity: 'info',
      certainty: 'Basado en tus registros',
      title: `Concentración de gasto en ${topCat.category}`,
      detected: `${topCat.category} concentra ${formatPercentageCL(topCat.percentage)} del total de gastos (${formatCLP(topCat.total)}).`,
      dataUsed: `Total gastado analizado: ${formatCLP(expenseAnalysis.totalAmount)}.`,
      whyImportant: 'Cuando una sola categoría supera el 35% del gasto, pequeños ajustes allí tienen el mayor impacto.',
      suggestedAction: `Simular una reducción del 10%–15% en ${topCat.category}.`,
      estimatedImpactCLP: Math.round(topCat.total * 0.15),
    });
  }

  // 3. Riesgo o exceso de presupuesto
  for (const b of (categoryBudgets.alerts || []).slice(0, 2)) {
    const isEx = b.alertLevel === 'exceeded';
    recs.push({
      id: `budget-${b.category}`,
      severity: isEx ? 'danger' : 'warning',
      certainty: 'Basado en tus registros',
      title: isEx
        ? `Presupuesto excedido en ${b.category}`
        : `Presupuesto de ${b.category} cerca del límite (${formatPercentageCL(b.usagePercentage ?? 0)})`,
      detected: `Llevas ${formatCLP(b.spentAmount)} de ${formatCLP(b.budgetAmount)} asignados en ${periodLabel}.`,
      dataUsed: `Gastos registrados en ${b.category} y presupuesto del período.`,
      whyImportant: isEx
        ? `Superaste el límite en ${formatCLP(Math.abs(b.remainingAmount))}, presionando tu dinero disponible.`
        : `Solo quedan ${formatCLP(Math.max(0, b.remainingAmount))} disponibles para el resto del mes.`,
      suggestedAction: isEx
        ? `Pausar gastos no esenciales en ${b.category} hasta el cierre del período.`
        : `Dosificar compras en ${b.category} para no exceder el presupuesto.`,
      estimatedImpactCLP: Math.max(0, b.spentAmount - b.budgetAmount),
    });
  }

  // 4. Riesgo de déficit o saldo negativo proyectado 30/60/90 días
  const negHorizon = (horizon.horizons || []).find((h) => h.projectedBalance < 0);
  if (summary.isDeficit || negHorizon) {
    recs.push({
      id: 'cashflow-risk',
      severity: 'danger',
      certainty: negHorizon && !summary.isDeficit ? 'Estimación referencial' : 'Basado en tus registros',
      title: summary.isDeficit
        ? `Déficit actual en ${periodLabel}`
        : `Riesgo de saldo negativo a ${negHorizon.days} días`,
      detected: summary.isDeficit
        ? `Tus compromisos y gastos superan tus ingresos registrados por ${formatCLP(summary.deficitAmount)}.`
        : `La proyección a ${negHorizon.days} días muestra un saldo estimado de ${formatCLP(negHorizon.projectedBalance)}.`,
      dataUsed: `Saldo real actual: ${formatCLP(horizon.realBalance)}, egresos e ingresos previstos registrados.`,
      whyImportant: 'Anticipar un saldo negativo evita recurrir a avances o intereses por atraso.',
      suggestedAction: 'Priorizar cuentas vencidas/próximas y recortar gastos extraordinarios o revisar fechas de ingreso.',
      estimatedImpactCLP: summary.isDeficit
        ? summary.deficitAmount
        : Math.abs(negHorizon.projectedBalance),
    });
  }

  // 5. Compromisos agrupados en los próximos 7 días
  const upcoming7 = (calendar.upcomingDueItems || [])
    .map((ev) => ({ ...ev, daysUntil: diffDaysISO(context.referenceDate, ev.date) }))
    .filter((ev) => !ev.isPaid && ev.daysUntil >= 0 && ev.daysUntil <= 7);
  if (upcoming7.length >= 2) {
    const sum7 = upcoming7.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    recs.push({
      id: 'clustered-bills',
      severity: horizon.realBalance < sum7 ? 'warning' : 'info',
      certainty: 'Basado en compromisos programados',
      title: `${upcoming7.length} compromisos coinciden en los próximos 7 días`,
      detected: `Suman ${formatCLP(sum7)} en vencimientos próximos (${upcoming7.map((e) => e.title).slice(0, 3).join(', ')}).`,
      dataUsed: `Calendario de cuentas, cuotas y reglas programadas entre ${formatDateCL(context.referenceDate)} y +7 días.`,
      whyImportant:
        horizon.realBalance < sum7
          ? 'El monto acumulado supera tu saldo real actual.'
          : 'Tenerlos reservados evita atrasos en una semana con alta carga.',
      suggestedAction: `Reservar ${formatCLP(sum7)} antes del próximo vencimiento (${formatDateCL(upcoming7[0].date)}).`,
      estimatedImpactCLP: sum7,
    });
  }

  // 6. Priorización de deudas
  const activeDebts = (debtSummary.items || []).filter(
    (d) => d.effectiveStatus === DEBT_STATUS.ACTIVE && d.remaining_balance > 0
  );
  if (activeDebts.length > 0) {
    const prioritized = [...activeDebts].sort(
      (a, b) => (b.interest_rate ?? -1) - (a.interest_rate ?? -1) || a.remaining_balance - b.remaining_balance
    )[0];
    recs.push({
      id: `debt-prio-${prioritized.id}`,
      severity: 'info',
      certainty: 'Basado en tus deudas registradas',
      title: `Deuda prioritaria sugerida: ${prioritized.institution}`,
      detected: `Saldo pendiente ${formatCLP(prioritized.remaining_balance)} · cuota ${formatCLP(prioritized.monthly_installment)}${prioritized.interest_rate != null ? ` · tasa ${prioritized.interest_rate}%` : ''}.`,
      dataUsed: `${activeDebts.length} obligación(es) activa(s), carga mensual total ${formatCLP(debtSummary.totalMonthlyInstallments)}.`,
      whyImportant:
        prioritized.interest_rate != null
          ? 'Al tener mayor tasa de interés registrada, abonarla antes reduce más costo financiero.'
          : 'Liquidar primero la obligación de saldo más abordable libera cuota mensual rápidamente.',
      suggestedAction: `Simular adelantar 1 cuota (${formatCLP(Math.min(prioritized.monthly_installment, prioritized.remaining_balance))}) antes de comprometer ese dinero.`,
      estimatedImpactCLP: prioritized.monthly_installment,
    });
  }

  // 7. Capacidad real de ahorro
  const savingsCapacity = Math.max(0, indicators.savingsCapacity || 0);
  if (completeness.hasIncome && savingsCapacity > 0 && !summary.isDeficit) {
    const suggestedSave = Math.round(savingsCapacity * 0.4);
    recs.push({
      id: 'savings-capacity',
      severity: 'success',
      certainty: 'Estimación basada en tu saldo libre actual',
      title: 'Capacidad de ahorro disponible este mes',
      detected: `Tienes ${formatCLP(savingsCapacity)} después de compromisos y gastos del período (${formatPercentageCL(indicators.savingsCapacityRate ?? 0)}).`,
      dataUsed: `Ingresos de ${periodLabel}: ${formatCLP(summary.totalIncome)}, compromisos: ${formatCLP(summary.totalCommitments)}, gastos: ${formatCLP(summary.totalExpenses)}.`,
      whyImportant: 'Separar el ahorro antes de fin de mes protege tu meta financiera contra gastos impulso.',
      suggestedAction: `Evaluar aportar hasta ${formatCLP(suggestedSave)} a tus metas de ahorro (sin tocar tu margen de seguridad).`,
      estimatedImpactCLP: suggestedSave,
    });
  }

  return recs;
}

// ----------------------------------------------------------------------------
// 3. SIMULADOR "¿QUÉ PASARÍA SI...?" (INDEPENDIENTE — CERO MUTACIÓN REAL)
// ----------------------------------------------------------------------------

export function parseWhatIfFromQuery(rawQuery, context) {
  const norm = normalizeText(rawQuery);
  const amount = extractAmountCLP(rawQuery);
  const pct = extractPercentage(rawQuery);
  const horizonMonths = extractHorizonMonths(norm, 6);
  const matchedCategory = matchExpenseCategory(norm);

  const scenario = {
    horizonMonths,
    expenseReductionAmount: 0,
    extraMonthlySavings: 0,
    debtPrepaymentAmount: 0,
    incomeChangeAmount: 0,
    oneTimeIncomeAmount: 0,
    unexpectedExpenseAmount: 0,
    notes: [],
  };

  // Caso: reducir dos gastos recurrentes
  if (/dos gastos recurrentes|2 gastos recurrentes/.test(norm)) {
    const recExpenses = [
      ...(context.recurringRules || [])
        .filter((r) => r.is_active !== false && r.movement_type === 'expense')
        .map((r) => ({ name: r.description, amount: Number(r.amount) || 0 })),
      ...(context.bills || [])
        .filter((b) => b.bill_type === 'fixed')
        .map((b) => ({ name: b.name, amount: getBillEffectiveCommitment(b) })),
    ]
      .filter((x) => x.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 2);

    const cut = recExpenses.reduce((s, r) => s + r.amount, 0);
    if (cut > 0) {
      scenario.expenseReductionAmount = cut;
      scenario.notes.push(
        `Supuesto: eliminar/reducir al 100% los 2 mayores compromisos/recurrentes (${recExpenses.map((r) => `${r.name}: ${formatCLP(r.amount)}`).join(' y ')}).`
      );
    } else {
      const fallbackCut = Math.round(context.summary.totalExpenses * 0.2);
      scenario.expenseReductionAmount = fallbackCut;
      scenario.notes.push(
        'No hay 2 gastos recurrentes activos registrados; se simuló una reducción referencial del 20% sobre tus gastos variables actuales.'
      );
    }
    return scenario;
  }

  // Caso: adelanto de cuota o aumento de pago mensual de deuda
  if (/adelant|prepag|cuota|abono.*deuda/.test(norm)) {
    const activeDebts = (context.debtSummary.items || []).filter(
      (d) => d.effectiveStatus === DEBT_STATUS.ACTIVE && d.remaining_balance > 0
    );
    const topDebt = [...activeDebts].sort(
      (a, b) => (b.interest_rate ?? -1) - (a.interest_rate ?? -1) || a.remaining_balance - b.remaining_balance
    )[0];

    if (amount > 0) {
      if (/mensual|cada mes|todos los meses/.test(norm)) {
        // Aumentar pago mensual de obligación reduce flujo disponible cada mes, pero baja la deuda más rápido
        scenario.unexpectedExpenseAmount = 0;
        scenario.extraDebtMonthlyPayment = amount;
        scenario.notes.push(
          `Supuesto: destinar ${formatCLP(amount)} mensuales adicionales a amortizar deuda${topDebt ? ` (${topDebt.institution})` : ''}.`
        );
      } else {
        scenario.debtPrepaymentAmount = amount;
        scenario.notes.push(
          `Supuesto: abono/adelanto único de ${formatCLP(amount)} a deuda prioritaria.`
        );
      }
    } else if (topDebt) {
      const installment = Math.min(topDebt.monthly_installment || 50000, topDebt.remaining_balance);
      scenario.debtPrepaymentAmount = installment;
      scenario.notes.push(
        `Supuesto: adelantar 1 cuota de ${topDebt.institution} (${formatCLP(installment)}).`
      );
    } else {
      scenario.debtPrepaymentAmount = 50000;
      scenario.notes.push('No registras deudas activas; se simuló referencialmente $50.000.');
    }
    return scenario;
  }

  // Caso: gasto inesperado / imprevisto
  if (/gasto inesperado|imprevisto|emergencia/.test(norm)) {
    scenario.unexpectedExpenseAmount = amount > 0 ? amount : 200000;
    scenario.notes.push(
      `Supuesto: egreso extraordinario por única vez de ${formatCLP(scenario.unexpectedExpenseAmount)} en el primer mes.`
    );
    return scenario;
  }

  // Caso: ingreso extraordinario / bono / venta
  if (/ingreso extraordinario|bono|ingreso extra|recibo.*extra/.test(norm)) {
    const incAmt = amount > 0 ? amount : 200000;
    if (/mensual|todos los meses|cada mes/.test(norm)) {
      scenario.incomeChangeAmount = incAmt;
      scenario.notes.push(`Supuesto: aumento mensual de ingresos de +${formatCLP(incAmt)}.`);
    } else {
      scenario.oneTimeIncomeAmount = incAmt;
      scenario.notes.push(
        `Supuesto: ingreso extraordinario único de +${formatCLP(incAmt)} en el período actual.`
      );
    }
    return scenario;
  }

  // Caso: aumento de ahorro / cuánto podría ahorrar en X meses
  if (/ahorr/.test(norm)) {
    const baseCap = Math.max(0, context.indicators.savingsCapacity || 0);
    const saveAmt = amount > 0 ? amount : baseCap > 0 ? Math.round(baseCap * 0.5) : 50000;
    scenario.extraMonthlySavings = saveAmt;
    scenario.notes.push(
      amount > 0
        ? `Supuesto: apartar ${formatCLP(saveAmt)} adicionales cada mes para ahorro durante ${horizonMonths} meses.`
        : `Supuesto: ahorrar ${formatCLP(saveAmt)} al mes (50% de tu margen libre actual) durante ${horizonMonths} meses.`
    );
    return scenario;
  }

  // Caso: reducción de gastos (% o monto en categoría o general)
  if (/reduc|baj|cort|gasto/.test(norm)) {
    if (matchedCategory) {
      const catRow = (context.summary.expenseByCategory || []).find((c) => c.category === matchedCategory);
      const catReal = catRow?.total || 0;
      const pctToUse = pct > 0 ? pct : 15;
      const cutAmt = amount > 0 ? amount : Math.round((catReal * pctToUse) / 100);
      scenario.expenseReductionAmount = cutAmt;
      scenario.matchedCategory = matchedCategory;
      scenario.notes.push(
        catReal > 0
          ? `Supuesto: reducir ${formatPercentageCL(pctToUse)} en ${matchedCategory} sobre tu gasto real del período (${formatCLP(catReal)}), equivalente a ${formatCLP(cutAmt)}/mes.`
          : `No hay gastos registrados en ${matchedCategory} este mes ($0); ajuste simulado = ${formatCLP(cutAmt)}/mes.`
      );
    } else {
      const cutAmt =
        amount > 0
          ? amount
          : pct > 0
          ? Math.round((context.summary.totalExpenses * pct) / 100)
          : Math.round(context.summary.totalExpenses * 0.15);
      scenario.expenseReductionAmount = cutAmt;
      scenario.notes.push(
        `Supuesto: reducir gastos mensuales en ${formatCLP(cutAmt)}${pct > 0 ? ` (${formatPercentageCL(pct)})` : ''}.`
      );
    }
    return scenario;
  }

  // Fallback si pasan parámetros numéricos genéricos
  scenario.extraMonthlySavings = amount > 0 ? amount : 50000;
  scenario.notes.push(
    `Supuesto: escenario base de ahorro mensual adicional de ${formatCLP(scenario.extraMonthlySavings)} a ${horizonMonths} meses.`
  );
  return scenario;
}

export function runWhatIfSimulation(context, input = {}) {
  const horizonMonths = Math.max(1, Math.min(12, Number(input.horizonMonths) || 6));
  const expenseReductionAmount = Math.max(0, Math.round(Number(input.expenseReductionAmount) || 0));
  const extraMonthlySavings = Math.max(0, Math.round(Number(input.extraMonthlySavings) || 0));
  const debtPrepaymentAmount = Math.max(0, Math.round(Number(input.debtPrepaymentAmount) || 0));
  const extraDebtMonthlyPayment = Math.max(0, Math.round(Number(input.extraDebtMonthlyPayment) || 0));
  const incomeChangeAmount = Math.round(Number(input.incomeChangeAmount) || 0);
  const oneTimeIncomeAmount = Math.max(0, Math.round(Number(input.oneTimeIncomeAmount) || 0));
  const unexpectedExpenseAmount = Math.max(0, Math.round(Number(input.unexpectedExpenseAmount) || 0));

  const coreSim = simulateFinancialScenario({
    targetMonthKey: context.monthKey,
    horizonMonths,
    periods: context.periods,
    incomes: context.allIncomes,
    bills: context.allBills,
    billTemplates: context.templates,
    expenses: context.allExpenses,
    categoryBudgets: context.allBudgets,
    debts: context.debts,
    debtPayments: context.debtPayments,
    savingsMovements: context.savingsMovements,
    scenario: {
      expenseReductionAmount,
      extraMonthlySavings,
      debtPrepaymentAmount,
      incomeChangeAmount,
    },
    referenceDate: context.referenceDate,
  });

  // Ajustar eventos puntuales (mes 0) o cuota mensual extra de deuda sin mutar registros reales
  let runningDelta = oneTimeIncomeAmount - unexpectedExpenseAmount;
  const series = (coreSim.simulatedTimeline || []).map((row, idx) => {
    if (extraDebtMonthlyPayment > 0) {
      runningDelta -= extraDebtMonthlyPayment;
    }
    const simBalance = row.projectedClosingBalance + runningDelta;
    const baseSavings = (idx + 1) * Math.max(0, context.indicators.savingsCapacity || 0);
    return {
      monthKey: row.monthKey,
      label: row.label,
      baseBalance: row.baseClosingBalance,
      simBalance,
      delta: simBalance - row.baseClosingBalance,
      baseSavings,
      cumulativeExtraSavings: (idx + 1) * extraMonthlySavings,
    };
  });

  const firstMonth = series[0] || { baseBalance: context.summary.availableMoney, simBalance: context.summary.availableMoney, delta: 0 };
  const lastMonth = series[series.length - 1] || firstMonth;

  const monthlyNetFlowDelta =
    expenseReductionAmount +
    incomeChangeAmount -
    extraMonthlySavings -
    extraDebtMonthlyPayment;

  const assumptions = [...(input.notes || [])];
  if (assumptions.length === 0) {
    if (expenseReductionAmount > 0) assumptions.push(`Reducción mensual de gastos: -${formatCLP(expenseReductionAmount)}.`);
    if (extraMonthlySavings > 0) assumptions.push(`Ahorro mensual adicional apartado: ${formatCLP(extraMonthlySavings)}.`);
    if (debtPrepaymentAmount > 0) assumptions.push(`Abono anticipado único a deuda: ${formatCLP(debtPrepaymentAmount)}.`);
    if (extraDebtMonthlyPayment > 0) assumptions.push(`Pago mensual extra a deuda: ${formatCLP(extraDebtMonthlyPayment)}.`);
    if (incomeChangeAmount !== 0) assumptions.push(`Variación mensual de ingresos: ${incomeChangeAmount >= 0 ? '+' : ''}${formatCLP(incomeChangeAmount)}.`);
    if (oneTimeIncomeAmount > 0) assumptions.push(`Ingreso extraordinario mes 1: +${formatCLP(oneTimeIncomeAmount)}.`);
    if (unexpectedExpenseAmount > 0) assumptions.push(`Gasto inesperado mes 1: -${formatCLP(unexpectedExpenseAmount)}.`);
  }
  assumptions.push('Simulación independiente: no modifica tus movimientos, deudas ni presupuestos reales.');

  const cumulativeSavedExtra = extraMonthlySavings * horizonMonths;
  const baseDebtRemaining = context.debtSummary?.totalRemainingBalance || 0;
  const simFinalDebt = coreSim.summaryImpact?.finalSimulatedDebt ?? baseDebtRemaining;

  return {
    horizonMonths,
    currentSnapshot: {
      monthlyBalance: firstMonth.baseBalance,
      endBalance: lastMonth.baseBalance,
      debtRemaining: baseDebtRemaining,
    },
    simulatedSnapshot: {
      monthlyBalance: firstMonth.simBalance,
      endBalance: lastMonth.simBalance,
      debtRemaining: Math.max(0, simFinalDebt - extraDebtMonthlyPayment * horizonMonths),
      cumulativeExtraSavings: cumulativeSavedExtra,
    },
    monthlyImpactCLP: monthlyNetFlowDelta,
    cumulativeImpactCLP: lastMonth.delta + cumulativeSavedExtra,
    debtReductionCLP:
      (coreSim.scenario?.appliedPrepayment || 0) +
      Math.min(baseDebtRemaining, extraDebtMonthlyPayment * horizonMonths),
    assumptions,
    series,
  };
}

// ----------------------------------------------------------------------------
// 4. INTERPRETE DE CONSULTAS EN ESPAÑOL NATURAL
// ----------------------------------------------------------------------------

function detectIntent(normalizedQuery) {
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|que tal|hey)\b/.test(normalizedQuery)) {
    return 'greeting';
  }
  if (/^que\s+pasaria\s+si|que\s+pasa\s+si|simul|cuanto\s+podria\s+ahorrar\s+en\s+\d+|seis\s+meses|gasto\s+inesperado|adelanto\s+una\s+cuota/.test(normalizedQuery)) {
    return 'what_if';
  }
  if (/proximos?\s+(tres|3)\s+mes|30.*60.*90|proyeccion|caja\s+futura|como\s+se\s+ve\s+mi\s+situacion/.test(normalizedQuery)) {
    return 'projection';
  }
  if (/recomiend|oportunidad|consej|que\s+debo\s+hacer|donde\s+puedo\s+recortar|riesgo/.test(normalizedQuery)) {
    return 'recommendations';
  }
  if (/deuda|credito|cuota|priorizar|obligacion/.test(normalizedQuery)) {
    return 'debts';
  }
  if (/proximo[s]?\s+pago|calendario|vencimiento|vence|agenda/.test(normalizedQuery)) {
    return 'upcoming_payments';
  }
  if (/presupuest|tope|limite|margen/.test(normalizedQuery)) {
    return 'budgets';
  }
  if (/llegar\s+tranquilo|fin\s+de\s+mes|necesito\s+para/.test(normalizedQuery)) {
    return 'month_end_need';
  }
  if (/despues\s+de\s+pagar|luego\s+de\s+mis\s+compromisos|libre\s+despues/.test(normalizedQuery)) {
    return 'after_commitments';
  }
  if (/gastando\s+mas\s+de\s+lo\s+que\s+gano|deficit|superan\s+los\s+ingresos/.test(normalizedQuery)) {
    return 'deficit_check';
  }
  if (/mes\s+pasado|mes\s+anterior|compar|respecto\s+al\s+mes|variacion/.test(normalizedQuery)) {
    return 'month_comparison';
  }
  if (/aumentaron|subieron|alza|inusual/.test(normalizedQuery)) {
    return 'expense_increases';
  }
  if (/categoria.*mas|gastando\s+mas|mayor\s+gasto|distribucion/.test(normalizedQuery)) {
    return 'top_category';
  }
  if (/cuanto\s+gaste|total\s+de\s+gastos|mis\s+gastos|gastos\s+del\s+mes/.test(normalizedQuery)) {
    return 'expenses_summary';
  }
  if (/ingreso|sueldo|gane|entradas|proyeccion\s+de\s+ingresos/.test(normalizedQuery)) {
    return 'incomes_summary';
  }
  if (/cuanto\s+podria\s+ahorrar|capacidad\s+de\s+ahorro|ahorro|patrimonio/.test(normalizedQuery)) {
    return 'savings';
  }
  if (/tendencia|historico|promedio\s+de\s+gastos|evolucion/.test(normalizedQuery)) {
    return 'historical_trends';
  }
  if (/disponible|saldo|cuanto\s+dinero\s+tengo|cuanta\s+plata|cuentas/.test(normalizedQuery)) {
    return 'balance';
  }
  return 'general_overview';
}

export function answerAssistantQuery({
  query,
  state,
  security = null,
  referenceDate = getTodayISO(),
} = {}) {
  if (security?.isLocked) {
    throw new Error('La aplicación está bloqueada. Desbloquéala antes de consultar tus datos.');
  }

  const cleanQuery = sanitizeUserQuery(query);
  const norm = normalizeText(cleanQuery);
  const context = buildAssistantFinancialContext(state, referenceDate);
  const {
    summary,
    periodLabel,
    indicators,
    expenseAnalysis,
    debtSummary,
    savingsSummary,
    calendar,
    horizon,
    projection3m,
    periodComparison,
    historicalTrends,
    completeness,
  } = context;

  const intent = detectIntent(norm);

  if (intent === 'greeting') {
    const mood = summary.isDeficit || context.alerts.length > 0 ? 'worried' : 'greeting';
    return {
      intent,
      title: `Hola — Resumen rápido de ${periodLabel}`,
      characterState: mood,
      summaryText: completeness.hasIncome || completeness.hasExpenses
        ? `¡Hola! Estoy revisando tus datos reales de ${periodLabel}: tienes ${formatCLP(summary.availableMoney)} disponibles tras ${formatCLP(summary.totalCommitments)} en compromisos y ${formatCLP(summary.totalExpenses)} en gastos diarios.`
        : `¡Hola! Tu período ${periodLabel} aún no tiene ingresos ni gastos registrados. Registra tus movimientos o pregúntame sobre tu planificación para analizarlos al instante.`,
      metrics: [
        { label: 'Disponible actual', value: formatCLP(summary.availableMoney) },
        { label: 'Ingresos', value: formatCLP(summary.totalIncome) },
        { label: 'Cuentas pendientes', value: formatCLP(summary.totalPending ?? 0) },
      ],
      details: [
        summary.isDeficit
          ? `Alerta activa: déficit de ${formatCLP(summary.deficitAmount)} en el período.`
          : context.alerts.length > 0
          ? `Tienes ${context.alerts.length} alerta(s) financiera(s) activa(s).`
          : 'Sin déficits detectados en tus registros del período.',
      ],
      dataSources: [`Período ${periodLabel} (ingresos, cuentas, gastos y deudas reales)`],
      missingDataNote: !completeness.hasIncome
        ? 'Faltan ingresos registrados en este mes para calcular porcentajes de consumo.'
        : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'what_if') {
    const parsedScenario = parseWhatIfFromQuery(cleanQuery, context);
    const sim = runWhatIfSimulation(context, parsedScenario);
    const improves = sim.simulatedSnapshot.endBalance >= sim.currentSnapshot.endBalance;
    return {
      intent,
      title: `Simulación "¿Qué pasaría si...?" (${sim.horizonMonths} meses)`,
      characterState: improves ? 'celebrating' : 'worried',
      summaryText: `Sin modificar tus datos reales: al cabo de ${sim.horizonMonths} meses tu saldo proyectado pasaría de ${formatCLP(sim.currentSnapshot.endBalance)} (base) a ${formatCLP(sim.simulatedSnapshot.endBalance)} (simulado), una diferencia de ${sim.series[sim.series.length - 1]?.delta >= 0 ? '+' : ''}${formatCLP(sim.series[sim.series.length - 1]?.delta || 0)}.`,
      metrics: [
        { label: 'Saldo base final', value: formatCLP(sim.currentSnapshot.endBalance) },
        { label: 'Saldo simulado', value: formatCLP(sim.simulatedSnapshot.endBalance) },
        {
          label: 'Impacto acumulado',
          value: `${sim.cumulativeImpactCLP >= 0 ? '+' : ''}${formatCLP(sim.cumulativeImpactCLP)}`,
        },
      ],
      details: sim.assumptions,
      dataSources: [
        `Base real de ${periodLabel}, cuentas pendientes y horizonte a ${sim.horizonMonths} meses`,
      ],
      missingDataNote: !completeness.hasIncome
        ? 'Nota: sin ingresos reales configurados para meses futuros, la proyección parte desde tu saldo/compromisos actuales.'
        : null,
      chartSpec: {
        kind: 'bar',
        series: sim.series,
        seriesDefs: [
          { key: 'baseBalance', label: 'Base', color: '#94a3b8' },
          { key: 'simBalance', label: 'Simulado', color: '#38bdf8' },
        ],
      },
      simulation: sim,
      readOnly: true,
    };
  }

  if (intent === 'balance' || intent === 'after_commitments') {
    const saldoDespuesCompromisos =
      summary.totalIncome - summary.totalCommitments - summary.totalExpenses;
    const mood =
      summary.availableMoney < 0 || summary.isDeficit
        ? 'worried'
        : summary.availableMoney > 0 && summary.paidCount > 0 && summary.pendingCount === 0
        ? 'celebrating'
        : 'idle';
    return {
      intent,
      title:
        intent === 'after_commitments'
          ? `Saldo después de compromisos (${periodLabel})`
          : `Saldo y dinero disponible (${periodLabel})`,
      characterState: mood,
      summaryText: completeness.hasIncome
        ? `Tu dinero disponible actual en ${periodLabel} es ${formatCLP(summary.availableMoney)}. Calculado con ${formatCLP(summary.totalIncome)} de ingresos reales menos ${formatCLP(summary.totalCommitments)} en cuentas comprometidas (${formatCLP(summary.totalPaid ?? 0)} pagadas y ${formatCLP(summary.totalPending ?? 0)} pendientes) y ${formatCLP(summary.totalExpenses)} en gastos diarios.`
        : `Tu saldo calculado en ${periodLabel} es ${formatCLP(summary.availableMoney)}, porque todavía no registras ingresos en este mes y ya existen ${formatCLP(summary.totalCommitments + summary.totalExpenses)} en compromisos y gastos.`,
      metrics: [
        { label: 'Disponible real/neto', value: formatCLP(summary.availableMoney) },
        { label: 'Ingresos reales', value: formatCLP(summary.totalIncome) },
        { label: 'Compromisos pendientes', value: formatCLP(summary.totalPending ?? 0) },
        { label: 'Caja real actual (hoy)', value: formatCLP(horizon.realBalance) },
      ],
      details: [
        `Después de pagar todos los compromisos del mes te quedarían ${formatCLP(saldoDespuesCompromisos)}.`,
        `Diferencia entre saldo proyectado a 30 días (${formatCLP(horizon.horizons?.[0]?.projectedBalance || 0)}) y caja real hoy (${formatCLP(horizon.realBalance)}): ${formatCLP((horizon.horizons?.[0]?.projectedBalance || 0) - horizon.realBalance)}.`,
      ],
      dataSources: [`Período ${periodLabel}: ingresos, cuentas mensuales y gastos diarios`],
      missingDataNote: !completeness.hasIncome
        ? 'Falta registrar los ingresos reales de este mes para confirmar disponibilidad positiva.'
        : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'expenses_summary' || intent === 'top_category' || intent === 'expense_increases') {
    const topCats = expenseAnalysis.byCategory || [];
    const increases = expenseAnalysis.significantIncreases || [];
    const totalOut = summary.totalExpenses + summary.totalCommitments;
    const topCat = topCats[0];

    let summaryText = '';
    if (intent === 'top_category') {
      summaryText = topCat
        ? `Tu categoría con mayor consumo en ${periodLabel} es ${topCat.category} con ${formatCLP(topCat.total)} (${formatPercentageCL(topCat.percentage)} del gasto diario analizado).`
        : `Aún no registras gastos categorizados en ${periodLabel}.`;
    } else if (intent === 'expense_increases') {
      summaryText = increases.length
        ? `Detecté ${increases.length} categoría(s) con alza respecto al mes pasado: ${increases
            .slice(0, 3)
            .map((i) => `${i.category} (+${formatCLP(i.delta)}${i.percentage != null ? `, +${formatPercentageCL(i.percentage)}` : ''})`)
            .join('; ')}.`
        : completeness.hasMultiplePeriods
        ? `No se observan alzas inusuales relevantes respecto al período anterior en ${periodLabel}.`
        : 'Para comparar qué gastos subieron necesitas al menos dos períodos mensuales con registros.';
    } else {
      summaryText = `En ${periodLabel} llevas ${formatCLP(summary.totalExpenses)} en gastos diarios y ${formatCLP(summary.totalCommitments)} en cuentas del mes (total de salidas: ${formatCLP(totalOut)}).`;
    }

    const mood = increases.length > 0 ? 'worried' : totalOut > 0 ? 'thinking' : 'idle';
    return {
      intent,
      title:
        intent === 'top_category'
          ? `Categoría de mayor gasto (${periodLabel})`
          : intent === 'expense_increases'
          ? `Variación y alzas de gastos (${periodLabel})`
          : `Resumen de gastos (${periodLabel})`,
      characterState: mood,
      summaryText,
      metrics: [
        { label: 'Gastos diarios', value: formatCLP(summary.totalExpenses) },
        { label: 'Cuentas del mes', value: formatCLP(summary.totalCommitments) },
        { label: 'Mayor categoría', value: topCat ? `${topCat.category} (${formatCLP(topCat.total)})` : 'Sin datos' },
      ],
      details: [
        ...topCats.slice(0, 4).map(
          (c) => `${c.category}: ${formatCLP(c.total)} (${formatPercentageCL(c.percentage)})`
        ),
        `Gastos fijos/cuentas vs variables: ${formatCLP(indicators.fixedOutflows)} fijos vs ${formatCLP(indicators.variableOutflows)} variables.`,
      ],
      dataSources: [`Gastos y cuentas del período ${periodLabel}`],
      missingDataNote: !completeness.hasMultiplePeriods
        ? 'No existen períodos anteriores suficientes para detectar alzas intermensuales.'
        : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'incomes_summary') {
    const h30 = horizon.horizons?.[0];
    const incomeMetric = periodComparison?.metrics?.find((m) => m.label === 'Ingresos');
    return {
      intent,
      title: `Análisis de ingresos (${periodLabel})`,
      characterState: summary.totalIncome > 0 ? 'idle' : 'worried',
      summaryText:
        summary.totalIncome > 0
          ? `Registras ${formatCLP(summary.totalIncome)} de ingresos reales en ${periodLabel} (${context.incomes.length} movimiento(s)). Adicionalmente, existen ${formatCLP(h30?.expectedIncome || 0)} en ingresos previstos/recurrentes dentro de los próximos 30 días.`
          : `No hay ingresos reales registrados aún en ${periodLabel}. No asumo sueldo fijo: registra cada ingreso recibido o programa reglas recurrentes.`,
      metrics: [
        { label: 'Ingresos reales del mes', value: formatCLP(summary.totalIncome) },
        { label: 'Ingresos previstos (30d)', value: formatCLP(h30?.expectedIncome || 0) },
        { label: 'Promedio histórico', value: formatCLP(historicalTrends.avgIncome) },
      ],
      details: incomeMetric
        ? [
            `Variación vs período anterior (${periodComparison.periodB.period.label}): ${incomeMetric.delta >= 0 ? '+' : ''}${formatCLP(incomeMetric.delta)}.`,
          ]
        : ['Agrega otro período para ver la variación mensual entre períodos.'],
      dataSources: [`Ingresos de ${periodLabel} y reglas recurrentes de ingreso`],
      missingDataNote:
        summary.totalIncome === 0
          ? 'Registra tus ingresos reales de este mes para calcular disponibilidad real.'
          : null,
      chartSpec:
        historicalTrends.monthlySeries.length > 0
          ? {
              kind: 'line',
              series: historicalTrends.monthlySeries,
              seriesDefs: [
                { key: 'income', label: 'Ingresos', color: '#34d399' },
                { key: 'totalOutflows', label: 'Egresos', color: '#fb7185' },
              ],
            }
          : null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'budgets') {
    const items = (context.categoryBudgets.items || []).filter((b) => b.hasBudget);
    const exceeded = items.filter((b) => b.alertLevel === 'exceeded');
    const nearLimit = items.filter((b) => b.alertLevel === 'reached' || b.alertLevel === 'warning');
    const withMargin = items.filter((b) => (b.remainingAmount ?? 0) > 0 && b.alertLevel === 'ok');

    return {
      intent,
      title: `Presupuestos de ${periodLabel}`,
      characterState: exceeded.length > 0 ? 'worried' : items.length > 0 ? 'idle' : 'thinking',
      summaryText:
        items.length > 0
          ? `Tienes ${items.length} presupuesto(s) configurado(s): ${exceeded.length} excedido(s), ${nearLimit.length} cerca/en el límite y ${withMargin.length} con margen disponible.`
          : `Aún no configuras presupuestos por categoría para ${periodLabel}. Puedes definir topes en la pestaña Presupuesto.`,
      metrics: items.slice(0, 3).map((b) => ({
        label: b.category,
        value: `${formatPercentageCL(b.usagePercentage ?? 0)} (${formatCLP(b.spentAmount)} / ${formatCLP(b.budgetAmount)})`,
      })),
      details: items.map(
        (b) =>
          `${b.category}: consumido ${formatCLP(b.spentAmount)} de ${formatCLP(b.budgetAmount)} (${formatPercentageCL(b.usagePercentage ?? 0)}) · restante ${formatCLP(b.remainingAmount ?? 0)}.`
      ),
      dataSources: [`Presupuestos y gastos por categoría de ${periodLabel}`],
      missingDataNote: items.length === 0 ? 'No hay límites presupuestarios definidos en el período actual.' : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'debts') {
    const activeItems = (debtSummary.items || []).filter(
      (d) => d.effectiveStatus === DEBT_STATUS.ACTIVE && d.remaining_balance > 0
    );
    const ordered = [...activeItems].sort(
      (a, b) => (b.interest_rate ?? -1) - (a.interest_rate ?? -1) || a.remaining_balance - b.remaining_balance
    );
    const top = ordered[0];
    return {
      intent,
      title: 'Control y priorización de deudas',
      characterState: activeItems.length > 0 ? 'thinking' : 'celebrating',
      summaryText:
        activeItems.length > 0
          ? `Registras ${activeItems.length} obligación(es) activa(s) por un saldo pendiente total de ${formatCLP(debtSummary.totalRemainingBalance)} y cuota mensual combinada de ${formatCLP(debtSummary.totalMonthlyInstallments)}. Deberías priorizar ${top.institution} (${top.interest_rate != null ? `mayor tasa registrada: ${top.interest_rate}%` : 'menor saldo pendiente abordable'}).`
          : 'No tienes deudas activas pendientes de pago registradas actualmente.',
      metrics: [
        { label: 'Saldo total pendiente', value: formatCLP(debtSummary.totalRemainingBalance) },
        { label: 'Carga mensual cuotas', value: formatCLP(debtSummary.totalMonthlyInstallments) },
        { label: 'Deudas activas', value: String(activeItems.length) },
      ],
      details: ordered.map(
        (d) =>
          `${d.institution} (${d.description}): pendiente ${formatCLP(d.remaining_balance)} · cuota ${formatCLP(d.monthly_installment)} · ${d.paid_installments}/${d.total_installments} cuotas pagadas${d.next_due_date ? ` · próx. vence ${formatDateCL(d.next_due_date)}` : ''}.`
      ),
      dataSources: ['Módulo Deudas e historial de pagos de cuotas'],
      missingDataNote:
        activeItems.some((d) => d.interest_rate == null)
          ? 'Algunas deudas no tienen tasa de interés informada; en esos casos priorizo por menor saldo para liberar flujo mensual.'
          : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'upcoming_payments') {
    const pendingEvents = (calendar.upcomingDueItems || [])
      .map((e) => ({ ...e, daysUntil: diffDaysISO(context.referenceDate, e.date) }))
      .filter((e) => !e.isPaid);
    const overdue = pendingEvents.filter((e) => e.daysUntil < 0);
    const totalPending = pendingEvents.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return {
      intent,
      title: `Próximos pagos y compromisos (${periodLabel})`,
      characterState: overdue.length > 0 ? 'worried' : pendingEvents.length > 0 ? 'idle' : 'celebrating',
      summaryText:
        pendingEvents.length > 0
          ? `Tienes ${pendingEvents.length} compromiso(s) pendiente(s) en tu calendario por ${formatCLP(totalPending)}${overdue.length > 0 ? ` (incluyendo ${overdue.length} atrasado(s))` : ''}. El más próximo es ${pendingEvents[0].title} por ${formatCLP(pendingEvents[0].amount)} el ${formatDateCL(pendingEvents[0].date)}.`
          : `No tienes pagos pendientes próximos registrados en ${periodLabel}.`,
      metrics: [
        { label: 'Pagos pendientes', value: String(pendingEvents.length) },
        { label: 'Monto total pendiente', value: formatCLP(totalPending) },
        { label: 'Atrasados', value: String(overdue.length) },
      ],
      details: pendingEvents.slice(0, 6).map(
        (e) =>
          `${formatDateCL(e.date)} · ${e.title}: ${formatCLP(e.amount)} (${e.daysUntil < 0 ? `Atrasado ${Math.abs(e.daysUntil)}d` : e.daysUntil === 0 ? 'Vence hoy' : `En ${e.daysUntil}d`})`
      ),
      dataSources: ['Calendario financiero: cuentas mensuales, cuotas y reglas programadas'],
      missingDataNote: null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'month_comparison') {
    if (!periodComparison) {
      return {
        intent,
        title: 'Comparación con el mes pasado',
        characterState: 'thinking',
        summaryText: `Todavía no existe un período previo registrado para comparar con ${periodLabel}. Cuando cierres o registres otro mes financiero, podrás ver variaciones exactas en pesos y porcentajes.`,
        metrics: [{ label: 'Períodos registrados', value: String(context.periods.length) }],
        details: [],
        dataSources: ['Histórico de períodos financieros'],
        missingDataNote: 'Falta un segundo período mensual con datos para calcular la comparación.',
        chartSpec: null,
        simulation: null,
        readOnly: true,
      };
    }

    const incM = periodComparison.metrics.find((m) => m.label === 'Ingresos') || { delta: 0 };
    const expM = periodComparison.metrics.find((m) => m.label === 'Gastos diarios') || { delta: 0 };
    const savM = periodComparison.metrics.find((m) => m.label === 'Ahorro neto') || { delta: 0 };
    const mood = savM.delta >= 0 && !summary.isDeficit ? 'celebrating' : 'worried';
    return {
      intent,
      title: `Comparación: ${periodComparison.periodA.period.label} vs ${periodComparison.periodB.period.label}`,
      characterState: mood,
      summaryText: `Respecto a ${periodComparison.periodB.period.label}, tus ingresos variaron ${incM.delta >= 0 ? '+' : ''}${formatCLP(incM.delta)}, tus gastos diarios ${expM.delta >= 0 ? '+' : ''}${formatCLP(expM.delta)} y tu ahorro neto ${savM.delta >= 0 ? '+' : ''}${formatCLP(savM.delta)}.`,
      metrics: [
        { label: 'Ingresos', value: `${incM.delta >= 0 ? '+' : ''}${formatCLP(incM.delta)}` },
        { label: 'Gastos diarios', value: `${expM.delta >= 0 ? '+' : ''}${formatCLP(expM.delta)}` },
        { label: 'Ahorro neto', value: `${savM.delta >= 0 ? '+' : ''}${formatCLP(savM.delta)}` },
      ],
      details: [
        `${periodComparison.periodA.period.label}: ingresos ${formatCLP(periodComparison.periodA.totalIncome)} · egresos ${formatCLP(periodComparison.periodA.totalOutflows)}.`,
        `${periodComparison.periodB.period.label}: ingresos ${formatCLP(periodComparison.periodB.totalIncome)} · egresos ${formatCLP(periodComparison.periodB.totalOutflows)}.`,
      ],
      dataSources: [`Períodos ${periodComparison.periodA.period.label} y ${periodComparison.periodB.period.label}`],
      missingDataNote: null,
      chartSpec: {
        kind: 'line',
        series: historicalTrends.monthlySeries,
        seriesDefs: [
          { key: 'income', label: 'Ingresos', color: '#34d399' },
          { key: 'totalOutflows', label: 'Egresos', color: '#fb7185' },
          { key: 'netSavings', label: 'Ahorro', color: '#38bdf8' },
        ],
      },
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'deficit_check' || intent === 'month_end_need') {
    const outflows = summary.totalCommitments + summary.totalExpenses;
    const pendingBills = summary.totalPending ?? 0;
    const pendingNeeded = Math.max(0, pendingBills - Math.max(0, horizon.realBalance));
    const isOverspending = summary.totalIncome > 0 ? outflows > summary.totalIncome : outflows > 0;
    const neededToEndMonth = summary.isDeficit ? summary.deficitAmount : pendingNeeded;
    return {
      intent,
      title:
        intent === 'month_end_need'
          ? `Requerimiento para llegar tranquilo a fin de mes (${periodLabel})`
          : `Balance ingresos vs salidas (${periodLabel})`,
      characterState: isOverspending || neededToEndMonth > 0 ? 'worried' : 'celebrating',
      summaryText:
        intent === 'month_end_need'
          ? neededToEndMonth > 0
            ? `Para cubrir todos tus compromisos pendientes de ${periodLabel} (${formatCLP(pendingBills)}) sin caer en déficit necesitas cubrir una brecha estimada de ${formatCLP(neededToEndMonth)}.`
            : `Con tu saldo disponible (${formatCLP(summary.availableMoney)}) y tus ingresos registrados (${formatCLP(summary.totalIncome)}) ya cubres tus ${formatCLP(pendingBills)} en cuentas pendientes sin déficit.`
          : summary.totalIncome === 0
          ? `No hay ingresos registrados aún en ${periodLabel}, mientras tus compromisos y gastos suman ${formatCLP(outflows)}.`
          : isOverspending
          ? `Sí: tus cuentas y gastos (${formatCLP(outflows)}) superan tus ingresos registrados (${formatCLP(summary.totalIncome)}) por ${formatCLP(outflows - summary.totalIncome)}.`
          : `No: tus ingresos (${formatCLP(summary.totalIncome)}) cubren tus compromisos y gastos (${formatCLP(outflows)}), dejando ${formatCLP(summary.availableMoney)} disponibles.`,
      metrics: [
        { label: 'Ingresos', value: formatCLP(summary.totalIncome) },
        { label: 'Salidas totales', value: formatCLP(outflows) },
        { label: 'Brecha / Margen', value: formatCLP(neededToEndMonth > 0 ? -neededToEndMonth : summary.availableMoney) },
      ],
      details: [
        `Cuentas pendientes por pagar: ${formatCLP(pendingBills)}.`,
        `Caja real confirmada hasta hoy (${formatDateCL(context.referenceDate)}): ${formatCLP(horizon.realBalance)}.`,
      ],
      dataSources: [`Período ${periodLabel} y caja real al ${formatDateCL(context.referenceDate)}`],
      missingDataNote: !completeness.hasIncome ? 'Faltan ingresos reales registrados en el mes.' : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'savings') {
    const canSave = Math.max(0, indicators.savingsCapacity || 0);
    return {
      intent,
      title: `Capacidad de ahorro (${periodLabel})`,
      characterState: canSave > 0 && !summary.isDeficit ? 'celebrating' : 'worried',
      summaryText:
        canSave > 0
          ? `Tu capacidad estimada de ahorro este mes es ${formatCLP(canSave)} (${formatPercentageCL(indicators.savingsCapacityRate ?? 0)} de tus ingresos), acumulando además ${formatCLP(savingsSummary.totalAccumulated || 0)} en tus metas de ahorro.`
          : `Actualmente no registras excedente positivo para ahorrar en ${periodLabel} (capacidad estimada: ${formatCLP(canSave)}).`,
      metrics: [
        { label: 'Capacidad de ahorro mes', value: formatCLP(canSave) },
        { label: 'Tasa ahorro mensual', value: formatPercentageCL(indicators.savingsCapacityRate ?? 0) },
        { label: 'Total acumulado metas', value: formatCLP(savingsSummary.totalAccumulated || 0) },
      ],
      details: [
        `Metas registradas: ${savingsGoals.length}.`,
        indicators.netWorth?.hasSufficientData
          ? `Patrimonio neto actual: ${formatCLP(indicators.netWorth.latestNetWorth)}.`
          : 'Patrimonio neto no calculado por datos insuficientes en períodos/saldos.',
      ],
      dataSources: [`Balance de ${periodLabel} y módulo Metas de Ahorro`],
      missingDataNote: !completeness.hasIncome ? 'Registra ingresos del mes para medir capacidad real de ahorro.' : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'projection') {
    const horizons = horizon.horizons || [];
    const months3 = projection3m.futureTimeline || [];
    const hasNegative = horizons.some((h) => h.projectedBalance < 0) || months3.some((m) => m.isDeficit);
    return {
      intent,
      title: 'Proyección de caja: próximos 3 meses y horizonte 30/60/90 días',
      characterState: hasNegative ? 'worried' : 'thinking',
      summaryText: `Partiendo de tu caja real actual (${formatCLP(horizon.realBalance)}), la estimación a 30/60/90 días proyecta ${horizons.map((h) => `${h.days}d: ${formatCLP(h.projectedBalance)}`).join(' · ')}. ${hasNegative ? 'Se advierte riesgo de déficit en la ventana proyectada.' : 'No se proyecta déficit con la información registrada.'}`,
      metrics: horizons.map((h) => ({
        label: `Proyección ${h.days} días`,
        value: formatCLP(h.projectedBalance),
      })),
      details: [
        ...horizons.map(
          (h) =>
            `${h.days}d (hasta ${formatDateCL(h.endDate)}): ingresos previstos +${formatCLP(h.expectedIncome)} · gastos/cuotas previstas -${formatCLP(h.expectedExpenses)} · saldo estimado ${formatCLP(h.projectedBalance)}.`
        ),
        ...months3.map(
          (m) =>
            `${m.label}: ingresos reales/previstos ${formatCLP(m.realBreakdown.totalIncome)} · egresos est. ${formatCLP(m.totalProjectedOutflows)} · saldo fin mes ${formatCLP(m.projectedClosingBalance)}.`
        ),
        'Nota: los valores futuros son estimaciones basadas en compromisos y reglas actuales, no garantía de saldo real.',
      ],
      dataSources: ['Motor de Proyección (Etapa 3) + Horizonte 30/60/90 días (Etapa 5)'],
      missingDataNote:
        !completeness.hasIncome && !completeness.hasRecurring
          ? 'No hay sueldos fijos asumidos ni reglas recurrentes activas de ingreso para meses futuros.'
          : null,
      chartSpec: months3.length
        ? {
            kind: 'bar',
            series: months3.map((m) => ({
              label: m.label,
              income: m.realBreakdown.totalIncome,
              outflows: m.totalProjectedOutflows,
            })),
            seriesDefs: [
              { key: 'income', label: 'Ingresos reg.', color: '#34d399' },
              { key: 'outflows', label: 'Salidas est.', color: '#fb7185' },
            ],
          }
        : null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'recommendations') {
    const recs = buildAssistantRecommendations(context);
    const hasRisk = recs.some((r) => r.severity === 'danger' || r.severity === 'warning');
    return {
      intent,
      title: `Recomendaciones financieras (${periodLabel})`,
      characterState: hasRisk ? 'worried' : recs.length > 0 ? 'celebrating' : 'idle',
      summaryText:
        recs.length > 0
          ? `Identifiqué ${recs.length} recomendación(es) basada(s) exclusivamente en tus registros actuales: ${recs
              .slice(0, 2)
              .map((r) => r.title)
              .join(' y ')}.`
          : `Tus finanzas de ${periodLabel} no presentan riesgos detectables ni presupuestos en alerta con la información disponible.`,
      metrics: recs.slice(0, 3).map((r) => ({
        label: r.title,
        value: r.estimatedImpactCLP > 0 ? formatCLP(r.estimatedImpactCLP) : r.certainty,
      })),
      details: recs.map(
        (r) => `[${r.certainty}] ${r.title}: ${r.detected} Acción sugerida: ${r.suggestedAction}`
      ),
      dataSources: [`Alertas, presupuestos, gastos, calendario y deudas de ${periodLabel}`],
      missingDataNote:
        !completeness.hasIncome || !completeness.hasExpenses
          ? 'Mientras más movimientos reales registres, más precisas serán las recomendaciones.'
          : null,
      chartSpec: null,
      simulation: null,
      readOnly: true,
    };
  }

  if (intent === 'historical_trends') {
    return {
      intent,
      title: 'Tendencias históricas reales',
      characterState: 'thinking',
      summaryText: `Analizando ${historicalTrends.periodsAnalyzed} período(s) con movimientos reales, tu ingreso mensual promedio ha sido ${formatCLP(historicalTrends.avgIncome)} y tus salidas totales promedio ${formatCLP(historicalTrends.avgExpenses)} (sin mezclar tendencias pasadas con deudas actuales).`,
      metrics: [
        { label: 'Períodos con datos', value: String(historicalTrends.periodsAnalyzed) },
        { label: 'Ingreso promedio', value: formatCLP(historicalTrends.avgIncome) },
        { label: 'Egreso promedio', value: formatCLP(historicalTrends.avgExpenses) },
      ],
      details: historicalTrends.monthlySeries.map(
        (m) => `${m.label}: ingresos ${formatCLP(m.income)} · egresos ${formatCLP(m.totalOutflows)} · ahorro neto ${formatCLP(m.netSavings)}`
      ),
      dataSources: ['Serie histórica mensual de períodos registrados'],
      missingDataNote:
        historicalTrends.periodsAnalyzed < 2
          ? 'Se requieren al menos 2 períodos con movimientos para evaluar una tendencia sólida.'
          : null,
      chartSpec: historicalTrends.monthlySeries.length
        ? {
            kind: 'line',
            series: historicalTrends.monthlySeries,
            seriesDefs: [
              { key: 'income', label: 'Ingresos', color: '#34d399' },
              { key: 'totalOutflows', label: 'Egresos', color: '#fb7185' },
              { key: 'netSavings', label: 'Ahorro neto', color: '#38bdf8' },
            ],
          }
        : null,
      simulation: null,
      readOnly: true,
    };
  }

  // Fallback general conectado 100% a indicadores reales del período
  const recs = buildAssistantRecommendations(context);
  return {
    intent: 'general_overview',
    title: `Diagnóstico general — ${periodLabel}`,
    characterState: summary.isDeficit || context.alerts.length > 0 ? 'worried' : 'idle',
    summaryText: `En ${periodLabel} registras ${formatCLP(summary.totalIncome)} de ingresos, ${formatCLP(summary.totalCommitments)} en cuentas mensuales y ${formatCLP(summary.totalExpenses)} en gastos diarios, quedando ${formatCLP(summary.availableMoney)} disponibles.`,
    metrics: [
      { label: 'Disponible', value: formatCLP(summary.availableMoney) },
      { label: 'Deuda pendiente', value: formatCLP(debtSummary.totalRemainingBalance) },
      { label: 'Proyección 30d', value: formatCLP(horizon.horizons?.[0]?.projectedBalance || 0) },
    ],
    details: [
      ...recs.slice(0, 3).map((r) => `${r.title}: ${r.detected}`),
      'Puedes preguntarme por saldo, categorías de gasto, deudas prioritarias, próximos pagos, proyecciones 30/60/90 días o simulaciones "¿Qué pasa si...?".',
    ],
    dataSources: [`Estado financiero consolidado de ${periodLabel}`],
    missingDataNote: !completeness.hasIncome ? 'Sin ingresos registrados aún en el período activo.' : null,
    chartSpec: null,
    simulation: null,
    readOnly: true,
  };
}

// ----------------------------------------------------------------------------
// 5. ADAPTADOR MODULAR OPCIONAL PARA IA EXTERNA VIA BACKEND SEGURO
// ----------------------------------------------------------------------------
// Nunca almacena claves API en el navegador y solo envía métricas agregadas sanitizadas.

export function buildSanitizedAIContextPayload(state, query, referenceDate = getTodayISO()) {
  const ctx = buildAssistantFinancialContext(state, referenceDate);
  return {
    question: sanitizeUserQuery(query),
    periodLabel: ctx.periodLabel,
    currency: 'CLP',
    summary: {
      totalIncome: ctx.summary.totalIncome,
      totalCommitments: ctx.summary.totalCommitments,
      totalExpenses: ctx.summary.totalExpenses,
      availableMoney: ctx.summary.availableMoney,
      isDeficit: ctx.summary.isDeficit,
    },
    debtsSummary: {
      activeCount: ctx.debtSummary.activeCount,
      totalRemainingBalance: ctx.debtSummary.totalRemainingBalance,
      totalMonthlyInstallments: ctx.debtSummary.totalMonthlyInstallments,
    },
    horizon30_60_90: (ctx.horizon.horizons || []).map((h) => ({
      days: h.days,
      projectedBalance: h.projectedBalance,
    })),
  };
}

export function createExternalAIProviderAdapter({
  endpointUrl = '',
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
} = {}) {
  const cleanEndpoint = String(endpointUrl ?? '').trim();
  return {
    isConfigured: Boolean(cleanEndpoint),
    async ask({ state, query, authToken, referenceDate = getTodayISO() }) {
      if (!cleanEndpoint) {
        throw new Error('No hay endpoint backend seguro configurado para modelo externo.');
      }
      if (!authToken) {
        throw new Error('Se requiere sesión autenticada para consultar un endpoint backend.');
      }
      const payload = buildSanitizedAIContextPayload(state, query, referenceDate);
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const res = await fetchImpl(cleanEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
          signal: controller?.signal,
        });
        if (!res.ok) {
          throw new Error(`El backend del asistente respondió con estado ${res.status}.`);
        }
        return res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
