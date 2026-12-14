import { formatCLP, formatCLPNumber, parseCLP } from '../domain/currency.js';
import {
  buildDueDateForMonth,
  formatDateCL,
  getDefaultDateForMonth,
  getNextMonthKey,
  getTodayISO,
} from '../domain/dates.js';
import {
  BILL_CATEGORIES,
  BILL_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CONCEPTS,
  PAYMENT_METHODS,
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

export function openIncomeModal({ activePeriod, income = null, onSubmit }) {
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

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-income">
          ${isEdit ? 'Guardar cambios' : 'Agregar ingreso'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#income-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-income"]');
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
        concept: data.get('concept'),
        amount: parsedAmount,
        incomeDate: data.get('income_date'),
        description: data.get('description'),
      });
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

export function openExpenseModal({ activePeriod, expense = null, onSubmit }) {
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

        <div id="modal-form-error" class="alert-banner is-danger" hidden></div>

        <button class="btn btn-primary btn-block" type="submit" data-testid="submit-expense">
          ${isEdit ? 'Guardar gasto' : 'Registrar gasto'}
        </button>
      </form>
    `,
  });

  const form = root.querySelector('#expense-form');
  const errBox = root.querySelector('#modal-form-error');
  const submitBtn = root.querySelector('[data-testid="submit-expense"]');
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
        expenseDate: data.get('expense_date'),
        description: data.get('description'),
        category: data.get('category'),
        amount: parsedAmount,
        paymentMethod: data.get('payment_method'),
      });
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
