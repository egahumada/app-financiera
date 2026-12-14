import test from 'node:test';
import assert from 'node:assert/strict';

import { formatCLP, formatPercentageCL, parseCLP } from '../src/domain/currency.js';
import {
  buildDueDateForMonth,
  formatDateCL,
  formatMonthLabel,
  getNextMonthKey,
} from '../src/domain/dates.js';
import {
  BILL_STATUS,
  calculatePeriodSummary,
  getEffectiveBillStatus,
} from '../src/domain/finance.js';

test('Formato y parseo monetario en pesos chilenos (CLP)', () => {
  assert.equal(formatCLP(1000000), '$1.000.000 CLP');
  assert.equal(formatCLP(1588000), '$1.588.000 CLP');
  assert.equal(formatCLP(-120500), '-$120.500 CLP');
  assert.equal(parseCLP('$1.588.000 CLP'), 1588000);
  assert.equal(parseCLP('1.300.000'), 1300000);
  assert.equal(parseCLP('0', { allowZero: true }), 0);
  assert.equal(parseCLP('0', { allowZero: false }), null);
  assert.equal(parseCLP('-500'), null);
  assert.equal(formatPercentageCL(47.34), '47,3%');
  assert.equal(formatPercentageCL(null), '—');
});

test('Formato de fechas DD/MM/AAAA y manejo de meses sin desfase UTC', () => {
  assert.equal(formatDateCL('2026-12-14'), '14/12/2026');
  assert.equal(formatMonthLabel('2026-12'), 'Diciembre 2026');
  assert.equal(getNextMonthKey('2026-12'), '2027-01');
  assert.equal(buildDueDateForMonth('2026-02', 31), '2026-02-28');
});

test('Cálculo centralizado: ingresos, cuentas pagadas/pendientes y sin doble descuento', () => {
  const incomes = [
    { id: 'i1', concept: 'Sueldo líquido', amount: 1300000 },
    { id: 'i2', concept: 'Turnos nocturnos', amount: 180000 },
    { id: 'i3', concept: 'Horas extras', amount: 80000 },
    { id: 'i4', concept: 'Otros ingresos', amount: 28000 },
  ];

  const billsBeforePay = [
    { id: 'b1', name: 'Mercadería', budgeted_amount: 150000, status: 'pending', due_date: '2026-12-20' },
    { id: 'b2', name: 'Dividendo', budgeted_amount: 372000, status: 'pending', due_date: '2026-12-20' },
    { id: 'b3', name: 'Gas', budgeted_amount: 100000, status: 'pending', due_date: '2026-12-20' },
    { id: 'b4', name: 'Agua', budgeted_amount: 47500, status: 'pending', due_date: '2026-12-20' },
    { id: 'b5', name: 'Luz', budgeted_amount: 28800, status: 'pending', due_date: '2026-12-20' },
    { id: 'b6', name: 'Internet', budgeted_amount: 21990, status: 'pending', due_date: '2026-12-20' },
    { id: 'b7', name: 'Celular', budgeted_amount: 31034, status: 'pending', due_date: '2026-12-20' },
  ];

  const s1 = calculatePeriodSummary({
    incomes,
    bills: billsBeforePay,
    referenceDate: '2026-12-14',
  });

  assert.equal(s1.totalIncome, 1588000);
  assert.equal(s1.totalBudgetedBills, 751324);
  assert.equal(s1.totalCommitments, 751324);
  assert.equal(s1.totalPaid, 0);
  assert.equal(s1.totalPending, 751324);
  assert.equal(s1.availableMoney, 836676);

  // Al pagar 3 cuentas por su monto presupuestado, el disponible debe ser EXACTAMENTE el mismo
  const billsAfter3Paid = billsBeforePay.map((b) =>
    ['b2', 'b6', 'b7'].includes(b.id)
      ? { ...b, status: 'paid', paid_amount: b.budgeted_amount, paid_date: '2026-12-14' }
      : b
  );

  const s2 = calculatePeriodSummary({
    incomes,
    bills: billsAfter3Paid,
    referenceDate: '2026-12-14',
  });

  assert.equal(s2.paidCount, 3);
  assert.equal(s2.pendingCount, 4);
  assert.equal(s2.totalPaid, 372000 + 21990 + 31034);
  assert.equal(s2.totalPending, 150000 + 100000 + 47500 + 28800);
  assert.equal(s2.totalCommitments, s2.totalPaid + s2.totalPending);
  assert.equal(s2.totalCommitments, 751324);
  assert.equal(s2.availableMoney, 836676);
});

test('Pago diferente al presupuestado, cuentas vencidas, presupuesto sin sueldo y déficit', () => {
  // Sin ingresos -> pendiente de configurar
  const noIncome = calculatePeriodSummary({
    incomes: [],
    bills: [{ id: 'b1', budgeted_amount: 100000, status: 'pending', due_date: '2026-12-01' }],
    referenceDate: '2026-12-14',
  });
  assert.equal(noIncome.hasConfiguredIncome, false);
  assert.equal(noIncome.configurationState, 'pending_income');
  assert.equal(noIncome.overdueCount, 1);
  assert.equal(noIncome.availableMoney, -100000);
  assert.equal(noIncome.isDeficit, true);

  // Pago real diferente al presupuestado (Gas presupuestado $100.000, pagado $85.000)
  const diffPaid = calculatePeriodSummary({
    incomes: [{ id: 'i1', concept: 'Sueldo líquido', amount: 80000 }],
    bills: [
      {
        id: 'b1',
        budgeted_amount: 100000,
        paid_amount: 85000,
        status: 'paid',
        due_date: '2026-12-10',
        paid_date: '2026-12-12',
      },
    ],
    referenceDate: '2026-12-14',
  });
  assert.equal(diffPaid.totalPaid, 85000);
  assert.equal(diffPaid.totalPending, 0);
  assert.equal(diffPaid.totalCommitments, 85000);
  assert.equal(diffPaid.availableMoney, -5000);
  assert.equal(diffPaid.isDeficit, true);
  assert.equal(diffPaid.deficitAmount, 5000);

  assert.equal(
    getEffectiveBillStatus({ status: 'pending', due_date: '2026-12-01' }, '2026-12-14'),
    BILL_STATUS.OVERDUE
  );
  assert.equal(
    getEffectiveBillStatus({ status: 'paid', due_date: '2026-12-01' }, '2026-12-14'),
    BILL_STATUS.PAID
  );
});
