import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { clienteAdmin } from '@/lib/supabase/admin';
import { responder, type Historico } from '@/lib/atendente/atendente';
import type { Rpc } from '@/lib/atendente/ferramentas';
import { baixarMidia, enviarTexto } from './api';
import { MAX_BYTES_TRANSCRICAO, provedorConfigurado, transcrever, type Vocabulario } from './transcricao';
import { decifrarToken } from './token';
import type { Dependencias, Recebida } from './processar';

/** Liga o orquestrador ao Supabase (service role), à Cloud API e, se houver chave, ao Claude. */
export function dependenciasReais(): Dependencias {
  const db = clienteAdmin();
  const rpc: Rpc = async (fn, args) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data;
  };
  const log = (msg: string, extra?: unknown) => console.error(`[whatsapp] ${msg}`, extra ?? '');

  const deps: Dependencias = {
    receber: (e) =>
      rpc('wa_receber', {
        p_phone_number_id: e.phoneNumberId, p_wa_message_id: e.waMessageId, p_wa_id: e.waId,
        p_nome: e.nome, p_tipo: e.tipo, p_texto: e.texto, p_payload: e.bruto,
      }) as Promise<Recebida>,
    receberEco: (e) =>
      rpc('wa_receber_eco', {
        p_phone_number_id: e.phoneNumberId, p_wa_message_id: e.waMessageId, p_para_wa_id: e.paraWaId,
        p_tipo: e.tipo, p_texto: e.texto, p_payload: e.bruto,
      }) as Promise<{ ok: boolean; erro?: string }>,
    enviar: async (salaoId, para, texto) => {
      const { data: conta, error } = await db.from('wa_contas').select('phone_number_id, token_cifrado').eq('salao_id', salaoId).single();
      if (error || !conta) throw new Error('Salão sem número de WhatsApp conectado.');
      return enviarTexto({ phoneNumberId: conta.phone_number_id, token: decifrarToken(conta.token_cifrado), para, texto });
    },
    registrarSaida: async (conversaId, waMessageId, texto) => {
      await rpc('wa_registrar_saida', { p_conversa: conversaId, p_wa_message_id: waMessageId, p_texto: texto });
    },
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
    log,
  };

  const stt = provedorConfigurado();
  if (stt) {
    deps.audio = {
      transcrever: async (e, salaoId) => {
        const { data: conta, error } = await db.from('wa_contas').select('phone_number_id, token_cifrado').eq('phone_number_id', e.phoneNumberId).single();
        if (error || !conta) throw new Error('Número de WhatsApp não encontrado.');
        const midia = await baixarMidia({ mediaId: e.midiaId!, token: decifrarToken(conta.token_cifrado), phoneNumberId: conta.phone_number_id, maxBytes: MAX_BYTES_TRANSCRICAO });
        const vocabulario = (await rpc('bot_vocabulario', { p_salao: salaoId })) as Vocabulario;
        return transcrever({ bytes: midia.bytes, mime: midia.mime, provedor: stt.provedor, apiKey: stt.apiKey, vocabulario });
      },
      registrarTranscricao: async (waMessageId, texto) => {
        await rpc('wa_registrar_transcricao', { p_wa_message_id: waMessageId, p_texto: texto });
      },
    };
  }

  if (process.env.ANTHROPIC_API_KEY) {
    const claude = new Anthropic();
    deps.ia = {
      responder: async ({ salaoId, conversaId, waId, primeiraVez }) => {
        const { data: s, error } = await db.from('saloes').select('nome, slug, fuso, instrucoes_extras').eq('id', salaoId).single();
        if (error || !s) throw new Error('Salão não encontrado.');
        const telefone = '+' + waId.replace(/\D/g, '');
        const [nomeCliente, historico] = await Promise.all([
          rpc('bot_nome_cliente', { p_salao: salaoId, p_telefone: telefone }) as Promise<string | null>,
          rpc('wa_historico', { p_conversa: conversaId, p_limite: 20 }) as Promise<Historico>,
        ]);
        return responder({
          claude,
          ctx: { rpc, salaoId, conversaId, telefone, fuso: s.fuso, siteUrl: process.env.NEXT_PUBLIC_SITE_URL, slug: s.slug },
          salao: s.nome,
          instrucoes: s.instrucoes_extras,
          nomeCliente,
          primeiraVez,
          historico,
        });
      },
      ultimaEntrada: (c) => rpc('wa_ultima_entrada', { p_conversa: c }) as Promise<string | null>,
      reservarTurno: (c) => rpc('wa_reservar_turno', { p_conversa: c }) as Promise<boolean>,
      liberarTurno: async (c) => { await rpc('wa_liberar_turno', { p_conversa: c }); },
      chamarHumano: async (c, motivo) => { await rpc('wa_chamar_humano', { p_conversa: c, p_motivo: motivo }); },
      esperaRajadaMs: Number(process.env.WHATSAPP_ESPERA_RAJADA_MS ?? 4000),
    };
  }
  return deps;
}
