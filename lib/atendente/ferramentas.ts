import type Anthropic from '@anthropic-ai/sdk';
import { diaCurto, diaNoFuso, horaNoFuso, inicioDoDia, somaDias } from '../datas.ts';

// Ferramentas do atendente de IA (spec, seção 5). A IA só lê e escreve por aqui.
// Regras no servidor, não na IA:
// - salão e telefone do cliente vêm da conversa (contexto), nunca do que a IA mandou;
// - agendar/remarcar/cancelar revalidam tudo no banco (mesmas funções da agenda web);
// - horários trafegam como "AAAA-MM-DDTHH:mm" no fuso do salão (a IA não converte fuso);
// - toda chamada vai para eventos_bot.

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export type Contexto = {
  rpc: Rpc;
  salaoId: string;
  conversaId: string;
  telefone: string; // E.164, da conversa
  fuso: string;
  siteUrl?: string;
  slug: string;
};

export type Resultado = { conteudo: Record<string, unknown>; erro?: boolean; chamouHumano?: boolean; agendou?: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const nulo = (tipo: string) => ({ type: [tipo, 'null'] });

/** "2026-11-25T14:00" (fuso do salão) → instante ISO. */
export function localParaInstante(local: string, fuso: string): string | null {
  const m = LOCAL.exec(local);
  if (!m) return null;
  const [, dia, h, min] = m;
  return new Date(Date.parse(inicioDoDia(dia, fuso)) + (Number(h) * 60 + Number(min)) * 60000).toISOString();
}

/** Instante ISO → "2026-11-25T14:00" e "qua 25/11 às 14:00". */
export function instanteParaLocal(iso: string, fuso: string) {
  const dia = diaNoFuso(iso, fuso);
  const hora = horaNoFuso(iso, fuso);
  return { inicio: `${dia}T${hora}`, quando: `${diaCurto(dia)} às ${hora}` };
}

export const FERRAMENTAS: Anthropic.Tool[] = [
  {
    name: 'info_salao',
    description: 'Dados do salão: nome, endereço, horário de funcionamento por dia da semana (0 = domingo), formas de pagamento, política de cancelamento, antecedência mínima para marcar, link da agenda online e instruções do salão. Use para qualquer dúvida sobre o salão.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'listar_servicos',
    description: 'Serviços que o salão oferece, com id, duração em minutos e preço. Sem filtro lista todos (prefira assim quando o cliente usa um termo genérico como "unha" ou "cabelo").',
    input_schema: {
      type: 'object',
      properties: { filtro: { ...nulo('string'), description: 'Trecho do nome do serviço, ou null para todos.' } },
      required: ['filtro'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'listar_profissionais',
    description: 'Profissionais ativos, com os serviços de cada um. Com servico_id, só quem faz aquele serviço.',
    input_schema: {
      type: 'object',
      properties: { servico_id: { ...nulo('string'), description: 'id de listar_servicos, ou null.' } },
      required: ['servico_id'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'horarios_livres',
    description: 'Horários livres de verdade para um serviço, já considerando expediente, almoço, folgas e agendamentos. Devolve até 3 opções em ordem de hora, cada uma com profissional e "inicio" (AAAA-MM-DDTHH:mm, horário do salão). Se ha_mais for true, existem outros horários a partir de proximo_depois: busque de novo com outro período ou dia se o cliente quiser.',
    input_schema: {
      type: 'object',
      properties: {
        servico_id: { type: 'string', description: 'id de listar_servicos.' },
        profissional_id: { ...nulo('string'), description: 'id de listar_profissionais, ou null para qualquer profissional ("tanto faz").' },
        data_inicio: { type: 'string', description: 'Primeiro dia da busca, AAAA-MM-DD.' },
        data_fim: { ...nulo('string'), description: 'Último dia da busca, AAAA-MM-DD, ou null para só data_inicio.' },
        periodo: {
          anyOf: [{ type: 'string', enum: ['manha', 'tarde', 'noite'] }, { type: 'null' }],
          description: 'manha (antes das 12h), tarde (12h–18h), noite (18h em diante), ou null.',
        },
      },
      required: ['servico_id', 'profissional_id', 'data_inicio', 'data_fim', 'periodo'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'agendar',
    description: 'Marca o horário para o cliente desta conversa. Só chame DEPOIS que o cliente confirmou serviço, profissional, dia e hora. Se o salão ainda não sabe o nome do cliente, pergunte antes e mande em nome_cliente.',
    input_schema: {
      type: 'object',
      properties: {
        servico_id: { type: 'string' },
        profissional_id: { type: 'string' },
        inicio: { type: 'string', description: 'AAAA-MM-DDTHH:mm, exatamente como veio de horarios_livres.' },
        nome_cliente: { ...nulo('string'), description: 'Nome do cliente, se ele informou; senão null.' },
      },
      required: ['servico_id', 'profissional_id', 'inicio', 'nome_cliente'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'meus_agendamentos',
    description: 'Próximos agendamentos confirmados do cliente desta conversa (identificado pelo WhatsApp dele). Use antes de remarcar ou cancelar.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'remarcar',
    description: 'Muda dia/hora (e, se pedido, a profissional) de um agendamento do cliente. Só depois que ele confirmou o novo horário, vindo de horarios_livres.',
    input_schema: {
      type: 'object',
      properties: {
        agendamento_id: { type: 'string', description: 'id de meus_agendamentos.' },
        novo_inicio: { type: 'string', description: 'AAAA-MM-DDTHH:mm, como veio de horarios_livres.' },
        profissional_id: { ...nulo('string'), description: 'Nova profissional, ou null para manter.' },
      },
      required: ['agendamento_id', 'novo_inicio', 'profissional_id'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'cancelar',
    description: 'Cancela um agendamento do cliente. Só depois que ele confirmou qual. Se vier fora_do_prazo, explique a política e chame um humano.',
    input_schema: {
      type: 'object',
      properties: { agendamento_id: { type: 'string', description: 'id de meus_agendamentos.' } },
      required: ['agendamento_id'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'chamar_humano',
    description: 'Passa a conversa para a equipe do salão e avisa o salão. Use quando o cliente pedir para falar com uma pessoa, estiver irritado, ou o pedido não couber nas outras ferramentas (reclamação, orçamento especial, noiva, desconto...).',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Resumo curto do que o cliente quer, para a equipe.' } },
      required: ['motivo'],
      additionalProperties: false,
    },
    strict: true,
  },
];

const EXPLICA: Record<string, string> = {
  conflito: 'Esse horário acabou de ser ocupado. Busque outros com horarios_livres e ofereça.',
  fora_expediente: 'Horário fora do expediente da profissional ou bloqueado. Busque com horarios_livres.',
  passado: 'Horário já passou ou está em cima da hora (antecedência mínima). Busque outro.',
  servico_invalido: 'Essa profissional não faz esse serviço, ou o serviço/profissional não existe. Confira com listar_servicos/listar_profissionais.',
  telefone_invalido: 'Não foi possível identificar o WhatsApp do cliente. Chame um humano.',
  nao_encontrado: 'Esse agendamento não é deste cliente ou já passou. Confira com meus_agendamentos.',
  fora_do_prazo: 'Faltam menos horas que o prazo da política, então não dá para cancelar sem taxa por aqui. Em uma mensagem, diga ao cliente o prazo e, se houver taxa, o percentual e o valor em reais (taxa_pct e valor_taxa), e que a equipe vai responder para resolver. Depois chame chamar_humano.',
  nome_necessario: 'O salão ainda não tem o nome deste cliente. Pergunte o nome e chame agendar de novo com nome_cliente.',
  entrada_invalida: 'Algum id ou horário veio em formato errado. Use exatamente os valores devolvidos pelas outras ferramentas.',
};
const falha = (erro: string, extra: Record<string, unknown> = {}): Resultado => ({ conteudo: { ok: false, erro, explicacao: EXPLICA[erro] ?? erro, ...extra }, erro: true });

type Agendamento = { agendamento_id: string; servico: string; profissional: string; inicio: string; fim: string; preco: number | null };

async function politica(ctx: Contexto) {
  const info = (await ctx.rpc('bot_info_salao', { p_salao: ctx.salaoId })) as Record<string, unknown>;
  return {
    endereco: info.endereco,
    cancelamento_sem_taxa_ate_horas_antes: info.cancelamento_sem_taxa_ate_horas_antes,
    taxa_cancelamento_pct: info.taxa_cancelamento_pct,
    formas_pagamento: info.formas_pagamento,
  };
}

async function executar(nome: string, e: Record<string, any>, ctx: Contexto): Promise<Resultado> {
  const s = ctx.salaoId;
  switch (nome) {
    case 'info_salao': {
      const info = (await ctx.rpc('bot_info_salao', { p_salao: s })) as Record<string, unknown>;
      const link = ctx.siteUrl ? `${ctx.siteUrl.replace(/\/$/, '')}/${ctx.slug}` : null;
      return { conteudo: { ...info, slug: undefined, fuso: undefined, link_agenda_online: link } };
    }
    case 'listar_servicos':
      return { conteudo: { servicos: await ctx.rpc('bot_servicos', { p_salao: s, p_filtro: e.filtro ?? null }) } };
    case 'listar_profissionais': {
      if (e.servico_id && !UUID.test(e.servico_id)) return falha('entrada_invalida');
      return { conteudo: { profissionais: await ctx.rpc('bot_profissionais', { p_salao: s, p_servico: e.servico_id ?? null }) } };
    }
    case 'horarios_livres': {
      if (!UUID.test(e.servico_id ?? '') || (e.profissional_id && !UUID.test(e.profissional_id)) || !DIA.test(e.data_inicio ?? '') || (e.data_fim && !DIA.test(e.data_fim))) {
        return falha('entrada_invalida');
      }
      const ate = e.data_fim && e.data_fim >= e.data_inicio ? e.data_fim : e.data_inicio;
      const livres = (await ctx.rpc('horarios_livres', {
        p_salao: s, p_servico: e.servico_id, p_profissional: e.profissional_id ?? null,
        p_de: e.data_inicio, p_ate: ate < somaDias(e.data_inicio, 14) ? ate : somaDias(e.data_inicio, 14),
        p_periodo: e.periodo ?? null, p_limite: 50,
      })) as { profissional_id: string; profissional: string; inicio: string }[];
      // "Tanto faz": um horário por vez, já com quem está livre (o banco devolve por ordem de hora).
      // Assim "o primeiro" ou "pode ser às 14h" apontam para uma profissional só.
      const vistos = new Set<number>();
      const unicos = livres.filter((h) => {
        const t = new Date(h.inicio).getTime(); // texto (Supabase) ou Date (Postgres direto)
        return vistos.has(t) ? false : (vistos.add(t), true);
      });
      return {
        conteudo: {
          // Só 3 por vez (a spec manda oferecer no máximo 3); "ha_mais" diz se vale buscar mais tarde/outro dia.
          horarios: unicos.slice(0, 3).map((h) => ({ profissional_id: h.profissional_id, profissional: h.profissional, ...instanteParaLocal(h.inicio, ctx.fuso) })),
          ha_mais: unicos.length > 3,
          ...(unicos.length > 3 ? { proximo_depois: instanteParaLocal(unicos[3].inicio, ctx.fuso).inicio } : {}),
          ...(livres.length === 0 ? { observacao: 'Nenhum horário livre nesse intervalo. Tente outros dias, outro período ou outra profissional.' } : {}),
        },
      };
    }
    case 'agendar': {
      const inicio = localParaInstante(e.inicio ?? '', ctx.fuso);
      if (!inicio || !UUID.test(e.servico_id ?? '') || !UUID.test(e.profissional_id ?? '')) return falha('entrada_invalida');
      const nomeAtual = (await ctx.rpc('bot_nome_cliente', { p_salao: s, p_telefone: ctx.telefone })) as string | null;
      const nomeNovo = typeof e.nome_cliente === 'string' ? e.nome_cliente.trim().slice(0, 80) : '';
      if (!nomeAtual && !nomeNovo) return falha('nome_necessario');
      const r = (await ctx.rpc('agendar', {
        p_salao: s, p_servico: e.servico_id, p_profissional: e.profissional_id, p_inicio: inicio,
        p_telefone: ctx.telefone, p_nome: nomeNovo || null, p_origem: 'bot',
      })) as { ok: boolean; erro?: string; agendamento_id?: string };
      if (!r.ok) return falha(r.erro!);
      const meus = (await ctx.rpc('meus_agendamentos', { p_salao: s, p_telefone: ctx.telefone })) as Agendamento[];
      const a = meus.find((x) => x.agendamento_id === r.agendamento_id);
      return {
        agendou: true,
        conteudo: {
          ok: true,
          agendamento: a ? { agendamento_id: a.agendamento_id, servico: a.servico, profissional: a.profissional, preco: a.preco, ...instanteParaLocal(a.inicio, ctx.fuso) } : { agendamento_id: r.agendamento_id },
          ...(await politica(ctx)),
          instrucao: 'Confirme ao cliente em uma mensagem curta: serviço, profissional, dia e hora, endereço e a política de cancelamento.',
        },
      };
    }
    case 'meus_agendamentos': {
      const meus = (await ctx.rpc('meus_agendamentos', { p_salao: s, p_telefone: ctx.telefone })) as Agendamento[];
      return {
        conteudo: {
          agendamentos: meus.map((a) => ({ agendamento_id: a.agendamento_id, servico: a.servico, profissional: a.profissional, preco: a.preco, ...instanteParaLocal(a.inicio, ctx.fuso) })),
        },
      };
    }
    case 'remarcar': {
      const novo = localParaInstante(e.novo_inicio ?? '', ctx.fuso);
      if (!novo || !UUID.test(e.agendamento_id ?? '') || (e.profissional_id && !UUID.test(e.profissional_id))) return falha('entrada_invalida');
      const r = (await ctx.rpc('remarcar', {
        p_salao: s, p_agendamento: e.agendamento_id, p_telefone: ctx.telefone, p_novo_inicio: novo, p_profissional: e.profissional_id ?? null,
      })) as { ok: boolean; erro?: string };
      if (!r.ok) return falha(r.erro!);
      return { agendou: true, conteudo: { ok: true, ...instanteParaLocal(novo, ctx.fuso), ...(await politica(ctx)) } };
    }
    case 'cancelar': {
      if (!UUID.test(e.agendamento_id ?? '')) return falha('entrada_invalida');
      const r = (await ctx.rpc('cancelar', { p_salao: s, p_agendamento: e.agendamento_id, p_telefone: ctx.telefone })) as { ok: boolean; erro?: string; prazo_horas?: number };
      if (r.ok) return { conteudo: { ok: true } };
      if (r.erro !== 'fora_do_prazo') return falha(r.erro!);
      // Fora do prazo: devolve a taxa já calculada, para a IA não fazer conta nem inventar valor.
      const [info, meus] = await Promise.all([
        ctx.rpc('bot_info_salao', { p_salao: s }) as Promise<Record<string, unknown>>,
        ctx.rpc('meus_agendamentos', { p_salao: s, p_telefone: ctx.telefone }) as Promise<Agendamento[]>,
      ]);
      const pct = info.taxa_cancelamento_pct === null || info.taxa_cancelamento_pct === undefined ? null : Number(info.taxa_cancelamento_pct);
      const preco = meus.find((a) => a.agendamento_id === e.agendamento_id)?.preco;
      const valor = pct && preco !== null && preco !== undefined ? Math.round(Number(preco) * pct) / 100 : null;
      return falha('fora_do_prazo', { prazo_horas: r.prazo_horas, taxa_pct: pct, valor_taxa: valor });
    }
    case 'chamar_humano': {
      await ctx.rpc('wa_chamar_humano', { p_conversa: ctx.conversaId, p_motivo: String(e.motivo ?? '') });
      return {
        chamouHumano: true,
        conteudo: { ok: true, instrucao: 'O salão foi avisado e a conversa passou para a equipe. Diga ao cliente, em uma frase, que alguém da equipe vai responder por aqui. Não prometa prazo.' },
      };
    }
    default:
      return falha('ferramenta_desconhecida');
  }
}

/** Executa uma ferramenta e registra em eventos_bot. Nunca lança: erro vira resultado para a IA. */
export async function executarFerramenta(nome: string, entrada: unknown, ctx: Contexto): Promise<Resultado> {
  let r: Resultado;
  try {
    r = await executar(nome, (entrada ?? {}) as Record<string, any>, ctx);
  } catch (err) {
    r = { conteudo: { ok: false, erro: 'falha_interna', explicacao: 'Erro no sistema. Peça desculpas e chame um humano.' }, erro: true };
    await ctx.rpc('bot_registrar_evento', { p_conversa: ctx.conversaId, p_ferramenta: nome, p_entrada: entrada ?? {}, p_saida: null, p_erro: (err as Error).message }).catch(() => {});
    return r;
  }
  await ctx.rpc('bot_registrar_evento', {
    p_conversa: ctx.conversaId, p_ferramenta: nome, p_entrada: entrada ?? {}, p_saida: r.conteudo, p_erro: r.erro ? String(r.conteudo.erro) : null,
  }).catch(() => {});
  return r;
}
