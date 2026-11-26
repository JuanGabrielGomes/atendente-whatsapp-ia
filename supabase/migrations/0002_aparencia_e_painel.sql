-- glim. salon · 0002: aparência da agenda (marca do salão) e ajustes para o painel.

alter table saloes
  add column cor_acento text not null default '#C27D2B' check (cor_acento ~ '^#[0-9a-fA-F]{6}$'),
  add column cor_fundo text not null default '#F5F0EB' check (cor_fundo ~ '^#[0-9a-fA-F]{6}$'),
  add column cor_texto text not null default '#1C1A18' check (cor_texto ~ '^#[0-9a-fA-F]{6}$'),
  add column titulo_agenda text,
  add column publicado boolean not null default true;  -- false tira a agenda pública do ar

grant update (cor_acento, cor_fundo, cor_texto, titulo_agenda) on saloes to authenticated;

-- Horário de funcionamento para mostrar ao cliente (agenda e atendente): união dos expedientes.
create function funcionamento(p_salao uuid)
returns table (dia_semana smallint, inicio time, fim time)
language sql stable security definer set search_path = public as $$
  select e.dia_semana, min(e.inicio), max(e.fim)
  from expedientes e join profissionais p on p.id = e.profissional_id and p.ativo
  where e.salao_id = p_salao
  group by e.dia_semana
  order by e.dia_semana
$$;

revoke execute on function funcionamento(uuid) from public, anon, authenticated;
grant execute on function funcionamento(uuid) to service_role;

-- Forma de pagamento escolhida pelo cliente na agenda web (informativa; a cobrança é no salão).
alter table agendamentos add column forma_pagamento text;
