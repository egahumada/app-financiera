-- ============================================================================
-- MI CONTROL FINANCIERO — ETAPA 7: ASISTENTE FINANCIERO INTELIGENTE
-- ============================================================================
-- Ejecutar en el SQL Editor de Supabase después de schema.sql,
-- stage2_expenses_budgets.sql, stage3_planning_modules.sql y stage5_automation.sql.
--
-- Nuevas tablas:
--   1. public.assistant_conversations (sesiones de chat privado del usuario)
--   2. public.assistant_messages      (mensajes y análisis adjuntos por sesión)

-- ----------------------------------------------------------------------------
-- 1. CONVERSACIONES DEL ASISTENTE
-- ----------------------------------------------------------------------------
create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_assistant_conversations_user_updated
  on public.assistant_conversations (user_id, updated_at desc);

drop trigger if exists trg_assistant_conversations_updated_at on public.assistant_conversations;
create trigger trg_assistant_conversations_updated_at
  before update on public.assistant_conversations
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. MENSAJES DEL ASISTENTE
-- ----------------------------------------------------------------------------
create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(trim(content)) between 1 and 4000),
  intent text,
  character_state text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_assistant_messages_conv_created
  on public.assistant_messages (user_id, conversation_id, created_at asc);

drop trigger if exists trg_assistant_messages_updated_at on public.assistant_messages;
create trigger trg_assistant_messages_updated_at
  before update on public.assistant_messages
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. SEGURIDAD RLS ESTRICTA (SOLO PROPIETARIO AUTENTICADO)
-- ----------------------------------------------------------------------------
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

drop policy if exists "assistant_conversations_select_own" on public.assistant_conversations;
create policy "assistant_conversations_select_own"
  on public.assistant_conversations for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "assistant_conversations_insert_own" on public.assistant_conversations;
create policy "assistant_conversations_insert_own"
  on public.assistant_conversations for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "assistant_conversations_update_own" on public.assistant_conversations;
create policy "assistant_conversations_update_own"
  on public.assistant_conversations for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "assistant_conversations_delete_own" on public.assistant_conversations;
create policy "assistant_conversations_delete_own"
  on public.assistant_conversations for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "assistant_messages_select_own" on public.assistant_messages;
create policy "assistant_messages_select_own"
  on public.assistant_messages for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "assistant_messages_insert_own" on public.assistant_messages;
create policy "assistant_messages_insert_own"
  on public.assistant_messages for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.assistant_conversations ac
      where ac.id = conversation_id and ac.user_id = auth.uid()
    )
  );

drop policy if exists "assistant_messages_update_own" on public.assistant_messages;
create policy "assistant_messages_update_own"
  on public.assistant_messages for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.assistant_conversations ac
      where ac.id = conversation_id and ac.user_id = auth.uid()
    )
  );

drop policy if exists "assistant_messages_delete_own" on public.assistant_messages;
create policy "assistant_messages_delete_own"
  on public.assistant_messages for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. PERMISOS PARA ROL AUTHENTICATED (SIN ACCESO ANON)
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.assistant_conversations to authenticated;
grant select, insert, update, delete on public.assistant_messages to authenticated;
