-- Beta fechado: só e-mails convidados (ou de domínios liberados) podem criar conta.
-- Rode este arquivo depois de 0001_initial.sql.
-- As tabelas não têm política para anon/authenticated: somente o dono do projeto
-- (service_role / SQL Editor) pode gerenciar convites.

create table if not exists public.beta_invites (
  email text primary key,
  active boolean not null default true,
  note text default '',
  created_at timestamptz not null default now()
);

alter table public.beta_invites enable row level security;

create table if not exists public.beta_allowed_domains (
  domain text primary key,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.beta_allowed_domains enable row level security;

-- security definer: o trigger funciona mesmo quando disparado pelo Supabase Auth.
create or replace function public.enforce_beta_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_domain text := split_part(v_email, '@', 2);
  v_allowed boolean := false;
begin
  if v_email = '' then
    return new;
  end if;

  select
    exists (select 1 from public.beta_invites where active and lower(email) = v_email)
    or exists (select 1 from public.beta_allowed_domains where active and lower(domain) = v_domain)
  into v_allowed;

  if not v_allowed then
    raise exception 'E-mail % não está autorizado no beta.', v_email
      using hint = 'Peça um convite ao administrador do projeto.';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_beta_invite on auth.users;
create trigger enforce_beta_invite
  before insert or update of email on auth.users
  for each row
  execute function public.enforce_beta_invite();

-- Exemplos de uso (SQL Editor):
--   insert into public.beta_invites (email, note) values ('amigo@empresa.com', 'Beta trabalho');
--   insert into public.beta_allowed_domains (domain) values ('empresa.com');
--   update public.beta_invites set active = false where email = 'amigo@empresa.com';
--
-- Depois de adicionar o e-mail, use Authentication → Users → Invite user no Supabase.
-- A ordem importa: convide apenas depois de liberar o e-mail na tabela acima.
