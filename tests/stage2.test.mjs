import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  buildPeriodComparison,
  buildUnifiedMovements,
  calculateCategoryBudgets,
  calculatePeriodSummary,
  filterMovements,
} from '../src/domain/finance.js';
import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';
import { SupabaseClient } from '../src/data/supabase-client.js';

test('Etapa 2: Categorías iniciales, gastos diarios y cálculo de saldo combinado con Etapa 1', () => {
  assert.equal(EXPENSE_CATEGORIES.length, 11);
  assert.ok(EXPENSE_CATEGORIES.includes('Feria/Verduras'));
  assert.ok(EXPENSE_CATEGORIES.includes('Combustible'));
  assert.ok(PAYMENT_METHODS.includes('Débito'));

  const summary = calculatePeriodSummary({
    incomes: [{ id: 'i1', concept: 'Sueldo líquido', amount: 1500000 }],
    bills: [
      {
        id: 'b1',
        name: 'Dividendo',
        budgeted_amount: 372000,
        paid_amount: 372000,
        status: 'paid',
        due_date: '2026-12-05',
        paid_date: '2026-12-05',
      },
      {
        id: 'b2',
        name: 'Internet',
        budgeted_amount: 21990,
        status: 'pending',
        due_date: '2026-12-20',
      },
    ],
    expenses: [
      { id: 'e1', category: 'Supermercado', amount: 120000, expense_date: '2026-12-06' },
      { id: 'e2', category: 'Combustible', amount: 50000, expense_date: '2026-12-08' },
      { id: 'e3', category: 'Supermercado', amount: 30000, expense_date: '2026-12-10' },
    ],
    referenceDate: '2026-12-14',
  });

  assert.equal(summary.totalIncome, 1500000);
  assert.equal(summary.totalCommitments, 393990);
  assert.equal(summary.totalExpenses, 200000);
  assert.equal(summary.totalOutflows, 593990);
  assert.equal(summary.availableMoney, 1500000 - 393990 - 200000);
  assert.equal(summary.expenseByCategory[0].category, 'Supermercado');
  assert.equal(summary.expenseByCategory[0].total, 150000);
  assert.equal(summary.expenseByCategory[0].percentage, 75);
});

test('Etapa 2: Presupuestos por categoría, disponible y alertas (80%, 100%, superado)', () => {
  const result = calculateCategoryBudgets({
    budgets: [
      { id: 'bg1', category: 'Supermercado', budget_amount: 100000 },
      { id: 'bg2', category: 'Combustible', budget_amount: 60000 },
      { id: 'bg3', category: 'Salud', budget_amount: 50000 },
      { id: 'bg4', category: 'Transporte', budget_amount: 40000 },
    ],
    expenses: [
      { id: 'e1', category: 'Supermercado', amount: 125000 },
      { id: 'e2', category: 'Combustible', amount: 60000 },
      { id: 'e3', category: 'Salud', amount: 42000 },
      { id: 'e4', category: 'Transporte', amount: 10000 },
    ],
  });

  const superItem = result.items.find((i) => i.category === 'Supermercado');
  const combItem = result.items.find((i) => i.category === 'Combustible');
  const saludItem = result.items.find((i) => i.category === 'Salud');
  const transpItem = result.items.find((i) => i.category === 'Transporte');

  assert.equal(superItem.alertLevel, 'exceeded');
  assert.equal(superItem.remainingAmount, -25000);
  assert.equal(combItem.alertLevel, 'reached');
  assert.equal(combItem.remainingAmount, 0);
  assert.equal(saludItem.alertLevel, 'warning');
  assert.equal(saludItem.remainingAmount, 8000);
  assert.equal(transpItem.alertLevel, 'ok');
  assert.equal(result.alerts.length, 3);
});

test('Etapa 2: Movimientos unificados, filtros (mes, año, categoría, tipo, búsqueda) y comparación mensual', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });
  await repo.init({ seedSamplesOnFirstRun: false });

  const pNov = (await repo.createPeriod('2026-11', { generateRecurring: false })).period;
  const pDic = (await repo.createPeriod('2026-12', { generateRecurring: false })).period;

  await repo.addIncome({
    periodId: pNov.id,
    concept: 'Sueldo líquido',
    amount: 1200000,
    incomeDate: '2026-11-05',
  });
  await repo.addExpense({
    periodId: pNov.id,
    expenseDate: '2026-11-10',
    description: 'Compra mensual Lider',
    category: 'Supermercado',
    amount: 180000,
    paymentMethod: 'Débito',
  });

  await repo.addIncome({
    periodId: pDic.id,
    concept: 'Sueldo líquido',
    amount: 1400000,
    incomeDate: '2026-12-05',
  });
  const expDic = await repo.addExpense({
    periodId: pDic.id,
    expenseDate: '2026-12-07',
    description: 'Feria verduras semana 1',
    category: 'Feria/Verduras',
    amount: 35000,
    paymentMethod: 'Efectivo',
  });

  await repo.setCategoryBudget({
    periodId: pNov.id,
    category: 'Supermercado',
    budgetAmount: 200000,
  });
  await repo.setActivePeriod(pDic.id);
  const copied = await repo.copyPreviousMonthBudgets({ targetPeriodId: pDic.id });
  assert.equal(copied, 1);

  const state = await repo.getState({ referenceDate: '2026-12-14' });
  assert.equal(state.movements.length, 4);
  assert.equal(state.movements[0].date, '2026-12-07');

  const onlyDecExpenses = filterMovements(state.movements, {
    month: '12',
    year: '2026',
    type: 'expense',
    query: 'feria',
  });
  assert.equal(onlyDecExpenses.length, 1);
  assert.equal(onlyDecExpenses[0].id, expDic.id);

  assert.equal(state.periodComparison.previous.period.month_key, '2026-11');
  assert.equal(state.periodComparison.incomeComparison.delta, 200000);
  assert.equal(state.periodComparison.expensesComparison.delta, -145000);

  // Mover gasto de diciembre a noviembre cambiando fecha
  await repo.updateExpense(expDic.id, { expenseDate: '2026-11-20' });
  const afterMove = await repo.getState({ referenceDate: '2026-12-14' });
  assert.equal(afterMove.expenses.length, 0);
  const novSummary = afterMove.allPeriodSummaries.find((s) => s.period.id === pNov.id);
  assert.equal(novSummary.expenses.length, 2);
});

test('Etapa 2: Sincronización real Supabase y detección explícita si falta migración stage2', async () => {
  const fetchMissingStage2 = async (url) => {
    const u = new URL(url);
    if (u.pathname === '/auth/v1/token') {
      return new Response(
        JSON.stringify({
          access_token: 'jwt-1',
          refresh_token: 'ref-1',
          user: { id: 'u-1', email: 'test@cl.cl' },
        }),
        { status: 200 }
      );
    }
    if (u.pathname === '/rest/v1/expenses' || u.pathname === '/rest/v1/category_budgets') {
      return new Response(
        JSON.stringify({ code: 'PGRST205', message: 'Could not find the table in schema cache' }),
        { status: 404 }
      );
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  const sb = new SupabaseClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo_key_1234567890',
    fetchImpl: fetchMissingStage2,
  });
  await sb.signInWithPassword({ email: 'test@cl.cl', password: 'secret' });

  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage, supabase: sb });
  const state = await repo.init({ seedSamplesOnFirstRun: false });

  assert.equal(state.cloudStatus.state, 'error');
  assert.match(state.cloudStatus.lastSyncError, /stage2_expenses_budgets\.sql/);
});
