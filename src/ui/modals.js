import { formatCLP, formatCLPNumber, parseCLP } from '../domain/currency.js';
import {
  buildDueDateForMonth,
  formatDateCL,
  getDefaultDateForMonth,
  getNextMonthKey,
  getTodayISO,
} from '../domain/dates.js';
import {
  ASSOCIATED_ACCOUNTS,
  RECURRING_FREQUENCIES,
  getSuggestedCategories,
  mapAccountToPaymentMethod,
} from '../domain/automation.js';
import {
  BILL_CATEGORIES,
  BILL_TYPES,
  DEBT_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  PAYMENT_METHODS,
  SAVINGS_MOVEMENT_TYPES,
} from '../domain/finance.js';
import { escapeHtml } from './utils.js';

function getModalRoot() {
  return document.getElementById('modal-root');
}

export function closeModal() {
  const root = getModalRoot();
  if (!root) return;
  root.hidden = true;
  root.innerHTML = '';
}

function openModalShell({ title, bodyHtml }) {
  const root = getModalRoot();
  if (!root) return null;
  root.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-header">
        <h2 id="modal-title" class="modal-title">${escapeHtml(title)}</h2>
        <button type="button" class="modal-close" data-modal-close aria-label="Cerrar">&times;</button>
      </div>
      ${bodyHtml}
    </div>
  `;
  root.hidden = false;

  root.onclick = (event) => {
    if (event.target === root || event.target.closest('[data-modal-close]')) {
      closeModal();
    }
  };

  return root;
}

function renderDuplicateWarningHtml(matches = []) {
  if (!matches.length) return '';
  return `
    <p class="alert-title">Posible movimiento duplicado detectado (${matches.length})</p>
    <p class="alert-text">
      ${matches
        .slice(0, 3)
        .map(
          (m) =>
            `• ${formatDateCL(m.date)} — ${escapeHtml(m.description)} (${formatCLP(m.amount)}, ${escapeHtml(m.reason)})`
        )
        .join('<br/>')}
    </p>
    <p class="field-hint">Si efectivamente corresponde a un movimiento distinto, vuelve a pulsar para confirmar.</p>
  `;
}

export function openIncomeModal({ activePeriod, income = null, checkDuplicate = null, onSubmit }) {
  const isEdit = Boolean(income);
  const defaultDate = income?.income_date || getDefaultDateForMonth(activePeriod.month_key);

  const root = openModalShell({
    title: isEdit ? 'Editar ingreso' : 'Registrar ingreso',
    bodyHtml: `
      <form id="income-form" class="form-stack">
        <div class="field">
          <label for="income-concept">Categoría / Concepto</label>
          <select id="income-concept" name="concept" required>
            ${INCOME_CONCEPTS.map(
              (concept) => `
              <option value="${escapeHtml(concept)}" ${
                (income?.concept || INCOME_CONCEPTS[0]) === concept ? 'selected' : ''
              }>${escapeHtml(concept)}</option>
            `
            ).join('')}
          </select>
        </div>

        <div class="field">
          <label for="income-amount">Monto (CLP)</label>
          <input
            id="income-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 1.300.000"
            value="${income ? escapeHtml(formatCLPNumber(income.amount)) : ''}"
            required
          />
          <p class="field-hint">Ingresa un monto entero en pesos chilenos (sin decimales).</p>
        </div>

        <div class="field">
          <label for="income-date">Fecha</label>
          <input
            id="income-date"
            name="income_date"
            type="date"
            value="${escapeHtml(defaultDate)}"
            required
          />
        </div>

        <div class="field">
          <label for="income-description">Descripción (opcional)</label>
          <textarea
            id="income-description"
            name="description"
            placeholder="Ej: Sueldo líquido mes actual, turnos extras..."
          >${escapeHtml(income?.description || '')}</textarea>
        </div>

        <div id="modal-duplicate-warning" class="alert-banner is-warning" data-testid="duplicate-warning-banner" hidden></div>
        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-income">
          ${isEdit ? 'Guardar cambios' : 'Agregar ingreso'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#income-form');
  const errBox = root.querySelector('#modal-form-error');
  const dupBox = root.querySelector('#modal-duplicate-warning');
  const submitBtn = root.querySelector('[data-testid="submit-income"]');
  let duplicateConfirmedKey = null;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;

    const payload = {
      concept: data.get('concept'),
      amount: parsedAmount,
      incomeDate: data.get('income_date'),
      description: data.get('description'),
    };
    const key = JSON.stringify(payload);

    if (checkDuplicate && !isEdit && duplicateConfirmedKey !== key) {
      const matches = await checkDuplicate({
        movementType: 'income',
        amount: parsedAmount,
        date: payload.incomeDate,
        category: payload.concept,
        description: payload.description || payload.concept,
      });
      if (matches.length > 0) {
        duplicateConfirmedKey = key;
        dupBox.innerHTML = renderDuplicateWarningHtml(matches);
        dupBox.hidden = false;
        submitBtn.textContent = 'Guardar de todas formas';
        return;
      }
    }

    submitBtn.disabled = true;
    try {
      await onSubmit(payload);
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el ingreso.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openBillModal({ activePeriod, bill = null, onSubmit }) {
  const isEdit = Boolean(bill);
  const defaultDueDate =
    bill?.due_date || buildDueDateForMonth(activePeriod.month_key, 10);
  const currentCategory = bill?.category || BILL_CATEGORIES[0];
  const currentType = bill?.bill_type || BILL_TYPES.FIXED;
  const isRecurring = bill ? Boolean(bill.is_recurring) : true;

  const root = openModalShell({
    title: isEdit ? 'Editar cuenta' : 'Nueva cuenta mensual',
    bodyHtml: `
      <form id="bill-form" class="form-stack">
        <div class="field">
          <label for="bill-name">Nombre de la cuenta</label>
          <input
            id="bill-name"
            name="name"
            type="text"
            placeholder="Ej: Dividendo, Luz, Pensión..."
            value="${escapeHtml(bill?.name || '')}"
            required
          />
        </div>

        <div class="field">
          <label for="bill-budget">Monto presupuestado (CLP)</label>
          <input
            id="bill-budget"
            name="budgeted_amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 150.000 (puede ser 0 si varía)"
            value="${bill !== null ? escapeHtml(formatCLPNumber(bill.budgeted_amount)) : ''}"
            required
          />
        </div>

        <div class="field">
          <label for="bill-due-date">Fecha de vencimiento</label>
          <input
            id="bill-due-date"
            name="due_date"
            type="date"
            value="${escapeHtml(defaultDueDate)}"
            required
          />
        </div>

        <div class="field">
          <label for="bill-category">Categoría</label>
          <select id="bill-category" name="category">
            ${BILL_CATEGORIES.map(
              (cat) => `
              <option value="${escapeHtml(cat)}" ${
                currentCategory === cat ? 'selected' : ''
              }>${escapeHtml(cat)}</option>
            `
            ).join('')}
          </select>
        </div>

        <div class="field">
          <label for="bill-type">Tipo de cuenta</label>
          <select id="bill-type" name="bill_type">
            <option value="fixed" ${currentType === 'fixed' ? 'selected' : ''}>Fija</option>
            <option value="variable" ${currentType === 'variable' ? 'selected' : ''}>Variable</option>
          </select>
        </div>

        <label class="checkbox-row">
          <input id="bill-recurring" name="is_recurring" type="checkbox" ${isRecurring ? 'checked' : ''} />
          <span>Repetición mensual activada</span>
        </label>

        ${
          isEdit && bill?.template_id
            ? `
          <label class="checkbox-row">
            <input id="bill-update-template" name="update_template" type="checkbox" />
            <span>Aplicar también a la plantilla para próximos meses (no cambia meses anteriores)</span>
          </label>
        `
            : ''
        }

        <div class="field">
          <label for="bill-description">Descripción (opcional)</label>
          <textarea
            id="bill-description"
            name="description"
            placeholder="Notas o número de cliente..."
          >${escapeHtml(bill?.description || '')}</textarea>
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-bill">
          ${isEdit ? 'Guardar cuenta' : 'Crear cuenta'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#bill-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-bill"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedBudget = parseCLP(data.get('budgeted_amount'), { allowZero: true });
    if (parsedBudget === null) {
      errBox.textContent = 'Ingresa un monto presupuestado válido (0 o mayor).';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit(
        {
          name: data.get('name'),
          budgetedAmount: parsedBudget,
          dueDate: data.get('due_date'),
          category: data.get('category'),
          billType: data.get('bill_type'),
          isRecurring: form.querySelector('#bill-recurring').checked,
          description: data.get('description'),
        },
        {
          updateTemplate: Boolean(form.querySelector('#bill-update-template')?.checked),
        }
      );
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar la cuenta.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openPayBillModal({ bill, onSubmit }) {
  const isEditingPayment = bill.status === 'paid';
  const defaultAmount =
    bill.paid_amount !== null && bill.paid_amount !== undefined
      ? bill.paid_amount
      : bill.budgeted_amount;
  const defaultDate = bill.paid_date || getTodayISO();

  const root = openModalShell({
    title: isEditingPayment ? 'Editar pago registrado' : 'Registrar pago de cuenta',
    bodyHtml: `
      <form id="pay-bill-form" class="form-stack">
        <div class="card" style="padding: 12px; background: var(--surface-muted);">
          <div class="item-top">
            <div>
              <strong>${escapeHtml(bill.name)}</strong>
              <div class="item-meta">Vencimiento: ${formatDateCL(bill.due_date)}</div>
            </div>
            <div class="tabular" style="text-align: right;">
              <small style="display: block; color: var(--text-soft);">Presupuestado</small>
              <strong>${formatCLP(bill.budgeted_amount)}</strong>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="pay-amount">Monto realmente pagado (CLP)</label>
          <input
            id="pay-amount"
            name="paid_amount"
            type="text"
            inputmode="numeric"
            value="${escapeHtml(formatCLPNumber(defaultAmount))}"
            required
          />
          <p class="field-hint">Puedes ingresar un monto distinto al presupuestado si la boleta varió.</p>
        </div>

        <div class="field">
          <label for="pay-date">Fecha de pago</label>
          <input
            id="pay-date"
            name="paid_date"
            type="date"
            value="${escapeHtml(defaultDate)}"
            required
          />
        </div>

        <div class="field">
          <label for="pay-note">Nota del movimiento (opcional)</label>
          <input
            id="pay-note"
            name="note"
            type="text"
            placeholder="Ej: Pagado por transferencia o Webpay"
          />
        </div>

        <p class="field-hint">
          La cuenta dejará de estar pendiente y pasará a pagada sin duplicar su descuento sobre tu dinero disponible.
        </p>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-success btn-block" type="submit" data-testid="submit-payment">
          ${isEditingPayment ? 'Actualizar pago' : 'Confirmar pago'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#pay-bill-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-payment"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsed = parseCLP(data.get('paid_amount'), { allowZero: true });
    if (parsed === null) {
      errBox.textContent = 'Ingresa un monto pagado válido (0 o mayor).';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        paidAmount: parsed,
        paidDate: data.get('paid_date'),
        note: data.get('note'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo registrar el pago.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openMonthModal({
  periods,
  activePeriod,
  onSelectPeriod,
  onCreatePeriod,
}) {
  const newestMonthKey = periods[0]?.month_key || activePeriod?.month_key;
  const suggestedNextMonth = getNextMonthKey(newestMonthKey);

  const root = openModalShell({
    title: 'Períodos mensuales',
    bodyHtml: `
      <div class="form-stack">
        <div>
          <h3 style="margin: 0 0 8px; font-size: 0.95rem;">Cambiar de mes</h3>
          <div class="item-list">
            ${periods
              .map(
                (p) => `
              <button
                type="button"
                class="btn ${p.id === activePeriod?.id ? 'btn-primary' : 'btn-secondary'} btn-sm"
                data-select-period="${escapeHtml(p.id)}"
              >
                ${escapeHtml(p.label)} ${p.id === activePeriod?.id ? '(Activo)' : ''}
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <hr style="border: none; border-top: 1px solid var(--border); width: 100%; margin: 4px 0;" />

        <form id="new-month-form" class="form-stack">
          <h3 style="margin: 0; font-size: 0.95rem;">Crear nuevo mes</h3>
          <div class="field">
            <label for="new-month-key">Mes a crear</label>
            <input
              id="new-month-key"
              name="month_key"
              type="month"
              value="${escapeHtml(suggestedNextMonth)}"
              required
            />
          </div>
          <label class="checkbox-row">
            <input id="generate-recurring" type="checkbox" checked />
            <span>Generar cuentas desde plantillas recurrentes</span>
          </label>
          <p class="field-hint">
            Los ingresos del nuevo mes comenzarán vacíos ($0 CLP) y los meses anteriores permanecerán intactos.
          </p>
          <button class="btn btn-primary btn-block" type="submit" data-testid="submit-new-month">
            Crear nuevo mes
          </button>
        </form>
      </div>
    `,
  });

  root.querySelectorAll('[data-select-period]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await onSelectPeriod(btn.dataset.selectPeriod);
      closeModal();
    });
  });

  const form = root.querySelector('#new-month-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const monthKey = form.querySelector('#new-month-key').value;
    const generateRecurring = form.querySelector('#generate-recurring').checked;
    await onCreatePeriod(monthKey, { generateRecurring });
    closeModal();
  });
}

export function openExpenseModal({ activePeriod, expense = null, checkDuplicate = null, onSubmit }) {
  const isEdit = Boolean(expense);
  const defaultDate = expense?.expense_date || getDefaultDateForMonth(activePeriod.month_key);

  const root = openModalShell({
    title: isEdit ? 'Editar gasto' : 'Registrar gasto',
    bodyHtml: `
      <form id="expense-form" class="form-stack">
        <div class="field">
          <label for="expense-description">Descripción</label>
          <input
            id="expense-description"
            name="description"
            type="text"
            placeholder="Ej: Compra semanal, bencina, farmacia..."
            value="${escapeHtml(expense?.description || '')}"
            required
          />
        </div>

        <div class="field">
          <label for="expense-category">Categoría</label>
          <select id="expense-category" name="category" required>
            ${EXPENSE_CATEGORIES.map(
              (cat) => `
              <option value="${escapeHtml(cat)}" ${
                (expense?.category || EXPENSE_CATEGORIES[2]) === cat ? 'selected' : ''
              }>${escapeHtml(cat)}</option>
            `
            ).join('')}
          </select>
        </div>

        <div class="field">
          <label for="expense-amount">Monto (CLP)</label>
          <input
            id="expense-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 45.990"
            value="${expense ? escapeHtml(formatCLPNumber(expense.amount)) : ''}"
            required
          />
        </div>

        <div class="field">
          <label for="expense-date">Fecha</label>
          <input
            id="expense-date"
            name="expense_date"
            type="date"
            value="${escapeHtml(defaultDate)}"
            required
          />
        </div>

        <div class="field">
          <label for="expense-payment-method">Medio de pago (opcional)</label>
          <select id="expense-payment-method" name="payment_method">
            ${PAYMENT_METHODS.map(
              (method) => `
              <option value="${escapeHtml(method)}" ${
                (expense?.payment_method || PAYMENT_METHODS[0]) === method ? 'selected' : ''
              }>${escapeHtml(method)}</option>
            `
            ).join('')}
          </select>
        </div>

        <div id="modal-duplicate-warning" class="alert-banner is-warning" data-testid="duplicate-warning-banner" hidden></div>
        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-expense">
          ${isEdit ? 'Guardar gasto' : 'Registrar gasto'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#expense-form');
  const errBox = root.querySelector('#modal-form-error');
  const dupBox = root.querySelector('#modal-duplicate-warning');
  const submitBtn = root.querySelector('[data-testid="submit-expense"]');
  let duplicateConfirmedKey = null;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;

    const payload = {
      expenseDate: data.get('expense_date'),
      description: data.get('description'),
      category: data.get('category'),
      amount: parsedAmount,
      paymentMethod: data.get('payment_method'),
    };
    const key = JSON.stringify(payload);

    if (checkDuplicate && !isEdit && duplicateConfirmedKey !== key) {
      const matches = await checkDuplicate({
        movementType: 'expense',
        amount: parsedAmount,
        date: payload.expenseDate,
        category: payload.category,
        description: payload.description,
      });
      if (matches.length > 0) {
        duplicateConfirmedKey = key;
        dupBox.innerHTML = renderDuplicateWarningHtml(matches);
        dupBox.hidden = false;
        submitBtn.textContent = 'Guardar de todas formas';
        return;
      }
    }

    submitBtn.disabled = true;
    try {
      await onSubmit(payload);
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el gasto.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openBudgetModal({
  category,
  currentBudget = null,
  spentAmount = 0,
  onSubmit,
  onDelete = null,
}) {
  const hasBudget = currentBudget !== null && currentBudget !== undefined;

  const root = openModalShell({
    title: `Presupuesto: ${category}`,
    bodyHtml: `
      <form id="budget-form" class="form-stack">
        <div class="card" style="padding: 12px; background: var(--surface-muted);">
          <div class="item-top">
            <div>
              <strong>${escapeHtml(category)}</strong>
              <div class="item-meta">Gastado este mes</div>
            </div>
            <div class="tabular"><strong>${formatCLP(spentAmount)}</strong></div>
          </div>
        </div>

        <div class="field">
          <label for="budget-amount">Tope mensual (CLP)</label>
          <input
            id="budget-amount"
            name="budget_amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 200.000"
            value="${hasBudget ? escapeHtml(formatCLPNumber(currentBudget.budget_amount)) : ''}"
            required
          />
          <p class="field-hint">Recibirás alertas al llegar al 80%, al 100% o al superar este monto.</p>
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-budget">
          Guardar presupuesto
        </button>

        ${
          hasBudget && onDelete
            ? `<button class="btn btn-danger-outline btn-sm btn-block" type="button" id="btn-delete-budget">Quitar límite de esta categoría</button>`
            : ''
        }
      </form>
    `,
  });

  const form = root.querySelector('#budget-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-budget"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsed = parseCLP(data.get('budget_amount'), { allowZero: true });
    if (parsed === null) {
      errBox.textContent = 'Ingresa un presupuesto válido (0 o mayor).';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({ category, budgetAmount: parsed });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el presupuesto.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });

  root.querySelector('#btn-delete-budget')?.addEventListener('click', async () => {
    if (onDelete) {
      await onDelete(currentBudget.id);
      closeModal();
    }
  });
}

export function openAccountModal({
  config,
  cloudStatus,
  onSaveConfig,
  onSignIn,
  onSignUp,
  onSignOut,
  onSyncNow,
  onExportBackup,
}) {
  const root = openModalShell({
    title: 'Cuenta Supabase y Respaldo',
    bodyHtml: `
      <div class="form-stack">
        <div class="alert-banner ${
          cloudStatus.state === 'synced'
            ? 'is-info'
            : cloudStatus.state === 'error'
            ? 'is-danger'
            : 'is-warning'
        }">
          <p class="alert-title">
            ${
              cloudStatus.state === 'synced'
                ? `Sincronizado con Supabase: ${escapeHtml(cloudStatus.userEmail || 'Usuario')}`
                : cloudStatus.state === 'error'
                ? `Sesión activa (${escapeHtml(cloudStatus.userEmail || 'Usuario')}) · Error de sincronización`
                : config.isConfigured
                ? 'Supabase configurado (sin sesión iniciada — solo local)'
                : 'Sin conexión Supabase configurada (solo almacenamiento local)'
            }
          </p>
          <p class="alert-text">
            ${
              cloudStatus.state === 'synced'
                ? 'Tus datos se guardan en este dispositivo y están sincronizados con tu cuenta en Supabase (RLS por usuario).'
                : cloudStatus.state === 'error'
                ? 'Los cambios se guardaron localmente, pero aún no se sincronizaron con Supabase.'
                : 'Mientras no inicies sesión en Supabase, tus datos permanecen únicamente en este dispositivo.'
            }
          </p>
          ${
            cloudStatus.lastSyncError
              ? `<p class="field-hint" style="color: var(--danger);">Detalle: ${escapeHtml(cloudStatus.lastSyncError)}</p>`
              : ''
          }
        </div>

        ${
          cloudStatus.authenticated
            ? `
          <div class="action-row">
            <button type="button" class="btn btn-primary btn-sm" id="btn-sync-now">Sincronizar ahora</button>
            <button type="button" class="btn btn-danger-outline btn-sm" id="btn-sign-out">Cerrar sesión</button>
          </div>
        `
            : config.isConfigured
            ? `
          <form id="auth-form" class="form-stack">
            <div class="field">
              <label for="auth-email">Correo electrónico</label>
              <input id="auth-email" name="email" type="email" autocomplete="email" required />
            </div>
            <div class="field">
              <label for="auth-password">Contraseña</label>
              <input id="auth-password" name="password" type="password" minlength="6" autocomplete="current-password" required />
            </div>
            <div class="action-row">
              <button type="submit" class="btn btn-primary btn-sm" data-auth-mode="signin">Iniciar sesión</button>
              <button type="submit" class="btn btn-secondary btn-sm" data-auth-mode="signup">Crear cuenta</button>
            </div>
          </form>
        `
            : ''
        }

        <details ${!config.isConfigured ? 'open' : ''}>
          <summary style="cursor: pointer; font-weight: 700; font-size: 0.9rem;">
            Configuración pública de Supabase
          </summary>
          <form id="supabase-config-form" class="form-stack" style="margin-top: 10px;">
            <div class="field">
              <label for="sb-url">Project URL</label>
              <input
                id="sb-url"
                name="url"
                type="url"
                placeholder="https://tu-proyecto.supabase.co"
                value="${escapeHtml(config.SUPABASE_URL || '')}"
              />
            </div>
            <div class="field">
              <label for="sb-key">Clave pública (anon / publishable)</label>
              <input
                id="sb-key"
                name="anonKey"
                type="text"
                placeholder="sb_publishable_... o eyJ..."
                value="${escapeHtml(config.SUPABASE_ANON_KEY || '')}"
              />
              <p class="field-hint">Nunca ingreses la clave secreta (service_role) en el navegador.</p>
            </div>
            <button class="btn btn-secondary btn-sm" type="submit">Guardar configuración</button>
          </form>
        </details>

        <button type="button" class="btn btn-soft btn-sm" id="btn-export-json">
          Descargar respaldo JSON
        </button>
      </div>
    `,
  });

  root.querySelector('#supabase-config-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = root.querySelector('#sb-url').value;
    const anonKey = root.querySelector('#sb-key').value;
    await onSaveConfig({ SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey });
    closeModal();
  });

  const authForm = root.querySelector('#auth-form');
  if (authForm) {
    let mode = 'signin';
    authForm.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.authMode;
      });
    });
    authForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = authForm.querySelector('#auth-email').value;
      const password = authForm.querySelector('#auth-password').value;
      if (mode === 'signup') {
        await onSignUp({ email, password });
      } else {
        await onSignIn({ email, password });
      }
      closeModal();
    });
  }

  root.querySelector('#btn-sync-now')?.addEventListener('click', async () => {
    await onSyncNow();
    closeModal();
  });

  root.querySelector('#btn-sign-out')?.addEventListener('click', async () => {
    await onSignOut();
    closeModal();
  });

  root.querySelector('#btn-export-json')?.addEventListener('click', async () => {
    await onExportBackup();
  });
}


export function openDebtModal({ debt = null, onSubmit }) {
  const isEdit = Boolean(debt);
  const defaultDueDate = debt?.due_date || getTodayISO();

  const root = openModalShell({
    title: isEdit ? 'Editar deuda' : 'Registrar deuda o crédito',
    bodyHtml: `
      <form id="debt-form" class="form-stack">
        <div class="field">
          <label for="debt-type">Tipo de obligación</label>
          <select id="debt-type" name="debt_type" required>
            ${DEBT_TYPES.map(
              (t) => `
              <option value="${escapeHtml(t)}" ${(debt?.debt_type || DEBT_TYPES[0]) === t ? 'selected' : ''}>${escapeHtml(t)}</option>
            `
            ).join('')}
          </select>
        </div>

        <div class="field">
          <label for="debt-institution">Institución</label>
          <input
            id="debt-institution"
            name="institution"
            type="text"
            placeholder="Ej: Banco de Chile, Santander, CMR..."
            value="${escapeHtml(debt?.institution || '')}"
            required
          />
        </div>

        <div class="field">
          <label for="debt-description">Descripción</label>
          <input
            id="debt-description"
            name="description"
            type="text"
            placeholder="Ej: Crédito automotriz, Tarjeta Visa..."
            value="${escapeHtml(debt?.description || '')}"
            required
          />
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="debt-original">Monto original (CLP)</label>
            <input
              id="debt-original"
              name="original_amount"
              type="text"
              inputmode="numeric"
              placeholder="Ej: 3.000.000"
              value="${debt ? escapeHtml(formatCLPNumber(debt.original_amount)) : ''}"
              required
            />
          </div>
          <div class="field">
            <label for="debt-remaining">Saldo pendiente (CLP)</label>
            <input
              id="debt-remaining"
              name="remaining_balance"
              type="text"
              inputmode="numeric"
              placeholder="Igual al original si es nueva"
              value="${debt ? escapeHtml(formatCLPNumber(debt.remaining_balance)) : ''}"
            />
          </div>
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="debt-installment">Cuota mensual (CLP)</label>
            <input
              id="debt-installment"
              name="monthly_installment"
              type="text"
              inputmode="numeric"
              placeholder="Ej: 150.000"
              value="${debt ? escapeHtml(formatCLPNumber(debt.monthly_installment)) : ''}"
              required
            />
          </div>
          <div class="field">
            <label for="debt-interest">Tasa interés % (opcional)</label>
            <input
              id="debt-interest"
              name="interest_rate"
              type="text"
              inputmode="decimal"
              placeholder="Ej: 1.45"
              value="${debt?.interest_rate !== null && debt?.interest_rate !== undefined ? escapeHtml(String(debt.interest_rate)) : ''}"
            />
          </div>
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="debt-total-installments">Total cuotas (0 si abierta)</label>
            <input
              id="debt-total-installments"
              name="total_installments"
              type="number"
              min="0"
              value="${debt ? escapeHtml(String(debt.total_installments ?? 0)) : '12'}"
            />
          </div>
          <div class="field">
            <label for="debt-paid-installments">Cuotas ya pagadas</label>
            <input
              id="debt-paid-installments"
              name="paid_installments"
              type="number"
              min="0"
              value="${debt ? escapeHtml(String(debt.paid_installments ?? 0)) : '0'}"
            />
          </div>
        </div>

        <div class="field">
          <label for="debt-due-date">Fecha de vencimiento (marca el día mensual)</label>
          <input
            id="debt-due-date"
            name="due_date"
            type="date"
            value="${escapeHtml(defaultDueDate)}"
            required
          />
        </div>

        <label class="checkbox-row">
          <input id="debt-included-bills" name="included_in_bills" type="checkbox" ${debt?.included_in_bills ? 'checked' : ''} />
          <span>Ya incluida en Cuentas mensuales (evita duplicarla en Proyección y Calendario)</span>
        </label>

        <div class="field">
          <label for="debt-notes">Notas (opcional)</label>
          <textarea id="debt-notes" name="notes" placeholder="Comentarios adicionales...">${escapeHtml(debt?.notes || '')}</textarea>
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-debt">
          ${isEdit ? 'Guardar cambios' : 'Registrar deuda'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#debt-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-debt"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const originalAmount = parseCLP(data.get('original_amount'), { allowZero: false });
    if (!originalAmount) {
      errBox.textContent = 'Ingresa un monto original válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }

    const rawRemaining = String(data.get('remaining_balance') ?? '').trim();
    const remainingBalance = rawRemaining
      ? parseCLP(rawRemaining, { allowZero: true })
      : originalAmount;
    if (remainingBalance === null) {
      errBox.textContent = 'Ingresa un saldo pendiente válido (0 o mayor).';
      errBox.hidden = false;
      return;
    }

    const monthlyInstallment = parseCLP(data.get('monthly_installment'), { allowZero: true });
    if (monthlyInstallment === null) {
      errBox.textContent = 'Ingresa una cuota mensual válida (0 o mayor).';
      errBox.hidden = false;
      return;
    }

    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        debtType: data.get('debt_type'),
        institution: data.get('institution'),
        description: data.get('description'),
        originalAmount,
        remainingBalance,
        monthlyInstallment,
        totalInstallments: Number(data.get('total_installments') || 0),
        paidInstallments: Number(data.get('paid_installments') || 0),
        interestRate: data.get('interest_rate'),
        dueDate: data.get('due_date'),
        includedInBills: form.querySelector('#debt-included-bills').checked,
        notes: data.get('notes'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar la deuda.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openPayDebtModal({ debt, onSubmit }) {
  const defaultAmount = debt.nextDueAmount || debt.monthly_installment || debt.remaining_balance;
  const nextNum = debt.nextInstallmentNumber;

  const root = openModalShell({
    title: 'Registrar pago de deuda',
    bodyHtml: `
      <form id="pay-debt-form" class="form-stack">
        <div class="card" style="padding: 12px; background: var(--surface-muted);">
          <div class="item-top">
            <div>
              <strong>${escapeHtml(debt.institution)} · ${escapeHtml(debt.description)}</strong>
              <div class="item-meta">Saldo pendiente: ${formatCLP(debt.remaining_balance)}</div>
            </div>
            <div class="tabular" style="text-align: right;">
              <small style="display: block; color: var(--text-soft);">Cuota mensual</small>
              <strong>${formatCLP(debt.monthly_installment)}</strong>
            </div>
          </div>
        </div>

        ${
          debt.hasPaidCurrentMonth
            ? `
          <div class="alert-banner is-warning">
            <p class="alert-title">Cuota del mes ya registrada</p>
            <p class="alert-text">Ya existe un pago regular en este mes. Si deseas amortizar más capital sin duplicar cuota, marca "Abono extraordinario".</p>
          </div>
        `
            : ''
        }

        <div class="field">
          <label for="debt-pay-amount">Monto a pagar (CLP)</label>
          <input
            id="debt-pay-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            value="${escapeHtml(formatCLPNumber(defaultAmount))}"
            required
          />
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="debt-pay-date">Fecha de pago</label>
            <input
              id="debt-pay-date"
              name="payment_date"
              type="date"
              value="${escapeHtml(getTodayISO())}"
              required
            />
          </div>
          <div class="field">
            <label for="debt-pay-installment">N° de cuota</label>
            <input
              id="debt-pay-installment"
              name="installment_number"
              type="number"
              min="1"
              value="${nextNum ? escapeHtml(String(nextNum)) : ''}"
              placeholder="Opcional"
            />
          </div>
        </div>

        <label class="checkbox-row">
          <input id="debt-pay-extra" name="is_extra_payment" type="checkbox" />
          <span>Abono extraordinario (descuenta saldo sin sumar número de cuota)</span>
        </label>

        <div class="field">
          <label for="debt-pay-note">Nota (opcional)</label>
          <input id="debt-pay-note" name="note" type="text" placeholder="Ej: Pago transferencia banco" />
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-success btn-block" type="submit" data-testid="submit-debt-payment">
          Confirmar pago
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#pay-debt-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-debt-payment"]');
  const extraCheckbox = form.querySelector('#debt-pay-extra');
  const instInput = form.querySelector('#debt-pay-installment');

  extraCheckbox.addEventListener('change', () => {
    instInput.disabled = extraCheckbox.checked;
    if (extraCheckbox.checked) instInput.value = '';
    else if (nextNum) instInput.value = String(nextNum);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      const isExtra = extraCheckbox.checked;
      const rawInst = instInput.value.trim();
      await onSubmit({
        amount: parsedAmount,
        paymentDate: data.get('payment_date'),
        installmentNumber: !isExtra && rawInst ? Number(rawInst) : null,
        isExtraPayment: isExtra,
        note: data.get('note'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo registrar el pago.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openSavingsGoalModal({ goal = null, onSubmit }) {
  const isEdit = Boolean(goal);
  const defaultTargetDate = goal?.target_date || getNextMonthKey(getTodayISO().slice(0, 7)) + '-01';

  const root = openModalShell({
    title: isEdit ? 'Editar meta de ahorro' : 'Nueva meta de ahorro',
    bodyHtml: `
      <form id="goal-form" class="form-stack">
        <div class="field">
          <label for="goal-name">Nombre de la meta</label>
          <input
            id="goal-name"
            name="name"
            type="text"
            placeholder="Ej: Fondo de emergencia, Pie departamento..."
            value="${escapeHtml(goal?.name || '')}"
            required
          />
        </div>

        <div class="field">
          <label for="goal-target-amount">Monto objetivo (CLP)</label>
          <input
            id="goal-target-amount"
            name="target_amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 2.000.000"
            value="${goal ? escapeHtml(formatCLPNumber(goal.target_amount)) : ''}"
            required
          />
        </div>

        ${
          !isEdit
            ? `
          <div class="field">
            <label for="goal-initial-amount">Aporte inicial (opcional, CLP)</label>
            <input
              id="goal-initial-amount"
              name="initial_amount"
              type="text"
              inputmode="numeric"
              placeholder="Ej: 0"
              value="0"
            />
          </div>
        `
            : ''
        }

        <div class="field">
          <label for="goal-target-date">Fecha deseada</label>
          <input
            id="goal-target-date"
            name="target_date"
            type="date"
            value="${escapeHtml(defaultTargetDate)}"
            required
          />
        </div>

        <div class="field">
          <label for="goal-description">Descripción (opcional)</label>
          <textarea id="goal-description" name="description" placeholder="Motivo o detalles de la meta...">${escapeHtml(goal?.description || '')}</textarea>
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-goal">
          ${isEdit ? 'Guardar cambios' : 'Crear meta'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#goal-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-goal"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const targetAmount = parseCLP(data.get('target_amount'), { allowZero: false });
    if (!targetAmount) {
      errBox.textContent = 'Ingresa un monto objetivo válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }

    let initialAmount = 0;
    if (!isEdit) {
      const rawInit = String(data.get('initial_amount') ?? '0').trim();
      const parsedInit = rawInit ? parseCLP(rawInit, { allowZero: true }) : 0;
      if (parsedInit === null) {
        errBox.textContent = 'Ingresa un aporte inicial válido (0 o mayor).';
        errBox.hidden = false;
        return;
      }
      initialAmount = parsedInit;
    }

    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        name: data.get('name'),
        targetAmount,
        targetDate: data.get('target_date'),
        initialAmount,
        description: data.get('description'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar la meta.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openSavingsMovementModal({
  goal,
  movementType = SAVINGS_MOVEMENT_TYPES.DEPOSIT,
  onSubmit,
}) {
  const isWithdrawal = movementType === SAVINGS_MOVEMENT_TYPES.WITHDRAWAL;

  const root = openModalShell({
    title: isWithdrawal ? 'Registrar retiro de meta' : 'Registrar aporte a meta',
    bodyHtml: `
      <form id="savings-movement-form" class="form-stack">
        <div class="card" style="padding: 12px; background: var(--surface-muted);">
          <div class="item-top">
            <div>
              <strong>${escapeHtml(goal.name)}</strong>
              <div class="item-meta">Objetivo: ${formatCLP(goal.target_amount)}</div>
            </div>
            <div class="tabular" style="text-align: right;">
              <small style="display: block; color: var(--text-soft);">Saldo actual</small>
              <strong style="color: var(--success);">${formatCLP(goal.currentAmount)}</strong>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="sav-mov-amount">Monto del ${isWithdrawal ? 'retiro' : 'aporte'} (CLP)</label>
          <input
            id="sav-mov-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 100.000"
            required
          />
        </div>

        <div class="field">
          <label for="sav-mov-date">Fecha</label>
          <input
            id="sav-mov-date"
            name="movement_date"
            type="date"
            value="${escapeHtml(getTodayISO())}"
            required
          />
        </div>

        <div class="field">
          <label for="sav-mov-note">Nota (opcional)</label>
          <input id="sav-mov-note" name="note" type="text" placeholder="Ej: Ahorro sueldo del mes" />
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn ${isWithdrawal ? 'btn-secondary' : 'btn-success'} btn-block" type="submit" data-testid="submit-savings-movement">
          ${isWithdrawal ? 'Confirmar retiro' : 'Confirmar aporte'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#savings-movement-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-savings-movement"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }

    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        movementType,
        amount: parsedAmount,
        movementDate: data.get('movement_date'),
        note: data.get('note'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo registrar el movimiento.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}


export function openQuickMovementModal({
  allExpenses = [],
  allIncomes = [],
  checkDuplicate = null,
  onSubmit,
}) {
  let movementType = 'expense';
  const todayISO = getTodayISO();

  const renderCategoryOptions = (type) => {
    const list = type === 'income' ? INCOME_CONCEPTS : EXPENSE_CATEGORIES;
    return list
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join('');
  };

  const renderSuggestedChips = (type) => {
    const suggested = getSuggestedCategories({
      movementType: type,
      expenses: allExpenses,
      incomes: allIncomes,
      limit: 4,
    });
    return suggested
      .map(
        (cat) =>
          `<button type="button" class="pill-btn" data-quick-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
      )
      .join('');
  };

  const root = openModalShell({
    title: 'Registro rápido',
    bodyHtml: `
      <form id="quick-movement-form" class="form-stack">
        <div class="action-row">
          <button type="button" class="btn btn-primary btn-sm" id="quick-type-expense" data-quick-type="expense">
            Gasto
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="quick-type-income" data-quick-type="income">
            Ingreso
          </button>
        </div>

        <div class="field">
          <label for="quick-amount">Monto (CLP)</label>
          <input
            id="quick-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            placeholder="Ej: 25.000"
            class="quick-amount-input"
            required
          />
        </div>

        <div class="field">
          <label>Categorías sugeridas</label>
          <div id="quick-suggested-chips" class="filter-pills">
            ${renderSuggestedChips('expense')}
          </div>
          <select id="quick-category" name="category" required>
            ${renderCategoryOptions('expense')}
          </select>
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="quick-account">Cuenta / Medio</label>
            <select id="quick-account" name="associated_account">
              ${ASSOCIATED_ACCOUNTS.map(
                (acc) => `<option value="${escapeHtml(acc)}">${escapeHtml(acc)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="quick-date">Fecha</label>
            <input id="quick-date" name="date" type="date" value="${escapeHtml(todayISO)}" required />
          </div>
        </div>

        <div class="field">
          <label for="quick-description">Descripción (opcional)</label>
          <input id="quick-description" name="description" type="text" placeholder="Ej: Compra rápida, colación..." />
        </div>

        <div id="quick-confirm-box" class="card" style="padding: 12px; background: var(--surface-muted);" hidden></div>
        <div id="modal-duplicate-warning" class="alert-banner is-warning" data-testid="duplicate-warning-banner" hidden></div>
        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-quick-movement">
          Continuar
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#quick-movement-form');
  const errBox = root.querySelector('#modal-form-error');
  const dupBox = root.querySelector('#modal-duplicate-warning');
  const confirmBox = root.querySelector('#quick-confirm-box');
  const submitBtn = root.querySelector('[data-testid="submit-quick-movement"]');
  const catSelect = root.querySelector('#quick-category');
  const chipsContainer = root.querySelector('#quick-suggested-chips');
  const expBtn = root.querySelector('#quick-type-expense');
  const incBtn = root.querySelector('#quick-type-income');

  let pendingConfirmKey = null;

  const bindChipClicks = () => {
    chipsContainer.querySelectorAll('[data-quick-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        catSelect.value = btn.dataset.quickCat;
        pendingConfirmKey = null;
        confirmBox.hidden = true;
      });
    });
  };
  bindChipClicks();

  const switchType = (nextType) => {
    movementType = nextType;
    expBtn.className = `btn ${nextType === 'expense' ? 'btn-primary' : 'btn-secondary'} btn-sm`;
    incBtn.className = `btn ${nextType === 'income' ? 'btn-primary' : 'btn-secondary'} btn-sm`;
    catSelect.innerHTML = renderCategoryOptions(nextType);
    chipsContainer.innerHTML = renderSuggestedChips(nextType);
    bindChipClicks();
    pendingConfirmKey = null;
    confirmBox.hidden = true;
    dupBox.hidden = true;
    submitBtn.textContent = 'Continuar';
  };

  expBtn.addEventListener('click', () => switchType('expense'));
  incBtn.addEventListener('click', () => switchType('income'));

  form.addEventListener('input', () => {
    pendingConfirmKey = null;
    confirmBox.hidden = true;
    dupBox.hidden = true;
    submitBtn.textContent = 'Continuar';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;

    const category = data.get('category');
    const associatedAccount = data.get('associated_account');
    const date = data.get('date');
    const rawDesc = String(data.get('description') || '').trim();
    const description = rawDesc || category;

    const payload = {
      movementType,
      amount: parsedAmount,
      category,
      associatedAccount,
      paymentMethod: mapAccountToPaymentMethod(associatedAccount),
      date,
      description,
      rawDescription: rawDesc,
    };
    const key = JSON.stringify(payload);

    if (pendingConfirmKey !== key) {
      pendingConfirmKey = key;
      confirmBox.innerHTML = `
        <strong>Confirmar registro (${movementType === 'income' ? 'Ingreso' : 'Gasto'})</strong>
        <div class="item-meta" style="margin-top: 4px;">
          <span>${escapeHtml(category)} · ${escapeHtml(associatedAccount)} · ${formatDateCL(date)}</span>
        </div>
        <div class="tabular" style="margin-top: 4px; font-weight: 800; color: ${movementType === 'income' ? 'var(--success)' : 'var(--danger)'};">
          ${movementType === 'income' ? '+' : '-'}${formatCLP(parsedAmount)}
        </div>
      `;
      confirmBox.hidden = false;

      if (checkDuplicate) {
        const matches = await checkDuplicate({
          movementType,
          amount: parsedAmount,
          date,
          category,
          description,
        });
        if (matches.length > 0) {
          dupBox.innerHTML = renderDuplicateWarningHtml(matches);
          dupBox.hidden = false;
          submitBtn.textContent = 'Guardar de todas formas';
          return;
        }
      }

      dupBox.hidden = true;
      submitBtn.textContent = 'Confirmar y guardar';
      return;
    }

    submitBtn.disabled = true;
    try {
      await onSubmit(payload);
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el movimiento.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openRecurringRuleModal({ rule = null, onSubmit }) {
  const isEdit = Boolean(rule);
  const currentType = rule?.movement_type || 'expense';
  const currentFreq = rule?.frequency || 'monthly';

  const renderCats = (type, selectedCat = null) => {
    const list = type === 'income' ? INCOME_CONCEPTS : EXPENSE_CATEGORIES;
    return list
      .map(
        (c) =>
          `<option value="${escapeHtml(c)}" ${(selectedCat || list[0]) === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
      )
      .join('');
  };

  const root = openModalShell({
    title: isEdit ? 'Editar movimiento recurrente' : 'Nuevo movimiento recurrente',
    bodyHtml: `
      <form id="recurring-rule-form" class="form-stack">
        <div class="field">
          <label for="rec-type">Tipo</label>
          <select id="rec-type" name="movement_type">
            <option value="expense" ${currentType === 'expense' ? 'selected' : ''}>Gasto</option>
            <option value="income" ${currentType === 'income' ? 'selected' : ''}>Ingreso</option>
          </select>
        </div>

        <div class="field">
          <label for="rec-description">Descripción</label>
          <input
            id="rec-description"
            name="description"
            type="text"
            placeholder="Ej: Sueldo, Dividendo, Internet, Netflix..."
            value="${escapeHtml(rule?.description || '')}"
            required
          />
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="rec-amount">Monto (CLP)</label>
            <input
              id="rec-amount"
              name="amount"
              type="text"
              inputmode="numeric"
              placeholder="Ej: 45.000"
              value="${rule ? escapeHtml(formatCLPNumber(rule.amount)) : ''}"
              required
            />
          </div>
          <div class="field">
            <label for="rec-category">Categoría</label>
            <select id="rec-category" name="category">
              ${renderCats(currentType, rule?.category)}
            </select>
          </div>
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="rec-account">Cuenta asociada</label>
            <select id="rec-account" name="associated_account">
              ${ASSOCIATED_ACCOUNTS.map(
                (acc) => `
                <option value="${escapeHtml(acc)}" ${(rule?.associated_account || ASSOCIATED_ACCOUNTS[0]) === acc ? 'selected' : ''}>${escapeHtml(acc)}</option>
              `
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="rec-frequency">Frecuencia</label>
            <select id="rec-frequency" name="frequency">
              ${Object.entries(RECURRING_FREQUENCIES)
                .map(
                  ([val, lbl]) => `
                <option value="${val}" ${currentFreq === val ? 'selected' : ''}>${lbl}</option>
              `
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="field" id="rec-custom-interval-wrap" ${currentFreq === 'custom' ? '' : 'hidden'}>
          <label for="rec-custom-days">Cada cuántos días</label>
          <input
            id="rec-custom-days"
            name="custom_interval_days"
            type="number"
            min="1"
            value="${escapeHtml(String(rule?.custom_interval_days || 10))}"
          />
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="rec-start-date">Fecha de inicio</label>
            <input
              id="rec-start-date"
              name="start_date"
              type="date"
              value="${escapeHtml(rule?.start_date || getTodayISO())}"
              required
            />
          </div>
          <div class="field">
            <label for="rec-end-date">Fecha de término (opc.)</label>
            <input
              id="rec-end-date"
              name="end_date"
              type="date"
              value="${escapeHtml(rule?.end_date || '')}"
            />
          </div>
        </div>

        ${
          isEdit
            ? `
          <div class="field">
            <label for="rec-next-run">Próxima ejecución</label>
            <input id="rec-next-run" name="next_run_date" type="date" value="${escapeHtml(rule.next_run_date)}" required />
          </div>
        `
            : ''
        }

        <label class="checkbox-row">
          <input id="rec-auto-register" name="auto_register" type="checkbox" ${rule?.auto_register ? 'checked' : ''} />
          <span>Registrar automáticamente sin confirmación previa (si se desmarca, quedará pendiente para confirmar)</span>
        </label>

        <label class="checkbox-row">
          <input id="rec-is-active" name="is_active" type="checkbox" ${rule ? (rule.is_active ? 'checked' : '') : 'checked'} />
          <span>Regla activa</span>
        </label>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-recurring-rule">
          ${isEdit ? 'Guardar cambios' : 'Crear movimiento recurrente'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#recurring-rule-form');
  const typeSelect = root.querySelector('#rec-type');
  const catSelect = root.querySelector('#rec-category');
  const freqSelect = root.querySelector('#rec-frequency');
  const customWrap = root.querySelector('#rec-custom-interval-wrap');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-recurring-rule"]');

  typeSelect.addEventListener('change', () => {
    catSelect.innerHTML = renderCats(typeSelect.value);
  });
  freqSelect.addEventListener('change', () => {
    customWrap.hidden = freqSelect.value !== 'custom';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        movementType: data.get('movement_type'),
        description: data.get('description'),
        amount: parsedAmount,
        category: data.get('category'),
        associatedAccount: data.get('associated_account'),
        frequency: data.get('frequency'),
        customIntervalDays:
          data.get('frequency') === 'custom' ? Number(data.get('custom_interval_days')) : null,
        startDate: data.get('start_date'),
        endDate: data.get('end_date') || null,
        ...(isEdit ? { nextRunDate: data.get('next_run_date') } : {}),
        autoRegister: form.querySelector('#rec-auto-register').checked,
        isActive: form.querySelector('#rec-is-active').checked,
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo guardar el movimiento recurrente.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}

export function openConfirmOccurrenceModal({ occurrence, onSubmit }) {
  const isIncome = occurrence.movement_type === 'income';
  const root = openModalShell({
    title: isIncome ? 'Confirmar ingreso recurrente' : 'Confirmar gasto recurrente',
    bodyHtml: `
      <form id="confirm-occ-form" class="form-stack">
        <div class="card" style="padding: 12px; background: var(--surface-muted);">
          <strong>${escapeHtml(occurrence.description)}</strong>
          <div class="item-meta" style="margin-top: 4px;">
            <span>${escapeHtml(occurrence.category)} · Programado: ${formatDateCL(occurrence.scheduled_date)}</span>
          </div>
        </div>

        <div class="field">
          <label for="occ-amount">Monto real (CLP)</label>
          <input
            id="occ-amount"
            name="amount"
            type="text"
            inputmode="numeric"
            value="${escapeHtml(formatCLPNumber(occurrence.amount))}"
            required
          />
          <p class="field-hint">Puedes ajustar el monto antes de registrar el movimiento definitivo.</p>
        </div>

        <div class="filter-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
          <div class="field">
            <label for="occ-date">Fecha real</label>
            <input id="occ-date" name="date" type="date" value="${escapeHtml(occurrence.scheduled_date)}" required />
          </div>
          <div class="field">
            <label for="occ-account">Cuenta</label>
            <select id="occ-account" name="associated_account">
              ${ASSOCIATED_ACCOUNTS.map(
                (acc) => `
                <option value="${escapeHtml(acc)}" ${(occurrence.associated_account || ASSOCIATED_ACCOUNTS[0]) === acc ? 'selected' : ''}>${escapeHtml(acc)}</option>
              `
              ).join('')}
            </select>
          </div>
        </div>

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-success btn-block" type="submit" data-testid="submit-confirm-occurrence">
          Confirmar y registrar
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#confirm-occ-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-confirm-occurrence"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const parsedAmount = parseCLP(data.get('amount'), { allowZero: false });
    if (!parsedAmount) {
      errBox.textContent = 'Ingresa un monto válido mayor a $0 CLP.';
      errBox.hidden = false;
      return;
    }
    errBox.hidden = true;
    submitBtn.disabled = true;
    try {
      await onSubmit({
        amount: parsedAmount,
        date: data.get('date'),
        associatedAccount: data.get('associated_account'),
      });
      closeModal();
    } catch (err) {
      errBox.textContent = err.message || 'No se pudo confirmar la ocurrencia.';
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });
}


export function openPatternSetupModal({
  mode = 'setup', // 'setup' | 'change' | 'disable'
  onVerifyCurrent = null,
  onSaveNew = null,
  onDisable = null,
}) {
  let step = mode === 'setup' ? 'draw_new' : 'verify_current';
  let candidateNodes = null;
  let unmountGrid = null;

  const getStepTitle = () => {
    if (step === 'verify_current') return 'Paso 1: Dibuja tu patrón actual';
    if (step === 'draw_new') return 'Dibuja tu nuevo patrón (mín. 4 puntos)';
    return 'Confirma dibujando el mismo patrón';
  };

  const root = openModalShell({
    title:
      mode === 'disable'
        ? 'Desactivar patrón'
        : mode === 'change'
        ? 'Cambiar patrón 3 × 3'
        : 'Configurar patrón 3 × 3',
    bodyHtml: `
      <div class="form-stack">
        <p id="pattern-setup-step-label" class="field-hint" style="text-align: center; font-weight: 700;">
          ${escapeHtml(getStepTitle())}
        </p>
        <div id="pattern-setup-grid-host"></div>
        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>
        <p class="field-hint" style="text-align: center;">
          El patrón se cifra localmente con PBKDF2-SHA256 y nunca se envía a Supabase.
        </p>
      </div>
    `,
  });

  const stepLabel = root.querySelector('#pattern-setup-step-label');
  const gridHost = root.querySelector('#pattern-setup-grid-host');
  const errBox = root.querySelector('#modal-form-error');

  const mountStepGrid = async () => {
    if (unmountGrid) unmountGrid();
    const { mountPatternGrid, renderPatternGridHtml, validatePatternNodes } = await import(
      '../security/pattern-lock.js'
    );
    gridHost.innerHTML = renderPatternGridHtml({ id: 'setup-pattern-grid' });
    const gridEl = gridHost.querySelector('#setup-pattern-grid');

    unmountGrid = mountPatternGrid(gridEl, {
      onComplete: async (nodes) => {
        errBox.hidden = true;
        try {
          if (step === 'verify_current') {
            const res = await onVerifyCurrent(nodes);
            if (!res?.valid) {
              errBox.textContent = res?.message || 'Patrón actual incorrecto.';
              errBox.hidden = false;
              return;
            }
            if (mode === 'disable') {
              await onDisable();
              closeModal();
              return;
            }
            step = 'draw_new';
            stepLabel.textContent = getStepTitle();
            return;
          }

          if (step === 'draw_new') {
            validatePatternNodes(nodes);
            candidateNodes = [...nodes];
            step = 'confirm_new';
            stepLabel.textContent = getStepTitle();
            return;
          }

          if (step === 'confirm_new') {
            if (nodes.join('-') !== candidateNodes.join('-')) {
              errBox.textContent = 'Los patrones no coinciden. Dibuja nuevamente tu nuevo patrón.';
              errBox.hidden = false;
              candidateNodes = null;
              step = 'draw_new';
              stepLabel.textContent = getStepTitle();
              return;
            }
            await onSaveNew(nodes);
            closeModal();
          }
        } catch (err) {
          errBox.textContent = err.message || 'No se pudo procesar el patrón.';
          errBox.hidden = false;
        }
      },
    });
  };

  mountStepGrid();
}
