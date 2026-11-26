import { lerWebhook, type Entrada } from './payload.ts';

// Orquestra um webhook já validado (assinatura conferida na rota).
// 1. Grava ecos da equipe (conversa passa para a equipe) e mensagens dos clientes (dedup no banco).
// 2. Para cada conversa que o banco manda responder (Pro + atendente ligado + modo bot):
//    espera a rajada acabar (~4 s), pega a vez (trava no banco) e responde com a IA.
//    Se chegou mensagem nova enquanto respondia, responde de novo (até 3 vezes).
// 3. Sem IA configurada: resposta fixa (aviso + link da agenda), no máximo uma vez a cada 12 h.
// 4. Se a IA falhar: pede desculpas, chama a equipe e deixa aviso no painel. Cliente nunca fica sem resposta.

export type Recebida = {
  ok: boolean;
  erro?: string;
  duplicada?: boolean;
  salao_id?: string;
  conversa_id?: string;
  responder?: boolean;
  primeira_mensagem?: boolean;
  ja_respondeu_recente?: boolean;
  salao_nome?: string;
  salao_slug?: string;
};

export type RespostaIA = { texto: string; chamouHumano: boolean; ferramentas: string[]; problema?: string };

export type Dependencias = {
  receber: (e: Entrada) => Promise<Recebida>;
  receberEco: (e: { phoneNumberId: string; waMessageId: string; paraWaId: string; tipo: string; texto: string | null; bruto: unknown }) => Promise<{ ok: boolean; erro?: string }>;
  enviar: (salaoId: string, para: string, texto: string) => Promise<string>;
  registrarSaida: (conversaId: string, waMessageId: string, texto: string) => Promise<void>;
  /** Transcrição de áudio (Groq). Sem ela (sem GROQ_API_KEY), o atendente pede para escrever. */
  audio?: {
    transcrever: (e: Entrada, salaoId: string) => Promise<string | null>;
    registrarTranscricao: (waMessageId: string, texto: string) => Promise<void>;
  };
  /** Atendente de IA. Sem ele (sem ANTHROPIC_API_KEY), vale a resposta fixa. */
  ia?: {
    responder: (o: { salaoId: string; conversaId: string; waId: string; primeiraVez: boolean }) => Promise<RespostaIA>;
    ultimaEntrada: (conversaId: string) => Promise<string | null>;
    reservarTurno: (conversaId: string) => Promise<boolean>;
    liberarTurno: (conversaId: string) => Promise<void>;
    chamarHumano: (conversaId: string, motivo: string) => Promise<void>;
    esperaRajadaMs?: number;
  };
  siteUrl?: string;
  log?: (msg: string, extra?: unknown) => void;
};

export const DESCULPA = 'Desculpe, tive um problema aqui. Já chamei a equipe do salão, que vai te responder por aqui. 🙏';

export function respostaFixa(o: { salao: string; slug: string; nome: string | null; primeira: boolean; siteUrl?: string }): string {
  const ola = o.nome ? `Olá, ${o.nome.split(' ')[0]}!` : 'Olá!';
  const partes = [
    o.primeira
      ? `${ola} Aqui é o atendimento automático do ${o.salao}. Seus dados são usados só para agendamentos.`
      : `${ola} Aqui é o atendimento automático do ${o.salao}.`,
  ];
  if (o.siteUrl) partes.push(`Para marcar um horário agora, é por aqui: ${o.siteUrl.replace(/\/$/, '')}/${o.slug}`);
  partes.push('Se preferir, é só responder aqui que a equipe te atende.');
  return partes.join('\n\n');
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function processarWebhook(corpo: unknown, d: Dependencias) {
  const log = d.log ?? (() => {});
  const { entradas, ecos } = lerWebhook(corpo);
  const resumo = { recebidas: 0, duplicadas: 0, ecos: 0, transcritos: 0, respostas: 0, erros: 0 };

  for (const eco of ecos) {
    const r = await d.receberEco(eco).catch((e: Error) => ({ ok: false, erro: e.message }));
    if (r.ok) resumo.ecos++;
    else { resumo.erros++; log('eco não registrado', { waMessageId: eco.waMessageId, erro: r.erro }); }
  }

  // Grava tudo; guarda a última mensagem de cada conversa que deve ser respondida.
  const aResponder = new Map<string, { r: Recebida; e: Entrada }>();
  for (const e of entradas) {
    const r = await d.receber(e).catch((err: Error): Recebida => ({ ok: false, erro: err.message }));
    if (!r.ok) { resumo.erros++; log('mensagem não registrada', { waMessageId: e.waMessageId, erro: r.erro }); continue; }
    if (r.duplicada) { resumo.duplicadas++; continue; }
    resumo.recebidas++;
    // Áudio: transcreve antes de responder (o atendente lê o texto no histórico). Se falhar,
    // a mensagem fica como áudio sem texto e o atendente pede para a cliente escrever.
    if (e.tipo === 'audio' && e.midiaId && d.audio && r.salao_id) {
      try {
        const texto = await d.audio.transcrever(e, r.salao_id);
        if (texto) { await d.audio.registrarTranscricao(e.waMessageId, texto); resumo.transcritos++; }
      } catch (err) {
        log('áudio não transcrito', { waMessageId: e.waMessageId, erro: (err as Error).message });
      }
    }
    if (r.responder && r.conversa_id) aResponder.set(r.conversa_id, { r, e });
  }

  for (const [conversaId, { r, e }] of aResponder) {
    try {
      if (d.ia) resumo.respostas += await responderComIA(conversaId, r, e, d);
      else if (!r.ja_respondeu_recente) {
        const texto = respostaFixa({ salao: r.salao_nome!, slug: r.salao_slug!, nome: e.nome, primeira: Boolean(r.primeira_mensagem), siteUrl: d.siteUrl });
        await d.registrarSaida(conversaId, await d.enviar(r.salao_id!, e.waId, texto), texto);
        resumo.respostas++;
      }
    } catch (err) {
      resumo.erros++;
      log('resposta não enviada', { conversa: conversaId, erro: (err as Error).message });
    }
  }
  return resumo;
}

async function responderComIA(conversaId: string, r: Recebida, e: Entrada, d: Dependencias): Promise<number> {
  const ia = d.ia!;
  const log = d.log ?? (() => {});
  await dormir(ia.esperaRajadaMs ?? 4000);
  // Chegou mensagem mais nova: o webhook dela responde (junto com esta).
  if ((await ia.ultimaEntrada(conversaId)) !== e.waMessageId) return 0;

  let respondidas = 0;
  let ultimaRespondida = e.waMessageId;
  let primeiraVez = Boolean(r.primeira_mensagem);
  for (let rodada = 0; rodada < 3; rodada++) {
    if (!(await ia.reservarTurno(conversaId))) return respondidas; // outra resposta em andamento, ou a equipe assumiu
    try {
      let resp: RespostaIA;
      try {
        resp = await ia.responder({ salaoId: r.salao_id!, conversaId, waId: e.waId, primeiraVez });
      } catch (err) {
        resp = { texto: '', chamouHumano: false, ferramentas: [], problema: `erro: ${(err as Error).message}` };
      }
      if (resp.problema || !resp.texto) {
        log('atendente sem resposta', { conversa: conversaId, problema: resp.problema });
        await ia.chamarHumano(conversaId, `O atendente automático não conseguiu responder (${resp.problema ?? 'sem texto'}). Veja a conversa.`);
        resp = { ...resp, texto: DESCULPA, chamouHumano: true };
      }
      await d.registrarSaida(conversaId, await d.enviar(r.salao_id!, e.waId, resp.texto), resp.texto);
      respondidas++;
      primeiraVez = false;
      if (resp.chamouHumano) return respondidas;
    } finally {
      await ia.liberarTurno(conversaId);
    }
    const ultima = await ia.ultimaEntrada(conversaId);
    if (!ultima || ultima === ultimaRespondida) return respondidas;
    ultimaRespondida = ultima; // o cliente escreveu enquanto respondíamos: responde de novo
  }
  return respondidas;
}
