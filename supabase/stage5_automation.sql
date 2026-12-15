-- ============================================================================
-- MI CONTROL FINANCIERO — ETAPA 5: AUTOMATIZACIÓN FINANCIERA INTELIGENTE
-- ============================================================================
-- Ejecutar en el SQL Editor de Supabase después de schema.sql,
-- stage2_expenses_budgets.sql y stage3_planning_modules.sql.
--
-- Nuevas tablas:
--   1. public.recurring_rules        (reglas de ingresos y gastos recurrentes)
--   2. public.recurring_occurrences  (ocurrencias generadas con clave única)
--   3. public.monthly_closures       (resúmenes reproducibles de cierre mensual)
--   4. public.reminder_preferences   (preferencias de recordatorios por usuario)

-- ----------------------------------------------------------------------------
-- 1. REGLAS DE MOVIMIENTOS RECURRENTES
-- ----------------------------------------------------------------------------
create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null check (char_length(trim(description)) between 1 and 200),
  amount bigint not null check (amount > 0),
  movement_type text not null check (movement_type in ('income', 'expense')),
  category text not null check (char_length(trim(category)) between 1 and 80),
  associated_account text not null default 'Cuenta Corriente' check (char_length(trim(associated_account)) between 1 and 80),
  frequency text not null check (frequency in ('weekly', 'biweekly', 'monthly', 'annual', 'custom')),
  custom_interval_days integer check (custom_interval_days is null or custom_interval_days > 0),
  anchor_day integer not null default 1 check (anchor_day between 1 and 31),
  start_date date not null,
  end_date date,
  next_run_date date not null,
  is_active boolean not null default true,
  auto_register boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_recurring_end_after_start check (end_date is null or end_date >= start_date),
  constraint chk_recurring_custom_interval check (
    frequency <> 'custom' or (custom_interval_days is not null and custom_interval_days > 0)
  )
);

create index if not exists idx_recurring_rules_user_active
  on public.recurring_rules (user_id, is_active, next_run_date asc);

drop trigger if exists trg_recurring_rules_updated_at on public.recurring_rules;
create trigger trg_recurring_rules_updated_at
  before update on public.recurring_rules
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. OCURRENCIAS ÚNICAS DE MOVIMIENTOS RECURRENTES
-- ----------------------------------------------------------------------------
create table if not exists public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rule_id uuid not null references public.recurring_rules(id) on delete cascade,
  occurrence_key text not null check (char_length(trim(occurrence_key)) between 1 and 160),
  scheduled_date date not null,
  amount bigint not null check (amount > 0),
  movement_type text not null check (movement_type in ('income', 'expense')),
  description text not null,
  category text not null,
  associated_account text not null default 'Cuenta Corriente',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'skipped')),
  linked_record_id uuid,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, occurrence_key)
);

create index if not exists idx_recurring_occurrences_user_status
  on public.recurring_occurrences (user_id, status, scheduled_date desc);

drop trigger if exists trg_recurring_occurrences_updated_at on public.recurring_occurrences;
create trigger trg_recurring_occurrences_updated_at
  before update on public.recurring_occurrences
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. CIERRES MENSUALES REPRODUCIBLES
-- ----------------------------------------------------------------------------
create table if not exists public.monthly_closures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid references public.financial_periods(id) on delete set null,
  month_key text not null check (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  label text not null check (char_length(trim(label)) between 1 and 60),
  is_auto_generated boolean not null default true,
  snapshot jsonb not null,
  closed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month_key)
);

create index if not exists idx_monthly_closures_user_month
  on public.monthly_closures (user_id, month_key desc);

drop trigger if exists trg_monthly_closures_updated_at on public.monthly_closures;
create trigger trg_monthly_closures_updated_at
  before update on public.monthly_closures
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. PREFERENCIAS DE RECORDATORIOS INTELIGENTES
-- ----------------------------------------------------------------------------
create table if not exists public.reminder_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  due_upcoming boolean not null default true,
  due_overdue boolean not null default true,
  budget_warning boolean not null default true,
  budget_exceeded boolean not null default true,
  negative_projection boolean not null default true,
  recurring_pending boolean not null default true,
  browser_notifications boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_reminder_preferences_updated_at on public.reminder_preferences;
create trigger trg_reminder_preferences_updated_at
  before update on public.reminder_preferences
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) — AISLAMIENTO ESTRICTO POR USUARIO
-- ----------------------------------------------------------------------------
alter table public.recurring_rules enable row level security;
alter table public.recurring_occurrences enable row level security;
alter table public.monthly_closures enable row level security;
alter table public.reminder_preferences enable row level security;

drop policy if exists "recurring_rules_all_own" on public.recurring_rules;
create policy "recurring_rules_all_own"
  on public.recurring_rules for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "recurring_occurrences_select_own" on public.recurring_occurrences;
create policy "recurring_occurrences_select_own"
  on public.recurring_occurrences for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "recurring_occurrences_insert_own" on public.recurring_occurrences;
create policy "recurring_occurrences_insert_own"
  on public.recurring_occurrences for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.recurring_rules rr
      where rr.id = rule_id and rr.user_id = auth.uid()
    )
  );

drop policy if exists "recurring_occurrences_update_own" on public.recurring_occurrences;
create policy "recurring_occurrences_update_own"
  on public.recurring_occurrences for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.recurring_rules rr
      where rr.id = rule_id and rr.user_id = auth.uid()
    )
  );

drop policy if exists "recurring_occurrences_delete_own" on public.recurring_occurrences;
create policy "recurring_occurrences_delete_own"
  on public.recurring_occurrences for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "monthly_closures_select_own" on public.monthly_closures;
create policy "monthly_closures_select_own"
  on public.monthly_closures for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "monthly_closures_insert_own" on public.monthly_closures;
create policy "monthly_closures_insert_own"
  on public.monthly_closures for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "monthly_closures_update_own" on public.monthly_closures;
create policy "monthly_closures_update_own"
  on public.monthly_closures for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      period_id is null
      or exists (
        select 1 from public.financial_periods fp
        where fp.id = period_id and fp.user_id = auth.uid()
      )
    )
  );

drop policy if exists "monthly_closures_delete_own" on public.monthly_closures;
create policy "monthly_closures_delete_own"
  on public.monthly_closures for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "reminder_preferences_all_own" on public.reminder_preferences;
create policy "reminder_preferences_all_own"
  on public.reminder_preferences for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. PERMISOS PARA ROL AUTHENTICATED
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.recurring_rules to authenticated;
grant select, insert, update, delete on public.recurring_occurrences to authenticated;
grant select, insert, update, delete on public.monthly_closures to authenticated;
grant select, insert, update, delete on public.reminder_preferences to authenticated;
