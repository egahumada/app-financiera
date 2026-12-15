// Repositorio central de Mi Control Financiero (IndexedDB + Supabase).

import {
  BILL_CATEGORIES,
  BILL_STATUS,
  BILL_TYPES,
  DEBT_STATUS,
  DEBT_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  PAYMENT_METHODS,
  SAMPLE_BILL_DEFINITIONS,
  SAVINGS_GOAL_STATUS,
  SAVINGS_MOVEMENT_TYPES,
  buildBillInstanceFromTemplate,
  buildPeriodComparison,
  buildUnifiedMovements,
  calculateCategoryBudgets,
  calculateDebtSummary,
  calculatePeriodSummary,
  calculateSavingsSummary,
  recomputeDebtMetrics,
  recomputeSavingsGoalMetrics,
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
import {
  ASSOCIATED_ACCOUNTS,
  DEFAULT_REMINDER_PREFERENCES,
  RECURRING_FREQUENCIES,
  buildMonthlyClosureSnapshot,
  buildSmartReminders,
  detectDuplicateMovements,
  generateOccurrencesForRule,
  mapAccountToPaymentMethod,
} from '../domain/automation.js';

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

    await this.processDueRecurringRules();
    await this.ensurePastMonthClosures();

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
      debtsRaw,
      debtPaymentsRaw,
      savingsGoalsRaw,
      savingsMovementsRaw,
      recurringRulesRaw,
      recurringOccurrencesRaw,
      monthlyClosuresRaw,
      reminderPrefsRaw,
      assistantConversationsRaw,
      assistantMessagesRaw,
      activeMeta,
    ] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('incomes'),
      this.storage.getAll('expenses'),
      this.storage.getAll('category_budgets'),
      this.storage.getAll('bill_templates'),
      this.storage.getAll('bill_instances'),
      this.storage.getAll('bill_payments'),
      this.storage.getAll('debts'),
      this.storage.getAll('debt_payments'),
      this.storage.getAll('savings_goals'),
      this.storage.getAll('savings_movements'),
      this.storage.getAll('recurring_rules'),
      this.storage.getAll('recurring_occurrences'),
      this.storage.getAll('monthly_closures'),
      this.storage.getAll('reminder_preferences'),
      this.storage.getAll('assistant_conversations'),
      this.storage.getAll('assistant_messages'),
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

    const debtSummary = calculateDebtSummary({
      debts: debtsRaw,
      debtPayments: debtPaymentsRaw,
      referenceDate,
    });

    const savingsSummary = calculateSavingsSummary({
      goals: savingsGoalsRaw,
      movements: savingsMovementsRaw,
      referenceDate,
    });

    const movements = buildUnifiedMovements({
      incomes: incomesRaw,
      expenses: expensesRaw,
      bills: billsRaw,
      debtPayments: debtPaymentsRaw,
      debts: debtsRaw,
      savingsMovements: savingsMovementsRaw,
      savingsGoals: savingsGoalsRaw,
      periods,
    });

    const periodComparison = buildPeriodComparison(
      allPeriodSummaries,
      activePeriod?.id || null
    );

    const recurringRules = [...recurringRulesRaw].sort((a, b) =>
      String(a.next_run_date || '').localeCompare(String(b.next_run_date || ''))
    );
    const recurringOccurrences = [...recurringOccurrencesRaw].sort((a, b) =>
      String(b.scheduled_date || '').localeCompare(String(a.scheduled_date || ''))
    );
    const pendingOccurrencesCount = recurringOccurrences.filter(
      (o) => o.status === 'pending'
    ).length;
    const monthlyClosures = [...monthlyClosuresRaw].sort((a, b) =>
      String(b.month_key || '').localeCompare(String(a.month_key || ''))
    );
    const reminderPreferences = reminderPrefsRaw[0]
      ? { ...DEFAULT_REMINDER_PREFERENCES, ...reminderPrefsRaw[0] }
      : { ...DEFAULT_REMINDER_PREFERENCES };
    const assistantConversations = [...(assistantConversationsRaw || [])].sort((a, b) =>
      String(b.updated_at || b.created_at || '').localeCompare(
        String(a.updated_at || a.created_at || '')
      )
    );
    const assistantMessages = [...(assistantMessagesRaw || [])].sort((a, b) =>
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );

    const smartReminders = buildSmartReminders({
      activePeriod,
      periods,
      incomes: incomesRaw,
      expenses: expensesRaw,
      bills: billsRaw,
      billTemplates: templates,
      budgets: budgetsRaw,
      debts: debtSummary.items,
      debtPayments: debtPaymentsRaw,
      savingsMovements: savingsMovementsRaw,
      recurringOccurrences,
      preferences: reminderPreferences,
      referenceDate,
    });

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
      allIncomes: incomesRaw,
      allExpenses: expensesRaw,
      allBudgets: budgetsRaw,
      allBills: billsRaw,
      debts: debtSummary.items,
      debtPayments: debtPaymentsRaw,
      debtSummary,
      savingsGoals: savingsSummary.items,
      savingsMovements: savingsMovementsRaw,
      savingsSummary,
      recurringRules,
      recurringOccurrences,
      pendingOccurrencesCount,
      monthlyClosures,
      reminderPreferences,
      assistantConversations,
      assistantMessages,
      smartReminders,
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
  // CONTROL DE DEUDAS (ETAPA 3)
  // --------------------------------------------------------------------------

  async _findPeriodByMonthKey(monthKey) {
    if (!monthKey) return null;
    const all = await this.storage.getAll('financial_periods');
    return all.find((p) => p.month_key === monthKey) || null;
  }

  async addDebt({
    debtType = 'Crédito de consumo',
    institution,
    description,
    originalAmount,
    remainingBalance = null,
    monthlyInstallment = 0,
    totalInstallments = 0,
    paidInstallments = 0,
    interestRate = null,
    dueDate = getTodayISO(),
    dueDay = null,
    includedInBills = false,
    notes = '',
  }) {
    const cleanType = DEBT_TYPES.includes(debtType) ? debtType : 'Otro';
    const cleanInstitution = String(institution ?? '').trim();
    if (!cleanInstitution) throw new Error('Ingresa el nombre de la institución.');

    const cleanDesc = String(description ?? '').trim();
    if (!cleanDesc) throw new Error('Ingresa una descripción para la deuda.');

    const cleanOriginal = Math.round(Number(originalAmount));
    if (!Number.isFinite(cleanOriginal) || cleanOriginal <= 0) {
      throw new Error('El monto original debe ser mayor a $0 CLP.');
    }

    const cleanRemaining =
      remainingBalance !== null && remainingBalance !== undefined && remainingBalance !== ''
        ? Math.round(Number(remainingBalance))
        : cleanOriginal;
    if (!Number.isFinite(cleanRemaining) || cleanRemaining < 0) {
      throw new Error('El saldo pendiente no puede ser negativo.');
    }

    const cleanInstallment = Math.round(Number(monthlyInstallment ?? 0));
    if (!Number.isFinite(cleanInstallment) || cleanInstallment < 0) {
      throw new Error('La cuota mensual no puede ser negativa.');
    }

    const cleanTotalInst = Math.max(0, Math.round(Number(totalInstallments ?? 0) || 0));
    const cleanPaidInst = Math.max(0, Math.round(Number(paidInstallments ?? 0) || 0));
    if (cleanTotalInst > 0 && cleanPaidInst > cleanTotalInst) {
      throw new Error('Las cuotas pagadas no pueden superar el total de cuotas.');
    }

    let cleanRate = null;
    if (interestRate !== null && interestRate !== undefined && String(interestRate).trim() !== '') {
      const parsedRate = Number(String(interestRate).replace(',', '.'));
      if (!Number.isFinite(parsedRate) || parsedRate < 0) {
        throw new Error('La tasa de interés debe ser un porcentaje válido (0 o mayor).');
      }
      cleanRate = Math.round(parsedRate * 100) / 100;
    }

    const cleanDueDate = String(dueDate || getTodayISO()).trim();
    if (!isValidISODate(cleanDueDate)) {
      throw new Error('La fecha de vencimiento no es válida.');
    }
    const parsedDueDay = dueDay
      ? Math.max(1, Math.min(31, Math.round(Number(dueDay))))
      : Number.parseInt(cleanDueDate.slice(8, 10), 10) || 5;

    const status = cleanRemaining === 0 ? DEBT_STATUS.CLOSED : DEBT_STATUS.ACTIVE;
    const record = {
      id: this.idGenerator(),
      debt_type: cleanType,
      institution: cleanInstitution,
      description: cleanDesc,
      original_amount: cleanOriginal,
      initial_balance: cleanRemaining,
      remaining_balance: cleanRemaining,
      monthly_installment: cleanInstallment,
      total_installments: cleanTotalInst,
      initial_paid_installments: cleanPaidInst,
      paid_installments: cleanPaidInst,
      interest_rate: cleanRate,
      due_date: cleanDueDate,
      due_day: parsedDueDay,
      included_in_bills: Boolean(includedInBills),
      status,
      notes: String(notes ?? '').trim(),
      closed_at: status === DEBT_STATUS.CLOSED ? nowISO() : null,
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('debts', record);
    await this._cloudUpsert('debts', [this._withUser(record)], 'id');
    return record;
  }

  async updateDebt(debtId, patch = {}) {
    const existing = await this.storage.getByKey('debts', debtId);
    if (!existing) throw new Error('No se encontró la deuda.');

    const payments = await this.storage.getByIndex('debt_payments', 'debt_id', debtId);
    const currentMetrics = recomputeDebtMetrics(existing, payments);

    const debtType =
      patch.debt_type !== undefined || patch.debtType !== undefined
        ? DEBT_TYPES.includes(patch.debt_type ?? patch.debtType)
          ? patch.debt_type ?? patch.debtType
          : 'Otro'
        : existing.debt_type;

    const institution =
      patch.institution !== undefined ? String(patch.institution).trim() : existing.institution;
    if (!institution) throw new Error('La institución es obligatoria.');

    const description =
      patch.description !== undefined ? String(patch.description).trim() : existing.description;
    if (!description) throw new Error('La descripción de la deuda es obligatoria.');

    const rawOrig =
      patch.original_amount ?? patch.originalAmount ?? existing.original_amount;
    const originalAmount = Math.round(Number(rawOrig));
    if (!Number.isFinite(originalAmount) || originalAmount <= 0) {
      throw new Error('El monto original debe ser mayor a $0 CLP.');
    }

    const rawInstallment =
      patch.monthly_installment ?? patch.monthlyInstallment ?? existing.monthly_installment;
    const monthlyInstallment = Math.round(Number(rawInstallment ?? 0));
    if (!Number.isFinite(monthlyInstallment) || monthlyInstallment < 0) {
      throw new Error('La cuota mensual no puede ser negativa.');
    }

    const totalInstallments = Math.max(
      0,
      Math.round(
        Number(
          patch.total_installments ?? patch.totalInstallments ?? existing.total_installments
        ) || 0
      )
    );

    const rawInterest =
      patch.interest_rate !== undefined
        ? patch.interest_rate
        : patch.interestRate !== undefined
        ? patch.interestRate
        : existing.interest_rate;
    let interestRate = null;
    if (rawInterest !== null && rawInterest !== undefined && String(rawInterest).trim() !== '') {
      const parsedRate = Number(String(rawInterest).replace(',', '.'));
      if (!Number.isFinite(parsedRate) || parsedRate < 0) {
        throw new Error('La tasa de interés no es válida.');
      }
      interestRate = Math.round(parsedRate * 100) / 100;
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
    const dueDay =
      patch.due_day !== undefined || patch.dueDay !== undefined
        ? Math.max(1, Math.min(31, Math.round(Number(patch.due_day ?? patch.dueDay))))
        : Number.parseInt(dueDate.slice(8, 10), 10) || existing.due_day || 5;

    // Preservar invariante: initial_balance = remaining_balance deseado + suma de pagos registrados
    let initialBalance = existing.initial_balance ?? existing.remaining_balance;
    const rawRemPatch =
      patch.remaining_balance !== undefined
        ? patch.remaining_balance
        : patch.remainingBalance !== undefined
        ? patch.remainingBalance
        : undefined;
    if (rawRemPatch !== undefined) {
      const targetRemaining = Math.round(Number(rawRemPatch));
      if (!Number.isFinite(targetRemaining) || targetRemaining < 0) {
        throw new Error('El saldo pendiente no puede ser negativo.');
      }
      initialBalance = targetRemaining + currentMetrics.paidFromPayments;
    }

    let initialPaidInst = existing.initial_paid_installments ?? 0;
    const rawPaidInstPatch =
      patch.paid_installments !== undefined
        ? patch.paid_installments
        : patch.paidInstallments !== undefined
        ? patch.paidInstallments
        : undefined;
    if (rawPaidInstPatch !== undefined) {
      const targetPaidInst = Math.max(0, Math.round(Number(rawPaidInstPatch) || 0));
      if (totalInstallments > 0 && targetPaidInst > totalInstallments) {
        throw new Error('Las cuotas pagadas no pueden superar el total de cuotas.');
      }
      const coveredFromPayments = payments.reduce(
        (s, p) => s + Math.max(0, Math.round(Number(p.installments_covered ?? 1) || 0)),
        0
      );
      initialPaidInst = Math.max(0, targetPaidInst - coveredFromPayments);
    }

    const tempDebt = {
      ...existing,
      debt_type: debtType,
      institution,
      description,
      original_amount: originalAmount,
      initial_balance: initialBalance,
      monthly_installment: monthlyInstallment,
      total_installments: totalInstallments,
      initial_paid_installments: initialPaidInst,
      interest_rate: interestRate,
      due_date: dueDate,
      due_day: dueDay,
      included_in_bills:
        patch.included_in_bills !== undefined
          ? Boolean(patch.included_in_bills)
          : patch.includedInBills !== undefined
          ? Boolean(patch.includedInBills)
          : Boolean(existing.included_in_bills),
      notes: patch.notes !== undefined ? String(patch.notes).trim() : existing.notes,
      status: patch.status !== undefined ? patch.status : existing.status,
    };

    const recomputed = recomputeDebtMetrics(tempDebt, payments);
    const updated = {
      ...tempDebt,
      remaining_balance: recomputed.remaining_balance,
      paid_installments: recomputed.paid_installments,
      status: recomputed.effectiveStatus,
      closed_at:
        recomputed.effectiveStatus === DEBT_STATUS.CLOSED
          ? existing.closed_at || nowISO()
          : null,
      updated_at: nowISO(),
    };

    await this.storage.put('debts', updated);
    await this._cloudUpsert('debts', [this._withUser(updated)], 'id');
    return updated;
  }

  async payDebt(
    debtId,
    {
      amount,
      paymentDate = getTodayISO(),
      installmentNumber = null,
      isExtraPayment = false,
      note = '',
    } = {}
  ) {
    const existing = await this.storage.getByKey('debts', debtId);
    if (!existing) throw new Error('No se encontró la deuda.');

    const payments = await this.storage.getByIndex('debt_payments', 'debt_id', debtId);
    const metrics = recomputeDebtMetrics(existing, payments);

    if (metrics.effectiveStatus === DEBT_STATUS.CLOSED || metrics.remaining_balance <= 0) {
      throw new Error('Esta deuda ya está completamente pagada o cerrada.');
    }

    const cleanAmount = Math.round(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('El monto del pago debe ser mayor a $0 CLP.');
    }
    if (cleanAmount > metrics.remaining_balance) {
      throw new Error(
        `El pago ($${cleanAmount.toLocaleString('es-CL')}) no puede superar el saldo pendiente ($${metrics.remaining_balance.toLocaleString('es-CL')}).`
      );
    }

    const cleanDate = String(paymentDate || getTodayISO()).trim();
    if (!isValidISODate(cleanDate)) {
      throw new Error('La fecha de pago no es válida.');
    }

    const extraBool = Boolean(isExtraPayment);
    let cleanInstallmentNumber = null;
    let installmentsCovered = 0;

    if (!extraBool) {
      installmentsCovered = 1;
      if (
        installmentNumber !== null &&
        installmentNumber !== undefined &&
        installmentNumber !== ''
      ) {
        cleanInstallmentNumber = Math.round(Number(installmentNumber));
        if (!Number.isInteger(cleanInstallmentNumber) || cleanInstallmentNumber <= 0) {
          throw new Error('El número de cuota debe ser un entero positivo.');
        }
      } else {
        cleanInstallmentNumber = metrics.nextInstallmentNumber;
      }

      if (
        cleanInstallmentNumber !== null &&
        payments.some((p) => Number(p.installment_number) === cleanInstallmentNumber)
      ) {
        throw new Error(
          `La cuota #${cleanInstallmentNumber} de esta deuda ya fue registrada. Usa "Abono extraordinario" si deseas realizar un pago adicional.`
        );
      }

      const payMonthKey = cleanDate.slice(0, 7);
      const alreadyPaidMonth = payments.some(
        (p) =>
          !p.is_extra_payment &&
          String(p.payment_date || '').slice(0, 7) === payMonthKey &&
          cleanInstallmentNumber === null
      );
      if (alreadyPaidMonth) {
        throw new Error(
          `Ya registraste una cuota regular en ${payMonthKey}. Selecciona "Abono extraordinario" para evitar descontar dos veces.`
        );
      }
    }

    const matchedPeriod = await this._findPeriodByMonthKey(cleanDate.slice(0, 7));

    const paymentRecord = {
      id: this.idGenerator(),
      debt_id: debtId,
      period_id: matchedPeriod?.id || null,
      amount: cleanAmount,
      payment_date: cleanDate,
      installment_number: cleanInstallmentNumber,
      installments_covered: installmentsCovered,
      is_extra_payment: extraBool,
      note: String(note ?? '').trim(),
      created_at: nowISO(),
    };

    const nextPayments = [paymentRecord, ...payments];
    const nextMetrics = recomputeDebtMetrics(existing, nextPayments);

    const updatedDebt = {
      ...existing,
      remaining_balance: nextMetrics.remaining_balance,
      paid_installments: nextMetrics.paid_installments,
      status: nextMetrics.effectiveStatus,
      closed_at:
        nextMetrics.effectiveStatus === DEBT_STATUS.CLOSED
          ? existing.closed_at || nowISO()
          : null,
      updated_at: nowISO(),
    };

    await this.storage.put('debt_payments', paymentRecord);
    await this.storage.put('debts', updatedDebt);

    await this._cloudUpsert('debts', [this._withUser(updatedDebt)], 'id');
    await this._cloudUpsert('debt_payments', [this._withUser(paymentRecord)], 'id');

    return { debt: updatedDebt, payment: paymentRecord };
  }

  async closeDebt(debtId) {
    const existing = await this.storage.getByKey('debts', debtId);
    if (!existing) throw new Error('No se encontró la deuda.');
    const updated = {
      ...existing,
      status: DEBT_STATUS.CLOSED,
      closed_at: existing.closed_at || nowISO(),
      updated_at: nowISO(),
    };
    await this.storage.put('debts', updated);
    await this._cloudUpsert('debts', [this._withUser(updated)], 'id');
    return updated;
  }

  async reopenDebt(debtId) {
    const existing = await this.storage.getByKey('debts', debtId);
    if (!existing) throw new Error('No se encontró la deuda.');
    if ((existing.remaining_balance ?? 0) <= 0) {
      throw new Error('No puedes reabrir una deuda con saldo $0 CLP.');
    }
    const updated = {
      ...existing,
      status: DEBT_STATUS.ACTIVE,
      closed_at: null,
      updated_at: nowISO(),
    };
    await this.storage.put('debts', updated);
    await this._cloudUpsert('debts', [this._withUser(updated)], 'id');
    return updated;
  }

  async deleteDebtPayment(paymentId) {
    const payment = await this.storage.getByKey('debt_payments', paymentId);
    if (!payment) return false;

    await this.storage.delete('debt_payments', paymentId);
    await this._cloudDelete('debt_payments', `id=eq.${encodeURIComponent(paymentId)}`);

    const debt = await this.storage.getByKey('debts', payment.debt_id);
    if (debt) {
      const remainingPayments = await this.storage.getByIndex(
        'debt_payments',
        'debt_id',
        debt.id
      );
      const metrics = recomputeDebtMetrics(
        { ...debt, status: DEBT_STATUS.ACTIVE },
        remainingPayments
      );
      const updatedDebt = {
        ...debt,
        remaining_balance: metrics.remaining_balance,
        paid_installments: metrics.paid_installments,
        status: metrics.effectiveStatus,
        closed_at: metrics.effectiveStatus === DEBT_STATUS.CLOSED ? debt.closed_at || nowISO() : null,
        updated_at: nowISO(),
      };
      await this.storage.put('debts', updatedDebt);
      await this._cloudUpsert('debts', [this._withUser(updatedDebt)], 'id');
    }

    return true;
  }

  async deleteDebt(debtId) {
    const existing = await this.storage.getByKey('debts', debtId);
    if (!existing) return false;

    const payments = await this.storage.getByIndex('debt_payments', 'debt_id', debtId);
    for (const pay of payments) {
      await this.storage.delete('debt_payments', pay.id);
      await this._cloudDelete('debt_payments', `id=eq.${encodeURIComponent(pay.id)}`);
    }

    await this.storage.delete('debts', debtId);
    await this._cloudDelete('debts', `id=eq.${encodeURIComponent(debtId)}`);
    return true;
  }

  // --------------------------------------------------------------------------
  // METAS DE AHORRO (ETAPA 3)
  // --------------------------------------------------------------------------

  async addSavingsGoal({
    name,
    targetAmount,
    targetDate,
    initialAmount = 0,
    description = '',
  }) {
    const cleanName = String(name ?? '').trim();
    if (!cleanName) throw new Error('Ingresa el nombre de la meta de ahorro.');

    const cleanTarget = Math.round(Number(targetAmount));
    if (!Number.isFinite(cleanTarget) || cleanTarget <= 0) {
      throw new Error('El monto objetivo debe ser mayor a $0 CLP.');
    }

    const cleanDate = String(targetDate || '').trim();
    if (!isValidISODate(cleanDate)) {
      throw new Error('Ingresa una fecha deseada válida.');
    }

    const cleanInitial = Math.round(Number(initialAmount ?? 0) || 0);
    if (!Number.isFinite(cleanInitial) || cleanInitial < 0) {
      throw new Error('El ahorro inicial no puede ser negativo.');
    }

    const status =
      cleanInitial >= cleanTarget ? SAVINGS_GOAL_STATUS.COMPLETED : SAVINGS_GOAL_STATUS.ACTIVE;
    const goal = {
      id: this.idGenerator(),
      name: cleanName,
      target_amount: cleanTarget,
      current_amount: cleanInitial,
      target_date: cleanDate,
      description: String(description ?? '').trim(),
      status,
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('savings_goals', goal);
    await this._cloudUpsert('savings_goals', [this._withUser(goal)], 'id');

    if (cleanInitial > 0) {
      const today = getTodayISO();
      const matchedPeriod = await this._findPeriodByMonthKey(today.slice(0, 7));
      const initialMovement = {
        id: this.idGenerator(),
        goal_id: goal.id,
        period_id: matchedPeriod?.id || null,
        movement_type: SAVINGS_MOVEMENT_TYPES.DEPOSIT,
        amount: cleanInitial,
        movement_date: today,
        note: 'Saldo inicial de la meta',
        created_at: nowISO(),
      };
      await this.storage.put('savings_movements', initialMovement);
      await this._cloudUpsert('savings_movements', [this._withUser(initialMovement)], 'id');
    }

    return goal;
  }

  async updateSavingsGoal(goalId, patch = {}) {
    const existing = await this.storage.getByKey('savings_goals', goalId);
    if (!existing) throw new Error('No se encontró la meta de ahorro.');

    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new Error('El nombre de la meta es obligatorio.');

    const rawTarget = patch.target_amount ?? patch.targetAmount ?? existing.target_amount;
    const targetAmount = Math.round(Number(rawTarget));
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error('El monto objetivo debe ser mayor a $0 CLP.');
    }

    const targetDate =
      patch.target_date !== undefined
        ? String(patch.target_date).trim()
        : patch.targetDate !== undefined
        ? String(patch.targetDate).trim()
        : existing.target_date;
    if (!isValidISODate(targetDate)) {
      throw new Error('La fecha objetivo no es válida.');
    }

    const movements = await this.storage.getByIndex('savings_movements', 'goal_id', goalId);
    const candidate = {
      ...existing,
      name,
      target_amount: targetAmount,
      target_date: targetDate,
      description:
        patch.description !== undefined ? String(patch.description).trim() : existing.description,
    };
    const metrics = recomputeSavingsGoalMetrics(candidate, movements);
    const updated = {
      ...candidate,
      current_amount: metrics.currentAmount,
      status: metrics.effectiveStatus,
      updated_at: nowISO(),
    };

    await this.storage.put('savings_goals', updated);
    await this._cloudUpsert('savings_goals', [this._withUser(updated)], 'id');
    return updated;
  }

  async addSavingsMovement(
    goalId,
    { movementType = SAVINGS_MOVEMENT_TYPES.DEPOSIT, amount, movementDate = getTodayISO(), note = '' } = {}
  ) {
    const goal = await this.storage.getByKey('savings_goals', goalId);
    if (!goal) throw new Error('No se encontró la meta de ahorro.');

    const cleanType =
      movementType === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL
        ? SAVINGS_MOVEMENT_TYPES.WITHDRAWAL
        : SAVINGS_MOVEMENT_TYPES.DEPOSIT;

    const cleanAmount = Math.round(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('El monto debe ser mayor a $0 CLP.');
    }

    const cleanDate = String(movementDate || getTodayISO()).trim();
    if (!isValidISODate(cleanDate)) {
      throw new Error('La fecha del movimiento no es válida.');
    }

    const existingMovements = await this.storage.getByIndex(
      'savings_movements',
      'goal_id',
      goalId
    );
    const currentMetrics = recomputeSavingsGoalMetrics(goal, existingMovements);

    if (
      cleanType === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL &&
      cleanAmount > currentMetrics.currentAmount
    ) {
      throw new Error(
        `No puedes retirar $${cleanAmount.toLocaleString('es-CL')} porque tu saldo ahorrado es de $${currentMetrics.currentAmount.toLocaleString('es-CL')}.`
      );
    }

    const matchedPeriod = await this._findPeriodByMonthKey(cleanDate.slice(0, 7));
    const movement = {
      id: this.idGenerator(),
      goal_id: goalId,
      period_id: matchedPeriod?.id || null,
      movement_type: cleanType,
      amount: cleanAmount,
      movement_date: cleanDate,
      note: String(note ?? '').trim(),
      created_at: nowISO(),
    };

    const nextMovements = [movement, ...existingMovements];
    const nextMetrics = recomputeSavingsGoalMetrics(goal, nextMovements);
    const updatedGoal = {
      ...goal,
      current_amount: nextMetrics.currentAmount,
      status: nextMetrics.effectiveStatus,
      updated_at: nowISO(),
    };

    await this.storage.put('savings_movements', movement);
    await this.storage.put('savings_goals', updatedGoal);

    await this._cloudUpsert('savings_goals', [this._withUser(updatedGoal)], 'id');
    await this._cloudUpsert('savings_movements', [this._withUser(movement)], 'id');

    return { goal: updatedGoal, movement };
  }

  async deleteSavingsMovement(movementId) {
    const movement = await this.storage.getByKey('savings_movements', movementId);
    if (!movement) return false;

    const goal = await this.storage.getByKey('savings_goals', movement.goal_id);
    const allMovements = await this.storage.getByIndex(
      'savings_movements',
      'goal_id',
      movement.goal_id
    );
    const remainingMovements = allMovements.filter((m) => m.id !== movementId);

    // Verificar que al eliminar un aporte no quede saldo negativo frente a retiros previos
    let checkDeposits = 0;
    let checkWithdrawals = 0;
    for (const m of remainingMovements) {
      if (m.movement_type === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL) checkWithdrawals += m.amount;
      else checkDeposits += m.amount;
    }
    if (checkWithdrawals > checkDeposits) {
      throw new Error('No puedes eliminar este aporte porque ya realizaste retiros con ese saldo.');
    }

    await this.storage.delete('savings_movements', movementId);
    await this._cloudDelete('savings_movements', `id=eq.${encodeURIComponent(movementId)}`);

    if (goal) {
      const nextMetrics = recomputeSavingsGoalMetrics(
        { ...goal, current_amount: 0, status: SAVINGS_GOAL_STATUS.ACTIVE },
        remainingMovements
      );
      const updatedGoal = {
        ...goal,
        current_amount: nextMetrics.currentAmount,
        status: nextMetrics.effectiveStatus,
        updated_at: nowISO(),
      };
      await this.storage.put('savings_goals', updatedGoal);
      await this._cloudUpsert('savings_goals', [this._withUser(updatedGoal)], 'id');
    }

    return true;
  }

  async deleteSavingsGoal(goalId) {
    const existing = await this.storage.getByKey('savings_goals', goalId);
    if (!existing) return false;

    const movements = await this.storage.getByIndex('savings_movements', 'goal_id', goalId);
    for (const m of movements) {
      await this.storage.delete('savings_movements', m.id);
      await this._cloudDelete('savings_movements', `id=eq.${encodeURIComponent(m.id)}`);
    }

    await this.storage.delete('savings_goals', goalId);
    await this._cloudDelete('savings_goals', `id=eq.${encodeURIComponent(goalId)}`);
    return true;
  }

  // --------------------------------------------------------------------------
  // AUTOMATIZACIÓN FINANCIERA INTELIGENTE (ETAPA 5)
  // --------------------------------------------------------------------------

  async checkDuplicateMovement(candidate = {}) {
    const [expenses, incomes] = await Promise.all([
      this.storage.getAll('expenses'),
      this.storage.getAll('incomes'),
    ]);
    return detectDuplicateMovements(candidate, { expenses, incomes });
  }

  async addRecurringRule({
    description,
    amount,
    movementType = 'expense',
    category,
    associatedAccount = 'Cuenta Corriente',
    frequency = 'monthly',
    customIntervalDays = null,
    startDate = getTodayISO(),
    endDate = null,
    isActive = true,
    autoRegister = false,
  }) {
    const cleanDesc = String(description ?? '').trim();
    if (!cleanDesc) throw new Error('Ingresa una descripción para el movimiento recurrente.');

    const cleanAmount = Math.round(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('El monto debe ser mayor a $0 CLP.');
    }

    const cleanType = movementType === 'income' ? 'income' : 'expense';
    const validCategories = cleanType === 'income' ? INCOME_CONCEPTS : EXPENSE_CATEGORIES;
    const cleanCategory = validCategories.includes(category) ? category : validCategories[0];
    const cleanAccount =
      String(associatedAccount ?? '').trim() || ASSOCIATED_ACCOUNTS[0];

    const cleanFreq = Object.keys(RECURRING_FREQUENCIES).includes(frequency)
      ? frequency
      : 'monthly';
    let cleanInterval = null;
    if (cleanFreq === 'custom') {
      cleanInterval = Math.round(Number(customIntervalDays));
      if (!Number.isFinite(cleanInterval) || cleanInterval <= 0) {
        throw new Error('Ingresa un intervalo en días mayor a 0 para la frecuencia personalizada.');
      }
    }

    const cleanStart = String(startDate || getTodayISO()).trim();
    if (!isValidISODate(cleanStart)) {
      throw new Error('La fecha de inicio no es válida.');
    }

    let cleanEnd = null;
    if (endDate !== null && endDate !== undefined && String(endDate).trim() !== '') {
      cleanEnd = String(endDate).trim();
      if (!isValidISODate(cleanEnd)) {
        throw new Error('La fecha de término no es válida.');
      }
      if (cleanEnd < cleanStart) {
        throw new Error('La fecha de término no puede ser anterior a la fecha de inicio.');
      }
    }

    const anchorDay = Number.parseInt(cleanStart.slice(8, 10), 10) || 1;
    const rule = {
      id: this.idGenerator(),
      description: cleanDesc,
      amount: cleanAmount,
      movement_type: cleanType,
      category: cleanCategory,
      associated_account: cleanAccount,
      frequency: cleanFreq,
      custom_interval_days: cleanInterval,
      anchor_day: anchorDay,
      start_date: cleanStart,
      end_date: cleanEnd,
      next_run_date: cleanStart,
      is_active: Boolean(isActive),
      auto_register: Boolean(autoRegister),
      created_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('recurring_rules', rule);
    await this._cloudUpsert('recurring_rules', [this._withUser(rule)], 'id');

    await this.processDueRecurringRules();
    return (await this.storage.getByKey('recurring_rules', rule.id)) || rule;
  }

  async updateRecurringRule(ruleId, patch = {}) {
    const existing = await this.storage.getByKey('recurring_rules', ruleId);
    if (!existing) throw new Error('No se encontró el movimiento recurrente.');

    const description =
      patch.description !== undefined ? String(patch.description).trim() : existing.description;
    if (!description) throw new Error('La descripción es obligatoria.');

    const rawAmount = patch.amount !== undefined ? patch.amount : existing.amount;
    const amount = Math.round(Number(rawAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('El monto debe ser mayor a $0 CLP.');
    }

    const movementType =
      patch.movement_type !== undefined || patch.movementType !== undefined
        ? (patch.movement_type ?? patch.movementType) === 'income'
          ? 'income'
          : 'expense'
        : existing.movement_type;

    const validCategories = movementType === 'income' ? INCOME_CONCEPTS : EXPENSE_CATEGORIES;
    const rawCat = patch.category !== undefined ? String(patch.category).trim() : existing.category;
    const category = validCategories.includes(rawCat) ? rawCat : validCategories[0];

    const associatedAccount =
      patch.associated_account !== undefined || patch.associatedAccount !== undefined
        ? String(patch.associated_account ?? patch.associatedAccount).trim() || 'Cuenta Corriente'
        : existing.associated_account;

    const frequency =
      patch.frequency !== undefined && Object.keys(RECURRING_FREQUENCIES).includes(patch.frequency)
        ? patch.frequency
        : existing.frequency;

    let customIntervalDays = existing.custom_interval_days;
    if (frequency === 'custom') {
      const rawInt = patch.custom_interval_days ?? patch.customIntervalDays ?? existing.custom_interval_days;
      customIntervalDays = Math.round(Number(rawInt));
      if (!Number.isFinite(customIntervalDays) || customIntervalDays <= 0) {
        throw new Error('El intervalo personalizado debe ser mayor a 0 días.');
      }
    } else {
      customIntervalDays = null;
    }

    const startDate =
      patch.start_date !== undefined
        ? String(patch.start_date).trim()
        : patch.startDate !== undefined
        ? String(patch.startDate).trim()
        : existing.start_date;
    if (!isValidISODate(startDate)) throw new Error('La fecha de inicio no es válida.');

    let endDate = existing.end_date;
    const rawEnd = patch.end_date !== undefined ? patch.end_date : patch.endDate;
    if (rawEnd !== undefined) {
      if (rawEnd === null || String(rawEnd).trim() === '') {
        endDate = null;
      } else {
        const cleanEnd = String(rawEnd).trim();
        if (!isValidISODate(cleanEnd)) throw new Error('La fecha de término no es válida.');
        if (cleanEnd < startDate) {
          throw new Error('La fecha de término no puede ser anterior a la de inicio.');
        }
        endDate = cleanEnd;
      }
    }

    const nextRunDate =
      patch.next_run_date !== undefined
        ? String(patch.next_run_date).trim()
        : patch.nextRunDate !== undefined
        ? String(patch.nextRunDate).trim()
        : existing.next_run_date;
    if (!isValidISODate(nextRunDate)) throw new Error('La próxima fecha de ejecución no es válida.');

    const updated = {
      ...existing,
      description,
      amount,
      movement_type: movementType,
      category,
      associated_account: associatedAccount,
      frequency,
      custom_interval_days: customIntervalDays,
      anchor_day: Number.parseInt(startDate.slice(8, 10), 10) || existing.anchor_day || 1,
      start_date: startDate,
      end_date: endDate,
      next_run_date: nextRunDate,
      is_active:
        patch.is_active !== undefined
          ? Boolean(patch.is_active)
          : patch.isActive !== undefined
          ? Boolean(patch.isActive)
          : existing.is_active,
      auto_register:
        patch.auto_register !== undefined
          ? Boolean(patch.auto_register)
          : patch.autoRegister !== undefined
          ? Boolean(patch.autoRegister)
          : existing.auto_register,
      updated_at: nowISO(),
    };

    await this.storage.put('recurring_rules', updated);
    await this._cloudUpsert('recurring_rules', [this._withUser(updated)], 'id');
    return updated;
  }

  async deleteRecurringRule(ruleId) {
    const existing = await this.storage.getByKey('recurring_rules', ruleId);
    if (!existing) return false;

    const occs = await this.storage.getByIndex('recurring_occurrences', 'rule_id', ruleId);
    for (const occ of occs) {
      await this.storage.delete('recurring_occurrences', occ.id);
      await this._cloudDelete('recurring_occurrences', `id=eq.${encodeURIComponent(occ.id)}`);
    }

    await this.storage.delete('recurring_rules', ruleId);
    await this._cloudDelete('recurring_rules', `id=eq.${encodeURIComponent(ruleId)}`);
    return true;
  }

  async processDueRecurringRules({ referenceDate = getTodayISO() } = {}) {
    const [rules, existingOccurrences] = await Promise.all([
      this.storage.getAll('recurring_rules'),
      this.storage.getAll('recurring_occurrences'),
    ]);

    const createdOccurrences = [];
    for (const rule of rules) {
      if (rule.is_active === false) continue;
      if (!rule.next_run_date || rule.next_run_date > referenceDate) continue;

      const { newOccurrences, nextRunDate } = generateOccurrencesForRule({
        rule,
        existingOccurrences: [...existingOccurrences, ...createdOccurrences],
        upToDateISO: referenceDate,
        idGenerator: () => this.idGenerator(),
      });

      if (newOccurrences.length > 0) {
        for (const occ of newOccurrences) {
          if (rule.auto_register) {
            const record = await this._materializeOccurrence(occ);
            occ.status = 'confirmed';
            occ.linked_record_id = record.id;
            occ.confirmed_at = nowISO();
          }
          await this.storage.put('recurring_occurrences', occ);
          await this._cloudUpsert('recurring_occurrences', [this._withUser(occ)], 'id');
          createdOccurrences.push(occ);
        }
      }

      if (nextRunDate && nextRunDate !== rule.next_run_date) {
        const updatedRule = { ...rule, next_run_date: nextRunDate, updated_at: nowISO() };
        await this.storage.put('recurring_rules', updatedRule);
        await this._cloudUpsert('recurring_rules', [this._withUser(updatedRule)], 'id');
      }
    }

    return createdOccurrences;
  }

  async _materializeOccurrence(occ, { amount, date, associatedAccount } = {}) {
    const finalAmount = Math.round(Number(amount ?? occ.amount));
    const finalDate = String(date || occ.scheduled_date || getTodayISO()).trim();
    const finalAccount = String(associatedAccount || occ.associated_account || 'Cuenta Corriente').trim();

    if (occ.movement_type === 'income') {
      const targetPeriod = await this._resolvePeriodForDate(finalDate);
      return this.addIncome({
        periodId: targetPeriod.id,
        concept: occ.category,
        amount: finalAmount,
        incomeDate: finalDate,
        description: `${occ.description} (${finalAccount})`,
      });
    }

    return this.addExpense({
      expenseDate: finalDate,
      description: occ.description,
      category: occ.category,
      amount: finalAmount,
      paymentMethod: mapAccountToPaymentMethod(finalAccount),
    });
  }

  async confirmRecurringOccurrence(
    occurrenceId,
    { amount = null, date = null, associatedAccount = null } = {}
  ) {
    const occ = await this.storage.getByKey('recurring_occurrences', occurrenceId);
    if (!occ) throw new Error('No se encontró la ocurrencia recurrente.');
    if (occ.status === 'confirmed') {
      throw new Error('Este movimiento recurrente ya fue confirmado anteriormente.');
    }

    const finalAmount =
      amount !== null && amount !== undefined ? Math.round(Number(amount)) : occ.amount;
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      throw new Error('El monto a confirmar debe ser mayor a $0 CLP.');
    }
    const finalDate = String(date || occ.scheduled_date).trim();
    if (!isValidISODate(finalDate)) {
      throw new Error('La fecha de confirmación no es válida.');
    }
    const finalAccount = associatedAccount || occ.associated_account || 'Cuenta Corriente';

    const createdRecord = await this._materializeOccurrence(occ, {
      amount: finalAmount,
      date: finalDate,
      associatedAccount: finalAccount,
    });

    const updatedOcc = {
      ...occ,
      amount: finalAmount,
      scheduled_date: finalDate,
      associated_account: finalAccount,
      status: 'confirmed',
      linked_record_id: createdRecord.id,
      confirmed_at: nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('recurring_occurrences', updatedOcc);
    await this._cloudUpsert('recurring_occurrences', [this._withUser(updatedOcc)], 'id');
    return { occurrence: updatedOcc, record: createdRecord };
  }

  async skipRecurringOccurrence(occurrenceId) {
    const occ = await this.storage.getByKey('recurring_occurrences', occurrenceId);
    if (!occ) throw new Error('No se encontró la ocurrencia.');
    if (occ.status === 'confirmed') {
      throw new Error('No puedes omitir una ocurrencia que ya fue confirmada.');
    }
    const updated = {
      ...occ,
      status: 'skipped',
      updated_at: nowISO(),
    };
    await this.storage.put('recurring_occurrences', updated);
    await this._cloudUpsert('recurring_occurrences', [this._withUser(updated)], 'id');
    return updated;
  }

  async generateMonthlyClosure(periodId, { isAutoGenerated = false, referenceDate = getTodayISO() } = {}) {
    const period = await this.storage.getByKey('financial_periods', periodId);
    if (!period) throw new Error('No se encontró el período para cerrar.');

    const [
      periods,
      allIncomes,
      allExpenses,
      allBills,
      allBudgets,
      debts,
      debtPayments,
      savingsGoals,
      savingsMovements,
      existingClosures,
    ] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('incomes'),
      this.storage.getAll('expenses'),
      this.storage.getAll('bill_instances'),
      this.storage.getAll('category_budgets'),
      this.storage.getAll('debts'),
      this.storage.getAll('debt_payments'),
      this.storage.getAll('savings_goals'),
      this.storage.getAll('savings_movements'),
      this.storage.getAll('monthly_closures'),
    ]);

    const snapshot = buildMonthlyClosureSnapshot({
      period,
      periods,
      allIncomes,
      allExpenses,
      allBills,
      allBudgets,
      debts,
      debtPayments,
      savingsGoals,
      savingsMovements,
      referenceDate,
    });

    const existing = existingClosures.find((c) => c.month_key === period.month_key);
    const record = {
      id: existing?.id || this.idGenerator(),
      period_id: period.id,
      month_key: period.month_key,
      label: period.label,
      is_auto_generated: existing ? existing.is_auto_generated : Boolean(isAutoGenerated),
      snapshot,
      closed_at: nowISO(),
      created_at: existing?.created_at || nowISO(),
      updated_at: nowISO(),
    };

    await this.storage.put('monthly_closures', record);
    await this._cloudUpsert('monthly_closures', [this._withUser(record)], 'id');
    return record;
  }

  async ensurePastMonthClosures({ referenceDate = getTodayISO() } = {}) {
    const currentMk = String(referenceDate || getTodayISO()).slice(0, 7);
    const [periods, closures] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('monthly_closures'),
    ]);
    const existingKeys = new Set(closures.map((c) => c.month_key));
    const generated = [];

    for (const p of periods) {
      if (p.month_key < currentMk && !existingKeys.has(p.month_key)) {
        const c = await this.generateMonthlyClosure(p.id, {
          isAutoGenerated: true,
          referenceDate,
        });
        generated.push(c);
      }
    }
    return generated;
  }

  async saveReminderPreferences(patch = {}) {
    const existingAll = await this.storage.getAll('reminder_preferences');
    const existing = existingAll[0] || null;
    const record = {
      ...DEFAULT_REMINDER_PREFERENCES,
      ...(existing || {}),
      ...patch,
      id: existing?.id || this.idGenerator(),
      created_at: existing?.created_at || nowISO(),
      updated_at: nowISO(),
    };
    await this.storage.put('reminder_preferences', record);
    await this._cloudUpsert('reminder_preferences', [this._withUser(record)], 'id');
    return record;
  }

  // --------------------------------------------------------------------------
  // ASISTENTE FINANCIERO — HISTORIAL DE CONVERSACIONES (SOLO LECTURA FINANCIERA)
  // --------------------------------------------------------------------------

  async createAssistantConversation({ title = 'Nueva consulta financiera' } = {}) {
    const cleanTitle = String(title ?? '').trim().slice(0, 120) || 'Nueva consulta financiera';
    const ts = nowISO();
    const record = {
      id: this.idGenerator(),
      title: cleanTitle,
      created_at: ts,
      updated_at: ts,
    };
    await this.storage.put('assistant_conversations', record);
    await this._cloudUpsert('assistant_conversations', [this._withUser(record)], 'id');
    return record;
  }

  async appendAssistantExchange({
    conversationId = null,
    userText,
    assistantReply,
  } = {}) {
    const cleanUserText = String(userText ?? '').trim();
    if (!cleanUserText) {
      throw new Error('Escribe una pregunta para consultar al asistente.');
    }

    let conversation = conversationId
      ? await this.storage.getByKey('assistant_conversations', conversationId)
      : null;

    const ts = nowISO();
    if (!conversation) {
      conversation = {
        id: this.idGenerator(),
        title: cleanUserText.slice(0, 72),
        created_at: ts,
        updated_at: ts,
      };
    } else {
      conversation = {
        ...conversation,
        title:
          conversation.title === 'Nueva consulta financiera'
            ? cleanUserText.slice(0, 72)
            : conversation.title,
        updated_at: ts,
      };
    }

    const userMsg = {
      id: this.idGenerator(),
      conversation_id: conversation.id,
      role: 'user',
      content: cleanUserText.slice(0, 4000),
      intent: assistantReply?.intent || null,
      character_state: null,
      metadata: {},
      created_at: ts,
      updated_at: ts,
    };

    const replyTs = new Date(Date.now() + 1).toISOString();
    const assistantMsg = {
      id: this.idGenerator(),
      conversation_id: conversation.id,
      role: 'assistant',
      content: String(assistantReply?.summaryText || 'Sin respuesta generada.').slice(0, 4000),
      intent: assistantReply?.intent || null,
      character_state: assistantReply?.characterState || 'idle',
      metadata: {
        title: assistantReply?.title || null,
        metrics: assistantReply?.metrics || [],
        details: assistantReply?.details || [],
        dataSources: assistantReply?.dataSources || [],
        missingDataNote: assistantReply?.missingDataNote || null,
        chartSpec: assistantReply?.chartSpec || null,
        simulation: assistantReply?.simulation || null,
        readOnly: true,
      },
      created_at: replyTs,
      updated_at: replyTs,
    };

    await this.storage.put('assistant_conversations', conversation);
    await this.storage.put('assistant_messages', userMsg);
    await this.storage.put('assistant_messages', assistantMsg);

    await this._cloudUpsert('assistant_conversations', [this._withUser(conversation)], 'id');
    await this._cloudUpsert(
      'assistant_messages',
      [this._withUser(userMsg), this._withUser(assistantMsg)],
      'id'
    );

    return { conversation, userMsg, assistantMsg };
  }

  async deleteAssistantConversation(conversationId) {
    const existing = await this.storage.getByKey('assistant_conversations', conversationId);
    if (!existing) return false;

    const msgs = await this.storage.getByIndex(
      'assistant_messages',
      'conversation_id',
      conversationId
    );
    for (const m of msgs) {
      await this.storage.delete('assistant_messages', m.id);
    }
    await this.storage.delete('assistant_conversations', conversationId);
    if (this._isCloudReady) {
      await this._cloudDelete(
        'assistant_conversations',
        `id=eq.${encodeURIComponent(conversationId)}`
      );
    }
    return true;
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

    let stage3SchemaMissing = false;
    let cloudDebts = [];
    let cloudDebtPayments = [];
    let cloudSavingsGoals = [];
    let cloudSavingsMovements = [];
    try {
      [cloudDebts, cloudDebtPayments, cloudSavingsGoals, cloudSavingsMovements] =
        await Promise.all([
          this.supabase.select('debts', `${filter}`),
          this.supabase.select('debt_payments', `${filter}`),
          this.supabase.select('savings_goals', `${filter}`),
          this.supabase.select('savings_movements', `${filter}`),
        ]);
    } catch (err) {
      if (err.status === 404 || /PGRST205|does not exist|not found/i.test(err.message)) {
        stage3SchemaMissing = true;
      } else {
        throw err;
      }
    }

    let stage5SchemaMissing = false;
    let cloudRecurringRules = [];
    let cloudRecurringOccurrences = [];
    let cloudMonthlyClosures = [];
    let cloudReminderPrefs = [];
    try {
      [
        cloudRecurringRules,
        cloudRecurringOccurrences,
        cloudMonthlyClosures,
        cloudReminderPrefs,
      ] = await Promise.all([
        this.supabase.select('recurring_rules', `${filter}`),
        this.supabase.select('recurring_occurrences', `${filter}`),
        this.supabase.select('monthly_closures', `${filter}`),
        this.supabase.select('reminder_preferences', `${filter}`),
      ]);
    } catch (err) {
      if (err.status === 404 || /PGRST205|does not exist|not found/i.test(err.message)) {
        stage5SchemaMissing = true;
      } else {
        throw err;
      }
    }

    let stage7SchemaMissing = false;
    let cloudAssistantConversations = [];
    let cloudAssistantMessages = [];
    try {
      [cloudAssistantConversations, cloudAssistantMessages] = await Promise.all([
        this.supabase.select('assistant_conversations', `${filter}`),
        this.supabase.select('assistant_messages', `${filter}`),
      ]);
    } catch (err) {
      if (err.status === 404 || /PGRST205|does not exist|not found/i.test(err.message)) {
        stage7SchemaMissing = true;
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
    const localDebts = await this.storage.getAll('debts');
    const localDebtPayments = await this.storage.getAll('debt_payments');
    const localSavingsGoals = await this.storage.getAll('savings_goals');
    const localSavingsMovements = await this.storage.getAll('savings_movements');
    const localRecurringRules = await this.storage.getAll('recurring_rules');
    const localRecurringOccurrences = await this.storage.getAll('recurring_occurrences');
    const localMonthlyClosures = await this.storage.getAll('monthly_closures');
    const localReminderPrefs = await this.storage.getAll('reminder_preferences');
    const localAssistantConversations = await this.storage.getAll('assistant_conversations');
    const localAssistantMessages = await this.storage.getAll('assistant_messages');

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
      if (!stage3SchemaMissing) {
        if (localDebts.length) {
          await this.supabase.upsert(
            'debts',
            localDebts.map((d) => this._withUser(d)),
            { onConflict: 'id' }
          );
        }
        if (localDebtPayments.length) {
          await this.supabase.upsert(
            'debt_payments',
            localDebtPayments.map((dp) => this._withUser(dp)),
            { onConflict: 'id' }
          );
        }
        if (localSavingsGoals.length) {
          await this.supabase.upsert(
            'savings_goals',
            localSavingsGoals.map((g) => this._withUser(g)),
            { onConflict: 'id' }
          );
        }
        if (localSavingsMovements.length) {
          await this.supabase.upsert(
            'savings_movements',
            localSavingsMovements.map((sm) => this._withUser(sm)),
            { onConflict: 'id' }
          );
        }
        await this.storage.put('meta', { key: 'stage3_cloud_seeded', value: true });
      }
      if (!stage5SchemaMissing) {
        if (localRecurringRules.length) {
          await this.supabase.upsert(
            'recurring_rules',
            localRecurringRules.map((r) => this._withUser(r)),
            { onConflict: 'id' }
          );
        }
        if (localRecurringOccurrences.length) {
          await this.supabase.upsert(
            'recurring_occurrences',
            localRecurringOccurrences.map((o) => this._withUser(o)),
            { onConflict: 'id' }
          );
        }
        if (localMonthlyClosures.length) {
          await this.supabase.upsert(
            'monthly_closures',
            localMonthlyClosures.map((c) => this._withUser(c)),
            { onConflict: 'id' }
          );
        }
        if (localReminderPrefs.length) {
          await this.supabase.upsert(
            'reminder_preferences',
            localReminderPrefs.map((rp) => this._withUser(rp)),
            { onConflict: 'id' }
          );
        }
        await this.storage.put('meta', { key: 'stage5_cloud_seeded', value: true });
      }
      if (!stage7SchemaMissing) {
        if (localAssistantConversations.length) {
          await this.supabase.upsert(
            'assistant_conversations',
            localAssistantConversations.map((c) => this._withUser(c)),
            { onConflict: 'id' }
          );
        }
        if (localAssistantMessages.length) {
          await this.supabase.upsert(
            'assistant_messages',
            localAssistantMessages.map((m) => this._withUser(m)),
            { onConflict: 'id' }
          );
        }
        await this.storage.put('meta', { key: 'stage7_cloud_seeded', value: true });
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

      if (!stage3SchemaMissing) {
        const stage3SeededMeta = await this.storage.getByKey('meta', 'stage3_cloud_seeded');
        const cloudStage3Empty =
          cloudDebts.length === 0 &&
          cloudDebtPayments.length === 0 &&
          cloudSavingsGoals.length === 0 &&
          cloudSavingsMovements.length === 0;
        const localHasStage3 =
          localDebts.length > 0 ||
          localDebtPayments.length > 0 ||
          localSavingsGoals.length > 0 ||
          localSavingsMovements.length > 0;

        if (cloudStage3Empty && localHasStage3 && !stage3SeededMeta?.value) {
          if (localDebts.length) {
            await this.supabase.upsert(
              'debts',
              localDebts.map((d) => this._withUser(d)),
              { onConflict: 'id' }
            );
          }
          if (localDebtPayments.length) {
            await this.supabase.upsert(
              'debt_payments',
              localDebtPayments.map((dp) => this._withUser(dp)),
              { onConflict: 'id' }
            );
          }
          if (localSavingsGoals.length) {
            await this.supabase.upsert(
              'savings_goals',
              localSavingsGoals.map((g) => this._withUser(g)),
              { onConflict: 'id' }
            );
          }
          if (localSavingsMovements.length) {
            await this.supabase.upsert(
              'savings_movements',
              localSavingsMovements.map((sm) => this._withUser(sm)),
              { onConflict: 'id' }
            );
          }
        } else {
          await this.storage.clearStore('debt_payments');
          await this.storage.clearStore('debts');
          await this.storage.clearStore('savings_movements');
          await this.storage.clearStore('savings_goals');

          await this.storage.putMany('debts', cloudDebts);
          await this.storage.putMany('debt_payments', cloudDebtPayments);
          await this.storage.putMany('savings_goals', cloudSavingsGoals);
          await this.storage.putMany('savings_movements', cloudSavingsMovements);
        }
        await this.storage.put('meta', { key: 'stage3_cloud_seeded', value: true });
      }

      if (!stage5SchemaMissing) {
        const stage5SeededMeta = await this.storage.getByKey('meta', 'stage5_cloud_seeded');
        const cloudStage5Empty =
          cloudRecurringRules.length === 0 &&
          cloudRecurringOccurrences.length === 0 &&
          cloudMonthlyClosures.length === 0 &&
          cloudReminderPrefs.length === 0;
        const localHasStage5 =
          localRecurringRules.length > 0 ||
          localRecurringOccurrences.length > 0 ||
          localMonthlyClosures.length > 0 ||
          localReminderPrefs.length > 0;

        if (cloudStage5Empty && localHasStage5 && !stage5SeededMeta?.value) {
          if (localRecurringRules.length) {
            await this.supabase.upsert(
              'recurring_rules',
              localRecurringRules.map((r) => this._withUser(r)),
              { onConflict: 'id' }
            );
          }
          if (localRecurringOccurrences.length) {
            await this.supabase.upsert(
              'recurring_occurrences',
              localRecurringOccurrences.map((o) => this._withUser(o)),
              { onConflict: 'id' }
            );
          }
          if (localMonthlyClosures.length) {
            await this.supabase.upsert(
              'monthly_closures',
              localMonthlyClosures.map((c) => this._withUser(c)),
              { onConflict: 'id' }
            );
          }
          if (localReminderPrefs.length) {
            await this.supabase.upsert(
              'reminder_preferences',
              localReminderPrefs.map((rp) => this._withUser(rp)),
              { onConflict: 'id' }
            );
          }
        } else {
          await this.storage.clearStore('recurring_occurrences');
          await this.storage.clearStore('recurring_rules');
          await this.storage.clearStore('monthly_closures');
          await this.storage.clearStore('reminder_preferences');

          await this.storage.putMany('recurring_rules', cloudRecurringRules);
          await this.storage.putMany('recurring_occurrences', cloudRecurringOccurrences);
          await this.storage.putMany('monthly_closures', cloudMonthlyClosures);
          await this.storage.putMany('reminder_preferences', cloudReminderPrefs);
        }
        await this.storage.put('meta', { key: 'stage5_cloud_seeded', value: true });
      }

      if (!stage7SchemaMissing) {
        const stage7SeededMeta = await this.storage.getByKey('meta', 'stage7_cloud_seeded');
        const cloudStage7Empty =
          cloudAssistantConversations.length === 0 && cloudAssistantMessages.length === 0;
        const localHasStage7 =
          localAssistantConversations.length > 0 || localAssistantMessages.length > 0;

        if (cloudStage7Empty && localHasStage7 && !stage7SeededMeta?.value) {
          if (localAssistantConversations.length) {
            await this.supabase.upsert(
              'assistant_conversations',
              localAssistantConversations.map((c) => this._withUser(c)),
              { onConflict: 'id' }
            );
          }
          if (localAssistantMessages.length) {
            await this.supabase.upsert(
              'assistant_messages',
              localAssistantMessages.map((m) => this._withUser(m)),
              { onConflict: 'id' }
            );
          }
        } else {
          await this.storage.clearStore('assistant_messages');
          await this.storage.clearStore('assistant_conversations');

          await this.storage.putMany('assistant_conversations', cloudAssistantConversations);
          await this.storage.putMany('assistant_messages', cloudAssistantMessages);
        }
        await this.storage.put('meta', { key: 'stage7_cloud_seeded', value: true });
      }

      const activeMeta = await this.storage.getByKey('meta', 'active_period_id');
      if (!cloudPeriods.some((p) => p.id === activeMeta?.value)) {
        await this.storage.put('meta', { key: 'active_period_id', value: cloudPeriods[0].id });
      }
    }

    const missingErrors = [];
    if (stage2SchemaMissing) {
      missingErrors.push('Falta ejecutar supabase/stage2_expenses_budgets.sql');
    }
    if (stage3SchemaMissing) {
      missingErrors.push('Falta ejecutar supabase/stage3_planning_modules.sql');
    }
    if (stage5SchemaMissing) {
      missingErrors.push('Falta ejecutar supabase/stage5_automation.sql');
    }
    if (stage7SchemaMissing) {
      missingErrors.push('Falta ejecutar supabase/stage7_assistant.sql');
    }

    this._lastSyncAt = nowISO();
    this._lastSyncError =
      missingErrors.length > 0 ? `${missingErrors.join(' y ')} en Supabase.` : null;
    return this.getState();
  }

  async exportBackupJSON() {
    const [
      periods,
      templates,
      incomes,
      expenses,
      budgets,
      bills,
      payments,
      debts,
      debtPayments,
      savingsGoals,
      savingsMovements,
      recurringRules,
      recurringOccurrences,
      monthlyClosures,
      reminderPreferences,
      assistantConversations,
      assistantMessages,
    ] = await Promise.all([
      this.storage.getAll('financial_periods'),
      this.storage.getAll('bill_templates'),
      this.storage.getAll('incomes'),
      this.storage.getAll('expenses'),
      this.storage.getAll('category_budgets'),
      this.storage.getAll('bill_instances'),
      this.storage.getAll('bill_payments'),
      this.storage.getAll('debts'),
      this.storage.getAll('debt_payments'),
      this.storage.getAll('savings_goals'),
      this.storage.getAll('savings_movements'),
      this.storage.getAll('recurring_rules'),
      this.storage.getAll('recurring_occurrences'),
      this.storage.getAll('monthly_closures'),
      this.storage.getAll('reminder_preferences'),
      this.storage.getAll('assistant_conversations'),
      this.storage.getAll('assistant_messages'),
    ]);
    return JSON.stringify(
      {
        app: 'mi-control-financiero',
        stage: 7,
        exported_at: nowISO(),
        financial_periods: periods,
        bill_templates: templates,
        incomes,
        expenses,
        category_budgets: budgets,
        bill_instances: bills,
        bill_payments: payments,
        debts,
        debt_payments: debtPayments,
        savings_goals: savingsGoals,
        savings_movements: savingsMovements,
        recurring_rules: recurringRules,
        recurring_occurrences: recurringOccurrences,
        monthly_closures: monthlyClosures,
        reminder_preferences: reminderPreferences,
        assistant_conversations: assistantConversations,
        assistant_messages: assistantMessages,
      },
      null,
      2
    );
  }
}
