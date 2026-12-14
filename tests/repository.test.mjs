import test from 'node:test';
import assert from 'node:assert/strict';

import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';

test('Flujo completo Etapa 1 en Repository (Pruebas 1 a 6 sin alterar meses previos)', async () => {
  const storage = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo = new FinanceRepository({ storage });

  let state = await repo.init({ seedSamplesOnFirstRun: false });
  assert.equal(state.periods.length, 1);
  assert.equal(state.summary.hasConfiguredIncome, false);

  const period1 = state.activePeriod;

  // PRUEBA 1: Ingresar $1.588.000
  const sueldo = await repo.addIncome({
    periodId: period1.id,
    concept: 'Sueldo líquido',
    amount: 1300000,
    incomeDate: `${period1.month_key}-01`,
  });
  await repo.addIncome({
    periodId: period1.id,
    concept: 'Turnos nocturnos',
    amount: 180000,
    incomeDate: `${period1.month_key}-05`,
  });
  await repo.addIncome({
    periodId: period1.id,
    concept: 'Horas extras',
    amount: 80000,
    incomeDate: `${period1.month_key}-08`,
  });
  await repo.addIncome({
    periodId: period1.id,
    concept: 'Otros ingresos',
    amount: 28000,
    incomeDate: `${period1.month_key}-10`,
  });

  state = await repo.getState({ referenceDate: `${period1.month_key}-14` });
  assert.equal(state.summary.totalIncome, 1588000);

  // PRUEBA 2: Cargar las 9 cuentas de ejemplo
  const sampleResult = await repo.loadSampleBills({ periodId: period1.id });
  assert.equal(sampleResult.addedBills, 9);

  state = await repo.getState({ referenceDate: `${period1.month_key}-01` });
  assert.equal(state.bills.length, 9);
  assert.equal(state.summary.totalBudgetedBills, 751324);

  // PRUEBA 3 y 4: Marcar 3 cuentas como pagadas y verificar disponible exacto
  const dividendo = state.bills.find((b) => b.name === 'Dividendo');
  const internet = state.bills.find((b) => b.name === 'Internet');
  const celular = state.bills.find((b) => b.name === 'Celular');

  await repo.payBill(dividendo.id, { paidAmount: 372000, paidDate: `${period1.month_key}-05` });
  await repo.payBill(internet.id, { paidAmount: 21990, paidDate: `${period1.month_key}-10` });
  await repo.payBill(celular.id, { paidAmount: 31034, paidDate: `${period1.month_key}-12` });

  state = await repo.getState({ referenceDate: `${period1.month_key}-01` });
  assert.equal(state.summary.paidCount, 3);
  assert.equal(state.summary.pendingCount, 6);
  assert.equal(state.summary.totalPaid, 425024);
  assert.equal(state.summary.totalPending, 326300);
  assert.equal(state.summary.totalCommitments, 751324);
  assert.equal(state.summary.availableMoney, 1588000 - 751324);
  assert.equal(state.payments.length, 3);

  // PRUEBA 5: Modificar el sueldo y verificar actualización del cálculo
  await repo.updateIncome(sueldo.id, { amount: 1450000 });
  state = await repo.getState({ referenceDate: `${period1.month_key}-01` });
  assert.equal(state.summary.totalIncome, 1738000);
  assert.equal(state.summary.availableMoney, 1738000 - 751324);

  // PRUEBA 6: Crear un nuevo mes y comprobar independencia y que meses previos no cambien
  const nextMonthRes = await repo.createPeriod('2099-01', { generateRecurring: true });
  assert.equal(nextMonthRes.created, true);
  assert.equal(nextMonthRes.generatedBillsCount, 9);

  state = await repo.getState({ referenceDate: '2099-01-01' });
  // El nuevo mes NO debe copiar el sueldo del mes anterior
  assert.equal(state.incomes.length, 0);
  assert.equal(state.summary.totalIncome, 0);
  assert.equal(state.summary.hasConfiguredIncome, false);
  // Todas las cuentas generadas deben empezar pendientes
  assert.equal(state.summary.paidCount, 0);
  assert.equal(state.summary.pendingCount, 9);

  // Modificar cuenta en el nuevo mes no debe alterar el mes anterior
  const newMonthGas = state.bills.find((b) => b.name === 'Gas');
  await repo.updateBill(newMonthGas.id, { budgetedAmount: 120000 });

  const history = await repo.getState({ referenceDate: `${period1.month_key}-01` });
  const prevSummary = history.allPeriodSummaries.find((s) => s.period.id === period1.id);
  const prevGas = prevSummary.bills.find((b) => b.name === 'Gas');
  assert.equal(prevGas.budgeted_amount, 100000);
  assert.equal(prevSummary.summary.totalIncome, 1738000);
  assert.equal(prevSummary.summary.paidCount, 3);
  assert.equal(prevSummary.summary.availableMoney, 1738000 - 751324);
});
