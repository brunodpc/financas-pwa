-- Concede privilégios de tabela para as roles usadas pelo app.
-- RLS continua sendo a barreira de segurança: cada usuário só acessa as próprias linhas.
-- As tabelas de convite (beta_invites / beta_allowed_domains) ficam de fora de propósito.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.categories,
  public.subcategories, public.accounts, public.cards, public.people,
  public.payment_methods, public.statuses, public.tags, public.config,
  public.savings, public.transactions to authenticated;

grant select on public.categories, public.subcategories, public.accounts,
  public.cards, public.people, public.payment_methods, public.statuses,
  public.tags, public.config, public.savings, public.transactions to anon;

-- Garante que tabelas futuras criadas no schema public sigam o mesmo padrão.
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant select on tables to anon;
