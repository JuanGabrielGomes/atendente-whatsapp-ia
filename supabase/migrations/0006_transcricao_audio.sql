-- glim. salon · 0006: transcrição de áudio (etapa 4). O áudio é gravado como mensagem (tipo audio,
-- sem texto) e, depois de transcrito pela Groq, o texto entra na mesma mensagem. O atendente lê a
-- transcrição no histórico; o painel mostra "🎤" + o texto.

alter table mensagens add column transcrito boolean not null default false;

create function wa_registrar_transcricao(p_wa_message_id text, p_texto text) returns boolean
language sql security definer set search_path = public as $$
  update mensagens set texto = left(p_texto, 4000), transcrito = true
  where wa_message_id = p_wa_message_id and tipo = 'audio' and direcao = 'in'
  returning true
$$;

-- Dica de vocabulário para o Whisper: nomes dos serviços e das profissionais ativos.
create function bot_vocabulario(p_salao uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'salao', (select nome from saloes where id = p_salao),
    'servicos', coalesce((select jsonb_agg(nome order by nome) from servicos where salao_id = p_salao and ativo), '[]'::jsonb),
    'profissionais', coalesce((select jsonb_agg(coalesce(apelido, nome) order by nome) from profissionais where salao_id = p_salao and ativo), '[]'::jsonb)
  )
$$;

revoke execute on function wa_registrar_transcricao(text, text) from public, anon, authenticated;
revoke execute on function bot_vocabulario(uuid) from public, anon, authenticated;
grant execute on function wa_registrar_transcricao(text, text) to service_role;
grant execute on function bot_vocabulario(uuid) to service_role;
