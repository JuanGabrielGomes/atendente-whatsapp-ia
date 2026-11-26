-- glim. salon · 0004: o atendente de IA (etapa 3). As ferramentas da IA chamam só estas funções
-- e as da 0001 (horarios_livres, agendar, meus_agendamentos, remarcar, cancelar). O telefone do
-- cliente vem sempre da conversa, no servidor.

alter table conversas add column processando_desde timestamptz;   -- trava: uma resposta por vez

-- Pedidos para falar com alguém da equipe (e outros avisos para o painel).
create table avisos (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  conversa_id uuid references conversas(id) on delete cascade,
  tipo text not null default 'humano' check (tipo in ('humano', 'erro')),
  texto text not null,
  criado_em timestamptz not null default now(),
  visto_em timestamptz
);
create index avisos_abertos on avisos (salao_id) where visto_em is null;
alter table avisos enable row level security;
create policy avisos_membro_le on avisos for select to authenticated using (salao_id in (select _meus_saloes()));
create policy avisos_membro_ve on avisos for update to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
revoke update on avisos from authenticated;
grant update (visto_em) on avisos to authenticated;

-- ───────────── Leitura para a IA ─────────────

create function bot_info_salao(p_salao uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'nome', s.nome,
    'endereco', s.endereco,
    'telefone', s.telefone,
    'formas_pagamento', s.formas_pagamento,
    'cancelamento_sem_taxa_ate_horas_antes', s.politica_cancelamento_horas,
    'taxa_cancelamento_pct', s.taxa_cancelamento_pct,
    'antecedencia_minima_minutos', s.antecedencia_min,
    'instrucoes_do_salao', s.instrucoes_extras,
    'slug', s.slug,
    'fuso', s.fuso,
    'funcionamento', coalesce((
      select jsonb_agg(jsonb_build_object('dia_semana', f.dia_semana, 'abre', to_char(f.inicio, 'HH24:MI'), 'fecha', to_char(f.fim, 'HH24:MI')) order by f.dia_semana)
      from funcionamento(s.id) f), '[]'::jsonb)
  )
  from saloes s where s.id = p_salao
$$;

create function bot_servicos(p_salao uuid, p_filtro text default null)
returns table (servico_id uuid, nome text, descricao text, duracao_min int, preco numeric, preco_a_partir_de boolean)
language sql stable security definer set search_path = public as $$
  select sv.id, sv.nome, sv.descricao, sv.duracao_min, sv.preco, sv.preco_a_partir_de
  from servicos sv
  where sv.salao_id = p_salao and sv.ativo
    and exists (select 1 from profissional_servicos ps join profissionais p on p.id = ps.profissional_id and p.ativo where ps.servico_id = sv.id)
    and (p_filtro is null or p_filtro = '' or sv.nome ilike '%' || p_filtro || '%' or sv.descricao ilike '%' || p_filtro || '%')
  order by sv.nome
$$;

create function bot_profissionais(p_salao uuid, p_servico uuid default null)
returns table (profissional_id uuid, nome text, servicos text[])
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(p.apelido, p.nome),
         array(select sv.nome from profissional_servicos ps join servicos sv on sv.id = ps.servico_id and sv.ativo
               where ps.profissional_id = p.id order by sv.nome)
  from profissionais p
  where p.salao_id = p_salao and p.ativo
    and (p_servico is null or exists (select 1 from profissional_servicos ps where ps.profissional_id = p.id and ps.servico_id = p_servico))
  order by 2
$$;

create function bot_nome_cliente(p_salao uuid, p_telefone text) returns text
language sql stable security definer set search_path = public as $$
  select nome from clientes where salao_id = p_salao and telefone_e164 = p_telefone
$$;

-- ───────────── Conversa ─────────────

-- Passa a conversa para a equipe (12 h) e deixa um aviso no painel.
create function wa_chamar_humano(p_conversa uuid, p_motivo text) returns void
language sql security definer set search_path = public as $$
  update conversas set modo = 'humano', humano_ate = now() + interval '12 hours' where id = p_conversa;
  insert into avisos (salao_id, conversa_id, tipo, texto)
  select salao_id, id, 'humano', left(coalesce(nullif(trim(p_motivo), ''), 'Cliente pediu para falar com alguém.'), 500)
  from conversas where id = p_conversa;
$$;

create function bot_registrar_evento(p_conversa uuid, p_ferramenta text, p_entrada jsonb, p_saida jsonb, p_erro text default null)
returns void
language sql security definer set search_path = public as $$
  insert into eventos_bot (salao_id, conversa_id, ferramenta, entrada, saida, erro)
  select salao_id, id, p_ferramenta, p_entrada, p_saida, p_erro from conversas where id = p_conversa;
$$;

-- Última mensagem do cliente (para juntar rajadas: só responde quem chegou por último).
create function wa_ultima_entrada(p_conversa uuid) returns text
language sql stable security definer set search_path = public as $$
  select wa_message_id from mensagens where conversa_id = p_conversa and direcao = 'in'
  order by criado_em desc, id desc limit 1
$$;

-- Reserva a vez de responder. Falha se outra resposta está em andamento (trava de 90 s)
-- ou se a conversa voltou para a equipe enquanto esperava.
create function wa_reservar_turno(p_conversa uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v boolean;
begin
  update conversas set processando_desde = now()
  where id = p_conversa
    and modo = 'bot'
    and (processando_desde is null or processando_desde < now() - interval '90 seconds')
  returning true into v;
  return coalesce(v, false);
end $$;

create function wa_liberar_turno(p_conversa uuid) returns void
language sql security definer set search_path = public as $$
  update conversas set processando_desde = null where id = p_conversa;
$$;

-- Histórico recente da conversa, do mais antigo para o mais novo.
create function wa_historico(p_conversa uuid, p_limite int default 20)
returns table (direcao text, autor text, tipo text, texto text, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select m.direcao, m.autor, m.tipo, m.texto, m.criado_em from mensagens m
    where m.conversa_id = p_conversa order by m.criado_em desc, m.id desc limit least(greatest(p_limite, 1), 50)
  ) x order by criado_em
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'bot_info_salao(uuid)', 'bot_servicos(uuid, text)', 'bot_profissionais(uuid, uuid)', 'bot_nome_cliente(uuid, text)',
    'wa_chamar_humano(uuid, text)', 'bot_registrar_evento(uuid, text, jsonb, jsonb, text)', 'wa_ultima_entrada(uuid)',
    'wa_reservar_turno(uuid)', 'wa_liberar_turno(uuid)', 'wa_historico(uuid, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
