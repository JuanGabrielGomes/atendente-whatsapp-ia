import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Anthropic from '@anthropic-ai/sdk';
import { diaSP, novoBanco, salaoExemplo, sp, um } from './db.ts';
import { executarFerramenta, localParaInstante, instanteParaLocal, FERRAMENTAS, type Contexto, type Rpc } from '../lib/atendente/ferramentas.ts';
import { responder, historicoParaMensagens, promptDoSistema, paraWhatsApp, MODELO, type ClienteClaude } from '../lib/atendente/atendente.ts';

const PNID = '106540352242922';
const TEL = '+5554999997777';
const DIA = diaSP(8);

/** Chama funções do banco como o supabase.rpc: conjunto → linhas; escalar → valor. */
function rpcPglite(db: any): Rpc {
  return async (fn, args) => {
    const nomes = Object.keys(args);
    const sql = `select * from ${fn}(${nomes.map((n, i) => `${n} => $${i + 1}`).join(', ')})`;
    const valores = nomes.map((n) => {
      const v = args[n];
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    });
    const r = await db.query(sql, valores);
    if (r.fields.length === 1 && r.fields[0].name === fn) return r.rows[0]?.[fn] ?? null;
    return r.rows;
  };
}

async function cenario({ nomeCliente = null as string | null } = {}) {
  const db = await novoBanco();
  const k = await salaoExemplo(db, 'aurora', 'pro');
  await db.query(`update saloes set bot_ativo = true, endereco = 'Rua das Flores, 10', taxa_cancelamento_pct = 20 where id = $1`, [k.salao]);
  await db.query(`insert into wa_contas (salao_id, waba_id, phone_number_id, token_cifrado) values ($1, 'w', $2, 'x')`, [k.salao, PNID]);
  const r = await um<any>(db, `select wa_receber($1, 'wamid.1', '5554999997777', $2, 'text', 'oi') r`, [PNID, nomeCliente]);
  const rpc = rpcPglite(db);
  const ctx: Contexto = { rpc, salaoId: k.salao, conversaId: r.r.conversa_id, telefone: TEL, fuso: 'America/Sao_Paulo', slug: 'aurora', siteUrl: 'https://salon.glimweb.com' };
  return { db, k, ctx, rpc };
}
const usar = (ctx: Contexto, nome: string, entrada: unknown) => executarFerramenta(nome, entrada, ctx);

test('horários em hora local do salão, nos dois sentidos', () => {
  assert.equal(localParaInstante('2026-11-25T14:00', 'America/Sao_Paulo'), '2026-11-25T17:00:00.000Z');
  assert.deepEqual(instanteParaLocal('2026-11-25T17:00:00.000Z', 'America/Sao_Paulo'), { inicio: '2026-11-25T14:00', quando: 'qua 25/11 às 14:00' });
  assert.equal(localParaInstante('25/11 14h', 'America/Sao_Paulo'), null);
});

test('ferramentas: info, serviços, profissionais e horários livres (3 por vez, horários distintos, em hora local)', async () => {
  const { ctx, k } = await cenario();
  const info = (await usar(ctx, 'info_salao', {})).conteudo as any;
  assert.equal(info.nome, 'Salão aurora');
  assert.equal(info.endereco, 'Rua das Flores, 10');
  assert.equal(info.link_agenda_online, 'https://salon.glimweb.com/aurora');
  assert.equal(info.funcionamento.length, 7);
  assert.equal(info.slug, undefined);

  const servs = (await usar(ctx, 'listar_servicos', { filtro: 'pedi' })).conteudo as any;
  assert.deepEqual(servs.servicos.map((s: any) => s.nome), ['Pedicure']);
  const profs = (await usar(ctx, 'listar_profissionais', { servico_id: k.pe })).conteudo as any;
  assert.deepEqual(profs.profissionais.map((p: any) => p.nome), ['Ketlyn']);

  const h = (await usar(ctx, 'horarios_livres', { servico_id: k.mao, profissional_id: null, data_inicio: DIA, data_fim: null, periodo: 'tarde' })).conteudo as any;
  assert.equal(h.horarios.length, 3);
  assert.deepEqual(h.horarios.map((x: any) => x.inicio), [`${DIA}T13:00`, `${DIA}T13:30`, `${DIA}T14:00`]); // tanto faz: um por horário
  assert.equal(h.ha_mais, true);
  assert.equal(h.proximo_depois, `${DIA}T14:30`);
  assert.match(h.horarios[0].quando, /às 13:00$/);
});

test('agendar: pede o nome se o salão não sabe; usa o telefone da conversa; devolve política e endereço', async () => {
  const { ctx, k, db } = await cenario();
  const semNome = await usar(ctx, 'agendar', { servico_id: k.mao, profissional_id: k.ketlyn, inicio: `${DIA}T14:00`, nome_cliente: null });
  assert.equal(semNome.conteudo.erro, 'nome_necessario');

  const ok = await usar(ctx, 'agendar', { servico_id: k.mao, profissional_id: k.ketlyn, inicio: `${DIA}T14:00`, nome_cliente: 'Paula' });
  assert.equal(ok.agendou, true);
  const c = ok.conteudo as any;
  assert.equal(c.agendamento.servico, 'Manicure');
  assert.equal(c.agendamento.inicio, `${DIA}T14:00`);
  assert.equal(c.endereco, 'Rua das Flores, 10');
  assert.equal(c.cancelamento_sem_taxa_ate_horas_antes, 24);
  assert.equal(Number(c.taxa_cancelamento_pct), 20);

  const a = await um<any>(db, `select a.origem, c.telefone_e164, c.nome from agendamentos a join clientes c on c.id = a.cliente_id`);
  assert.deepEqual(a, { origem: 'bot', telefone_e164: TEL, nome: 'Paula' });
  assert.equal(new Date((await um<any>(db, 'select inicio from agendamentos')).inicio).toISOString(), sp(DIA, '14:00'));

  // mesmo horário de novo: conflito explicado para a IA
  const conflito = await usar(ctx, 'agendar', { servico_id: k.mao, profissional_id: k.ketlyn, inicio: `${DIA}T14:30`, nome_cliente: null });
  assert.equal(conflito.conteudo.erro, 'conflito');
  assert.match(String(conflito.conteudo.explicacao), /horarios_livres/);

  const ev = await db.query<any>(`select ferramenta, erro from eventos_bot order by criado_em`);
  assert.deepEqual(ev.rows.map((r) => `${r.ferramenta}:${r.erro ?? 'ok'}`), ['agendar:nome_necessario', 'agendar:ok', 'agendar:conflito']);
});

test('o cliente só vê, remarca e cancela os próprios agendamentos', async () => {
  const { ctx, k, db } = await cenario({ nomeCliente: 'Paula' });
  // agendamento de OUTRA cliente
  const outra = await um<any>(db, `select agendar($1, $2, $3, $4, '+5554999990002', 'Outra', 'web') r`, [k.salao, k.mao, k.ana, sp(DIA, '09:00')]);
  const meu = (await usar(ctx, 'agendar', { servico_id: k.mao, profissional_id: k.ketlyn, inicio: `${DIA}T10:00`, nome_cliente: null })).conteudo as any;

  const lista = (await usar(ctx, 'meus_agendamentos', {})).conteudo as any;
  assert.deepEqual(lista.agendamentos.map((x: any) => x.agendamento_id), [meu.agendamento.agendamento_id]);

  assert.equal((await usar(ctx, 'cancelar', { agendamento_id: outra.r.agendamento_id })).conteudo.erro, 'nao_encontrado');
  assert.equal((await usar(ctx, 'remarcar', { agendamento_id: outra.r.agendamento_id, novo_inicio: `${DIA}T15:00`, profissional_id: null })).conteudo.erro, 'nao_encontrado');

  const rem = await usar(ctx, 'remarcar', { agendamento_id: meu.agendamento.agendamento_id, novo_inicio: `${DIA}T15:00`, profissional_id: null });
  assert.equal(rem.conteudo.inicio, `${DIA}T15:00`);
  assert.equal((await usar(ctx, 'cancelar', { agendamento_id: meu.agendamento.agendamento_id })).conteudo.ok, true);
  assert.equal((await usar(ctx, 'cancelar', { agendamento_id: 'não-é-uuid' })).conteudo.erro, 'entrada_invalida');
});

test('cancelar fora do prazo devolve a política para a IA explicar', async () => {
  const { ctx, k, db } = await cenario({ nomeCliente: 'Paula' });
  await db.query(`update saloes set politica_cancelamento_horas = 400 where id = $1`, [k.salao]);
  const meu = (await usar(ctx, 'agendar', { servico_id: k.mao, profissional_id: k.ketlyn, inicio: `${DIA}T10:00`, nome_cliente: null })).conteudo as any;
  const r = await usar(ctx, 'cancelar', { agendamento_id: meu.agendamento.agendamento_id });
  assert.equal(r.conteudo.erro, 'fora_do_prazo');
  assert.equal(r.conteudo.prazo_horas, 400);
  // taxa do salão de exemplo: 20% de uma manicure de R$ 45 = R$ 9
  assert.equal(r.conteudo.taxa_pct, 20);
  assert.equal(r.conteudo.valor_taxa, 9);
  assert.match(String(r.conteudo.explicacao), /valor_taxa/);
});

test('chamar_humano passa a conversa para a equipe, avisa o painel e trava o atendente', async () => {
  const { ctx, db } = await cenario({ nomeCliente: 'Paula' });
  const r = await usar(ctx, 'chamar_humano', { motivo: 'Quer orçamento para noiva' });
  assert.equal(r.chamouHumano, true);
  assert.deepEqual(await um<any>(db, `select modo, humano_ate > now() + interval '11 hours' longo from conversas`), { modo: 'humano', longo: true });
  assert.equal((await um<any>(db, `select texto from avisos where visto_em is null`)).texto, 'Quer orçamento para noiva');
  assert.equal(await ctx.rpc('wa_reservar_turno', { p_conversa: ctx.conversaId }), false);
  // a próxima mensagem do cliente não é respondida pelo atendente
  assert.equal((await um<any>(db, `select wa_receber($1, 'wamid.2', '5554999997777', null, 'text', 'e aí?') r`, [PNID])).r.responder, false);
});

test('trava de turno: um de cada vez; libera depois', async () => {
  const { ctx } = await cenario();
  assert.equal(await ctx.rpc('wa_reservar_turno', { p_conversa: ctx.conversaId }), true);
  assert.equal(await ctx.rpc('wa_reservar_turno', { p_conversa: ctx.conversaId }), false);
  await ctx.rpc('wa_liberar_turno', { p_conversa: ctx.conversaId });
  assert.equal(await ctx.rpc('wa_reservar_turno', { p_conversa: ctx.conversaId }), true);
  assert.equal(await ctx.rpc('wa_ultima_entrada', { p_conversa: ctx.conversaId }), 'wamid.1');
});

test('histórico vira mensagens alternadas, começando no cliente, com a equipe marcada', () => {
  const m = historicoParaMensagens([
    { direcao: 'out', autor: 'bot', tipo: 'text', texto: 'mensagem antiga do bot' },
    { direcao: 'in', autor: 'cliente', tipo: 'text', texto: 'oi' },
    { direcao: 'in', autor: 'cliente', tipo: 'audio', texto: null },
    { direcao: 'out', autor: 'humano', tipo: 'text', texto: 'Oi! Aqui é a Ketlyn' },
    { direcao: 'out', autor: 'bot', tipo: 'text', texto: 'Posso ajudar?' },
    { direcao: 'in', autor: 'cliente', tipo: 'text', texto: 'quero marcar' },
  ]);
  assert.deepEqual(m, [
    { role: 'user', content: 'oi\n[áudio]' },
    { role: 'assistant', content: '[Equipe do salão] Oi! Aqui é a Ketlyn\nPosso ajudar?' },
    { role: 'user', content: 'quero marcar' },
  ]);
});

test('prompt: data de hoje no fuso do salão, regras fixas em cache, nome e instruções do salão', () => {
  const p = promptDoSistema({ salao: 'Studio Aurora', instrucoes: 'Chame as clientes de "querida".', agora: new Date('2026-11-24T23:30:00Z'), fuso: 'America/Sao_Paulo', nomeCliente: null, primeiraVez: true });
  assert.deepEqual(p[0].cache_control, { type: 'ephemeral' });
  assert.match(p[0].text, /Nunca invente/);
  assert.match(p[1].text, /Hoje é terça, 24\/11\/2026, 20:30/);
  assert.doesNotMatch(p[1].text, /Atendimento automático/); // o aviso é do código, não do prompt
  assert.match(p[1].text, /não sabe o nome/);
  assert.match(p[1].text, /querida/);
  const depois = promptDoSistema({ salao: 'X', instrucoes: null, agora: new Date(), fuso: 'America/Sao_Paulo', nomeCliente: 'Paula', primeiraVez: false });
  assert.match(depois[1].text, /se chama Paula/);
});

test('ferramentas no modo estrito, com todos os campos obrigatórios', () => {
  assert.deepEqual(FERRAMENTAS.map((f) => f.name), ['info_salao', 'listar_servicos', 'listar_profissionais', 'horarios_livres', 'agendar', 'meus_agendamentos', 'remarcar', 'cancelar', 'chamar_humano']);
  for (const f of FERRAMENTAS) {
    assert.equal(f.strict, true, f.name);
    const s = f.input_schema as unknown as { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
    assert.equal(s.additionalProperties, false, f.name);
    assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort(), f.name);
  }
});

/** Claude falso: devolve respostas roteirizadas e guarda o que recebeu. */
function claudeFalso(roteiro: Partial<Anthropic.Message>[]) {
  const pedidos: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const cliente: ClienteClaude = {
    messages: {
      create: async (p) => {
        pedidos.push(structuredClone(p));
        const r = roteiro.shift();
        if (!r) throw new Error('roteiro acabou');
        return { id: 'msg', type: 'message', role: 'assistant', model: MODELO, stop_reason: 'end_turn', content: [], ...r } as Anthropic.Message;
      },
    },
  };
  return { cliente, pedidos };
}

test('loop: a IA busca horários, o servidor executa com os dados da conversa, e a resposta final volta', async () => {
  const { ctx, k, db } = await cenario({ nomeCliente: 'Paula' });
  const { cliente, pedidos } = claudeFalso([
    { stop_reason: 'tool_use', content: [
      { type: 'text', text: 'Vou ver os horários.', citations: null },
      { type: 'tool_use', id: 't1', name: 'horarios_livres', input: { servico_id: k.mao, profissional_id: k.ketlyn, data_inicio: DIA, data_fim: null, periodo: 'tarde' } },
    ] as any },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Tenho 13h, 13h30 ou 14h com a Ketlyn. Qual prefere?', citations: null }] as any },
  ]);
  const r = await responder({
    claude: cliente, ctx, salao: 'Salão aurora', instrucoes: null, nomeCliente: 'Paula', primeiraVez: false,
    historico: [{ direcao: 'in', autor: 'cliente', tipo: 'text', texto: 'tem horário pra unha amanhã de tarde?' }],
  });
  assert.equal(r.texto, 'Tenho 13h, 13h30 ou 14h com a Ketlyn. Qual prefere?');
  assert.deepEqual(r.ferramentas, ['horarios_livres']);
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[0].model, 'claude-haiku-5-5');
  assert.equal(pedidos[0].tools?.length, 9);
  // segunda chamada: assistente com o tool_use + usuário com o resultado
  const [, assistente, resultado] = pedidos[1].messages;
  assert.equal(assistente.role, 'assistant');
  const bloco = (resultado.content as Anthropic.ToolResultBlockParam[])[0];
  assert.equal(bloco.tool_use_id, 't1');
  assert.equal(JSON.parse(bloco.content as string).horarios[0].inicio, `${DIA}T13:00`);
  assert.equal((await um<any>(db, `select count(*)::int n from eventos_bot`)).n, 1);
});

test('loop: recusa ou voltas demais viram "problema" (o orquestrador chama a equipe)', async () => {
  const { ctx } = await cenario();
  const recusa = claudeFalso([{ stop_reason: 'refusal', content: [] }]);
  const r = await responder({ claude: recusa.cliente, ctx, salao: 'X', instrucoes: null, nomeCliente: null, primeiraVez: false, historico: [{ direcao: 'in', autor: 'cliente', tipo: 'text', texto: 'oi' }] });
  assert.equal(r.problema, 'recusa');

  const infinito = claudeFalso(Array.from({ length: 10 }, (_, i) => ({ stop_reason: 'tool_use' as const, content: [{ type: 'tool_use', id: `t${i}`, name: 'info_salao', input: {} }] as any })));
  const r2 = await responder({ claude: infinito.cliente, ctx, salao: 'X', instrucoes: null, nomeCliente: null, primeiraVez: false, historico: [{ direcao: 'in', autor: 'cliente', tipo: 'text', texto: 'oi' }] });
  assert.equal(r2.problema, 'voltas_demais');
  assert.equal(infinito.pedidos.length, 8);
});

test('resposta final: formatação do WhatsApp e aviso de LGPD colocado pelo código na primeira vez', async () => {
  assert.equal(paraWhatsApp('**Agendado!**\n\n\n## Resumo\n- __Bruna__'), '*Agendado!*\n\nResumo\n- _Bruna_');
  const { ctx } = await cenario();
  const fala = (texto: string) => claudeFalso([{ stop_reason: 'end_turn', content: [{ type: 'text', text: texto, citations: null }] as any }]).cliente;
  const base = { ctx, salao: 'Studio Aurora', instrucoes: null, nomeCliente: 'Paula', historico: [{ direcao: 'in' as const, autor: 'cliente' as const, tipo: 'text', texto: 'oi' }] };
  const r1 = await responder({ ...base, claude: fala('Oi, **Paula**! Como posso ajudar?'), primeiraVez: true });
  assert.equal(r1.texto, 'Atendimento automático do Studio Aurora. Seus dados são usados só para agendamentos.\n\nOi, *Paula*! Como posso ajudar?');
  // se o modelo já escreveu o aviso, não duplica
  const r2 = await responder({ ...base, claude: fala('Atendimento automático do Studio Aurora. Seus dados são usados só para agendamentos. Oi!'), primeiraVez: true });
  assert.equal(r2.texto.match(/Atendimento automático/g)?.length, 1);
  const r3 = await responder({ ...base, claude: fala('Oi de novo!'), primeiraVez: false });
  assert.equal(r3.texto, 'Oi de novo!');
});
