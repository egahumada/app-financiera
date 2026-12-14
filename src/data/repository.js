// Repositorio central de Mi Control Financiero (IndexedDB + Supabase).

import {
  BILL_CATEGORIES,
  BILL_STATUS,
  BILL_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  PAYMENT_METHODS,
  SAMPLE_BILL_DEFINITIONS,
  buildBillInstanceFromTemplate,
  buildPeriodComparison,
  buildUnifiedMovements,
  calculateCategoryBudgets,
  calculatePeriodSummary,
} from '../domain/finance.js';
import {
  buildDueDateForMonth,
  formatMonthLabel,
  getCurrentMonthKey,
  getDefaultDateForMonth,
  getTodayISO,
  isValidISODate,
  parseMonthKey,
} from '../domain/dates.js';

export function generateUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowISO() {
  return new Date().toISOString();
}

function normalizeName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export class FinanceRepository {
  constructor({ storage, supabase = null, idGenerator = generateUUID } = {}) {
    this.storage = storage;
    this.supabase = supabase;
    this.idGenerator = idGenerator;
    this._lastSyncAt = null;
    this._lastSyncError = null;
  }

  get _isCloudReady() {
    return Boolean(this.supabase?.isConfigured && this.supabase?.getUser()?.id);
  }

  get _userId() {
    return this.supabase?.getUser()?.id || null;
  }

  async init({ seedSamplesOnFirstRun = true } = {}) {
    const periods = await this.storage.getAll('financial_periods');
    const seededMeta = await this.storage.getByKey('meta', 'initial_seed_done');

    if (periods.length === 0) {
      const currentMonthKey = getCurrentMonthKey();
      const { year, month } = parseMonthKey(currentMonthKey);
      const period = {
        id: this.idGenerator(),
        year,
        month,
        month_key: currentMonthKey,
        label: formatMonthLabel(currentMonthKey),
        status: 'open',
        notes: '',
        created_at: nowISO(),
        updated_at: nowISO(),
      };
      await this.storage.put('financial_periods', period);
      await this.storage.put('meta', { key: 'active_period_id', value: period.id });

      if (seedSamplesOnFirstRun && !seededMeta?.value) {
        await this.loadSampleBills({ periodId: period.id });
        await this.storage.put('meta', { key: 'initial_seed_done', value: true });
      }
    } else {
      const activeMeta = await this.storage.getByKey('meta', 'active_period_id');
      const exists = periods.some((p) => p.id === activeMeta?.value);
      if (!exists) {
        const sorted = [...periods].sort((a, b) => b.month_key.localeCompare(a.month_key));
        await this.storage.put('meta', { key: 'active_period_id', value: sorted[0].id });
      }
    }

    if (this._isCloudReady) {
      try {
        await this.syncWithSupabase();
      } catch (err) {
        this._lastSyncError = err.message;
      }
    }

    return this.getState();
  }

  async getState({ referenceDate = getTodayISO() } = {}) {
    const [
      periodsRaw,
      incomesRaw,
      expensesRaw,
      budgetsRaw,
      templatesRaw,
      billsRaw,
      paymentsRaw,
      activeMeta,
    ] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('incomes'),
      this.storage.getAll('expenses'),
      this.storage.getAll('category_budgets'),
      this.storage.getAll('bill_templates'),
      this.storage.getAll('bill_instances'),
      this.storage.getAll('bill_payments'),
      this.storage.getByKey('meta', 'active_period_id'),
    ]);

    const periods = [...periodsRaw].sort((a, b) => b.month_key.localeCompare(a.month_key));
    const activePeriod =
      periods.find((p) => p.id === activeMeta?.value) || periods[0] || null;

    const templates = [...templatesRaw].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

    const periodIncomes = activePeriod
      ? incomesRaw
          .filter((i) => i.period_id === activePeriod.id)
          .sort((a, b) => b.income_date.localeCompare(a.income_date))
      : [];

    const periodExpenses = activePeriod
      ? expensesRaw
          .filter((e) => e.period_id === activePeriod.id)
          .sort((a, b) => b.expense_date.localeCompare(a.expense_date))
      : [];

    const periodBudgets = activePeriod
      ? budgetsRaw.filter((b) => b.period_id === activePeriod.id)
      : [];

    const periodBills = activePeriod
      ? billsRaw
          .filter((b) => b.period_id === activePeriod.id)
          .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name))
      : [];

    const periodPayments = activePeriod
      ? paymentsRaw
          .filter((p) => p.period_id === activePeriod.id)
          .sort((a, b) => b.payment_date.localeCompare(a.payment_date))
      : [];

    const summary = calculatePeriodSummary({
      incomes: periodIncomes,
      bills: periodBills,
      expenses: periodExpenses,
      referenceDate,
    });

    const categoryBudgets = calculateCategoryBudgets({
      budgets: periodBudgets,
      expenses: periodExpenses,
    });

    const allPeriodSummaries = periods.map((period) => {
      const pIncomes = incomesRaw
        .filter((i) => i.period_id === period.id)
        .sort((a, b) => b.income_date.localeCompare(a.income_date));
      const pExpenses = expensesRaw
        .filter((e) => e.period_id === period.id)
        .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
      const pBills = billsRaw
        .filter((b) => b.period_id === period.id)
        .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));
      const pPayments = paymentsRaw.filter((p) => p.period_id === period.id);
      return {
        period,
        incomes: pIncomes,
        expenses: pExpenses,
        bills: pBills,
        payments: pPayments,
        summary: calculatePeriodSummary({
          incomes: pIncomes,
          bills: pBills,
          expenses: pExpenses,
          referenceDate,
        }),
      };
    });

    const movements = buildUnifiedMovements({
      incomes: incomesRaw,
      expenses: expensesRaw,
      bills: billsRaw,
      periods,
    });

    const periodComparison = buildPeriodComparison(
      allPeriodSummaries,
      activePeriod?.id || null
    );

    const isConfigured = Boolean(this.supabase?.isConfigured);
    const isAuthenticated = this._isCloudReady;
    const cloudState = !isConfigured
      ? 'not_configured'
      : !isAuthenticated
      ? 'unauthenticated'
      : this._lastSyncError
      ? 'error'
      : 'synced';

    return {
      periods,
      activePeriod,
      incomes: periodIncomes,
      expenses: periodExpenses,
      budgets: periodBudgets,
      categoryBudgets,
      bills: periodBills,
      templates,
      payments: periodPayments,
      movements,
      periodComparison,
      summary,
      allPeriodSummaries,
      cloudStatus: {
        configured: isConfigured,
        authenticated: isAuthenticated,
        state: cloudState,
        userEmail: this.supabase?.getUser()?.email || null,
        lastSyncAt: this._lastSyncAt,
        lastSyncError: this._lastSyncError,
      },
    };
  }

  async setActivePeriod(periodId) {
    const period = await this.storage.getByKey('financial_periods', periodId);
    if (!period) throw new Error('No se encontró el período seleccionado.');
    await this.storage.put('meta', { key: 'active_period_id', value: period.id });
    return period;
  }

  async createPeriod(monthKey, { generateRecurring = true, setAsActive = true } = {}) {
    const { year, month } = parseMonthKey(monthKey);
    const existing = await this.storage.getAll('financial_periods');
    const found = existing.find((p) => p.month_key === monthKey);
    if (found) {
      if (setAsActive) {
        await this.storage.put('meta', { key: 'active_period_id', value: found.id });
      }
      return { period: found, created: false, generatedBillsCount: 0 };
    }

    const period = {
      id: this.idGenerator(),
      year,
      month,
      month_key: monthKey,
      label: formatMonthLabel(monthKey),
      status: 'open',
      notes: '',
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('financial_periods', period);
    await this._cloudUpsert('financial_periods', [this._withUser(period)], 'id');

    let generatedBills = [];
    if (generateRecurring) {
      const templates = await this.storage.getAll('bill_templates');
      const activeRecurring = templates
        .filter((t) => t.is_recurring && t.is_active !== false)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

      generatedBills = activeRecurring.map((template) =>
        buildBillInstanceFromTemplate({
          template,
          periodId: period.id,
          monthKey,
          idGenerator: () => this.idGenerator(),
        })
      );

      if (generatedBills.length > 0) {
        await this.storage.putMany('bill_instances', generatedBills);
        await this._cloudUpsert(
          'bill_instances',
          generatedBills.map((b) => this._withUser(b)),
          'id'
        );
      }
    }

    if (setAsActive) {
      await this.storage.put('meta', { key: 'active_period_id', value: period.id });
    }

    // Regla estricta: nunca copiar ingresos de meses anteriores.
    return {
      period,
      created: true,
      generatedBillsCount: generatedBills.length,
    };
  }

  // --------------------------------------------------------------------------
  // INGRESOS VARIABLES
  // --------------------------------------------------------------------------

  async addIncome({ periodId, concept, amount, incomeDate, description = '' }) {
    const targetPeriodId = periodId || (await this.storage.getByKey('meta', 'active_period_id'))?.value;
    const period = await this.storage.getByKey('financial_periods', targetPeriodId);
    if (!period) throw new Error('Período financiero no encontrado.');

    const cleanConcept = String(concept ?? '').trim();
    if (!INCOME_CONCEPTS.includes(cleanConcept)) {
      throw new Error('Selecciona un concepto de ingreso válido.');
    }

    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error('El monto del ingreso debe ser mayor a $0 CLP.');
    }

    const cleanDate = String(incomeDate || getDefaultDateForMonth(period.month_key)).trim();
    if (!isValidISODate(cleanDate)) {
      throw new Error('La fecha del ingreso no es válida.');
    }

    const record = {
      id: this.idGenerator(),
      period_id: period.id,
      concept: cleanConcept,
      amount: numericAmount,
      income_date: cleanDate,
      description: String(description ?? '').trim(),
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('incomes', record);
    await this._cloudUpsert('incomes', [this._withUser(record)], 'id');
    return record;
  }

  async updateIncome(incomeId, patch = {}) {
    const existing = await this.storage.getByKey('incomes', incomeId);
    if (!existing) throw new Error('No se encontró el registro de ingreso.');

    const concept = patch.concept !== undefined ? String(patch.concept).trim() : existing.concept;
    if (!INCOME_CONCEPTS.includes(concept)) {
      throw new Error('Concepto de ingreso inválido.');
    }

    const amount =
      patch.amount !== undefined ? Math.round(Number(patch.amount)) : existing.amount;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('El monto del ingreso debe ser mayor a $0 CLP.');
    }

    const incomeDate =
      patch.income_date !== undefined
        ? String(patch.income_date).trim()
        : patch.incomeDate !== undefined
        ? String(patch.incomeDate).trim()
        : existing.income_date;
    if (!isValidISODate(incomeDate)) {
      throw new Error('La fecha del ingreso no es válida.');
    }

    const updated = {
      ...existing,
      concept,
      amount,
      income_date: incomeDate,
      description:
        patch.description !== undefined ? String(patch.description).trim() : existing.description,
      updated_at: nowISO(),
    };

    await this.storage.put('incomes', updated);
    await this._cloudUpsert('incomes', [this._withUser(updated)], 'id');
    return updated;
  }

  async deleteIncome(incomeId) {
    const existing = await this.storage.getByKey('incomes', incomeId);
    if (!existing) return false;
    await this.storage.delete('incomes', incomeId);
    await this._cloudDelete('incomes', `id=eq.${encodeURIComponent(incomeId)}`);
    return true;
  }

  // --------------------------------------------------------------------------
  // CUENTAS MENSUALES Y PLANTILLAS RECURRENTES
  // --------------------------------------------------------------------------

  async loadSampleBills({ periodId } = {}) {
    const targetPeriodId =
      periodId || (await this.storage.getByKey('meta', 'active_period_id'))?.value;
    const period = await this.storage.getByKey('financial_periods', targetPeriodId);
    if (!period) throw new Error('No existe un período activo para cargar cuentas.');

    const existingTemplates = await this.storage.getAll('bill_templates');
    const existingBills = await this.storage.getByIndex('bill_instances', 'period_id', period.id);

    const newTemplates = [];
    const templateByNormName = new Map();
    for (const tpl of existingTemplates) {
      templateByNormName.set(normalizeName(tpl.name), tpl);
    }

    const newBills = [];
    const existingBillNames = new Set(existingBills.map((b) => normalizeName(b.name)));
    const existingBillTplIds = new Set(
      existingBills.filter((b) => b.template_id).map((b) => b.template_id)
    );

    for (const def of SAMPLE_BILL_DEFINITIONS) {
      const norm = normalizeName(def.name);
      let tpl = templateByNormName.get(norm);
      if (!tpl) {
        tpl = {
          id: this.idGenerator(),
          name: def.name,
          default_amount: def.default_amount,
          due_day: def.due_day,
          category: def.category,
          bill_type: def.bill_type,
          is_recurring: def.is_recurring,
          is_active: true,
          description: def.description,
          sort_order: def.sort_order,
          created_at: nowISO(),
          updated_at: nowISO(),
        };
        newTemplates.push(tpl);
        templateByNormName.set(norm, tpl);
      }

      if (!existingBillNames.has(norm) && !existingBillTplIds.has(tpl.id)) {
        const instance = buildBillInstanceFromTemplate({
          template: tpl,
          periodId: period.id,
          monthKey: period.month_key,
          idGenerator: () => this.idGenerator(),
        });
        newBills.push(instance);
        existingBillNames.add(norm);
        existingBillTplIds.add(tpl.id);
      }
    }

    if (newTemplates.length > 0) {
      await this.storage.putMany('bill_templates', newTemplates);
      await this._cloudUpsert(
        'bill_templates',
        newTemplates.map((t) => this._withUser(t)),
        'id'
      );
    }

    if (newBills.length > 0) {
      await this.storage.putMany('bill_instances', newBills);
      await this._cloudUpsert(
        'bill_instances',
        newBills.map((b) => this._withUser(b)),
        'id'
      );
    }

    await this.storage.put('meta', { key: 'initial_seed_done', value: true });

    return {
      addedTemplates: newTemplates.length,
      addedBills: newBills.length,
    };
  }

  async addBill({
    periodId,
    name,
    budgetedAmount,
    dueDate,
    category = 'Otros',
    billType = BILL_TYPES.FIXED,
    isRecurring = true,
    description = '',
  }) {
    const targetPeriodId =
      periodId || (await this.storage.getByKey('meta', 'active_period_id'))?.value;
    const period = await this.storage.getByKey('financial_periods', targetPeriodId);
    if (!period) throw new Error('Período financiero no encontrado.');

    const cleanName = String(name ?? '').trim();
    if (!cleanName) throw new Error('Ingresa el nombre de la cuenta.');

    const cleanBudget = Math.round(Number(budgetedAmount ?? 0));
    if (!Number.isFinite(cleanBudget) || cleanBudget < 0) {
      throw new Error('El monto presupuestado no puede ser negativo.');
    }

    const cleanDueDate = String(dueDate || buildDueDateForMonth(period.month_key, 10)).trim();
    if (!isValidISODate(cleanDueDate)) {
      throw new Error('La fecha de vencimiento no es válida.');
    }

    const cleanCategory = BILL_CATEGORIES.includes(category) ? category : String(category || 'Otros').trim() || 'Otros';
    const cleanType = billType === BILL_TYPES.VARIABLE ? BILL_TYPES.VARIABLE : BILL_TYPES.FIXED;
    const recurringBool = Boolean(isRecurring);
    const cleanDesc = String(description ?? '').trim();

    let templateId = null;
    if (recurringBool) {
      const dueDay = Number.parseInt(cleanDueDate.slice(8, 10), 10) || 10;
      const existingTemplates = await this.storage.getAll('bill_templates');
      const template = {
        id: this.idGenerator(),
        name: cleanName,
        default_amount: cleanBudget,
        due_day: dueDay,
        category: cleanCategory,
        bill_type: cleanType,
        is_recurring: true,
        is_active: true,
        description: cleanDesc,
        sort_order: existingTemplates.length + 1,
        created_at: nowISO(),
        updated_at: nowISO(),
      };
      templateId = template.id;
      await this.storage.put('bill_templates', template);
      await this._cloudUpsert('bill_templates', [this._withUser(template)], 'id');
    }

    const bill = {
      id: this.idGenerator(),
      period_id: period.id,
      template_id: templateId,
      name: cleanName,
      budgeted_amount: cleanBudget,
      paid_amount: null,
      due_date: cleanDueDate,
      paid_date: null,
      category: cleanCategory,
      bill_type: cleanType,
      is_recurring: recurringBool,
      status: BILL_STATUS.PENDING,
      description: cleanDesc,
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('bill_instances', bill);
    await this._cloudUpsert('bill_instances', [this._withUser(bill)], 'id');
    return bill;
  }

  async updateBill(billId, patch = {}, { updateTemplate = false } = {}) {
    const existing = await this.storage.getByKey('bill_instances', billId);
    if (!existing) throw new Error('No se encontró la cuenta.');

    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new Error('El nombre de la cuenta es obligatorio.');

    const rawBudget =
      patch.budgeted_amount !== undefined
        ? patch.budgeted_amount
        : patch.budgetedAmount !== undefined
        ? patch.budgetedAmount
        : existing.budgeted_amount;
    const budgetedAmount = Math.round(Number(rawBudget));
    if (!Number.isFinite(budgetedAmount) || budgetedAmount < 0) {
      throw new Error('El monto presupuestado no puede ser negativo.');
    }

    const dueDate =
      patch.due_date !== undefined
        ? String(patch.due_date).trim()
        : patch.dueDate !== undefined
        ? String(patch.dueDate).trim()
        : existing.due_date;
    if (!isValidISODate(dueDate)) {
      throw new Error('La fecha de vencimiento no es válida.');
    }

    const category =
      patch.category !== undefined ? String(patch.category).trim() || 'Otros' : existing.category;
    const rawType = patch.bill_type ?? patch.billType ?? existing.bill_type;
    const billType = rawType === BILL_TYPES.VARIABLE ? BILL_TYPES.VARIABLE : BILL_TYPES.FIXED;
    const isRecurring =
      patch.is_recurring !== undefined
        ? Boolean(patch.is_recurring)
        : patch.isRecurring !== undefined
        ? Boolean(patch.isRecurring)
        : existing.is_recurring;
    const description =
      patch.description !== undefined ? String(patch.description).trim() : existing.description;

    let templateId = existing.template_id;
    const dueDay = Number.parseInt(dueDate.slice(8, 10), 10) || 10;

    // Crear plantilla si se activó la repetición mensual y aún no tenía plantilla
    if (isRecurring && !templateId) {
      const allTpls = await this.storage.getAll('bill_templates');
      const tpl = {
        id: this.idGenerator(),
        name,
        default_amount: budgetedAmount,
        due_day: dueDay,
        category,
        bill_type: billType,
        is_recurring: true,
        is_active: true,
        description,
        sort_order: allTpls.length + 1,
        created_at: nowISO(),
        updated_at: nowISO(),
      };
      templateId = tpl.id;
      await this.storage.put('bill_templates', tpl);
      await this._cloudUpsert('bill_templates', [this._withUser(tpl)], 'id');
    } else if (templateId && (updateTemplate || isRecurring !== existing.is_recurring)) {
      const existingTpl = await this.storage.getByKey('bill_templates', templateId);
      if (existingTpl) {
        const updatedTpl = {
          ...existingTpl,
          ...(updateTemplate
            ? {
                name,
                default_amount: budgetedAmount,
                due_day: dueDay,
                category,
                bill_type: billType,
                description,
              }
            : {}),
          is_recurring: isRecurring,
          is_active: isRecurring,
          updated_at: nowISO(),
        };
        await this.storage.put('bill_templates', updatedTpl);
        await this._cloudUpsert('bill_templates', [this._withUser(updatedTpl)], 'id');
      }
    }

    const updated = {
      ...existing,
      template_id: templateId,
      name,
      budgeted_amount: budgetedAmount,
      due_date: dueDate,
      category,
      bill_type: billType,
      is_recurring: isRecurring,
      description,
      updated_at: nowISO(),
    };

    await this.storage.put('bill_instances', updated);
    await this._cloudUpsert('bill_instances', [this._withUser(updated)], 'id');
    return updated;
  }

  async deleteBill(billId, { deactivateTemplate = false } = {}) {
    const existing = await this.storage.getByKey('bill_instances', billId);
    if (!existing) return false;

    const payments = await this.storage.getByIndex('bill_payments', 'bill_instance_id', billId);
    for (const pay of payments) {
      await this.storage.delete('bill_payments', pay.id);
      await this._cloudDelete('bill_payments', `id=eq.${encodeURIComponent(pay.id)}`);
    }

    await this.storage.delete('bill_instances', billId);
    await this._cloudDelete('bill_instances', `id=eq.${encodeURIComponent(billId)}`);

    if (deactivateTemplate && existing.template_id) {
      const tpl = await this.storage.getByKey('bill_templates', existing.template_id);
      if (tpl) {
        const updatedTpl = { ...tpl, is_recurring: false, is_active: false, updated_at: nowISO() };
        await this.storage.put('bill_templates', updatedTpl);
        await this._cloudUpsert('bill_templates', [this._withUser(updatedTpl)], 'id');
      }
    }

    return true;
  }

  // --------------------------------------------------------------------------
  // PAGOS DE CUENTAS (SIN DUPLICACIÓN DE IMPACTO)
  // --------------------------------------------------------------------------

  async payBill(billId, { paidAmount, paidDate = getTodayISO(), note = '' } = {}) {
    const bill = await this.storage.getByKey('bill_instances', billId);
    if (!bill) throw new Error('No se encontró la cuenta a pagar.');

    const cleanAmount =
      paidAmount !== undefined && paidAmount !== null
        ? Math.round(Number(paidAmount))
        : bill.budgeted_amount;
    if (!Number.isFinite(cleanAmount) || cleanAmount < 0) {
      throw new Error('El monto pagado debe ser un número válido igual o mayor a $0 CLP.');
    }

    const cleanPaidDate = String(paidDate || getTodayISO()).trim();
    if (!isValidISODate(cleanPaidDate)) {
      throw new Error('La fecha de pago no es válida.');
    }

    const updatedBill = {
      ...bill,
      status: BILL_STATUS.PAID,
      paid_amount: cleanAmount,
      paid_date: cleanPaidDate,
      updated_at: nowISO(),
    };

    await this.storage.put('bill_instances', updatedBill);
    await this._cloudUpsert('bill_instances', [this._withUser(updatedBill)], 'id');

    // Guardar o actualizar movimiento de pago sin duplicar movimientos previos de esta misma cuenta
    const existingPayments = await this.storage.getByIndex(
      'bill_payments',
      'bill_instance_id',
      bill.id
    );

    let paymentRecord;
    if (existingPayments.length > 0) {
      const [first, ...rest] = existingPayments;
      for (const extra of rest) {
        await this.storage.delete('bill_payments', extra.id);
        await this._cloudDelete('bill_payments', `id=eq.${encodeURIComponent(extra.id)}`);
      }
      paymentRecord = {
        ...first,
        amount: cleanAmount,
        payment_date: cleanPaidDate,
        note: String(note ?? '').trim(),
      };
    } else {
      paymentRecord = {
        id: this.idGenerator(),
        period_id: bill.period_id,
        bill_instance_id: bill.id,
        amount: cleanAmount,
        payment_date: cleanPaidDate,
        note: String(note ?? '').trim(),
        created_at: nowISO(),
      };
    }

    await this.storage.put('bill_payments', paymentRecord);
    await this._cloudUpsert('bill_payments', [this._withUser(paymentRecord)], 'id');

    return { bill: updatedBill, payment: paymentRecord };
  }

  async unpayBill(billId) {
    const bill = await this.storage.getByKey('bill_instances', billId);
    if (!bill) throw new Error('No se encontró la cuenta.');

    const updatedBill = {
      ...bill,
      status: BILL_STATUS.PENDING,
      paid_amount: null,
      paid_date: null,
      updated_at: nowISO(),
    };

    await this.storage.put('bill_instances', updatedBill);
    await this._cloudUpsert('bill_instances', [this._withUser(updatedBill)], 'id');

    const payments = await this.storage.getByIndex('bill_payments', 'bill_instance_id', bill.id);
    for (const pay of payments) {
      await this.storage.delete('bill_payments', pay.id);
      await this._cloudDelete('bill_payments', `id=eq.${encodeURIComponent(pay.id)}`);
    }

    return updatedBill;
  }

  // --------------------------------------------------------------------------
  // GASTOS (ETAPA 2)
  // --------------------------------------------------------------------------

  async _resolvePeriodForDate(isoDate, fallbackPeriodId = null) {
    const monthKey = String(isoDate || '').slice(0, 7);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
      const existing = await this.storage.getAll('financial_periods');
      const match = existing.find((p) => p.month_key === monthKey);
      if (match) return match;
      const created = await this.createPeriod(monthKey, {
        generateRecurring: true,
        setAsActive: false,
      });
      return created.period;
    }
    if (fallbackPeriodId) {
      return this.storage.getByKey('financial_periods', fallbackPeriodId);
    }
    const activeMeta = await this.storage.getByKey('meta', 'active_period_id');
    return this.storage.getByKey('financial_periods', activeMeta?.value);
  }

  async addExpense({
    periodId,
    expenseDate,
    description,
    category,
    amount,
    paymentMethod = 'Débito',
  }) {
    const cleanDate = String(expenseDate || getTodayISO()).trim();
    if (!isValidISODate(cleanDate)) {
      throw new Error('La fecha del gasto no es válida.');
    }

    const period = periodId
      ? await this.storage.getByKey('financial_periods', periodId)
      : await this._resolvePeriodForDate(cleanDate);
    if (!period) throw new Error('Período financiero no encontrado.');

    const cleanDesc = String(description ?? '').trim();
    if (!cleanDesc) {
      throw new Error('Ingresa una descripción para el gasto.');
    }

    const cleanCategory = String(category ?? '').trim();
    if (!EXPENSE_CATEGORIES.includes(cleanCategory)) {
      throw new Error('Selecciona una categoría de gasto válida.');
    }

    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error('El monto del gasto debe ser mayor a $0 CLP.');
    }

    const cleanMethod = PAYMENT_METHODS.includes(paymentMethod)
      ? paymentMethod
      : 'Débito';

    const record = {
      id: this.idGenerator(),
      period_id: period.id,
      expense_date: cleanDate,
      description: cleanDesc,
      category: cleanCategory,
      amount: numericAmount,
      payment_method: cleanMethod,
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('expenses', record);
    await this._cloudUpsert('expenses', [this._withUser(record)], 'id');
    return record;
  }

  async updateExpense(expenseId, patch = {}) {
    const existing = await this.storage.getByKey('expenses', expenseId);
    if (!existing) throw new Error('No se encontró el gasto.');

    const expenseDate =
      patch.expense_date !== undefined
        ? String(patch.expense_date).trim()
        : patch.expenseDate !== undefined
        ? String(patch.expenseDate).trim()
        : existing.expense_date;
    if (!isValidISODate(expenseDate)) {
      throw new Error('La fecha del gasto no es válida.');
    }

    const description =
      patch.description !== undefined
        ? String(patch.description).trim()
        : existing.description;
    if (!description) {
      throw new Error('La descripción del gasto es obligatoria.');
    }

    const category =
      patch.category !== undefined
        ? String(patch.category).trim()
        : existing.category;
    if (!EXPENSE_CATEGORIES.includes(category)) {
      throw new Error('Categoría de gasto inválida.');
    }

    const amount =
      patch.amount !== undefined
        ? Math.round(Number(patch.amount))
        : existing.amount;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('El monto del gasto debe ser mayor a $0 CLP.');
    }

    const rawMethod =
      patch.payment_method ?? patch.paymentMethod ?? existing.payment_method;
    const paymentMethod = PAYMENT_METHODS.includes(rawMethod) ? rawMethod : 'Débito';

    let periodId = existing.period_id;
    if (expenseDate.slice(0, 7) !== String(existing.expense_date).slice(0, 7)) {
      const targetPeriod = await this._resolvePeriodForDate(expenseDate, existing.period_id);
      if (targetPeriod) periodId = targetPeriod.id;
    }

    const updated = {
      ...existing,
      period_id: periodId,
      expense_date: expenseDate,
      description,
      category,
      amount,
      payment_method: paymentMethod,
      updated_at: nowISO(),
    };

    await this.storage.put('expenses', updated);
    await this._cloudUpsert('expenses', [this._withUser(updated)], 'id');
    return updated;
  }

  async deleteExpense(expenseId) {
    const existing = await this.storage.getByKey('expenses', expenseId);
    if (!existing) return false;
    await this.storage.delete('expenses', expenseId);
    await this._cloudDelete('expenses', `id=eq.${encodeURIComponent(expenseId)}`);
    return true;
  }

  // --------------------------------------------------------------------------
  // PRESUPUESTOS POR CATEGORÍA (ETAPA 2)
  // --------------------------------------------------------------------------

  async setCategoryBudget({ periodId, category, budgetAmount }) {
    const targetPeriodId =
      periodId || (await this.storage.getByKey('meta', 'active_period_id'))?.value;
    const period = await this.storage.getByKey('financial_periods', targetPeriodId);
    if (!period) throw new Error('Período financiero no encontrado.');

    const cleanCategory = String(category ?? '').trim();
    if (!EXPENSE_CATEGORIES.includes(cleanCategory)) {
      throw new Error('Selecciona una categoría válida.');
    }

    const numericBudget = Math.round(Number(budgetAmount));
    if (!Number.isFinite(numericBudget) || numericBudget < 0) {
      throw new Error('El presupuesto debe ser un monto igual o mayor a $0 CLP.');
    }

    const existingAll = await this.storage.getByIndex(
      'category_budgets',
      'period_id',
      period.id
    );
    const existing = existingAll.find((b) => b.category === cleanCategory);

    const record = existing
      ? {
          ...existing,
          budget_amount: numericBudget,
          updated_at: nowISO(),
        }
      : {
          id: this.idGenerator(),
          period_id: period.id,
          category: cleanCategory,
          budget_amount: numericBudget,
          created_at: nowISO(),
          updated_at: nowISO(),
        };

    await this.storage.put('category_budgets', record);
    await this._cloudUpsert('category_budgets', [this._withUser(record)], 'id');
    return record;
  }

  async deleteCategoryBudget(budgetId) {
    const existing = await this.storage.getByKey('category_budgets', budgetId);
    if (!existing) return false;
    await this.storage.delete('category_budgets', budgetId);
    await this._cloudDelete('category_budgets', `id=eq.${encodeURIComponent(budgetId)}`);
    return true;
  }

  async copyPreviousMonthBudgets({ targetPeriodId } = {}) {
    const activeId =
      targetPeriodId || (await this.storage.getByKey('meta', 'active_period_id'))?.value;
    const periods = (await this.storage.getAll('financial_periods')).sort((a, b) =>
      a.month_key.localeCompare(b.month_key)
    );
    const idx = periods.findIndex((p) => p.id === activeId);
    if (idx <= 0) {
      throw new Error('No hay un mes anterior para copiar presupuestos.');
    }

    const prevPeriod = periods[idx - 1];
    const prevBudgets = await this.storage.getByIndex(
      'category_budgets',
      'period_id',
      prevPeriod.id
    );
    if (!prevBudgets.length) {
      throw new Error(`El período ${prevPeriod.label} no tiene presupuestos configurados.`);
    }

    const targetExisting = await this.storage.getByIndex(
      'category_budgets',
      'period_id',
      activeId
    );
    const existingByCategory = new Map(targetExisting.map((b) => [b.category, b]));

    const upserted = [];
    for (const prev of prevBudgets) {
      const existing = existingByCategory.get(prev.category);
      const record = existing
        ? {
            ...existing,
            budget_amount: prev.budget_amount,
            updated_at: nowISO(),
          }
        : {
            id: this.idGenerator(),
            period_id: activeId,
            category: prev.category,
            budget_amount: prev.budget_amount,
            created_at: nowISO(),
            updated_at: nowISO(),
          };
      upserted.push(record);
    }

    if (upserted.length > 0) {
      await this.storage.putMany('category_budgets', upserted);
      await this._cloudUpsert(
        'category_budgets',
        upserted.map((b) => this._withUser(b)),
        'id'
      );
    }

    return upserted.length;
  }

  // --------------------------------------------------------------------------
  // SINCRONIZACIÓN Y RESPALDO SUPABASE
  // --------------------------------------------------------------------------

  _withUser(record) {
    if (!this._userId) return record;
    return { ...record, user_id: this._userId };
  }

  async _cloudUpsert(table, rows, onConflict = 'id') {
    if (!this._isCloudReady || !rows.length) return null;
    try {
      const res = await this.supabase.upsert(table, rows, { onConflict });
      this._lastSyncAt = nowISO();
      this._lastSyncError = null;
      return res;
    } catch (err) {
      this._lastSyncError = err.message;
      console.warn(`Sincronización pendiente (${table}):`, err.message);
      return null;
    }
  }

  async _cloudDelete(table, filterQuery) {
    if (!this._isCloudReady) return null;
    try {
      const res = await this.supabase.remove(table, filterQuery);
      this._lastSyncAt = nowISO();
      this._lastSyncError = null;
      return res;
    } catch (err) {
      this._lastSyncError = err.message;
      console.warn(`Eliminación pendiente (${table}):`, err.message);
      return null;
    }
  }

  async syncWithSupabase() {
    if (!this._isCloudReady) {
      throw new Error('Inicia sesión en Supabase para sincronizar tus datos.');
    }

    const userId = this._userId;
    const filter = `user_id=eq.${encodeURIComponent(userId)}`;

    const [cloudPeriods, cloudTemplates, cloudIncomes, cloudBills, cloudPayments] =
      await Promise.all([
        this.supabase.select('financial_periods', `${filter}&order=month_key.desc`),
        this.supabase.select('bill_templates', `${filter}&order=sort_order.asc`),
        this.supabase.select('incomes', `${filter}`),
        this.supabase.select('bill_instances', `${filter}`),
        this.supabase.select('bill_payments', `${filter}`),
      ]);

    let stage2SchemaMissing = false;
    let cloudExpenses = [];
    let cloudBudgets = [];
    try {
      [cloudExpenses, cloudBudgets] = await Promise.all([
        this.supabase.select('expenses', `${filter}`),
        this.supabase.select('category_budgets', `${filter}`),
      ]);
    } catch (err) {
      if (err.status === 404 || /PGRST205|does not exist|not found/i.test(err.message)) {
        stage2SchemaMissing = true;
      } else {
        throw err;
      }
    }

    const localPeriods = await this.storage.getAll('financial_periods');
    const localTemplates = await this.storage.getAll('bill_templates');
    const localIncomes = await this.storage.getAll('incomes');
    const localExpenses = await this.storage.getAll('expenses');
    const localBudgets = await this.storage.getAll('category_budgets');
    const localBills = await this.storage.getAll('bill_instances');
    const localPayments = await this.storage.getAll('bill_payments');

    // Si la nube está vacía y hay datos locales, respaldar los datos locales hacia Supabase
    if (cloudPeriods.length === 0 && localPeriods.length > 0) {
      await this.supabase.upsert(
        'financial_periods',
        localPeriods.map((p) => this._withUser(p)),
        { onConflict: 'id' }
      );
      if (localTemplates.length) {
        await this.supabase.upsert(
          'bill_templates',
          localTemplates.map((t) => this._withUser(t)),
          { onConflict: 'id' }
        );
      }
      if (localIncomes.length) {
        await this.supabase.upsert(
          'incomes',
          localIncomes.map((i) => this._withUser(i)),
          { onConflict: 'id' }
        );
      }
      if (localBills.length) {
        await this.supabase.upsert(
          'bill_instances',
          localBills.map((b) => this._withUser(b)),
          { onConflict: 'id' }
        );
      }
      if (localPayments.length) {
        await this.supabase.upsert(
          'bill_payments',
          localPayments.map((p) => this._withUser(p)),
          { onConflict: 'id' }
        );
      }
      if (!stage2SchemaMissing) {
        if (localExpenses.length) {
          await this.supabase.upsert(
            'expenses',
            localExpenses.map((e) => this._withUser(e)),
            { onConflict: 'id' }
          );
        }
        if (localBudgets.length) {
          await this.supabase.upsert(
            'category_budgets',
            localBudgets.map((b) => this._withUser(b)),
            { onConflict: 'id' }
          );
        }
      }
    } else if (cloudPeriods.length > 0) {
      // Sincronizar desde la nube hacia el caché local
      await this.storage.clearStore('bill_payments');
      await this.storage.clearStore('bill_instances');
      await this.storage.clearStore('incomes');
      await this.storage.clearStore('bill_templates');
      await this.storage.clearStore('financial_periods');

      await this.storage.putMany('financial_periods', cloudPeriods);
      await this.storage.putMany('bill_templates', cloudTemplates);
      await this.storage.putMany('incomes', cloudIncomes);
      await this.storage.putMany('bill_instances', cloudBills);
      await this.storage.putMany('bill_payments', cloudPayments);

      if (!stage2SchemaMissing) {
        await this.storage.clearStore('expenses');
        await this.storage.clearStore('category_budgets');
        await this.storage.putMany('expenses', cloudExpenses);
        await this.storage.putMany('category_budgets', cloudBudgets);
      }

      const activeMeta = await this.storage.getByKey('meta', 'active_period_id');
      if (!cloudPeriods.some((p) => p.id === activeMeta?.value)) {
        await this.storage.put('meta', { key: 'active_period_id', value: cloudPeriods[0].id });
      }
    }

    this._lastSyncAt = nowISO();
    this._lastSyncError = stage2SchemaMissing
      ? 'Falta ejecutar supabase/stage2_expenses_budgets.sql en Supabase para sincronizar gastos y presupuestos.'
      : null;
    return this.getState();
  }

  async exportBackupJSON() {
    const [periods, templates, incomes, expenses, budgets, bills, payments] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('bill_templates'),
      this.storage.getAll('incomes'),
      this.storage.getAll('expenses'),
      this.storage.getAll('category_budgets'),
      this.storage.getAll('bill_instances'),
      this.storage.getAll('bill_payments'),
    ]);
    return JSON.stringify(
      {
        app: 'mi-control-financiero',
        stage: 2,
        exported_at: nowISO(),
        financial_periods: periods,
        bill_templates: templates,
        incomes,
        expenses,
        category_budgets: budgets,
        bill_instances: bills,
        bill_payments: payments,
      },
      null,
      2
    );
  }
}
