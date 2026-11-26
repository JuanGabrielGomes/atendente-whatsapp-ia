-- glim. salon · 0003: WhatsApp (etapa 2 da spec do atendente). Só o plano PRO responde.
-- Fluxo: Meta → POST /api/whatsapp/webhook → wa_receber / wa_receber_eco → (se responder) envio → wa_registrar_saida.
-- Toda a decisão (de quem é o número, duplicada, modo humano, se responde) fica aqui, testada no banco.

-- Número do WhatsApp de cada salão na Cloud API. O token fica cifrado (AES-256-GCM, chave fora do banco).
create table wa_contas (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null unique references saloes(id) on delete cascade,
  waba_id text not null,
  phone_number_id text not null unique,
  numero_e164 text check (numero_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  token_cifrado text not null,
  coexistencia boolean not null default true,       -- número continua no app WhatsApp Business do salão
  status text not null default 'teste' check (status in ('teste', 'ativo', 'pausado')),
  criado_em timestamptz not null default now()
);

create table conversas (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  cliente_id uuid not null,
  wa_id text not null,                               -- número do cliente como a Meta manda (só dígitos)
  modo text not null default 'bot' check (modo in ('bot', 'humano')),
  humano_ate timestamptz,                            -- até quando o atendente fica calado
  ultima_msg_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  unique (salao_id, wa_id),
  unique (salao_id, id),
  foreign key (salao_id, cliente_id) references clientes(salao_id, id)
);

create table mensagens (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null,
  conversa_id uuid not null,
  direcao text not null check (direcao in ('in', 'out')),
  autor text not null check (autor in ('cliente', 'bot', 'humano')),
  tipo text not null default 'text',
  texto text,
  wa_message_id text unique,                         -- dedup: a Meta reenvia o webhook
  payload jsonb,
  criado_em timestamptz not null default now(),
  foreign key (salao_id, conversa_id) references conversas(salao_id, id) on delete cascade
);
create index mensagens_conversa on mensagens (conversa_id, criado_em);

-- Auditoria do atendente (ferramentas chamadas pela IA). Usada a partir da etapa 3.
create table eventos_bot (
  id uuid primary key default gen_random_uuid(),
  salao_id uuid not null references saloes(id) on delete cascade,
  conversa_id uuid references conversas(id) on delete cascade,
  ferramenta text not null,
  entrada jsonb,
  saida jsonb,
  erro text,
  criado_em timestamptz not null default now()
);

alter table wa_contas enable row level security;   -- sem política: token nunca sai para o painel
alter table conversas enable row level security;
alter table mensagens enable row level security;
alter table eventos_bot enable row level security;

create policy conversas_membro_le on conversas for select to authenticated using (salao_id in (select _meus_saloes()));
-- O painel só muda o modo (devolver para o bot / assumir a conversa).
create policy conversas_membro_modo on conversas for update to authenticated
  using (salao_id in (select _meus_saloes())) with check (salao_id in (select _meus_saloes()));
revoke update on conversas from authenticated;
grant update (modo, humano_ate) on conversas to authenticated;
create policy mensagens_membro_le on mensagens for select to authenticated using (salao_id in (select _meus_saloes()));
create policy eventos_membro_le on eventos_bot for select to authenticated using (salao_id in (select _meus_saloes()));

-- Mensagem do cliente chegou. Devolve se é duplicada e se o atendente deve responder.
create function wa_receber(
  p_phone_number_id text,
  p_wa_message_id text,
  p_wa_id text,
  p_nome text,
  p_tipo text,
  p_texto text,
  p_payload jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c wa_contas;
  s saloes;
  pl planos;
  v_tel text := '+' || regexp_replace(coalesce(p_wa_id, ''), '\D', '', 'g');
  v_cliente uuid;
  cv conversas;
  v_ja_respondeu_recente boolean;
  v_primeira boolean;
begin
  select * into c from wa_contas where phone_number_id = p_phone_number_id;
  if not found then return jsonb_build_object('ok', false, 'erro', 'conta_desconhecida'); end if;
  if exists (select 1 from mensagens where wa_message_id = p_wa_message_id) then
    return jsonb_build_object('ok', true, 'duplicada', true);
  end if;
  if v_tel !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('ok', false, 'erro', 'telefone_invalido'); end if;

  select * into s from saloes where id = c.salao_id;
  select * into pl from planos where id = s.plano;

  insert into clientes (salao_id, telefone_e164, nome) values (s.id, v_tel, nullif(trim(p_nome), ''))
  on conflict (salao_id, telefone_e164) do update set nome = coalesce(clientes.nome, excluded.nome)
  returning id into v_cliente;

  insert into conversas (salao_id, cliente_id, wa_id) values (s.id, v_cliente, p_wa_id)
  on conflict (salao_id, wa_id) do update set ultima_msg_em = now()
  returning * into cv;

  -- Fim do modo humano: o atendente volta sozinho quando passa o prazo.
  if cv.modo = 'humano' and cv.humano_ate is not null and cv.humano_ate < now() then
    update conversas set modo = 'bot', humano_ate = null where id = cv.id returning * into cv;
  end if;

  begin
    insert into mensagens (salao_id, conversa_id, direcao, autor, tipo, texto, wa_message_id, payload)
    values (s.id, cv.id, 'in', 'cliente', coalesce(p_tipo, 'text'), p_texto, p_wa_message_id, p_payload);
  exception when unique_violation then
    return jsonb_build_object('ok', true, 'duplicada', true);  -- dois webhooks iguais ao mesmo tempo
  end;

  v_primeira := not exists (select 1 from mensagens where conversa_id = cv.id and autor = 'bot');
  v_ja_respondeu_recente := exists (
    select 1 from mensagens where conversa_id = cv.id and autor = 'bot' and criado_em > now() - interval '12 hours');

  return jsonb_build_object(
    'ok', true,
    'duplicada', false,
    'salao_id', s.id,
    'conversa_id', cv.id,
    'responder', pl.atendente_whatsapp and s.bot_ativo and c.status <> 'pausado' and cv.modo = 'bot',
    'primeira_mensagem', v_primeira,
    'ja_respondeu_recente', v_ja_respondeu_recente,
    'salao_nome', s.nome,
    'salao_slug', s.slug
  );
end $$;

-- Alguém do salão respondeu pelo app WhatsApp Business (eco da coexistência, campo smb_message_echoes).
-- A conversa vai para modo humano por 2 horas: o atendente não fala por cima da equipe.
create function wa_receber_eco(
  p_phone_number_id text,
  p_wa_message_id text,
  p_para_wa_id text,
  p_tipo text,
  p_texto text,
  p_payload jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c wa_contas;
  v_tel text := '+' || regexp_replace(coalesce(p_para_wa_id, ''), '\D', '', 'g');
  v_cliente uuid;
  v_conversa uuid;
begin
  select * into c from wa_contas where phone_number_id = p_phone_number_id;
  if not found then return jsonb_build_object('ok', false, 'erro', 'conta_desconhecida'); end if;
  if exists (select 1 from mensagens where wa_message_id = p_wa_message_id) then
    return jsonb_build_object('ok', true, 'duplicada', true);
  end if;
  if v_tel !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('ok', false, 'erro', 'telefone_invalido'); end if;

  insert into clientes (salao_id, telefone_e164) values (c.salao_id, v_tel)
  on conflict (salao_id, telefone_e164) do update set telefone_e164 = excluded.telefone_e164
  returning id into v_cliente;

  insert into conversas (salao_id, cliente_id, wa_id, modo, humano_ate)
  values (c.salao_id, v_cliente, p_para_wa_id, 'humano', now() + interval '2 hours')
  on conflict (salao_id, wa_id) do update set modo = 'humano', humano_ate = now() + interval '2 hours', ultima_msg_em = now()
  returning id into v_conversa;

  begin
    insert into mensagens (salao_id, conversa_id, direcao, autor, tipo, texto, wa_message_id, payload)
    values (c.salao_id, v_conversa, 'out', 'humano', coalesce(p_tipo, 'text'), p_texto, p_wa_message_id, p_payload);
  exception when unique_violation then
    return jsonb_build_object('ok', true, 'duplicada', true);
  end;
  return jsonb_build_object('ok', true, 'duplicada', false, 'conversa_id', v_conversa);
end $$;

-- Grava o que o atendente mandou (depois que a Cloud API aceitou).
create function wa_registrar_saida(p_conversa uuid, p_wa_message_id text, p_texto text, p_payload jsonb default null)
returns void
language sql security definer set search_path = public as $$
  insert into mensagens (salao_id, conversa_id, direcao, autor, tipo, texto, wa_message_id, payload)
  select salao_id, id, 'out', 'bot', 'text', p_texto, p_wa_message_id, p_payload from conversas where id = p_conversa;
  update conversas set ultima_msg_em = now() where id = p_conversa;
$$;

revoke execute on function wa_receber(text, text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function wa_receber_eco(text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function wa_registrar_saida(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function wa_receber(text, text, text, text, text, text, jsonb) to service_role;
grant execute on function wa_receber_eco(text, text, text, text, text, jsonb) to service_role;
grant execute on function wa_registrar_saida(uuid, text, text, jsonb) to service_role;
