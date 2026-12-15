import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeExpenses,
  buildAdvancedDashboard,
  buildFinancialAlerts,
  calculateFinancialIndicators,
  compareTwoPeriods,
  simulateFinancialScenario,
} from '../src/domain/analytics.js';
import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';
import { SupabaseClient } from '../src/data/supabase-client.js';

function createFullMockSupabaseFetch() {
  const db = {
    financial_periods: [],
    incomes: [],
    expenses: [],
    category_budgets: [],
    bill_templates: [],
    bill_instances: [],
    bill_payments: [],
    debts: [],
    debt_payments: [],
    savings_goals: [],
    savings_movements: [],
  };

  const fetchImpl = async (url, options = {}) => {
    const u = new URL(url);
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : null;

    if (u.pathname === '/auth/v1/token') {
      return new Response(
        JSON.stringify({
          access_token: 'mock-jwt-token',
          refresh_token: 'mock-refresh-token',
          user: { id: 'user-stage4', email: body.email },
        }),
        { status: 200 }
      );
    }

    if (u.pathname.startsWith('/rest/v1/')) {
      const table = u.pathname.replace('/rest/v1/', '');
      const store = db[table];
      if (!store) {
        return new Response(JSON.stringify({ message: `Tabla desconocida ${table}` }), {
          status: 404,
        });
      }

      if (method === 'GET') {
        const userFilter = u.searchParams.get('user_id');
        const rows = userFilter
          ? store.filter((r) => `eq.${r.user_id}` === userFilter)
          : store;
        return new Response(JSON.stringify(rows), { status: 200 });
      }

      if (method === 'POST') {
        const list = Array.isArray(body) ? body : [body];
        for (const row of list) {
          const idx = store.findIndex((r) => r.id === row.id);
          if (idx >= 0) store[idx] = row;
          else store.push(row);
        }
        return new Response(JSON.stringify(list), { status: 201 });
      }

      if (method === 'DELETE') {
        const idParam = u.searchParams.get('id');
        db[table] = store.filter((r) => `eq.${r.id}` !== idParam);
        return new Response(JSON.stringify([]), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  };

  return { db, fetchImpl };
}

test('Etapa 4: Indicadores financieros y evolución del patrimonio con datos reales', () => {
  const periods = [
    { id: 'p-nov', year: 2026, month: 11, month_key: '2026-11', label: 'Noviembre 2026' },
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const incomes = [
    { id: 'i-nov', period_id: 'p-nov', concept: 'Sueldo líquido', amount: 1500000, income_date: '2026-11-05' },
    { id: 'i-dec', period_id: 'p-dec', concept: 'Sueldo líquido', amount: 2000000, income_date: '2026-12-05' },
  ];
  const bills = [
    { id: 'b-nov', period_id: 'p-nov', name: 'Dividendo', bill_type: 'fixed', budgeted_amount: 400000, paid_amount: 400000, status: 'paid', due_date: '2026-11-05', paid_date: '2026-11-05' },
    { id: 'b-dec1', period_id: 'p-dec', name: 'Dividendo', bill_type: 'fixed', budgeted_amount: 400000, paid_amount: 400000, status: 'paid', due_date: '2026-12-05', paid_date: '2026-12-05' },
    { id: 'b-dec2', period_id: 'p-dec', name: 'Luz', bill_type: 'variable', budgeted_amount: 50000, status: 'pending', due_date: '2026-12-20' },
  ];
  const expenses = [
    { id: 'e-nov', period_id: 'p-nov', expense_date: '2026-11-12', description: 'Supermercado Lider', category: 'Supermercado', amount: 150000 },
    { id: 'e-dec', period_id: 'p-dec', expense_date: '2026-12-10', description: 'Supermercado Lider', category: 'Supermercado', amount: 250000 },
  ];
  const debts = [
    {
      id: 'd-1',
      debt_type: 'Préstamo',
      institution: 'Banco',
      description: 'Auto',
      original_amount: 1000000,
      initial_balance: 1000000,
      remaining_balance: 700000,
      monthly_installment: 150000,
      total_installments: 10,
      initial_paid_installments: 0,
      paid_installments: 2,
      due_date: '2026-11-15',
      due_day: 15,
      included_in_bills: false,
      status: 'active',
      created_at: '2026-11-01T00:00:00Z',
    },
  ];
  const debtPayments = [
    { id: 'dp-1', debt_id: 'd-1', amount: 150000, payment_date: '2026-11-15', installment_number: 1, installments_covered: 1 },
    { id: 'dp-2', debt_id: 'd-1', amount: 150000, payment_date: '2026-12-15', installment_number: 2, installments_covered: 1 },
  ];
  const savingsGoals = [
    { id: 'g-1', name: 'Emergencia', target_amount: 2000000, current_amount: 500000, target_date: '2027-06-01', status: 'active' },
  ];
  const savingsMovements = [
    { id: 'sm-1', goal_id: 'g-1', movement_type: 'deposit', amount: 200000, movement_date: '2026-11-10' },
    { id: 'sm-2', goal_id: 'g-1', movement_type: 'deposit', amount: 300000, movement_date: '2026-12-10' },
  ];

  const ind = calculateFinancialIndicators({
    period: periods[1],
    periods,
    incomes,
    expenses,
    bills,
    debts,
    debtPayments,
    savingsGoals,
    savingsMovements,
    referenceDate: '2026-12-14',
  });

  // Ingresos: 2.000.000; Ahorro dic: 300.000 -> 15%
  assert.equal(ind.monthlySavingsNet, 300000);
  assert.equal(ind.monthlySavingsRate, 15);
  // Compromisos: 400.000 (Dividendo) + 50.000 (Luz) + 150.000 (Cuota deuda) = 600.000 -> 30%
  assert.equal(ind.totalCommitmentsWithDebts, 600000);
  assert.equal(ind.committedIncomePercentage, 30);
  // Fijos: 400.000 + 150.000 = 550.000; Variables: 50.000 + 250.000 = 300.000
  assert.equal(ind.fixedOutflows, 550000);
  assert.equal(ind.variableOutflows, 300000);
  // Disponible tras compromisos: 2.000.000 - 600.000 = 1.400.000
  assert.equal(ind.availableAfterCommitments, 1400000);
  // Capacidad de ahorro: 1.400.000 - 250.000 (gastos) = 1.150.000
  assert.equal(ind.savingsCapacity, 1150000);
  // Saldo disponible real tras ahorro (300.000): 850.000
  assert.equal(ind.realAvailableBalance, 850000);

  // Patrimonio neto: >= 2 períodos y hay ahorro + deuda -> debe calcularse
  assert.equal(ind.netWorth.hasSufficientData, true);
  assert.equal(ind.netWorth.series.length, 2);
});

test('Etapa 4: Períodos sin movimientos no generan NaN y ocultan patrimonio por datos insuficientes', () => {
  const periods = [
    { id: 'p-empty', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];

  const dash = buildAdvancedDashboard({
    selectedPeriodId: 'p-empty',
    periods,
    incomes: [],
    expenses: [],
    bills: [],
    debts: [],
    debtPayments: [],
    savingsGoals: [],
    savingsMovements: [],
    referenceDate: '2026-12-14',
  });

  assert.equal(dash.indicators.totalIncome, 0);
  assert.equal(dash.indicators.hasIncome, false);
  assert.equal(dash.indicators.monthlySavingsRate, null);
  assert.equal(dash.indicators.committedIncomePercentage, null);
  assert.equal(dash.indicators.realAvailableBalance, 0);
  assert.equal(dash.indicators.netWorth.hasSufficientData, false);
  assert.equal(dash.alerts.length, 0);
});

test('Etapa 4: Análisis de gastos detecta aumentos importantes, top categorías y recurrencia', () => {
  const periods = [
    { id: 'p-nov', year: 2026, month: 11, month_key: '2026-11', label: 'Noviembre 2026' },
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const expenses = [
    { id: 'e1', period_id: 'p-nov', expense_date: '2026-11-08', description: 'Supermercado Jumbo', category: 'Supermercado', amount: 100000 },
    { id: 'e2', period_id: 'p-dec', expense_date: '2026-12-08', description: 'Supermercado Jumbo', category: 'Supermercado', amount: 160000 },
    { id: 'e3', period_id: 'p-dec', expense_date: '2026-12-12', description: 'Reparación auto urgente', category: 'Transporte', amount: 90000 },
  ];

  const analysis = analyzeExpenses({
    periods,
    expenses,
    selectedPeriodId: 'p-dec',
    selectedCategory: 'all',
  });

  assert.equal(analysis.totalAmount, 250000);
  assert.equal(analysis.topCategory.category, 'Supermercado');
  assert.equal(analysis.topCategory.percentage, 64);
  assert.equal(analysis.recurringTotal, 160000); // Repetido en Nov y Dic
  assert.equal(analysis.extraordinaryTotal, 90000); // Puntual
  assert.equal(analysis.significantIncreases.length, 2);
  assert.equal(analysis.significantIncreases[0].category, 'Transporte');
  assert.equal(analysis.significantIncreases[1].category, 'Supermercado');
  assert.equal(analysis.significantIncreases[1].percentage, 60);
});

test('Etapa 4: Alertas financieras sin duplicados (presupuesto 80/100, vencimientos, déficit y proyección)', () => {
  const periods = [
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const incomes = [
    { id: 'i1', period_id: 'p-dec', concept: 'Sueldo líquido', amount: 500000, income_date: '2026-12-05' },
  ];
  const expenses = [
    { id: 'e1', period_id: 'p-dec', expense_date: '2026-12-10', description: 'Compras', category: 'Supermercado', amount: 220000 },
    { id: 'e2', period_id: 'p-dec', expense_date: '2026-12-11', description: 'Bencina', category: 'Combustible', amount: 85000 },
  ];
  const budgets = [
    // Supermercado al 110% (debe emitir UNA sola alerta exceeded, nunca 80% + 100%)
    { id: 'cb1', period_id: 'p-dec', category: 'Supermercado', budget_amount: 200000 },
    // Combustible al 85% (alerta >= 80%)
    { id: 'cb2', period_id: 'p-dec', category: 'Combustible', budget_amount: 100000 },
  ];
  const bills = [
    { id: 'b1', period_id: 'p-dec', name: 'Dividendo', budgeted_amount: 372000, status: 'pending', due_date: '2026-12-16' },
  ];
  const debts = [
    // Deuda marcada included_in_bills: true -> NO debe duplicar alerta de vencimiento de Dividendo
    {
      id: 'd1',
      debt_type: 'Préstamo',
      institution: 'Banco',
      description: 'Dividendo',
      original_amount: 1000000,
      initial_balance: 1000000,
      remaining_balance: 1000000,
      monthly_installment: 372000,
      total_installments: 10,
      due_date: '2026-12-16',
      due_day: 16,
      included_in_bills: true,
      status: 'active',
    },
  ];

  const alerts = buildFinancialAlerts({
    activePeriod: periods[0],
    periods,
    incomes,
    expenses,
    bills,
    budgets,
    debts,
    referenceDate: '2026-12-14',
  });

  const keys = alerts.map((a) => a.key);
  assert.equal(new Set(keys).size, keys.length, 'Todas las keys de alertas deben ser únicas');
  assert.equal(alerts.filter((a) => a.key === 'budget:2026-12:Supermercado').length, 1);
  assert.equal(alerts.filter((a) => a.key === 'budget:2026-12:Combustible').length, 1);
  assert.equal(alerts.filter((a) => a.type === 'due').length, 1);
  assert.equal(alerts.filter((a) => a.type === 'deficit').length, 1);
  // Como ya existe deficit:2026-12 con openingBalance 0, no se duplica negative_proj:2026-12
  assert.equal(alerts.filter((a) => a.key === 'negative_proj:2026-12').length, 0);
});

test('Etapa 4: Simulador financiero es independiente y nunca muta los datos reales', () => {
  const periods = [
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const incomes = [
    { id: 'i1', period_id: 'p-dec', concept: 'Sueldo líquido', amount: 1500000, income_date: '2026-12-05' },
  ];
  const expenses = [
    { id: 'e1', period_id: 'p-dec', expense_date: '2026-12-10', description: 'Supermercado', category: 'Supermercado', amount: 200000 },
  ];
  const bills = [
    { id: 'b1', period_id: 'p-dec', name: 'Internet', budgeted_amount: 20000, status: 'pending', due_date: '2026-12-20' },
  ];
  const billTemplates = [
    { id: 'tpl1', name: 'Internet', default_amount: 20000, due_day: 20, is_recurring: true, is_active: true },
  ];
  const debts = [
    {
      id: 'd1',
      debt_type: 'Crédito de consumo',
      institution: 'Banco',
      description: 'Crédito',
      original_amount: 600000,
      initial_balance: 600000,
      remaining_balance: 600000,
      monthly_installment: 100000,
      total_installments: 6,
      paid_installments: 0,
      interest_rate: 1.5,
      due_date: '2026-12-15',
      due_day: 15,
      included_in_bills: false,
      status: 'active',
    },
  ];

  const snapshotBefore = JSON.stringify({ periods, incomes, expenses, bills, billTemplates, debts });

  const sim = simulateFinancialScenario({
    targetMonthKey: '2026-12',
    horizonMonths: 6,
    periods,
    incomes,
    bills,
    billTemplates,
    expenses,
    debts,
    scenario: {
      expenseReductionAmount: 50000,
      extraMonthlySavings: 100000,
      debtPrepaymentAmount: 200000,
      incomeChangeAmount: 150000,
    },
    referenceDate: '2026-12-14',
  });

  const snapshotAfter = JSON.stringify({ periods, incomes, expenses, bills, billTemplates, debts });
  assert.equal(snapshotAfter, snapshotBefore, 'La simulación jamás debe modificar datos reales');

  assert.equal(sim.scenario.appliedPrepayment, 200000);
  assert.equal(sim.summaryImpact.totalExtraSaved, 600000);
  // La deuda de $600k con prepago $200k + 6 cuotas de $100k queda en $0 mucho antes
  assert.equal(sim.summaryImpact.finalSimulatedDebt, 0);
  assert.ok(sim.simulatedTimeline[0].balanceDelta !== 0);
});

test('Etapa 4: Comparación histórica entre cualquier mes A y mes B + sincronización Supabase', async () => {
  const { fetchImpl } = createFullMockSupabaseFetch();
  const supabase = new SupabaseClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo_key_1234567890',
    fetchImpl,
  });
  await supabase.signInWithPassword({ email: 'enzo@ejemplo.cl', password: 'secret' });

  const repo1 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase,
  });
  await repo1.init({ seedSamplesOnFirstRun: false });

  const { period: pNov } = await repo1.createPeriod('2026-11', { generateRecurring: false });
  const { period: pDec } = await repo1.createPeriod('2026-12', { generateRecurring: false });

  await repo1.addIncome({ periodId: pNov.id, concept: 'Sueldo líquido', amount: 1200000, incomeDate: '2026-11-05' });
  await repo1.addIncome({ periodId: pDec.id, concept: 'Sueldo líquido', amount: 1500000, incomeDate: '2026-12-05' });
  await repo1.addExpense({ periodId: pNov.id, expenseDate: '2026-11-10', description: 'Supermercado', category: 'Supermercado', amount: 100000 });
  await repo1.addExpense({ periodId: pDec.id, expenseDate: '2026-12-10', description: 'Supermercado', category: 'Supermercado', amount: 150000 });

  // Segundo dispositivo sincronizado desde Supabase
  const repo2 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase,
  });
  const state2 = await repo2.syncWithSupabase();

  const pNov2 = state2.periods.find((p) => p.month_key === '2026-11');
  const pDec2 = state2.periods.find((p) => p.month_key === '2026-12');
  const cmp = compareTwoPeriods({
    periodAId: pDec2.id,
    periodBId: pNov2.id,
    periods: state2.periods,
    incomes: state2.allIncomes,
    expenses: state2.allExpenses,
    bills: state2.allBills,
    debtPayments: state2.debtPayments,
    savingsMovements: state2.savingsMovements,
    referenceDate: '2026-12-14',
  });

  const incomeMetric = cmp.metrics.find((m) => m.label === 'Ingresos');
  assert.equal(incomeMetric.delta, 300000);
  assert.equal(incomeMetric.percentage, 25);

  const expMetric = cmp.metrics.find((m) => m.label === 'Gastos diarios');
  assert.equal(expMetric.delta, 50000);
  assert.equal(expMetric.percentage, 50);
  assert.equal(cmp.trends.income, 'up');
  assert.equal(cmp.trends.expenses, 'up');
});
