/**
 * Funções da agenda, iguais para a agenda web e para o atendente do WhatsApp.
 * Só roda no servidor, com a service role: as funções do banco não aceitam anon nem authenticated.
 * O telefone do cliente vem sempre da sessão web ou do número da conversa, nunca da IA.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type Periodo = 'manha' | 'tarde' | 'noite';

export type ErroAgenda =
  | 'salao_invalido'
  | 'servico_invalido'
  | 'telefone_invalido'
  | 'passado'
  | 'fora_expediente'
  | 'conflito'
  | 'nao_encontrado'
  | 'fora_do_prazo';

export type Resultado =
  | { ok: true; agendamento_id: string; inicio?: string; fim?: string }
  | { ok: false; erro: ErroAgenda; prazo_horas?: number };

export type HorarioLivre = { profissional_id: string; profissional: string; inicio: string; fim: string };

export type AgendamentoDoCliente = {
  agendamento_id: string;
  servico: string;
  profissional: string;
  inicio: string;
  fim: string;
  preco: number | null;
};

async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export const agenda = (db: SupabaseClient, salaoId: string) => ({
  horariosLivres: (a: {
    servicoId: string;
    profissionalId?: string | null;
    de?: string; // YYYY-MM-DD no fuso do salão
    ate?: string;
    periodo?: Periodo;
    limite?: number;
  }) =>
    rpc<HorarioLivre[]>(db, 'horarios_livres', {
      p_salao: salaoId,
      p_servico: a.servicoId,
      p_profissional: a.profissionalId ?? null,
      p_de: a.de ?? null,
      p_ate: a.ate ?? null,
      p_periodo: a.periodo ?? null,
      p_limite: a.limite ?? 6,
    }),

  agendar: (a: {
    servicoId: string;
    profissionalId: string;
    inicio: string; // ISO com fuso
    telefone: string; // E.164, do servidor
    nome?: string;
    origem: 'web' | 'bot' | 'painel';
  }) =>
    rpc<Resultado>(db, 'agendar', {
      p_salao: salaoId,
      p_servico: a.servicoId,
      p_profissional: a.profissionalId,
      p_inicio: a.inicio,
      p_telefone: a.telefone,
      p_nome: a.nome ?? null,
      p_origem: a.origem,
    }),

  meusAgendamentos: (telefone: string) =>
    rpc<AgendamentoDoCliente[]>(db, 'meus_agendamentos', { p_salao: salaoId, p_telefone: telefone }),

  remarcar: (a: { agendamentoId: string; telefone: string; novoInicio: string; profissionalId?: string | null }) =>
    rpc<Resultado>(db, 'remarcar', {
      p_salao: salaoId,
      p_agendamento: a.agendamentoId,
      p_telefone: a.telefone,
      p_novo_inicio: a.novoInicio,
      p_profissional: a.profissionalId ?? null,
    }),

  cancelar: (a: { agendamentoId: string; telefone: string }) =>
    rpc<Resultado>(db, 'cancelar', { p_salao: salaoId, p_agendamento: a.agendamentoId, p_telefone: a.telefone }),
});
