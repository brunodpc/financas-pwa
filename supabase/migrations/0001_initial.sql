-- Estrutura equivalente às abas normalizadas da planilha original.
-- Todas as tabelas usam chave composta (user_id, id) para permitir múltiplos usuários.
-- RLS garante que cada usuário veja apenas os próprios registros.

create extension if not exists pgcrypto;

create table if not exists public.categories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  color text default '#6366f1',
  icon text default '',
  active boolean default true,
  primary key (user_id, id)
);

create table if not exists public.subcategories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  category_id text not null,
  name text not null,
  active boolean default true,
  primary key (user_id, id)
);

create table if not exists public.accounts (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  type text default '',
  initial_balance numeric(14, 2) default 0,
  primary key (user_id, id)
);

create table if not exists public.cards (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  account_id text,
  limit_amount numeric(14, 2) default 0,
  closing_day integer default 1,
  due_day integer default 1,
  active boolean default true,
  primary key (user_id, id)
);

create table if not exists public.people (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  relationship text default '',
  active boolean default true,
  primary key (user_id, id)
);

create table if not exists public.payment_methods (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  primary key (user_id, id)
);

create table if not exists public.statuses (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  primary key (user_id, id)
);

create table if not exists public.tags (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  group_name text default '',
  pattern text default '',
  primary key (user_id, id)
);

create table if not exists public.config (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  block text not null,
  res_id text not null,
  show boolean default true,
  category_id text not null,
  subcategory_id text default '',
  name text not null,
  type text default 'Categoria',
  color text default '',
  icon text default '',
  card_id text default '',
  primary key (user_id, id)
);

create table if not exists public.savings (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  target numeric(14, 2) default 0,
  current numeric(14, 2) default 0,
  color text default '#34d399',
  icon text default '',
  primary key (user_id, id)
);

create table if not exists public.transactions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  date date not null,
  description text not null,
  amount numeric(14, 2) not null,
  payment_method_id text,
  category_id text,
  subcategory_id text default '',
  card_id text default '',
  account_id text,
  person_id text,
  status_id text,
  installment integer,
  total_installments integer,
  total_amount numeric(14, 2),
  month_payment integer not null,
  year_payment integer not null,
  tag_id text default '',
  notes text default '',
  series_id text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (user_id, id)
);

create index if not exists transactions_user_month_idx on public.transactions (user_id, year_payment, month_payment);
create index if not exists transactions_user_card_idx on public.transactions (user_id, card_id);
create index if not exists transactions_user_person_idx on public.transactions (user_id, person_id);

-- Políticas de RLS para todas as tabelas.
do $$
declare
  table_name text;
  tables text[] := array[
    'categories', 'subcategories', 'accounts', 'cards', 'people',
    'payment_methods', 'statuses', 'tags', 'config', 'savings', 'transactions'
  ];
begin
  foreach table_name in array tables loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists "own_select" on public.%I', table_name);
    execute format('drop policy if exists "own_insert" on public.%I', table_name);
    execute format('drop policy if exists "own_update" on public.%I', table_name);
    execute format('drop policy if exists "own_delete" on public.%I', table_name);
    execute format('create policy "own_select" on public.%I for select using (auth.uid() = user_id)', table_name);
    execute format('create policy "own_insert" on public.%I for insert with check (auth.uid() = user_id)', table_name);
    execute format('create policy "own_update" on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)', table_name);
    execute format('create policy "own_delete" on public.%I for delete using (auth.uid() = user_id)', table_name);
  end loop;
end $$;
