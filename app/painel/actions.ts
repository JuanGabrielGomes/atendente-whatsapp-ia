'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { contextoPainel, mensagemErro } from '@/lib/painel';
import { clienteAdmin } from '@/lib/supabase/admin';
import { agenda } from '@/lib/agenda';
import { telefoneE164 } from '@/lib/telefone';
import { inicioDoDia } from '@/lib/datas';

// Toda ação do painel: o salão vem da sessão (RLS), nunca do formulário.
// Depois de salvar, volta para a página com ?ok= ou ?erro= (o aviso aparece no topo).

const txt = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const num = (f: FormData, k: string) => (txt(f, k) === '' ? null : Number(txt(f, k).replace(',', '.')));
const volta = (caminho: string, tipo: 'ok' | 'erro', msg: string): never => {
  // O layout do painel (plano, contador de clientes esperando a equipe) também precisa atualizar.
  revalidatePath('/painel', 'layout');
  return redirect(`${caminho}${caminho.includes('?') ? '&' : '?'}${tipo}=${encodeURIComponent(msg)}`);
};

async function exigirSalao() {
  const ctx = await contextoPainel();
  if (!ctx.salao) redirect('/painel');
  return ctx as typeof ctx & { salao: NonNullable<typeof ctx.salao>; plano: NonNullable<typeof ctx.plano> };
}

/** Instante ISO de um dia + hora (HH:mm) no fuso do salão. */
function instante(dia: string, hora: string, fuso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^\d{2}:\d{2}$/.test(hora)) return null;
  const [h, m] = hora.split(':').map(Number);
  return new Date(Date.parse(inicioDoDia(dia, fuso)) + (h * 60 + m) * 60000).toISOString();
}

// ───────────── Agenda do dia ─────────────

export async function mudarStatus(form: FormData) {
  const { db } = await exigirSalao();
  const id = txt(form, 'id');
  const status = txt(form, 'status');
  const dia = txt(form, 'dia');
  if (!['concluido', 'faltou', 'cancelado', 'confirmado'].includes(status)) return volta(`/painel?dia=${dia}`, 'erro', 'Status inválido.');
  const { error } = await db.from('agendamentos').update({ status, atualizado_em: new Date().toISOString() }).eq('id', id);
  if (error) return volta(`/painel?dia=${dia}`, 'erro', mensagemErro(error.message));
  volta(`/painel?dia=${dia}`, 'ok', 'Agendamento atualizado.');
}

export async function novoAgendamento(form: FormData) {
  const { salao } = await exigirSalao();
  const dia = txt(form, 'dia');
  const caminho = `/painel?dia=${dia}`;
  const inicio = instante(dia, txt(form, 'hora'), salao.fuso);
  const telefone = telefoneE164(txt(form, 'telefone'));
  if (!inicio) return volta(caminho, 'erro', 'Informe dia e hora.');
  if (!telefone) return volta(caminho, 'erro', 'Informe o WhatsApp do cliente com DDD.');

  const r = await agenda(clienteAdmin(), salao.id).agendar({
    servicoId: txt(form, 'servico'), profissionalId: txt(form, 'profissional'), inicio, telefone,
    nome: txt(form, 'nome') || undefined, origem: 'painel',
  });
  if (r.ok) return volta(caminho, 'ok', 'Agendamento criado.');
  const msg: Record<string, string> = {
    conflito: 'Essa profissional já tem agendamento nesse horário.',
    fora_expediente: 'Fora do expediente dessa profissional (ou num bloqueio).',
    passado: 'Esse horário já passou.',
    servico_invalido: 'Essa profissional não faz esse serviço.',
    telefone_invalido: 'Confira o WhatsApp do cliente.',
  };
  volta(caminho, 'erro', msg[r.erro] ?? 'Não foi possível agendar.');
}

export async function novoBloqueio(form: FormData) {
  const { db, salao } = await exigirSalao();
  const dia = txt(form, 'dia');
  const caminho = `/painel?dia=${dia}`;
  const diaTodo = form.get('dia_todo') === 'on';
  const inicio = instante(dia, diaTodo ? '00:00' : txt(form, 'de'), salao.fuso);
  const fim = diaTodo ? instante(dia, '23:59', salao.fuso) : instante(dia, txt(form, 'ate'), salao.fuso);
  if (!inicio || !fim || fim <= inicio) return volta(caminho, 'erro', 'Confira o horário do bloqueio.');
  const prof = txt(form, 'profissional');
  const { error } = await db.from('bloqueios').insert({
    salao_id: salao.id, profissional_id: prof === 'todos' ? null : prof, inicio, fim, motivo: txt(form, 'motivo') || null,
  });
  if (error) return volta(caminho, 'erro', mensagemErro(error.message));
  volta(caminho, 'ok', 'Horário bloqueado.');
}

export async function removerBloqueio(form: FormData) {
  const { db } = await exigirSalao();
  const dia = txt(form, 'dia');
  const { error } = await db.from('bloqueios').delete().eq('id', txt(form, 'id'));
  if (error) return volta(`/painel?dia=${dia}`, 'erro', mensagemErro(error.message));
  volta(`/painel?dia=${dia}`, 'ok', 'Bloqueio removido.');
}

// ───────────── Serviços ─────────────

export async function salvarServico(form: FormData) {
  const { db, salao } = await exigirSalao();
  const id = txt(form, 'id');
  const dados = {
    nome: txt(form, 'nome'),
    descricao: txt(form, 'descricao') || null,
    duracao_min: num(form, 'duracao'),
    preco: num(form, 'preco'),
    preco_a_partir_de: form.get('a_partir_de') === 'on',
    ativo: id ? form.get('ativo') === 'on' : true,
  };
  if (!dados.nome || !dados.duracao_min) return volta('/painel/servicos', 'erro', 'Informe nome e duração.');
  const { error } = id
    ? await db.from('servicos').update(dados).eq('id', id)
    : await db.from('servicos').insert({ ...dados, salao_id: salao.id });
  if (error) return volta('/painel/servicos', 'erro', mensagemErro(error.message));
  volta('/painel/servicos', 'ok', id ? 'Serviço salvo.' : 'Serviço criado.');
}

// ───────────── Profissionais ─────────────

export async function novaProfissional(form: FormData) {
  const { db, salao } = await exigirSalao();
  const nome = txt(form, 'nome');
  if (!nome) return volta('/painel/profissionais', 'erro', 'Informe o nome.');
  const { error } = await db.from('profissionais').insert({ salao_id: salao.id, nome });
  if (error) return volta('/painel/profissionais', 'erro', mensagemErro(error.message));
  volta('/painel/profissionais', 'ok', `${nome} cadastrada. Marque os serviços e o expediente.`);
}

export async function salvarProfissional(form: FormData) {
  const { db, salao } = await exigirSalao();
  const id = txt(form, 'id');
  const caminho = '/painel/profissionais';

  const { error: e1 } = await db.from('profissionais')
    .update({ nome: txt(form, 'nome'), apelido: txt(form, 'apelido') || null, ativo: form.get('ativo') === 'on' })
    .eq('id', id);
  if (e1) return volta(caminho, 'erro', mensagemErro(e1.message));

  // Serviços: substitui os vínculos pelos marcados.
  const servicos = form.getAll('servicos').map(String);
  const { error: e2 } = await db.from('profissional_servicos').delete().eq('profissional_id', id);
  if (e2) return volta(caminho, 'erro', mensagemErro(e2.message));
  if (servicos.length) {
    const { error } = await db.from('profissional_servicos')
      .insert(servicos.map((servico_id) => ({ salao_id: salao.id, profissional_id: id, servico_id })));
    if (error) return volta(caminho, 'erro', mensagemErro(error.message));
  }

  // Expediente: até dois turnos por dia (manhã e tarde, com o almoço no meio).
  const expedientes: { salao_id: string; profissional_id: string; dia_semana: number; inicio: string; fim: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (form.get(`dia-${d}`) !== 'on') continue;
    for (const t of [1, 2]) {
      const ini = txt(form, `d${d}-t${t}-ini`);
      const fim = txt(form, `d${d}-t${t}-fim`);
      if (!ini && !fim) continue;
      if (!ini || !fim || fim <= ini) return volta(caminho, 'erro', 'Confira os horários do expediente (o fim vem depois do início).');
      expedientes.push({ salao_id: salao.id, profissional_id: id, dia_semana: d, inicio: ini, fim });
    }
  }
  const { error: e3 } = await db.from('expedientes').delete().eq('profissional_id', id);
  if (e3) return volta(caminho, 'erro', mensagemErro(e3.message));
  if (expedientes.length) {
    const { error } = await db.from('expedientes').insert(expedientes);
    if (error) return volta(caminho, 'erro', mensagemErro(error.message));
  }
  volta(caminho, 'ok', 'Profissional salva.');
}

// ───────────── Salão ─────────────

export async function salvarSalao(form: FormData) {
  const { db, salao } = await exigirSalao();
  const formas = txt(form, 'formas').split('\n').map((s) => s.trim()).filter(Boolean);
  const cor = (k: string, atual: string) => (/^#[0-9a-fA-F]{6}$/.test(txt(form, k)) ? txt(form, k) : atual);
  const telefone = txt(form, 'telefone') ? telefoneE164(txt(form, 'telefone')) : null;
  if (txt(form, 'telefone') && !telefone) return volta('/painel/salao', 'erro', 'Confira o WhatsApp do salão, com DDD.');
  const { error } = await db.from('saloes').update({
    nome: txt(form, 'nome'),
    endereco: txt(form, 'endereco') || null,
    telefone,
    politica_cancelamento_horas: num(form, 'politica') ?? 0,
    taxa_cancelamento_pct: num(form, 'taxa'),
    formas_pagamento: formas,
    titulo_agenda: txt(form, 'titulo') || null,
    // O campo só aparece no Pro; fora dele, mantém o que já estava.
    ...(form.has('instrucoes') ? { instrucoes_extras: txt(form, 'instrucoes') || null } : {}),
    cor_acento: cor('cor_acento', salao.cor_acento),
    cor_fundo: cor('cor_fundo', salao.cor_fundo),
    cor_texto: cor('cor_texto', salao.cor_texto),
  }).eq('id', salao.id);
  if (error) return volta('/painel/salao', 'erro', mensagemErro(error.message));
  volta('/painel/salao', 'ok', 'Dados do salão salvos.');
}

/** Equipe assume a conversa (atendente calado por 12 h) ou devolve para o atendente. */
export async function mudarModoConversa(form: FormData) {
  const { db } = await exigirSalao();
  const humano = txt(form, 'modo') === 'humano';
  const { error } = await db.from('conversas')
    .update({ modo: humano ? 'humano' : 'bot', humano_ate: humano ? new Date(Date.now() + 12 * 3600_000).toISOString() : null })
    .eq('id', txt(form, 'id'));
  if (error) return volta('/painel/conversas', 'erro', mensagemErro(error.message));
  volta('/painel/conversas', 'ok', humano ? 'Conversa com a equipe: o atendente não responde nela por 12 h.' : 'Conversa devolvida para o atendente.');
}

export async function marcarAvisoVisto(form: FormData) {
  const { db } = await exigirSalao();
  const { error } = await db.from('avisos').update({ visto_em: new Date().toISOString() }).eq('id', txt(form, 'id'));
  if (error) return volta('/painel/conversas', 'erro', mensagemErro(error.message));
  volta('/painel/conversas', 'ok', 'Pedido marcado como atendido.');
}

export async function alternarAtendente(form: FormData) {
  const { db, salao } = await exigirSalao();
  const ligar = txt(form, 'ligar') === '1';
  const { error } = await db.from('saloes').update({ bot_ativo: ligar }).eq('id', salao.id);
  if (error) return volta('/painel/conversas', 'erro', mensagemErro(error.message));
  volta('/painel/conversas', 'ok', ligar ? 'Atendente ligado.' : 'Atendente pausado.');
}
