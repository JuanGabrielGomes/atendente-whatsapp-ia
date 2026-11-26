'use server';

import { clienteAdmin } from '@/lib/supabase/admin';
import { agenda, type ErroAgenda } from '@/lib/agenda';
import { carregarSalaoPublico } from '@/lib/salao-publico';
import { telefoneE164 } from '@/lib/telefone';
import { horaNoFuso } from '@/lib/datas';

export type Horario = { profissionalId: string; profissional: string; inicio: string; hora: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Horários livres de um dia. profissionalId null = "tanto faz" (um horário por hora, com quem estiver livre). */
export async function buscarHorarios(slug: string, servicoId: string, profissionalId: string | null, dia: string): Promise<Horario[]> {
  if (!UUID.test(servicoId) || (profissionalId && !UUID.test(profissionalId)) || !DIA.test(dia)) return [];
  const salao = await carregarSalaoPublico(slug);
  if (!salao) return [];
  const livres = await agenda(clienteAdmin(), salao.id).horariosLivres({
    servicoId, profissionalId, de: dia, ate: dia, limite: 50,
  });
  const vistos = new Set<string>();
  const out: Horario[] = [];
  for (const h of livres) {
    if (vistos.has(h.inicio)) continue;
    vistos.add(h.inicio);
    out.push({ profissionalId: h.profissional_id, profissional: h.profissional, inicio: h.inicio, hora: horaNoFuso(h.inicio, salao.fuso) });
  }
  return out;
}

export type Reserva =
  | { ok: true; profissional: string; inicio: string }
  | { ok: false; erro: string; ocupado?: boolean };

const MENSAGEM: Record<ErroAgenda, string> = {
  conflito: 'Esse horário acabou de ser ocupado. Escolha outro.',
  passado: 'Esse horário já passou. Escolha outro.',
  fora_expediente: 'Esse horário não está mais disponível. Escolha outro.',
  servico_invalido: 'Esse serviço não está disponível com essa profissional.',
  telefone_invalido: 'Confira o seu WhatsApp, com DDD.',
  salao_invalido: 'Agenda indisponível.',
  nao_encontrado: 'Agendamento não encontrado.',
  fora_do_prazo: 'Fora do prazo.',
};

export async function reservar(
  slug: string,
  dados: { servicoId: string; profissionalId: string; profissional: string; inicio: string; nome: string; telefone: string; forma: string | null },
): Promise<Reserva> {
  const nome = dados.nome.trim().replace(/\s+/g, ' ');
  if (nome.length < 2 || nome.length > 80) return { ok: false, erro: 'Informe o seu nome.' };
  const telefone = telefoneE164(dados.telefone);
  if (!telefone) return { ok: false, erro: 'Informe o seu WhatsApp com DDD.' };
  if (!UUID.test(dados.servicoId) || !UUID.test(dados.profissionalId) || Number.isNaN(Date.parse(dados.inicio))) {
    return { ok: false, erro: 'Escolha serviço, profissional e horário.' };
  }

  const salao = await carregarSalaoPublico(slug);
  if (!salao) return { ok: false, erro: MENSAGEM.salao_invalido };
  const forma = dados.forma && salao.formasPagamento.includes(dados.forma) ? dados.forma : null;

  const db = clienteAdmin();
  const r = await agenda(db, salao.id).agendar({
    servicoId: dados.servicoId, profissionalId: dados.profissionalId, inicio: dados.inicio, telefone, nome, origem: 'web',
  });
  if (!r.ok) return { ok: false, erro: MENSAGEM[r.erro] ?? 'Não foi possível reservar.', ocupado: ['conflito', 'passado', 'fora_expediente'].includes(r.erro) };

  if (forma) await db.from('agendamentos').update({ forma_pagamento: forma }).eq('id', r.agendamento_id);
  return { ok: true, profissional: dados.profissional, inicio: dados.inicio };
}
