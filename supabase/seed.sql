-- Dados de desenvolvimento (só o Supabase local; `npm run db:reset` recria tudo).
-- Salão fictício. O login do painel é criado por `npm run criar-dono -- demo`.

insert into saloes (id, slug, nome, endereco, telefone, plano, politica_cancelamento_horas, taxa_cancelamento_pct,
                    formas_pagamento, titulo_agenda, cor_acento, cor_fundo, cor_texto)
values ('00000000-0000-4000-8000-000000000001', 'demo', 'Salão Demo', 'Rua Exemplo, 100 · Centro', '+5554999990000',
        'plus', 24, 20, '{Pix,"Cartão de crédito","Cartão de débito",Dinheiro}', 'Escolha seu *horário*.',
        '#9A5E17', '#F5F0EB', '#1C1A18');

insert into profissionais (id, salao_id, nome) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'Bruna'),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 'Carol');

insert into servicos (id, salao_id, nome, duracao_min, preco, preco_a_partir_de) values
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000001', 'Manicure', 60, 45, false),
  ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000001', 'Pedicure', 45, 50, false),
  ('00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-000000000001', 'Alongamento em gel', 120, 160, true),
  ('00000000-0000-4000-8000-000000000024', '00000000-0000-4000-8000-000000000001', 'Design de sobrancelha', 30, 40, false);

insert into profissional_servicos (salao_id, profissional_id, servico_id) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000021'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000022'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000023'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000021'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000024');

-- Terça a sábado, 9h–12h e 13h–19h (sábado até 17h).
insert into expedientes (salao_id, profissional_id, dia_semana, inicio, fim)
select '00000000-0000-4000-8000-000000000001', p, d, t.i::time, case when d = 6 and t.f = '19:00' then '17:00'::time else t.f::time end
from unnest(array['00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012']::uuid[]) p,
     generate_series(2, 6) d,
     (values ('09:00', '12:00'), ('13:00', '19:00')) t(i, f);
