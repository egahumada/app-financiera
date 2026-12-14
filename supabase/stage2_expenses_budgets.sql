-- ============================================================================
-- MI CONTROL FINANCIERO — ETAPA 2: GASTOS Y PRESUPUESTOS POR CATEGORÍA
-- ============================================================================
-- Ejecutar en el SQL Editor de Supabase después de supabase/schema.sql.
-- Conserva intactas todas las tablas, datos y políticas RLS de la Etapa 1.
--
-- Nuevas tablas:
--   1. public.expenses          (registro de gastos con categoría y medio de pago)
--   2. public.category_budgets  (presupuestos mensuales por categoría)

-- ----------------------------------------------------------------------------
-- 1. GASTOS
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.financial_periods(id) on delete cascade,
  expense_date date not null,
  description text not null check (char_length(trim(description)) between 1 and 200),
  category text not null check (
    category in (
      'Vivienda',
      'Alimentación',
      'Supermercado',
      'Feria/Verduras',
      'Transporte',
      'Combustible',
      'Servicios básicos',
      'Salud',
      'Deudas',
      'Entretención',
      'Otros'
    )
  ),
  amount bigint not null check (amount > 0),
  payment_method text not null default 'Débito' check (
    payment_method in (
      'Débito',
      'Crédito',
      'Efectivo',
      'Transferencia',
      'Otro'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_expenses_user_period_date
  on public.expenses (user_id, period_id, expense_date desc);

create index if not exists idx_expenses_user_category
  on public.expenses (user_id, category);

drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. PRESUPUESTOS MENSUALES POR CATEGORÍA
-- ----------------------------------------------------------------------------
create table if not exists public.category_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.financial_periods(id) on delete cascade,
  category text not null check (
    category in (
      'Vivienda',
      'Alimentación',
      'Supermercado',
      'Feria/Verduras',
      'Transporte',
      'Combustible',
      'Servicios básicos',
      'Salud',
      'Deudas',
      'Entretención',
      'Otros'
    )
  ),
  budget_amount bigint not null default 0 check (budget_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, period_id, category)
);

create index if not exists idx_category_budgets_user_period
  on public.category_budgets (user_id, period_id);

drop trigger if exists trg_category_budgets_updated_at on public.category_budgets;
create trigger trg_category_budgets_updated_at
  before update on public.category_budgets
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) — AISLAMIENTO ESTRICTO POR USUARIO
-- ----------------------------------------------------------------------------
alter table public.expenses enable row level security;
alter table public.category_budgets enable row level security;

-- Expenses
drop policy if exists "expenses_select_own" on public.expenses;
create policy "expenses_select_own"
  on public.expenses for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "expenses_insert_own" on public.expenses;
create policy "expenses_insert_own"
  on public.expenses for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "expenses_update_own" on public.expenses;
create policy "expenses_update_own"
  on public.expenses for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "expenses_delete_own" on public.expenses;
create policy "expenses_delete_own"
  on public.expenses for delete
  to authenticated
  using (auth.uid() = user_id);

-- Category budgets
drop policy if exists "category_budgets_select_own" on public.category_budgets;
create policy "category_budgets_select_own"
  on public.category_budgets for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "category_budgets_insert_own" on public.category_budgets;
create policy "category_budgets_insert_own"
  on public.category_budgets for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "category_budgets_update_own" on public.category_budgets;
create policy "category_budgets_update_own"
  on public.category_budgets for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "category_budgets_delete_own" on public.category_budgets;
create policy "category_budgets_delete_own"
  on public.category_budgets for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. PERMISOS PARA ROL AUTHENTICATED
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.category_budgets to authenticated;
