-- ============================================================================
-- MI CONTROL FINANCIERO — ETAPA 3: DEUDAS, METAS DE AHORRO Y PLANIFICACIÓN
-- ============================================================================
-- Ejecutar en el SQL Editor de Supabase después de supabase/schema.sql y
-- supabase/stage2_expenses_budgets.sql.
-- Conserva intactas todas las tablas, datos y políticas RLS de Etapas 1 y 2.
--
-- Nuevas tablas:
--   1. public.debts              (créditos, tarjetas, préstamos y obligaciones)
--   2. public.debt_payments      (pagos y abonos de deudas sin duplicar cuotas)
--   3. public.savings_goals      (metas de ahorro con monto objetivo y fecha)
--   4. public.savings_movements  (aportes y retiros asociados a cada meta)

-- ----------------------------------------------------------------------------
-- 1. CONTROL DE DEUDAS
-- ----------------------------------------------------------------------------
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_type text not null check (
    debt_type in (
      'Crédito de consumo',
      'Tarjeta de crédito',
      'Préstamo',
      'Otro'
    )
  ),
  institution text not null check (char_length(trim(institution)) between 1 and 120),
  description text not null check (char_length(trim(description)) between 1 and 200),
  original_amount bigint not null check (original_amount > 0),
  initial_balance bigint not null check (initial_balance >= 0),
  remaining_balance bigint not null check (remaining_balance >= 0),
  monthly_installment bigint not null default 0 check (monthly_installment >= 0),
  total_installments integer not null default 0 check (total_installments >= 0),
  initial_paid_installments integer not null default 0 check (initial_paid_installments >= 0),
  paid_installments integer not null default 0 check (paid_installments >= 0),
  interest_rate numeric(6,2) check (interest_rate is null or interest_rate >= 0),
  due_date date not null,
  due_day integer not null default 5 check (due_day between 1 and 31),
  included_in_bills boolean not null default false,
  status text not null default 'active' check (status in ('active', 'closed')),
  notes text not null default '',
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_debts_user_status
  on public.debts (user_id, status, due_day);

drop trigger if exists trg_debts_updated_at on public.debts;
create trigger trg_debts_updated_at
  before update on public.debts
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. PAGOS DE DEUDAS
-- ----------------------------------------------------------------------------
create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  period_id uuid references public.financial_periods(id) on delete set null,
  amount bigint not null check (amount > 0),
  payment_date date not null,
  installment_number integer check (installment_number is null or installment_number > 0),
  installments_covered integer not null default 1 check (installments_covered >= 0),
  is_extra_payment boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_debt_payments_user_debt
  on public.debt_payments (user_id, debt_id, payment_date desc);

create index if not exists idx_debt_payments_user_date
  on public.debt_payments (user_id, payment_date desc);

-- Impide registrar dos veces la misma cuota numerada para una misma deuda
create unique index if not exists uq_debt_payments_installment
  on public.debt_payments (debt_id, installment_number)
  where installment_number is not null;

-- ----------------------------------------------------------------------------
-- 3. METAS DE AHORRO
-- ----------------------------------------------------------------------------
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  target_amount bigint not null check (target_amount > 0),
  current_amount bigint not null default 0 check (current_amount >= 0),
  target_date date not null,
  description text not null default '',
  status text not null default 'active' check (status in ('active', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_savings_goals_user_status
  on public.savings_goals (user_id, status, target_date asc);

drop trigger if exists trg_savings_goals_updated_at on public.savings_goals;
create trigger trg_savings_goals_updated_at
  before update on public.savings_goals
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. MOVIMIENTOS DE AHORRO (APORTES Y RETIROS)
-- ----------------------------------------------------------------------------
create table if not exists public.savings_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.savings_goals(id) on delete cascade,
  period_id uuid references public.financial_periods(id) on delete set null,
  movement_type text not null check (movement_type in ('deposit', 'withdrawal')),
  amount bigint not null check (amount > 0),
  movement_date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_savings_movements_user_goal
  on public.savings_movements (user_id, goal_id, movement_date desc);

create index if not exists idx_savings_movements_user_date
  on public.savings_movements (user_id, movement_date desc);

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) — AISLAMIENTO ESTRICTO POR USUARIO
-- ----------------------------------------------------------------------------
alter table public.debts enable row level security;
alter table public.debt_payments enable row level security;
alter table public.savings_goals enable row level security;
alter table public.savings_movements enable row level security;

-- Debts
drop policy if exists "debts_all_own" on public.debts;
create policy "debts_all_own"
  on public.debts for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Debt payments
drop policy if exists "debt_payments_select_own" on public.debt_payments;
create policy "debt_payments_select_own"
  on public.debt_payments for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "debt_payments_insert_own" on public.debt_payments;
create policy "debt_payments_insert_own"
  on public.debt_payments for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.debts d
      where d.id = debt_id and d.user_id = auth.uid()
    )
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "debt_payments_update_own" on public.debt_payments;
create policy "debt_payments_update_own"
  on public.debt_payments for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.debts d
      where d.id = debt_id and d.user_id = auth.uid()
    )
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "debt_payments_delete_own" on public.debt_payments;
create policy "debt_payments_delete_own"
  on public.debt_payments for delete
  to authenticated
  using (auth.uid() = user_id);

-- Savings goals
drop policy if exists "savings_goals_all_own" on public.savings_goals;
create policy "savings_goals_all_own"
  on public.savings_goals for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Savings movements
drop policy if exists "savings_movements_select_own" on public.savings_movements;
create policy "savings_movements_select_own"
  on public.savings_movements for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "savings_movements_insert_own" on public.savings_movements;
create policy "savings_movements_insert_own"
  on public.savings_movements for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.savings_goals sg
      where sg.id = goal_id and sg.user_id = auth.uid()
    )
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "savings_movements_update_own" on public.savings_movements;
create policy "savings_movements_update_own"
  on public.savings_movements for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.savings_goals sg
      where sg.id = goal_id and sg.user_id = auth.uid()
    )
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "savings_movements_delete_own" on public.savings_movements;
create policy "savings_movements_delete_own"
  on public.savings_movements for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. PERMISOS PARA ROL AUTHENTICATED
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.debts to authenticated;
grant select, insert, update, delete on public.debt_payments to authenticated;
grant select, insert, update, delete on public.savings_goals to authenticated;
grant select, insert, update, delete on public.savings_movements to authenticated;
