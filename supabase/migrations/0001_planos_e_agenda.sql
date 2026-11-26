-- glim. salões · 0001: planos e agenda real (multi-tenant).
-- Um projeto Supabase para todos os salões; tudo que é do salão tem salao_id e RLS.
-- A agenda web e o atendente do WhatsApp usam as mesmas funções (seção "Funções").
-- Datas: timestamptz no banco; dia e hora "de parede" sempre no fuso do salão.

create extension if not exists btree_gist;

-- ───────────────────────── Planos ─────────────────────────
-- glim. salon: Essencial, Plus e PRO, empilhados (cada um tem tudo do anterior).
-- Espelho de lib/planos.ts (o teste compara os dois).

create table planos (
  id text primary key check (id in ('essencial', 'plus', 'pro')),
  nome text not null,
  mensal numeric(10,2) not null,
  implantacao numeric(10,2) not null,
  profissionais_incluidos int not null,
  profissionais_max int,                       -- null = sem teto (extra pago por profissional)
  extra_por_profissional numeric(10,2) not null default 0,
  recursos_plus boolean not null default false,       -- acesso por profissional, ficha do cliente, relatório mensal
  atendente_whatsapp boolean not null default false,  -- atendente IA + lembretes no WhatsApp
  ordem int not null
);

insert into planos (id, nome, mensal, implantacao, profissionais_incluidos, profissionais_max, extra_por_profissional, recursos_plus, atendente_whatsapp, ordem) values
  ('essencial', 'Essencial',  59,  790, 3, 3,    0,  false, false, 1),
  ('plus',      'Plus',       79,  990, 6, null, 15, true,  false, 2),
  ('pro',       'PRO',       229, 1290, 6, null, 15, true,  true,  3);

-- ───────────────────────── Salões ─────────────────────────

create table saloes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  nome text not null,
  endereco text,
  telefone text,
  fuso text not null default 'America/Sao_Paulo',
  plano text not null default 'essencial' references planos(id),
  politica_cancelamento_horas int not null default 24 check (politica_cancelamento_horas >= 0),
  taxa_cancelamento_pct numeric(5,2) check (taxa_cancelamento_pct between 0 and 100),
  formas_pagamento text[] not null default '{}',
  passo_min int not null default 30 check (passo_min between 5 and 120),        -- grade de horários
  antecedencia_min int not null default 60 check (antecedencia_min >= 0),       -- mínimo antes de marcar
  bot_ativo boolean not null default false,
  instrucoes_extras text,
  criado_em timestamptz not null default now()
);

-- Quem acessa o painel de cada salão (Supabase Auth).
create table membros (
  salao_id uuid not null references saloes(id) on delete cascade,
  user_id uuid not null,
  papel text not null default 'dono' check (papel in ('dono', 'equipe')),
  primary key (salao_id, user_id)
);

create table profissionais (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  nome text not null,
  apelido text,
  ativo boolean not null default true,
  unique (salao_id, id)
);

create table servicos (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  nome text not null,
  descricao text,
  duracao_min int not null check (duracao_min between 5 and 600),
  preco numeric(10,2) check (preco >= 0),
  preco_a_partir_de boolean not null default false,
  ativo boolean not null default true,
  unique (salao_id, id)
);

-- FKs compostas com salao_id: um serviço de um salão nunca liga num profissional de outro.
create table profissional_servicos (
  salao_id uuid not null,
  profissional_id uuid not null,
  servico_id uuid not null,
  duracao_min_override int check (duracao_min_override between 5 and 600),
  primary key (profissional_id, servico_id),
  foreign key (salao_id, profissional_id) references profissionais(salao_id, id) on delete cascade,
  foreign key (salao_id, servico_id) references servicos(salao_id, id) on delete cascade
);

-- Vários por dia para o intervalo de almoço. dia_semana: 0 = domingo.
create table expedientes (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null,
  profissional_id uuid not null,
  dia_semana smallint not null check (dia_semana between 0 and 6),
  inicio time not null,
  fim time not null check (fim > inicio),
  foreign key (salao_id, profissional_id) references profissionais(salao_id, id) on delete cascade
);

-- profissional_id null = o salão inteiro (feriado, reforma).
create table bloqueios (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  profissional_id uuid,
  inicio timestamptz not null,
  fim timestamptz not null check (fim > inicio),
  motivo text,
  foreign key (salao_id, profissional_id) references profissionais(salao_id, id) on delete cascade
);

create table clientes (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  nome text,
  telefone_e164 text not null check (telefone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  opt_in_lembrete boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (salao_id, telefone_e164),
  unique (salao_id, id)
);

create table agendamentos (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null,
  cliente_id uuid not null,
  profissional_id uuid not null,
  servico_id uuid not null,
  inicio timestamptz not null,
  fim timestamptz not null check (fim > inicio),
  preco numeric(10,2),                                  -- valor no momento da reserva
  status text not null default 'confirmado' check (status in ('confirmado', 'cancelado', 'concluido', 'faltou')),
  origem text not null check (origem in ('web', 'bot', 'painel')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (salao_id) references saloes(id) on delete cascade,
  foreign key (salao_id, cliente_id) references clientes(salao_id, id),
  foreign key (salao_id, profissional_id) references profissionais(salao_id, id),
  foreign key (salao_id, servico_id) references servicos(salao_id, id),
  -- Conflito de horário: dois agendamentos confirmados do mesmo profissional nunca se sobrepõem,
  -- nem com duas reservas ao mesmo tempo. O segundo insert falha (exclusion_violation).
  constraint agendamento_sem_conflito exclude using gist (
    profissional_id with =,
    tstzrange(inicio, fim, '[)') with &&
  ) where (status = 'confirmado')
);

create index agendamentos_salao_inicio on agendamentos (salao_id, inicio);
create index agendamentos_cliente on agendamentos (cliente_id, inicio);
create index bloqueios_salao on bloqueios (salao_id, inicio);
create index expedientes_prof on expedientes (profissional_id, dia_semana);

-- ───────────────────────── Regras do plano ─────────────────────────

-- Teto de profissionais ativos (Essencial: 3).
create function _checa_limite_profissionais() returns trigger
language plpgsql set search_path = public as $$
declare v_max int; v_ativos int;
begin
  if not new.ativo then return new; end if;
  select p.profissionais_max into v_max from saloes s join planos p on p.id = s.plano where s.id = new.salao_id;
  if v_max is null then return new; end if;
  select count(*) into v_ativos from profissionais where salao_id = new.salao_id and ativo and id <> new.id;
  if v_ativos + 1 > v_max then
    raise exception 'limite_profissionais: o plano permite % profissionais ativos', v_max using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger profissionais_limite before insert or update of ativo, salao_id on profissionais
  for each row execute function _checa_limite_profissionais();

-- Atendente no WhatsApp só no plano que o inclui; trocar de plano respeita os dois limites.
create function _checa_plano_salao() returns trigger
language plpgsql set search_path = public as $$
declare pl planos; v_ativos int;
begin
  select * into pl from planos where id = new.plano;
  if new.bot_ativo and not pl.atendente_whatsapp then
    raise exception 'plano_sem_atendente: o plano % não inclui o atendente no WhatsApp', pl.nome using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.plano is distinct from old.plano and pl.profissionais_max is not null then
    select count(*) into v_ativos from profissionais where salao_id = new.id and ativo;
    if v_ativos > pl.profissionais_max then
      raise exception 'limite_profissionais: % profissionais ativos, o plano % permite %', v_ativos, pl.nome, pl.profissionais_max using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

create trigger saloes_plano before insert or update of plano, bot_ativo on saloes
  for each row execute function _checa_plano_salao();

-- ───────────────────────── RLS ─────────────────────────
-- Painel: membros leem e editam só o próprio salão. Cliente final (web) e bot não usam
-- as tabelas diretamente: passam pelas funções abaixo, chamadas pelo servidor.

create function _meus_saloes() returns setof uuid
language sql stable security definer set search_path = public as $$
  select salao_id from membros where user_id = auth.uid()
$$;

alter table planos enable row level security;
alter table saloes enable row level security;
alter table membros enable row level security;
alter table profissionais enable row level security;
alter table servicos enable row level security;
alter table profissional_servicos enable row level security;
alter table expedientes enable row level security;
alter table bloqueios enable row level security;
alter table clientes enable row level security;
alter table agendamentos enable row level security;

create policy planos_leitura on planos for select to anon, authenticated using (true);

create policy saloes_membro_le on saloes for select to authenticated using (id in (select _meus_saloes()));
create policy saloes_membro_edita on saloes for update to authenticated
  using (id in (select _meus_saloes())) with check (id in (select _meus_saloes()));
-- O salão não troca o próprio plano: só colunas operacionais são editáveis pelo painel.
revoke update on saloes from authenticated;
grant update (nome, endereco, telefone, politica_cancelamento_horas, taxa_cancelamento_pct, formas_pagamento,
              passo_min, antecedencia_min, bot_ativo, instrucoes_extras) on saloes to authenticated;

create policy membros_le_os_seus on membros for select to authenticated using (user_id = auth.uid());

create policy profissionais_membro on profissionais for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy servicos_membro on servicos for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy profissional_servicos_membro on profissional_servicos for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy expedientes_membro on expedientes for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy bloqueios_membro on bloqueios for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy clientes_membro on clientes for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
create policy agendamentos_membro on agendamentos for all to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));

-- ───────────────────────── Funções da agenda ─────────────────────────
-- Usadas pela agenda web e pelo atendente do WhatsApp (ferramentas da IA).
-- Telefone do cliente sempre vem do servidor (sessão web ou número da conversa), nunca da IA.
-- Retorno de erro: {"ok": false, "erro": "<codigo>"}.

-- O intervalo [ini, fim) cabe num expediente do profissional e não cai em bloqueio.
create function _cabe_na_agenda(p_salao uuid, p_profissional uuid, p_inicio timestamptz, p_fim timestamptz)
returns boolean language sql stable set search_path = public as $$
  select exists (
    select 1
    from saloes s
    join expedientes e on e.salao_id = s.id and e.profissional_id = p_profissional
    where s.id = p_salao
      and e.dia_semana = extract(dow from (p_inicio at time zone s.fuso))
      and (p_inicio at time zone s.fuso)::date = ((p_fim - interval '1 microsecond') at time zone s.fuso)::date
      and (p_inicio at time zone s.fuso)::time >= e.inicio
      and (p_fim at time zone s.fuso)::time <= e.fim
      and (p_fim at time zone s.fuso)::time > e.inicio
  ) and not exists (
    select 1 from bloqueios b
    where b.salao_id = p_salao
      and (b.profissional_id is null or b.profissional_id = p_profissional)
      and tstzrange(b.inicio, b.fim, '[)') && tstzrange(p_inicio, p_fim, '[)')
  )
$$;

-- Duração do serviço com o profissional (null se ele não faz esse serviço ou algum está inativo).
create function _duracao(p_salao uuid, p_servico uuid, p_profissional uuid)
returns int language sql stable set search_path = public as $$
  select coalesce(ps.duracao_min_override, sv.duracao_min)
  from profissional_servicos ps
  join servicos sv on sv.id = ps.servico_id and sv.salao_id = ps.salao_id
  join profissionais p on p.id = ps.profissional_id and p.salao_id = ps.salao_id
  where ps.salao_id = p_salao and ps.servico_id = p_servico and ps.profissional_id = p_profissional
    and sv.ativo and p.ativo
$$;

-- Horários livres de um serviço. p_profissional null = "tanto faz".
-- p_periodo: manha (< 12h), tarde (12h–18h), noite (>= 18h). Janela de no máximo 31 dias.
create function horarios_livres(
  p_salao uuid,
  p_servico uuid,
  p_profissional uuid default null,
  p_de date default null,
  p_ate date default null,
  p_periodo text default null,
  p_limite int default 6
) returns table (profissional_id uuid, profissional text, inicio timestamptz, fim timestamptz)
language sql stable security definer set search_path = public as $$
  with s as (
    select * from saloes where id = p_salao
  ), janela as (
    select coalesce(p_de, (now() at time zone s.fuso)::date) as de from s
  ), dias as (
    select generate_series(j.de, least(coalesce(p_ate, j.de + 6), j.de + 30), interval '1 day')::date as dia
    from janela j
  ), profs as (
    select p.id, coalesce(p.apelido, p.nome) as nome, coalesce(ps.duracao_min_override, sv.duracao_min) as dur
    from profissionais p
    join profissional_servicos ps on ps.profissional_id = p.id and ps.salao_id = p.salao_id
    join servicos sv on sv.id = ps.servico_id and sv.salao_id = p.salao_id
    where p.salao_id = p_salao and p.ativo and sv.ativo and sv.id = p_servico
      and (p_profissional is null or p.id = p_profissional)
  ), grade as (
    select pr.id, pr.nome, pr.dur,
           generate_series(d.dia + e.inicio, d.dia + e.fim - make_interval(mins => pr.dur), make_interval(mins => s.passo_min)) as local_ini
    from profs pr
    cross join dias d
    cross join s
    join expedientes e on e.profissional_id = pr.id and e.dia_semana = extract(dow from d.dia)
  ), cand as (
    select g.id, g.nome, g.local_ini,
           g.local_ini at time zone s.fuso as ini,
           (g.local_ini + make_interval(mins => g.dur)) at time zone s.fuso as fim
    from grade g cross join s
    where p_periodo is null
       or (p_periodo = 'manha' and g.local_ini::time < time '12:00')
       or (p_periodo = 'tarde' and g.local_ini::time >= time '12:00' and g.local_ini::time < time '18:00')
       or (p_periodo = 'noite' and g.local_ini::time >= time '18:00')
  )
  select c.id, c.nome, c.ini, c.fim
  from cand c cross join s
  where c.ini >= now() + make_interval(mins => s.antecedencia_min)
    and not exists (
      select 1 from agendamentos a
      where a.profissional_id = c.id and a.status = 'confirmado'
        and tstzrange(a.inicio, a.fim, '[)') && tstzrange(c.ini, c.fim, '[)'))
    and not exists (
      select 1 from bloqueios b
      where b.salao_id = p_salao and (b.profissional_id is null or b.profissional_id = c.id)
        and tstzrange(b.inicio, b.fim, '[)') && tstzrange(c.ini, c.fim, '[)'))
  order by c.ini, c.nome
  limit least(greatest(coalesce(p_limite, 6), 1), 50)
$$;

-- Cria o agendamento. Revalida tudo aqui dentro, mesmo que horarios_livres tenha acabado de responder.
-- Erros: salao_invalido, servico_invalido, telefone_invalido, passado, fora_expediente, conflito.
create function agendar(
  p_salao uuid,
  p_servico uuid,
  p_profissional uuid,
  p_inicio timestamptz,
  p_telefone text,
  p_nome text default null,
  p_origem text default 'web'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s saloes;
  v_dur int;
  v_preco numeric;
  v_fim timestamptz;
  v_cliente uuid;
  v_id uuid;
begin
  select * into s from saloes where id = p_salao;
  if not found then return jsonb_build_object('ok', false, 'erro', 'salao_invalido'); end if;

  v_dur := _duracao(p_salao, p_servico, p_profissional);
  if v_dur is null then return jsonb_build_object('ok', false, 'erro', 'servico_invalido'); end if;

  if p_telefone is null or p_telefone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'erro', 'telefone_invalido');
  end if;

  if p_inicio < now() + make_interval(mins => s.antecedencia_min) then
    return jsonb_build_object('ok', false, 'erro', 'passado');
  end if;

  v_fim := p_inicio + make_interval(mins => v_dur);
  if not _cabe_na_agenda(p_salao, p_profissional, p_inicio, v_fim) then
    return jsonb_build_object('ok', false, 'erro', 'fora_expediente');
  end if;

  insert into clientes (salao_id, telefone_e164, nome)
  values (p_salao, p_telefone, nullif(trim(p_nome), ''))
  on conflict (salao_id, telefone_e164)
    do update set nome = coalesce(clientes.nome, excluded.nome)
  returning id into v_cliente;

  select preco into v_preco from servicos where id = p_servico;

  begin
    insert into agendamentos (salao_id, cliente_id, profissional_id, servico_id, inicio, fim, preco, origem)
    values (p_salao, v_cliente, p_profissional, p_servico, p_inicio, v_fim, v_preco, p_origem)
    returning id into v_id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'erro', 'conflito');
  end;

  return jsonb_build_object('ok', true, 'agendamento_id', v_id, 'inicio', p_inicio, 'fim', v_fim);
end $$;

-- Agendamentos futuros e confirmados do cliente (pelo telefone da sessão ou da conversa).
create function meus_agendamentos(p_salao uuid, p_telefone text)
returns table (agendamento_id uuid, servico text, profissional text, inicio timestamptz, fim timestamptz, preco numeric)
language sql stable security definer set search_path = public as $$
  select a.id, sv.nome, coalesce(p.apelido, p.nome), a.inicio, a.fim, a.preco
  from agendamentos a
  join clientes c on c.id = a.cliente_id
  join servicos sv on sv.id = a.servico_id
  join profissionais p on p.id = a.profissional_id
  where a.salao_id = p_salao and c.telefone_e164 = p_telefone
    and a.status = 'confirmado' and a.inicio > now()
  order by a.inicio
$$;

-- Muda dia/hora (e, se pedido, o profissional) de um agendamento do próprio cliente.
-- Erros: nao_encontrado, servico_invalido, passado, fora_expediente, conflito.
create function remarcar(
  p_salao uuid,
  p_agendamento uuid,
  p_telefone text,
  p_novo_inicio timestamptz,
  p_profissional uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s saloes;
  a agendamentos;
  v_prof uuid;
  v_dur int;
  v_fim timestamptz;
begin
  select * into s from saloes where id = p_salao;
  select ag.* into a
  from agendamentos ag join clientes c on c.id = ag.cliente_id
  where ag.id = p_agendamento and ag.salao_id = p_salao and c.telefone_e164 = p_telefone
    and ag.status = 'confirmado' and ag.inicio > now()
  for update of ag;
  if not found then return jsonb_build_object('ok', false, 'erro', 'nao_encontrado'); end if;

  v_prof := coalesce(p_profissional, a.profissional_id);
  v_dur := _duracao(p_salao, a.servico_id, v_prof);
  if v_dur is null then return jsonb_build_object('ok', false, 'erro', 'servico_invalido'); end if;

  if p_novo_inicio < now() + make_interval(mins => s.antecedencia_min) then
    return jsonb_build_object('ok', false, 'erro', 'passado');
  end if;

  v_fim := p_novo_inicio + make_interval(mins => v_dur);
  if not _cabe_na_agenda(p_salao, v_prof, p_novo_inicio, v_fim) then
    return jsonb_build_object('ok', false, 'erro', 'fora_expediente');
  end if;

  begin
    update agendamentos
    set inicio = p_novo_inicio, fim = v_fim, profissional_id = v_prof, atualizado_em = now()
    where id = a.id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'erro', 'conflito');
  end;

  return jsonb_build_object('ok', true, 'agendamento_id', a.id, 'inicio', p_novo_inicio, 'fim', v_fim);
end $$;

-- Cancela um agendamento do próprio cliente, respeitando a política do salão.
-- Erros: nao_encontrado, fora_do_prazo (o atendente então chama um humano).
create function cancelar(p_salao uuid, p_agendamento uuid, p_telefone text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s saloes;
  a agendamentos;
begin
  select * into s from saloes where id = p_salao;
  select ag.* into a
  from agendamentos ag join clientes c on c.id = ag.cliente_id
  where ag.id = p_agendamento and ag.salao_id = p_salao and c.telefone_e164 = p_telefone
    and ag.status = 'confirmado' and ag.inicio > now()
  for update of ag;
  if not found then return jsonb_build_object('ok', false, 'erro', 'nao_encontrado'); end if;

  if a.inicio < now() + make_interval(hours => s.politica_cancelamento_horas) then
    return jsonb_build_object('ok', false, 'erro', 'fora_do_prazo', 'prazo_horas', s.politica_cancelamento_horas);
  end if;

  update agendamentos set status = 'cancelado', atualizado_em = now() where id = a.id;
  return jsonb_build_object('ok', true, 'agendamento_id', a.id);
end $$;

-- Só o servidor (service_role) chama as funções; o cliente do salão e a IA nunca falam com o banco direto.
revoke execute on function horarios_livres(uuid, uuid, uuid, date, date, text, int) from public, anon, authenticated;
revoke execute on function agendar(uuid, uuid, uuid, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function meus_agendamentos(uuid, text) from public, anon, authenticated;
revoke execute on function remarcar(uuid, uuid, text, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function cancelar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function horarios_livres(uuid, uuid, uuid, date, date, text, int) to service_role;
grant execute on function agendar(uuid, uuid, uuid, timestamptz, text, text, text) to service_role;
grant execute on function meus_agendamentos(uuid, text) to service_role;
grant execute on function remarcar(uuid, uuid, text, timestamptz, uuid) to service_role;
grant execute on function cancelar(uuid, uuid, text) to service_role;
