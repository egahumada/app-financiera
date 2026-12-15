import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEBT_STATUS,
  SAVINGS_GOAL_STATUS,
  SAVINGS_MOVEMENT_TYPES,
  buildFinancialCalendar,
  buildFinancialReport,
  calculateDebtSummary,
  calculateFinancialProjection,
  calculateSavingsSummary,
} from '../src/domain/finance.js';
import { buildReportCSV, buildReportXLSX } from '../src/domain/export.js';
import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';
import { SupabaseClient } from '../src/data/supabase-client.js';

function createStage3MockSupabaseFetch({ missingStage3 = false } = {}) {
  const db = {
    financial_periods: [],
    incomes: [],
    expenses: [],
    category_budgets: [],
    bill_templates: [],
    bill_instances: [],
    bill_payments: [],
    recurring_rules: [],
    recurring_occurrences: [],
    monthly_closures: [],
    reminder_preferences: [],
    assistant_conversations: [],
    assistant_messages: [],
    ...(missingStage3
      ? {}
      : {
          debts: [],
          debt_payments: [],
          savings_goals: [],
          savings_movements: [],
        }),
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
          user: { id: 'user-stage3', email: body.email },
        }),
        { status: 200 }
      );
    }

    if (u.pathname.startsWith('/rest/v1/')) {
      const table = u.pathname.replace('/rest/v1/', '');
      const store = db[table];
      if (!store) {
        return new Response(
          JSON.stringify({ code: 'PGRST205', message: `Could not find the table 'public.${table}'` }),
          { status: 404 }
        );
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

test('Etapa 3: Control de deudas, pagos sin duplicar cuota, recálculo y cierre', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });
  await repo.init({ seedSamplesOnFirstRun: false });

  const debt = await repo.addDebt({
    debtType: 'Crédito de consumo',
    institution: 'Banco de Chile',
    description: 'Crédito personal',
    originalAmount: 1200000,
    remainingBalance: 600000,
    monthlyInstallment: 200000,
    totalInstallments: 6,
    paidInstallments: 3,
    interestRate: 1.45,
    dueDate: '2026-12-10',
  });

  assert.equal(debt.remaining_balance, 600000);
  assert.equal(debt.paid_installments, 3);
  assert.equal(debt.status, DEBT_STATUS.ACTIVE);

  // Pagar cuota #4
  const pay1 = await repo.payDebt(debt.id, {
    amount: 200000,
    paymentDate: '2026-12-10',
    installmentNumber: 4,
    note: 'Cuota diciembre',
  });
  assert.equal(pay1.debt.remaining_balance, 400000);
  assert.equal(pay1.debt.paid_installments, 4);

  // Intentar duplicar cuota #4 debe rechazarse
  await assert.rejects(
    () =>
      repo.payDebt(debt.id, {
        amount: 200000,
        paymentDate: '2026-12-11',
        installmentNumber: 4,
      }),
    /ya fue registrada/
  );

  // Editar deuda actualizando cuota mensual y tasa
  await repo.updateDebt(debt.id, { monthlyInstallment: 200000, interestRate: 1.3 });

  // Abono extraordinario no suma número de cuota, sí rebaja saldo
  const extra = await repo.payDebt(debt.id, {
    amount: 100000,
    paymentDate: '2026-12-15',
    isExtraPayment: true,
    note: 'Abono aguinaldo',
  });
  assert.equal(extra.debt.remaining_balance, 300000);
  assert.equal(extra.debt.paid_installments, 4);

  // Eliminar abono extraordinario recalcula saldo a $400.000
  await repo.deleteDebtPayment(extra.payment.id);
  let state = await repo.getState({ referenceDate: '2026-12-14' });
  const reloadedDebt = state.debts.find((d) => d.id === debt.id);
  assert.equal(reloadedDebt.remaining_balance, 400000);
  assert.equal(reloadedDebt.paid_installments, 4);
  assert.equal(reloadedDebt.pendingInstallments, 2);

  // Liquidar saldo restante -> cierre automático
  await repo.payDebt(debt.id, {
    amount: 400000,
    paymentDate: '2026-12-20',
    installmentNumber: 5,
  });
  state = await repo.getState({ referenceDate: '2026-12-20' });
  const closedDebt = state.debts.find((d) => d.id === debt.id);
  assert.equal(closedDebt.remaining_balance, 0);
  assert.equal(closedDebt.effectiveStatus, DEBT_STATUS.CLOSED);
});

test('Etapa 3: Metas de ahorro múltiples, aportes, retiros y validaciones', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });
  await repo.init({ seedSamplesOnFirstRun: false });

  const g1 = await repo.addSavingsGoal({
    name: 'Fondo de emergencia',
    targetAmount: 1000000,
    targetDate: '2027-06-01',
    initialAmount: 250000,
  });
  const g2 = await repo.addSavingsGoal({
    name: 'Vacaciones sur',
    targetAmount: 500000,
    targetDate: '2027-02-01',
    initialAmount: 0,
  });

  await repo.addSavingsMovement(g1.id, {
    movementType: SAVINGS_MOVEMENT_TYPES.DEPOSIT,
    amount: 150000,
    movementDate: '2026-12-14',
    note: 'Aporte mensual',
  });
  await repo.addSavingsMovement(g1.id, {
    movementType: SAVINGS_MOVEMENT_TYPES.WITHDRAWAL,
    amount: 50000,
    movementDate: '2026-12-15',
    note: 'Urgencia menor',
  });

  // No permite retirar más de lo ahorrado
  await assert.rejects(
    () =>
      repo.addSavingsMovement(g1.id, {
        movementType: SAVINGS_MOVEMENT_TYPES.WITHDRAWAL,
        amount: 400000,
        movementDate: '2026-12-16',
      }),
    /saldo ahorrado/
  );

  // Completar segunda meta
  await repo.addSavingsMovement(g2.id, {
    movementType: SAVINGS_MOVEMENT_TYPES.DEPOSIT,
    amount: 500000,
    movementDate: '2026-12-14',
  });

  const state = await repo.getState({ referenceDate: '2026-12-14' });
  const summary = calculateSavingsSummary({
    goals: state.savingsGoals,
    movements: state.savingsMovements,
    referenceDate: '2026-12-14',
  });

  assert.equal(summary.goalCount, 2);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.totalSavedAmount, 850000);
  const g1View = summary.items.find((i) => i.id === g1.id);
  assert.equal(g1View.currentAmount, 350000);
  assert.equal(g1View.remainingAmount, 650000);
  assert.equal(g1View.progressPercentage, 35);
  const g2View = summary.items.find((i) => i.id === g2.id);
  assert.equal(g2View.effectiveStatus, SAVINGS_GOAL_STATUS.COMPLETED);
});

test('Etapa 3: Calendario y Proyección financiera sin sueldo fijo ni doble descuento', () => {
  const periods = [
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const incomes = [
    { id: 'inc-1', period_id: 'p-dec', concept: 'Sueldo líquido', amount: 1500000, income_date: '2026-12-05' },
  ];
  const bills = [
    {
      id: 'b-1',
      period_id: 'p-dec',
      name: 'Dividendo',
      budgeted_amount: 372000,
      paid_amount: 372000,
      status: 'paid',
      due_date: '2026-12-05',
      paid_date: '2026-12-05',
      category: 'Vivienda',
    },
    {
      id: 'b-2',
      period_id: 'p-dec',
      name: 'Luz',
      budgeted_amount: 30000,
      status: 'pending',
      due_date: '2026-12-20',
      category: 'Servicios básicos',
    },
  ];
  const billTemplates = [
    { id: 'tpl-1', name: 'Dividendo', default_amount: 372000, due_day: 5, is_recurring: true, is_active: true },
    { id: 'tpl-2', name: 'Luz', default_amount: 30000, due_day: 20, is_recurring: true, is_active: true },
  ];
  const expenses = [
    { id: 'e-1', period_id: 'p-dec', expense_date: '2026-12-10', description: 'Supermercado', category: 'Supermercado', amount: 120000, payment_method: 'Débito' },
  ];
  const categoryBudgets = [
    { id: 'cb-1', period_id: 'p-dec', category: 'Supermercado', budget_amount: 200000 }, // 80.000 remanente
  ];
  const debts = [
    {
      id: 'd-1',
      debt_type: 'Préstamo',
      institution: 'Banco Estado',
      description: 'Cuota 2 meses',
      original_amount: 200000,
      initial_balance: 200000,
      remaining_balance: 200000,
      monthly_installment: 100000,
      total_installments: 2,
      initial_paid_installments: 0,
      paid_installments: 0,
      due_date: '2026-12-18',
      due_day: 18,
      included_in_bills: false,
      status: 'active',
    },
  ];
  const debtPayments = [
    // La cuota de diciembre ya fue pagada -> NO debe contarse de nuevo como pendiente
    {
      id: 'dp-1',
      debt_id: 'd-1',
      period_id: 'p-dec',
      amount: 100000,
      payment_date: '2026-12-12',
      installment_number: 1,
      installments_covered: 1,
      is_extra_payment: false,
    },
  ];

  // 1. Calendario diciembre 2026
  const calDec = buildFinancialCalendar({
    monthKey: '2026-12',
    periods,
    incomes,
    bills,
    billTemplates,
    expenses,
    debts,
    debtPayments,
    referenceDate: '2026-12-14',
  });
  assert.equal(calDec.totals.totalExpectedIncome, 1500000);
  assert.equal(calDec.totals.totalPaidCommitments, 472000); // Dividendo 372k + Cuota deuda 100k
  assert.equal(calDec.totals.totalPendingCommitments, 30000); // Solo Luz 30k, sin duplicar deuda!

  // 2. Proyección diciembre 2026 y meses futuros (2027-01 y 2027-02)
  const proj = calculateFinancialProjection({
    targetMonthKey: '2026-12',
    periods,
    incomes,
    bills,
    billTemplates,
    expenses,
    categoryBudgets,
    debts,
    debtPayments,
    includeBudgetRemaining: true,
    carryOverBalance: true,
    horizonMonths: 3,
    referenceDate: '2026-12-14',
  });

  const dec = proj.selected;
  assert.equal(dec.realBreakdown.totalIncome, 1500000);
  assert.equal(dec.realBreakdown.paidBills, 372000);
  assert.equal(dec.realBreakdown.expenses, 120000);
  assert.equal(dec.realBreakdown.debtPayments, 100000);
  assert.equal(dec.estimatedBreakdown.pendingBills, 30000);
  assert.equal(dec.estimatedBreakdown.pendingDebtInstallments, 0); // Ya pagada en dic!
  assert.equal(dec.estimatedBreakdown.remainingBudgets, 80000);
  // 1.500.000 - (372.000 + 120.000 + 100.000 + 30.000 + 80.000) = 798.000
  assert.equal(dec.projectedClosingBalance, 798000);

  // Enero 2027: no inventa sueldo ($0), arrastra $798.000, estima cuentas recurrentes ($402.000) + última cuota deuda ($100.000)
  const jan = proj.futureTimeline[1];
  assert.equal(jan.monthKey, '2027-01');
  assert.equal(jan.hasIncomeRegistered, false);
  assert.equal(jan.realBreakdown.totalIncome, 0);
  assert.equal(jan.openingBalance, 798000);
  assert.equal(jan.estimatedBreakdown.pendingBills, 402000);
  assert.equal(jan.estimatedBreakdown.pendingDebtInstallments, 100000);
  assert.equal(jan.projectedClosingBalance, 798000 - 502000);

  // Febrero 2027: la deuda de 2 cuotas ya terminó en enero -> cuota estimada = $0!
  const feb = proj.futureTimeline[2];
  assert.equal(feb.monthKey, '2027-02');
  assert.equal(feb.estimatedBreakdown.pendingDebtInstallments, 0);
});

test('Etapa 3: Informes mensuales/anuales y exportación CSV + Excel (.xlsx)', () => {
  const report = buildFinancialReport({
    mode: 'annual',
    year: 2026,
    periods: [{ id: 'p1', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' }],
    incomes: [{ id: 'i1', period_id: 'p1', concept: 'Sueldo líquido', amount: 1500000, income_date: '2026-12-05' }],
    expenses: [{ id: 'e1', period_id: 'p1', expense_date: '2026-12-08', description: 'Feria', category: 'Feria/Verduras', amount: 45000, payment_method: 'Efectivo' }],
    bills: [{ id: 'b1', period_id: 'p1', name: 'Internet', budgeted_amount: 21990, paid_amount: 21990, status: 'paid', due_date: '2026-12-20', paid_date: '2026-12-12' }],
    debts: [{ id: 'd1', debt_type: 'Préstamo', institution: 'Banco', description: 'Auto', original_amount: 1000000, initial_balance: 1000000, remaining_balance: 900000, monthly_installment: 100000, total_installments: 10, initial_paid_installments: 0, paid_installments: 1, due_date: '2026-12-15', due_day: 15, status: 'active' }],
    debtPayments: [{ id: 'dp1', debt_id: 'd1', amount: 100000, payment_date: '2026-12-15', installment_number: 1, installments_covered: 1 }],
    savingsGoals: [{ id: 'g1', name: 'Emergencia', target_amount: 1000000, current_amount: 200000, target_date: '2027-06-01', status: 'active' }],
    savingsMovements: [{ id: 'sm1', goal_id: 'g1', movement_type: 'deposit', amount: 200000, movement_date: '2026-12-14' }],
    referenceDate: '2026-12-14',
  });

  assert.equal(report.monthlySeries.length, 12);
  assert.equal(report.totals.totalIncome, 1500000);
  assert.equal(report.totals.totalExpenses, 45000);
  assert.equal(report.totals.totalBills, 21990);
  assert.equal(report.totals.totalDebtPayments, 100000);
  assert.equal(report.totals.netSavings, 200000);

  const csv = buildReportCSV(report);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Feria\/Verduras/);
  assert.match(csv, /Emergencia/);

  const xlsx = buildReportXLSX(report);
  assert.ok(xlsx instanceof Uint8Array);
  // Firma estándar ZIP local header: PK\x03\x04
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  assert.equal(xlsx[2], 0x03);
  assert.equal(xlsx[3], 0x04);
  const textView = new TextDecoder().decode(xlsx);
  assert.match(textView, /xl\/workbook\.xml/);
  assert.match(textView, /xl\/worksheets\/sheet6\.xml/);
});

test('Etapa 3: Sincronización Supabase de deudas y metas + detección si falta migración stage3', async () => {
  // Caso A: migración stage3 ejecutada -> sincroniza entre dispositivos
  const { db, fetchImpl } = createStage3MockSupabaseFetch({ missingStage3: false });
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
  const debt = await repo1.addDebt({
    debtType: 'Tarjeta de crédito',
    institution: 'Banco Santander',
    description: 'Visa',
    originalAmount: 400000,
    monthlyInstallment: 100000,
    totalInstallments: 4,
    dueDate: '2026-12-20',
  });
  await repo1.payDebt(debt.id, { amount: 100000, paymentDate: '2026-12-14', installmentNumber: 1 });

  const goal = await repo1.addSavingsGoal({
    name: 'Pie casa',
    targetAmount: 5000000,
    targetDate: '2028-01-01',
    initialAmount: 300000,
  });

  assert.equal(db.debts.length, 1);
  assert.equal(db.debt_payments.length, 1);
  assert.equal(db.savings_goals.length, 1);
  assert.equal(db.savings_movements.length, 1);

  const repo2 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase,
  });
  const syncedState = await repo2.syncWithSupabase();
  assert.equal(syncedState.debts.length, 1);
  assert.equal(syncedState.debts[0].remaining_balance, 300000);
  assert.equal(syncedState.savingsGoals.length, 1);
  assert.equal(syncedState.savingsGoals[0].id, goal.id);
  assert.equal(syncedState.savingsGoals[0].currentAmount, 300000);
  assert.equal(syncedState.cloudStatus.state, 'synced');

  // Caso B: faltan tablas stage3 en Supabase -> reporta error claro sin romper Etapas 1 y 2
  const missingMock = createStage3MockSupabaseFetch({ missingStage3: true });
  const sbMissing = new SupabaseClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo_key_1234567890',
    fetchImpl: missingMock.fetchImpl,
  });
  await sbMissing.signInWithPassword({ email: 'enzo@ejemplo.cl', password: 'secret' });
  const repo3 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase: sbMissing,
  });
  await repo3.init({ seedSamplesOnFirstRun: false });
  const stateMissing = await repo3.syncWithSupabase();
  assert.equal(stateMissing.cloudStatus.state, 'error');
  assert.match(stateMissing.cloudStatus.lastSyncError, /stage3_planning_modules\.sql/);
});
