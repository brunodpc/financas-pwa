-- Catálogo inicial (template privado) de categorias, subcategorias e config do resumo.
-- Os dados do template são inseridos diretamente no banco pelo administrador (fora do repositório).
-- Cada usuário recebe o template uma única vez; exclusões feitas pelo usuário não reaparecem sozinhas.

create table if not exists public.catalog_template_categories (
  id text primary key,
  name text not null,
  color text not null default '#6366f1',
  icon text not null default '',
  active boolean not null default true
);

create table if not exists public.catalog_template_subcategories (
  id text primary key,
  category_id text not null references public.catalog_template_categories(id) on delete cascade,
  name text not null,
  active boolean not null default true
);

create table if not exists public.catalog_template_config (
  id text primary key,
  block text not null check (block in ('Receitas', 'Fixos', 'Variavel', 'Investimento')),
  res_id text not null default '',
  show boolean not null default true,
  category_id text not null references public.catalog_template_categories(id) on delete cascade,
  subcategory_id text not null default '',
  name text not null default '',
  type text not null default 'Categoria' check (type in ('Categoria', 'Subcategoria')),
  color text not null default '',
  icon text not null default '',
  card_id text not null default ''
);

create table if not exists public.catalog_template_meta (
  id text primary key check (id = 'default'),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

insert into public.catalog_template_meta (id, version)
values ('default', 1)
on conflict (id) do nothing;

create table if not exists public.user_catalog_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  applied_version integer not null default 0,
  applied_at timestamptz not null default now()
);

alter table public.catalog_template_categories enable row level security;
alter table public.catalog_template_subcategories enable row level security;
alter table public.catalog_template_config enable row level security;
alter table public.catalog_template_meta enable row level security;
alter table public.user_catalog_state enable row level security;

-- 0003_grants.sql tem default privileges para tabelas novas: revogar explicitamente aqui.
revoke all on public.catalog_template_categories,
  public.catalog_template_subcategories,
  public.catalog_template_config,
  public.catalog_template_meta,
  public.user_catalog_state from public, anon, authenticated;

create or replace function public.apply_catalog_template(p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_version integer;
  v_applied integer := 0;
  v_cat_count integer := 0;
  v_sub_count integer := 0;
  v_cfg_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.';
  end if;

  select m.version into v_version
  from public.catalog_template_meta m
  where m.id = 'default';
  v_version := coalesce(v_version, 1);

  select s.applied_version into v_applied
  from public.user_catalog_state s
  where s.user_id = v_uid;

  if not coalesce(p_force, false) and coalesce(v_applied, 0) >= v_version then
    return jsonb_build_object(
      'applied', false,
      'version', v_version,
      'applied_version', coalesce(v_applied, 0)
    );
  end if;

  -- 1. Categorias: ignora as que já existem para o usuário por id ou por nome.
  insert into public.categories (user_id, id, name, color, icon, active)
  select v_uid, tc.id, tc.name, tc.color, tc.icon, tc.active
  from public.catalog_template_categories tc
  where not exists (
    select 1 from public.categories c
    where c.user_id = v_uid and c.id = tc.id
  )
  and not exists (
    select 1 from public.categories c
    where c.user_id = v_uid and lower(c.name) = lower(tc.name)
  )
  on conflict (user_id, id) do nothing;
  get diagnostics v_cat_count = row_count;

  -- 2. Subcategorias: aponta para a categoria do usuário (mesmo id ou mesma nome equivalente).
  insert into public.subcategories (user_id, id, category_id, name, active)
  select v_uid, ts.id, target_cat.id, ts.name, ts.active
  from public.catalog_template_subcategories ts
  join lateral (
    select coalesce(by_id.id, by_name.id) as id
    from (select 1) as one
    left join lateral (
      select c.id from public.categories c
      where c.user_id = v_uid and c.id = ts.category_id limit 1
    ) by_id on true
    left join lateral (
      select c.id from public.categories c
      join public.catalog_template_categories tc on tc.id = ts.category_id
      where c.user_id = v_uid and lower(c.name) = lower(tc.name)
      order by c.id limit 1
    ) by_name on true
  ) target_cat on target_cat.id is not null
  where not exists (
    select 1 from public.subcategories s
    where s.user_id = v_uid
      and s.category_id = target_cat.id
      and lower(s.name) = lower(ts.name)
  )
  on conflict (user_id, id) do nothing;
  get diagnostics v_sub_count = row_count;

  -- 3. Config do resumo: remapeia categoria/subcategoria para os ids existentes do usuário.
  insert into public.config (
    user_id, id, block, res_id, show, category_id, subcategory_id, name, type, color, icon, card_id
  )
  select
    v_uid,
    tc.id,
    tc.block,
    tc.res_id,
    tc.show,
    target_cat.id,
    target_sub.subcategory_id,
    coalesce(nullif(tc.name, ''), ts_sub.name, tc_cat.name, ''),
    tc.type,
    tc.color,
    tc.icon,
    tc.card_id
  from public.catalog_template_config tc
  join public.catalog_template_categories tc_cat on tc_cat.id = tc.category_id
  left join public.catalog_template_subcategories ts_sub on ts_sub.id = tc.subcategory_id
  join lateral (
    select coalesce(by_id.id, by_name.id) as id
    from (select 1) as one
    left join lateral (
      select c.id from public.categories c
      where c.user_id = v_uid and c.id = tc.category_id limit 1
    ) by_id on true
    left join lateral (
      select c.id from public.categories c
      where c.user_id = v_uid and lower(c.name) = lower(tc_cat.name)
      order by c.id limit 1
    ) by_name on true
  ) target_cat on target_cat.id is not null
  cross join lateral (
    select case
      when tc.subcategory_id = '' then ''
      else coalesce(
        (
          select s.id from public.subcategories s
          where s.user_id = v_uid and s.id = tc.subcategory_id
          limit 1
        ),
        (
          select s.id from public.subcategories s
          where s.user_id = v_uid
            and s.category_id = target_cat.id
            and ts_sub.id is not null
            and lower(s.name) = lower(ts_sub.name)
          order by s.id limit 1
        ),
        tc.subcategory_id
      )
    end as subcategory_id
  ) target_sub
  where not exists (
    select 1 from public.config c
    where c.user_id = v_uid
      and c.block = tc.block
      and c.category_id = target_cat.id
      and c.subcategory_id = target_sub.subcategory_id
  )
  on conflict (user_id, id) do nothing;
  get diagnostics v_cfg_count = row_count;

  insert into public.user_catalog_state (user_id, applied_version, applied_at)
  values (v_uid, v_version, now())
  on conflict (user_id) do update
    set applied_version = excluded.applied_version,
        applied_at = excluded.applied_at;

  return jsonb_build_object(
    'applied', true,
    'version', v_version,
    'applied_version', v_version,
    'categories', v_cat_count,
    'subcategories', v_sub_count,
    'config', v_cfg_count
  );
end;
$$;

create or replace function public.catalog_template_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_version integer;
  v_applied integer;
  v_applied_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.';
  end if;

  select m.version into v_version
  from public.catalog_template_meta m
  where m.id = 'default';

  select s.applied_version, s.applied_at into v_applied, v_applied_at
  from public.user_catalog_state s
  where s.user_id = v_uid;

  return jsonb_build_object(
    'version', coalesce(v_version, 1),
    'applied_version', coalesce(v_applied, 0),
    'applied_at', v_applied_at
  );
end;
$$;

-- Postgres concede EXECUTE a PUBLIC por padrão; revogar antes de liberar só para authenticated.
revoke all on function public.apply_catalog_template(boolean) from public, anon;
grant execute on function public.apply_catalog_template(boolean) to authenticated;

revoke all on function public.catalog_template_status() from public, anon;
grant execute on function public.catalog_template_status() to authenticated;
