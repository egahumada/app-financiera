-- ============================================================================
-- MI CONTROL FINANCIERO — ETAPA 1: ESQUEMA SUPABASE (PostgreSQL + RLS)
-- ============================================================================
-- Tablas:
--   1. public.profiles          (perfiles de usuario)
--   2. public.financial_periods (períodos financieros mensuales)
--   3. public.incomes           (ingresos variables por período)
--   4. public.bill_templates    (plantillas de cuentas recurrentes)
--   5. public.bill_instances    (instancias mensuales de cuentas)
--   6. public.bill_payments     (movimientos de pago registrados)
--
-- Seguridad:
--   - RLS habilitado en todas las tablas.
--   - Aislamiento estricto por auth.uid() = user_id (y id en profiles).
--   - Validación de pertenencia de period_id y bill_instance_id al usuario.
--   - Nunca usar service_role en el frontend.

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. FUNCIÓN AUXILIAR PARA updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. PERFILES DE USUARIO
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  currency text not null default 'CLP' check (currency = 'CLP'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', '')
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. PERÍODOS FINANCIEROS
-- ----------------------------------------------------------------------------
create table if not exists public.financial_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  month integer not null check (month between 1 and 12),
  month_key text not null check (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  label text not null check (char_length(trim(label)) between 1 and 60),
  status text not null default 'open' check (status in ('open', 'closed')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month_key),
  unique (user_id, year, month)
);

create index if not exists idx_financial_periods_user_month
  on public.financial_periods (user_id, month_key desc);

drop trigger if exists trg_financial_periods_updated_at on public.financial_periods;
create trigger trg_financial_periods_updated_at
  before update on public.financial_periods
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. INGRESOS VARIABLES
-- ----------------------------------------------------------------------------
create table if not exists public.incomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.financial_periods(id) on delete cascade,
  concept text not null check (
    concept in (
      'Sueldo líquido',
      'Horas extras',
      'Turnos nocturnos',
      'Aguinaldos',
      'Bonos',
      'Otros ingresos'
    )
  ),
  amount bigint not null check (amount > 0),
  income_date date not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_incomes_user_period
  on public.incomes (user_id, period_id, income_date desc);

drop trigger if exists trg_incomes_updated_at on public.incomes;
create trigger trg_incomes_updated_at
  before update on public.incomes
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. PLANTILLAS DE CUENTAS RECURRENTES
-- ----------------------------------------------------------------------------
create table if not exists public.bill_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  default_amount bigint not null default 0 check (default_amount >= 0),
  due_day integer not null default 5 check (due_day between 1 and 31),
  category text not null default 'Otros' check (char_length(trim(category)) between 1 and 60),
  bill_type text not null default 'fixed' check (bill_type in ('fixed', 'variable')),
  is_recurring boolean not null default true,
  is_active boolean not null default true,
  description text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bill_templates_user_active
  on public.bill_templates (user_id, is_active, sort_order);

drop trigger if exists trg_bill_templates_updated_at on public.bill_templates;
create trigger trg_bill_templates_updated_at
  before update on public.bill_templates
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. INSTANCIAS MENSUALES DE CUENTAS
-- ----------------------------------------------------------------------------
create table if not exists public.bill_instances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.financial_periods(id) on delete cascade,
  template_id uuid references public.bill_templates(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 100),
  budgeted_amount bigint not null default 0 check (budgeted_amount >= 0),
  paid_amount bigint check (paid_amount is null or paid_amount >= 0),
  due_date date not null,
  paid_date date,
  category text not null default 'Otros' check (char_length(trim(category)) between 1 and 60),
  bill_type text not null default 'fixed' check (bill_type in ('fixed', 'variable')),
  is_recurring boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'paid', 'overdue')),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_bill_paid_fields check (
    status <> 'paid' or (paid_amount is not null and paid_date is not null)
  )
);

create index if not exists idx_bill_instances_user_period
  on public.bill_instances (user_id, period_id, due_date asc);

create unique index if not exists uq_bill_instances_period_template
  on public.bill_instances (period_id, template_id)
  where template_id is not null;

drop trigger if exists trg_bill_instances_updated_at on public.bill_instances;
create trigger trg_bill_instances_updated_at
  before update on public.bill_instances
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. MOVIMIENTOS DE PAGO
-- ----------------------------------------------------------------------------
create table if not exists public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_id uuid not null references public.financial_periods(id) on delete cascade,
  bill_instance_id uuid not null references public.bill_instances(id) on delete cascade,
  amount bigint not null check (amount >= 0),
  payment_date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_bill_payments_user_period
  on public.bill_payments (user_id, period_id, payment_date desc);

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) Y POLÍTICAS
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.financial_periods enable row level security;
alter table public.incomes enable row level security;
alter table public.bill_templates enable row level security;
alter table public.bill_instances enable row level security;
alter table public.bill_payments enable row level security;

-- Profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Financial periods
drop policy if exists "periods_all_own" on public.financial_periods;
create policy "periods_all_own"
  on public.financial_periods for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Incomes (verifica además que period_id pertenezca al mismo usuario)
drop policy if exists "incomes_select_own" on public.incomes;
create policy "incomes_select_own"
  on public.incomes for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "incomes_insert_own" on public.incomes;
create policy "incomes_insert_own"
  on public.incomes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "incomes_update_own" on public.incomes;
create policy "incomes_update_own"
  on public.incomes for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "incomes_delete_own" on public.incomes;
create policy "incomes_delete_own"
  on public.incomes for delete
  to authenticated
  using (auth.uid() = user_id);

-- Bill templates
drop policy if exists "bill_templates_all_own" on public.bill_templates;
create policy "bill_templates_all_own"
  on public.bill_templates for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Bill instances
drop policy if exists "bill_instances_select_own" on public.bill_instances;
create policy "bill_instances_select_own"
  on public.bill_instances for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "bill_instances_insert_own" on public.bill_instances;
create policy "bill_instances_insert_own"
  on public.bill_instances for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
    and (
      template_id is null
      or exists (
        select 1 from public.bill_templates bt
        where bt.id = template_id and bt.user_id = auth.uid()
      )
    )
  );

drop policy if exists "bill_instances_update_own" on public.bill_instances;
create policy "bill_instances_update_own"
  on public.bill_instances for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
  );

drop policy if exists "bill_instances_delete_own" on public.bill_instances;
create policy "bill_instances_delete_own"
  on public.bill_instances for delete
  to authenticated
  using (auth.uid() = user_id);

-- Bill payments
drop policy if exists "bill_payments_select_own" on public.bill_payments;
create policy "bill_payments_select_own"
  on public.bill_payments for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "bill_payments_insert_own" on public.bill_payments;
create policy "bill_payments_insert_own"
  on public.bill_payments for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.financial_periods fp
      where fp.id = period_id and fp.user_id = auth.uid()
    )
    and exists (
      select 1 from public.bill_instances bi
      where bi.id = bill_instance_id and bi.user_id = auth.uid()
    )
  );

drop policy if exists "bill_payments_delete_own" on public.bill_payments;
create policy "bill_payments_delete_own"
  on public.bill_payments for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 9. PERMISOS PARA ROL AUTHENTICATED
-- ----------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.financial_periods to authenticated;
grant select, insert, update, delete on public.incomes to authenticated;
grant select, insert, update, delete on public.bill_templates to authenticated;
grant select, insert, update, delete on public.bill_instances to authenticated;
grant select, insert, delete on public.bill_payments to authenticated;
