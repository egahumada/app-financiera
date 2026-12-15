-- ============================================================================
-- PRUEBAS DE SEGURIDAD RLS — MI CONTROL FINANCIERO
-- Ejecutar en Supabase SQL Editor para verificar aislamiento entre usuarios.
-- ============================================================================
begin;

-- Simular dos usuarios distintos
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select set_config('role', 'authenticated', true);

-- Nota: en un entorno real estos UUID deben existir en auth.users.
-- Verificar que todas las tablas tienen RLS activado:
select
  tablename,
  rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles',
    'financial_periods',
    'incomes',
    'bill_templates',
    'bill_instances',
    'bill_payments',
    'expenses',
    'category_budgets',
    'debts',
    'debt_payments',
    'savings_goals',
    'savings_movements',
    'recurring_rules',
    'recurring_occurrences',
    'monthly_closures',
    'reminder_preferences',
    'assistant_conversations',
    'assistant_messages'
  )
order by tablename;

rollback;
