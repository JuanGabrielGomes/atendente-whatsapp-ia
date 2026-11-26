import 'server-only';
import { cache } from 'react';
import { clienteAdmin } from '@/lib/supabase/admin';
import { diaNoFuso, diaDaSemana, somaDias } from '@/lib/datas';

export type ServicoPublico = { id: string; nome: string; descricao: string | null; duracao: number; preco: number | null; aPartirDe: boolean };
export type ProfissionalPublico = { id: string; nome: string; servicos: string[] };

export type SalaoPublico = {
  id: string;
  slug: string;
  nome: string;
  endereco: string | null;
  telefone: string | null;
  fuso: string;
  titulo: string;
  cores: { acento: string; fundo: string; texto: string };
  formasPagamento: string[];
  taxaCancelamentoPct: number | null;
  politicaHoras: number;
  servicos: ServicoPublico[];
  profissionais: ProfissionalPublico[];
  /** Próximos dias (YYYY-MM-DD) em que alguém atende. */
  dias: string[];
};

/** Dados públicos da agenda de um salão. Só o que o cliente do salão pode ver. */
export const carregarSalaoPublico = cache(async (slug: string): Promise<SalaoPublico | null> => {
  const db = clienteAdmin();
  const { data: s } = await db
    .from('saloes')
    .select('id, slug, nome, endereco, telefone, fuso, titulo_agenda, cor_acento, cor_fundo, cor_texto, formas_pagamento, taxa_cancelamento_pct, politica_cancelamento_horas')
    .eq('slug', slug)
    .eq('publicado', true)
    .maybeSingle();
  if (!s) return null;

  const [servicos, profissionais, vinculos, funcionamento] = await Promise.all([
    db.from('servicos').select('id, nome, descricao, duracao_min, preco, preco_a_partir_de').eq('salao_id', s.id).eq('ativo', true).order('nome'),
    db.from('profissionais').select('id, nome, apelido').eq('salao_id', s.id).eq('ativo', true).order('nome'),
    db.from('profissional_servicos').select('profissional_id, servico_id').eq('salao_id', s.id),
    db.rpc('funcionamento', { p_salao: s.id }),
  ]);

  const atende = new Set<number>((funcionamento.data ?? []).map((f: { dia_semana: number }) => f.dia_semana));
  const hoje = diaNoFuso(new Date(), s.fuso);
  const dias: string[] = [];
  for (let i = 0; i < 28 && dias.length < 14; i++) {
    const d = somaDias(hoje, i);
    if (atende.has(diaDaSemana(d))) dias.push(d);
  }

  const servicosDe = new Map<string, string[]>();
  for (const v of vinculos.data ?? []) servicosDe.set(v.profissional_id, [...(servicosDe.get(v.profissional_id) ?? []), v.servico_id]);

  return {
    id: s.id,
    slug: s.slug,
    nome: s.nome,
    endereco: s.endereco,
    telefone: s.telefone,
    fuso: s.fuso,
    titulo: s.titulo_agenda ?? 'Escolha seu *horário*.',
    cores: { acento: s.cor_acento, fundo: s.cor_fundo, texto: s.cor_texto },
    formasPagamento: s.formas_pagamento ?? [],
    taxaCancelamentoPct: s.taxa_cancelamento_pct === null ? null : Number(s.taxa_cancelamento_pct),
    politicaHoras: s.politica_cancelamento_horas,
    servicos: (servicos.data ?? []).map((x) => ({
      id: x.id, nome: x.nome, descricao: x.descricao, duracao: x.duracao_min,
      preco: x.preco === null ? null : Number(x.preco), aPartirDe: x.preco_a_partir_de,
    })),
    profissionais: (profissionais.data ?? [])
      .map((p) => ({ id: p.id, nome: p.apelido ?? p.nome, servicos: servicosDe.get(p.id) ?? [] }))
      .filter((p) => p.servicos.length > 0),
    dias,
  };
});
