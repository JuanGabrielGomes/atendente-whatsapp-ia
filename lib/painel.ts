import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { clienteSessao } from '@/lib/supabase/server';
import { PLANOS, type Plano, type PlanoId } from '@/lib/planos';

export type SalaoPainel = {
  id: string;
  slug: string;
  nome: string;
  endereco: string | null;
  telefone: string | null;
  fuso: string;
  plano: PlanoId;
  politica_cancelamento_horas: number;
  taxa_cancelamento_pct: number | null;
  formas_pagamento: string[];
  bot_ativo: boolean;
  instrucoes_extras: string | null;
  titulo_agenda: string | null;
  cor_acento: string;
  cor_fundo: string;
  cor_texto: string;
};

/** Sessão + salão de quem está logado (RLS garante que só vem o salão dele). */
export const contextoPainel = cache(async () => {
  const db = await clienteSessao();
  const { data: claims } = await db.auth.getClaims();
  if (!claims?.claims) redirect('/entrar');

  const { data: salao } = await db.from('saloes').select('*').order('criado_em').limit(1).maybeSingle<SalaoPainel>();
  if (!salao) return { db, email: String(claims.claims.email ?? ''), salao: null, plano: null as Plano | null };
  return { db, email: String(claims.claims.email ?? ''), salao, plano: PLANOS[salao.plano] };
});

/** Mensagem amigável para erros que vêm das regras do banco. */
export function mensagemErro(msg: string): string {
  if (msg.includes('limite_profissionais')) return 'O seu plano chegou ao limite de profissionais ativos. Para ativar mais, suba para o Plus.';
  if (msg.includes('plano_sem_atendente')) return 'O atendente no WhatsApp faz parte do plano Pro.';
  if (msg.includes('agendamento_sem_conflito')) return 'Já existe um agendamento nesse horário.';
  if (msg.includes('check constraint') || msg.includes('violates check')) return 'Confira os valores preenchidos.';
  return 'Não foi possível salvar. Tente de novo.';
}
