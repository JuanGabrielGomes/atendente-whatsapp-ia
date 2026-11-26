/**
 * Planos do glim. salon (salões e barbearias), empilhados: cada um tem tudo do anterior.
 *
 * Fonte no código. O banco tem a mesma tabela (`planos`, migração 0001) e o teste
 * `tests/planos.test.ts` falha se os dois divergirem.
 *
 * - Essencial: agenda online com a marca, painel, site de bônus. Até 3 profissionais.
 * - Plus: + acesso por profissional, ficha do cliente, relatório mensal, Google configurado.
 * - Pro: + atendente de IA e lembretes no WhatsApp do salão.
 */

export type PlanoId = 'essencial' | 'plus' | 'pro';

export type Plano = {
  id: PlanoId;
  nome: string;
  para: string;
  mensal: number;
  implantacao: number;
  /** Profissionais cobertos pela mensalidade. */
  profissionaisIncluidos: number;
  /** Teto de profissionais ativos; null = sem teto, cada extra paga `extraPorProfissional`. */
  profissionaisMax: number | null;
  extraPorProfissional: number;
  /** Acesso por profissional, ficha do cliente, relatório mensal. */
  recursosPlus: boolean;
  /** Atendente IA e lembretes no WhatsApp. */
  atendenteWhatsapp: boolean;
};

export const PRODUTO = 'glim. salon';

export const PLANOS: Record<PlanoId, Plano> = {
  essencial: {
    id: 'essencial',
    nome: 'Essencial',
    para: 'Até 3 profissionais',
    mensal: 59,
    implantacao: 790,
    profissionaisIncluidos: 3,
    profissionaisMax: 3,
    extraPorProfissional: 0,
    recursosPlus: false,
    atendenteWhatsapp: false,
  },
  plus: {
    id: 'plus',
    nome: 'Plus',
    para: 'Até 6 profissionais',
    mensal: 79,
    implantacao: 990,
    profissionaisIncluidos: 6,
    profissionaisMax: null,
    extraPorProfissional: 15,
    recursosPlus: true,
    atendenteWhatsapp: false,
  },
  pro: {
    id: 'pro',
    nome: 'Pro',
    para: 'Até 6 profissionais, com atendente de IA no WhatsApp',
    mensal: 229,
    implantacao: 1290,
    profissionaisIncluidos: 6,
    profissionaisMax: null,
    extraPorProfissional: 15,
    recursosPlus: true,
    atendenteWhatsapp: true,
  },
};

/** Mensalidade de um plano com `n` profissionais ativos. */
export function mensalidade(plano: Plano, n: number): number {
  return plano.mensal + Math.max(0, n - plano.profissionaisIncluidos) * plano.extraPorProfissional;
}

/** Menor plano que comporta `n` profissionais e, se pedido, o atendente no WhatsApp. */
export function planoIndicado(n: number, atendenteWhatsapp = false): Plano {
  if (atendenteWhatsapp) return PLANOS.pro;
  return n <= (PLANOS.essencial.profissionaisMax ?? Infinity) ? PLANOS.essencial : PLANOS.plus;
}
