import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addDaysISO,
  addMonthsClampedISO,
  addYearsClampedISO,
  getLastDayOfMonthISO,
  getWeekDatesISO,
  isLeapYear,
} from '../src/domain/dates.js';
import {
  buildSmartReminders,
  calculateAvailabilityHorizon,
  computeNextRunDate,
  detectDuplicateMovements,
} from '../src/domain/automation.js';
import { buildClosureCSV, buildClosureXLSX } from '../src/domain/export.js';
import { buildFinancialCalendar } from '../src/domain/finance.js';
import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';
import { SupabaseClient } from '../src/data/supabase-client.js';

function createStage5MockSupabaseFetch({ missingStage5 = false } = {}) {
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
    assistant_conversations: [],
    assistant_messages: [],
    ...(missingStage5
      ? {}
      : {
          recurring_rules: [],
          recurring_occurrences: [],
          monthly_closures: [],
          reminder_preferences: [],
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
          user: { id: 'user-stage5', email: body.email },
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

test('Etapa 5: Fechas bisiestas, meses de 28/29/30/31 días y frecuencias recurrentes', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2025), false);
  assert.equal(isLeapYear(2028), true);

  // Meses con distinta duración manteniendo el día ancla (31 -> 28/29 -> 31)
  const feb = addMonthsClampedISO('2024-01-31', 1, 31);
  assert.equal(feb, '2024-02-29'); // 2024 es bisiesto
  const mar = addMonthsClampedISO(feb, 1, 31);
  assert.equal(mar, '2024-03-31'); // Recupera día 31!
  assert.equal(getLastDayOfMonthISO('2026-02'), '2026-02-28');
  assert.equal(getLastDayOfMonthISO('2024-02'), '2024-02-29');

  // Anual en año bisiesto
  assert.equal(addYearsClampedISO('2024-02-29', 1, 29), '2025-02-28');
  assert.equal(addYearsClampedISO('2024-02-29', 4, 29), '2028-02-29');

  // Frecuencias semanales, quincenales y personalizadas sin desfase por zona horaria
  assert.equal(computeNextRunDate({ frequency: 'weekly' }, '2026-12-01'), '2026-12-08');
  assert.equal(computeNextRunDate({ frequency: 'biweekly' }, '2026-12-01'), '2026-12-15');
  assert.equal(
    computeNextRunDate({ frequency: 'custom', custom_interval_days: 10 }, '2026-12-25'),
    '2027-01-04'
  );
  assert.equal(addDaysISO('2026-10-31', 1), '2026-11-01');
  assert.equal(getWeekDatesISO('2026-12-14').length, 7);
});

test('Etapa 5: Movimientos recurrentes sin duplicados, confirmación manual con cambio de monto y fecha', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });
  await repo.init({ seedSamplesOnFirstRun: false });

  // Regla que requiere confirmación manual (autoRegister = false)
  const rule = await repo.addRecurringRule({
    description: 'Internet fibra',
    amount: 21990,
    movementType: 'expense',
    category: 'Servicios básicos',
    associatedAccount: 'Cuenta Corriente',
    frequency: 'monthly',
    startDate: '2026-12-01',
    autoRegister: false,
  });

  // Procesar al 2026-12-14: debe crear 1 sola ocurrencia pendiente y NO crear gasto real aún
  await repo.processDueRecurringRules({ referenceDate: '2026-12-14' });
  await repo.processDueRecurringRules({ referenceDate: '2026-12-14' }); // Segunda corrida idempotente

  let state = await repo.getState({ referenceDate: '2026-12-14' });
  assert.equal(state.recurringOccurrences.length, 1);
  assert.equal(state.recurringOccurrences[0].status, 'pending');
  assert.equal(state.allExpenses.length, 0);

  // Confirmar ajustando monto a $23.500 y fecha a 2026-12-03
  await repo.confirmRecurringOccurrence(state.recurringOccurrences[0].id, {
    amount: 23500,
    date: '2026-12-03',
  });

  state = await repo.getState({ referenceDate: '2026-12-14' });
  assert.equal(state.recurringOccurrences[0].status, 'confirmed');
  assert.equal(state.allExpenses.length, 1);
  assert.equal(state.allExpenses[0].amount, 23500);
  assert.equal(state.allExpenses[0].expense_date, '2026-12-03');

  // Intentar confirmar la misma ocurrencia por segunda vez -> rechazado
  await assert.rejects(
    () => repo.confirmRecurringOccurrence(state.recurringOccurrences[0].id),
    /ya fue confirmad/
  );

  // Regla automática (autoRegister = true) registra el movimiento real una sola vez
  await repo.addRecurringRule({
    description: 'Suscripción música',
    amount: 5500,
    movementType: 'expense',
    category: 'Entretención',
    associatedAccount: 'Crédito',
    frequency: 'monthly',
    startDate: '2026-12-05',
    autoRegister: true,
  });

  await repo.processDueRecurringRules({ referenceDate: '2026-12-14' });
  state = await repo.getState({ referenceDate: '2026-12-14' });
  assert.equal(state.allExpenses.length, 2);
  assert.equal(rule.id !== undefined, true);
});

test('Etapa 5: Detección de posibles duplicados antes de guardar sin modificar registros', () => {
  const expenses = [
    {
      id: 'e1',
      expense_date: '2026-12-14',
      description: 'Compra supermercado Jumbo',
      category: 'Supermercado',
      amount: 45000,
    },
  ];

  // Mismo monto, fecha cercana (+1 día), misma categoría / descripción similar -> detecta duplicado
  const matches = detectDuplicateMovements(
    {
      movementType: 'expense',
      amount: 45000,
      date: '2026-12-15',
      category: 'Supermercado',
      description: 'Supermercado Jumbo',
    },
    { expenses }
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].daysApart, 1);

  // Monto distinto -> no es duplicado
  const noMatch = detectDuplicateMovements(
    {
      movementType: 'expense',
      amount: 48000,
      date: '2026-12-14',
      category: 'Supermercado',
      description: 'Compra supermercado Jumbo',
    },
    { expenses }
  );
  assert.equal(noMatch.length, 0);
});

test('Etapa 5: Proyección de disponibilidad a 30, 60 y 90 días + Calendario completo', () => {
  const periods = [
    { id: 'p-dec', year: 2026, month: 12, month_key: '2026-12', label: 'Diciembre 2026' },
  ];
  const incomes = [
    { id: 'i1', period_id: 'p-dec', concept: 'Sueldo líquido', amount: 1000000, income_date: '2026-12-05' },
  ];
  const expenses = [
    { id: 'e1', period_id: 'p-dec', expense_date: '2026-12-10', description: 'Feria', category: 'Feria/Verduras', amount: 100000 },
  ];
  const bills = [
    { id: 'b1', period_id: 'p-dec', name: 'Luz', budgeted_amount: 40000, status: 'pending', due_date: '2026-12-20' },
  ];
  const recurringRules = [
    {
      id: 'r-inc',
      description: 'Sueldo enero',
      amount: 1000000,
      movement_type: 'income',
      category: 'Sueldo líquido',
      associated_account: 'Cuenta Corriente',
      frequency: 'monthly',
      anchor_day: 5,
      start_date: '2027-01-05',
      next_run_date: '2027-01-05',
      is_active: true,
    },
    {
      id: 'r-exp',
      description: 'Internet',
      amount: 25000,
      movement_type: 'expense',
      category: 'Servicios básicos',
      associated_account: 'Cuenta Corriente',
      frequency: 'monthly',
      anchor_day: 25,
      start_date: '2026-12-25',
      next_run_date: '2026-12-25',
      is_active: true,
    },
  ];

  const horizon = calculateAvailabilityHorizon({
    activePeriod: periods[0],
    periods,
    allIncomes: incomes,
    allExpenses: expenses,
    allBills: bills,
    recurringRules,
    referenceDate: '2026-12-14',
  });

  // Saldo real hoy = 1.000.000 - 100.000 = 900.000
  assert.equal(horizon.realBalance, 900000);
  // 30 días (hasta 2027-01-13): +1.000.000 sueldo ene - 40.000 Luz - 25.000 Internet = +935.000 -> 1.835.000
  assert.equal(horizon.horizons[0].days, 30);
  assert.equal(horizon.horizons[0].expectedIncome, 1000000);
  assert.equal(horizon.horizons[0].expectedExpenses, 65000);
  assert.equal(horizon.horizons[0].projectedBalance, 1835000);

  // 60 días (hasta 2027-02-12): suma sueldo feb (+1.000.000) e internet ene (-25.000)
  assert.equal(horizon.horizons[1].days, 60);
  assert.equal(horizon.horizons[1].expectedIncome, 2000000);
  assert.equal(horizon.horizons[1].expectedExpenses, 90000);

  // Calendario diciembre 2026 incluye gasto recurrente previsto (2026-12-25) y cierre mensual (2026-12-31)
  const cal = buildFinancialCalendar({
    monthKey: '2026-12',
    periods,
    incomes,
    bills,
    expenses,
    recurringRules,
    referenceDate: '2026-12-14',
  });
  assert.ok(cal.events.some((e) => e.eventType === 'recurring_projected' && e.date === '2026-12-25'));
  assert.ok(cal.events.some((e) => e.eventType === 'monthly_closure' && e.date === '2026-12-31'));
});

test('Etapa 5: Cierre mensual reproducible sin mutar históricos, exportación y recordatorios configurables', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });
  await repo.init({ seedSamplesOnFirstRun: false });

  const { period: pNov } = await repo.createPeriod('2026-11', { generateRecurring: false });
  await repo.addIncome({ periodId: pNov.id, concept: 'Sueldo líquido', amount: 1500000, incomeDate: '2026-11-05' });
  await repo.addExpense({ periodId: pNov.id, expenseDate: '2026-11-10', description: 'Supermercado', category: 'Supermercado', amount: 220000 });
  await repo.setCategoryBudget({ periodId: pNov.id, category: 'Supermercado', budgetAmount: 200000 });

  const snapshotBefore = await repo.exportBackupJSON();
  const closure1 = await repo.generateMonthlyClosure(pNov.id, { referenceDate: '2026-12-14' });
  const closure2 = await repo.generateMonthlyClosure(pNov.id, { referenceDate: '2026-12-14' });

  assert.equal(closure1.snapshot.totalIncome, 1500000);
  assert.equal(closure1.snapshot.totalDailyExpenses, 220000);
  assert.equal(closure1.snapshot.incomeMinusExpenses, 1280000);
  assert.equal(closure1.snapshot.exceededBudgets.length, 1);
  assert.equal(closure1.snapshot.exceededBudgets[0].excessAmount, 20000);
  // Reproducible: los datos reales históricos no cambiaron
  assert.deepEqual(closure1.snapshot, closure2.snapshot);
  const parsedBefore = JSON.parse(snapshotBefore);
  const parsedAfter = JSON.parse(await repo.exportBackupJSON());
  assert.deepEqual(parsedAfter.incomes, parsedBefore.incomes);
  assert.deepEqual(parsedAfter.expenses, parsedBefore.expenses);

  // Exportación de cierre a CSV y XLSX
  const csv = buildClosureCSV(closure1);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Supermercado/);
  const xlsx = buildClosureXLSX(closure1);
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);

  // Recordatorios configurables sin duplicados
  const remindersAll = buildSmartReminders({
    activePeriod: pNov,
    periods: [pNov],
    incomes: parsedAfter.incomes,
    expenses: parsedAfter.expenses,
    budgets: parsedAfter.category_budgets,
    recurringOccurrences: [
      {
        id: 'occ-1',
        occurrence_key: 'r1:2026-12-14',
        scheduled_date: '2026-12-14',
        amount: 50000,
        movement_type: 'expense',
        description: 'Plan celular',
        status: 'pending',
      },
      {
        id: 'occ-dup',
        occurrence_key: 'r1:2026-12-14',
        scheduled_date: '2026-12-14',
        amount: 50000,
        movement_type: 'expense',
        description: 'Plan celular',
        status: 'pending',
      },
    ],
    preferences: { budget_exceeded: true, recurring_pending: true },
    referenceDate: '2026-12-14',
  });
  assert.equal(remindersAll.filter((r) => r.type === 'recurring_pending').length, 1);
  assert.equal(remindersAll.filter((r) => r.type === 'budget').length, 1);

  const remindersMuted = buildSmartReminders({
    activePeriod: pNov,
    periods: [pNov],
    incomes: parsedAfter.incomes,
    expenses: parsedAfter.expenses,
    budgets: parsedAfter.category_budgets,
    recurringOccurrences: [
      { id: 'occ-1', occurrence_key: 'r1:2026-12-14', scheduled_date: '2026-12-14', amount: 50000, movement_type: 'expense', description: 'Plan celular', status: 'pending' },
    ],
    preferences: { budget_exceeded: false, recurring_pending: false },
    referenceDate: '2026-12-14',
  });
  assert.equal(remindersMuted.length, 0);
});

test('Etapa 5: Sincronización Supabase de reglas, ocurrencias, cierres y preferencias', async () => {
  const { db, fetchImpl } = createStage5MockSupabaseFetch({ missingStage5: false });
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

  await repo1.addRecurringRule({
    description: 'Arriendo',
    amount: 450000,
    movementType: 'expense',
    category: 'Vivienda',
    frequency: 'monthly',
    startDate: '2026-12-01',
    autoRegister: false,
  });
  await repo1.saveReminderPreferences({ budget_warning: false });
  const s1 = await repo1.getState();
  await repo1.generateMonthlyClosure(s1.activePeriod.id);

  assert.equal(db.recurring_rules.length, 1);
  assert.equal(db.recurring_occurrences.length, 1);
  assert.equal(db.monthly_closures.length, 1);
  assert.equal(db.reminder_preferences.length, 1);

  // Segundo dispositivo recarga todo desde Supabase
  const repo2 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase,
  });
  const s2 = await repo2.syncWithSupabase();
  assert.equal(s2.recurringRules.length, 1);
  assert.equal(s2.recurringOccurrences.length, 1);
  assert.equal(s2.monthlyClosures.length, 1);
  assert.equal(s2.reminderPreferences.budget_warning, false);

  // Detección explícita si falta migración stage5
  const missing = createStage5MockSupabaseFetch({ missingStage5: true });
  const sbMissing = new SupabaseClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo_key_1234567890',
    fetchImpl: missing.fetchImpl,
  });
  await sbMissing.signInWithPassword({ email: 'enzo@ejemplo.cl', password: 'secret' });
  const repo3 = new FinanceRepository({
    storage: new IndexedDBAdapter({ useMemoryOnly: true }),
    supabase: sbMissing,
  });
  await repo3.init({ seedSamplesOnFirstRun: false });
  const sMissing = await repo3.syncWithSupabase();
  assert.equal(sMissing.cloudStatus.state, 'error');
  assert.match(sMissing.cloudStatus.lastSyncError, /stage5_automation\.sql/);
});
