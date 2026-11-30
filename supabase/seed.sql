-- Opcional: cria uma base inicial fictícia para um usuário já cadastrado.
-- No Supabase: SQL Editor > New query > cole o arquivo > execute.
-- Descubra o UUID em Authentication > Users.

create or replace function public.seed_demo_data(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.categories (user_id, id, name, color, icon) values
    (p_user, 'CAT001', 'Alimentação', '#f59e0b', '🍔'),
    (p_user, 'CAT002', 'Mercado', '#22c55e', '🛒'),
    (p_user, 'CAT003', 'Transporte', '#3b82f6', '🚗'),
    (p_user, 'CAT004', 'Moradia', '#a16207', '🏠'),
    (p_user, 'CAT005', 'Saúde', '#ef4444', '❤️'),
    (p_user, 'CAT006', 'Compras', '#a855f7', '🛍️'),
    (p_user, 'CAT007', 'Assinaturas', '#6366f1', '📺'),
    (p_user, 'CAT008', 'Educação', '#14b8a6', '📚'),
    (p_user, 'CAT009', 'Lazer', '#eab308', '🎮'),
    (p_user, 'CAT010', 'Financeiro', '#64748b', '💳'),
    (p_user, 'CAT011', 'Receitas', '#16a34a', '💰'),
    (p_user, 'CAT012', 'Investimentos', '#0f766e', '📈'),
    (p_user, 'CAT013', 'Transferências', '#92400e', '🔄'),
    (p_user, 'CAT014', 'Trabalho', '#7c3aed', '💼'),
    (p_user, 'CAT015', 'Diversos', '#94a3b8', '📌')
  on conflict (user_id, id) do nothing;

  insert into public.payment_methods (user_id, id, name) values
    (p_user, 'PAY001', 'Pix'),
    (p_user, 'PAY002', 'Cartão de débito'),
    (p_user, 'PAY003', 'Cartão de crédito'),
    (p_user, 'PAY004', 'Dinheiro'),
    (p_user, 'PAY005', 'Transferência'),
    (p_user, 'PAY006', 'Débito automático'),
    (p_user, 'PAY007', 'Recebidos')
  on conflict (user_id, id) do nothing;

  insert into public.statuses (user_id, id, name) values
    (p_user, 'ST001', 'Pago'),
    (p_user, 'ST002', 'Cancelado'),
    (p_user, 'ST003', 'Recebido'),
    (p_user, 'ST004', 'Pendente'),
    (p_user, 'ST005', 'Devendo')
  on conflict (user_id, id) do nothing;

  insert into public.accounts (user_id, id, name, type, initial_balance) values
    (p_user, 'ACC001', 'Carteira', 'Dinheiro', 240),
    (p_user, 'ACC002', 'Conta principal', 'PIX', 1850),
    (p_user, 'ACC003', 'Conta corrente', 'Débito', 620),
    (p_user, 'ACC004', 'Cartão principal', 'Crédito', 0),
    (p_user, 'ACC005', 'Cartão secundário', 'Crédito', 0)
  on conflict (user_id, id) do nothing;

  insert into public.cards (user_id, id, name, account_id, limit_amount, closing_day, due_day) values
    (p_user, 'CRD001', 'Cartão principal', 'ACC004', 6800, 5, 12),
    (p_user, 'CRD002', 'Cartão secundário', 'ACC005', 3200, 12, 20)
  on conflict (user_id, id) do nothing;

  insert into public.people (user_id, id, name, relationship) values
    (p_user, 'PES001', 'Titular', 'Titular'),
    (p_user, 'PES002', 'Familiar A', 'Família'),
    (p_user, 'PES003', 'Familiar B', 'Família'),
    (p_user, 'PES004', 'Colega A', 'Rateio'),
    (p_user, 'PES005', 'Colega B', 'Rateio'),
    (p_user, 'PES006', 'Colega C', 'Rateio'),
    (p_user, 'PES007', 'Inquilino', 'Imóvel')
  on conflict (user_id, id) do nothing;

  insert into public.tags (user_id, id, name, group_name, pattern) values
    (p_user, 'TAG001', 'marketplace', 'Compras', 'mercado livre|mercadolivre|amazon'),
    (p_user, 'TAG002', 'combustível', 'Transporte', 'posto|combustível'),
    (p_user, 'TAG003', 'delivery', 'Alimentação', 'ifood|99food|delivery'),
    (p_user, 'TAG004', 'farmácia', 'Saúde', 'farmácia|drogaria'),
    (p_user, 'TAG005', 'streaming', 'Assinaturas', 'prime video|crunchyroll|streaming'),
    (p_user, 'TAG006', 'supermercado', 'Mercado', 'mercado|supermercado|atacarejo')
  on conflict (user_id, id) do nothing;

  insert into public.savings (user_id, id, name, target, current, color, icon) values
    (p_user, 'SAV001', 'Reserva de emergência', 18000, 6420, '#34d399', '🛟'),
    (p_user, 'SAV002', 'Reserva de oportunidade', 12000, 4180, '#818cf8', '✨'),
    (p_user, 'SAV003', 'Viagem', 8000, 1950, '#fbbf24', '✈️')
  on conflict (user_id, id) do nothing;

  insert into public.config (user_id, id, block, res_id, show, category_id, subcategory_id, name, type) values
    (p_user, 'CFG001', 'Receitas', 'RES001', true, 'CAT011', '', 'Salário', 'Categoria'),
    (p_user, 'CFG010', 'Fixos', 'RES010', true, 'CAT004', '', 'Moradia', 'Categoria'),
    (p_user, 'CFG020', 'Variavel', 'RES020', true, 'CAT001', '', 'Alimentação', 'Categoria'),
    (p_user, 'CFG021', 'Variavel', 'RES021', true, 'CAT002', '', 'Mercado', 'Categoria'),
    (p_user, 'CFG022', 'Variavel', 'RES022', true, 'CAT003', '', 'Transporte', 'Categoria'),
    (p_user, 'CFG030', 'Investimento', 'RES030', true, 'CAT012', '', 'Investimentos', 'Categoria')
  on conflict (user_id, id) do nothing;

  insert into public.subcategories (user_id, id, category_id, name) values
    (p_user, 'SUB001', 'CAT001', 'Restaurantes'),
    (p_user, 'SUB002', 'CAT002', 'Supermercado'),
    (p_user, 'SUB003', 'CAT003', 'Combustível'),
    (p_user, 'SUB004', 'CAT004', 'Aluguel'),
    (p_user, 'SUB005', 'CAT011', 'Salário'),
    (p_user, 'SUB006', 'CAT012', 'Reserva de emergência')
  on conflict (user_id, id) do nothing;

  insert into public.transactions (
    user_id, id, date, description, amount, payment_method_id, category_id,
    subcategory_id, person_id, status_id, month_payment, year_payment
  ) values
    (p_user, 'DEMO001', current_date, 'Salário (exemplo)', 3200, 'PAY007', 'CAT011', 'SUB005', 'PES001', 'ST003', extract(month from current_date)::int, extract(year from current_date)::int),
    (p_user, 'DEMO002', current_date, 'Mercado (exemplo)', 186.4, 'PAY001', 'CAT002', 'SUB002', 'PES001', 'ST001', extract(month from current_date)::int, extract(year from current_date)::int),
    (p_user, 'DEMO003', current_date, 'Corrida (exemplo)', 18.9, 'PAY003', 'CAT003', 'SUB003', 'PES001', 'ST001', extract(month from current_date)::int, extract(year from current_date)::int)
  on conflict (user_id, id) do nothing;
end;
$$;

-- Apenas o dono do projeto (service_role/postgres) pode semear dados.
revoke all on function public.seed_demo_data(uuid) from anon, authenticated;

-- Exemplo de uso:
-- select public.seed_demo_data('00000000-0000-0000-0000-000000000000'::uuid);
