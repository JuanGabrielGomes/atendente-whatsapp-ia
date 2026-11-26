// Lê o webhook da WhatsApp Cloud API (objeto "whatsapp_business_account").
// - field "messages": mensagens dos clientes (value.messages[]) e status de envio (value.statuses[], ignorados aqui).
// - field "smb_message_echoes": o que a equipe mandou pelo app WhatsApp Business (coexistência), em value.message_echoes[].

export type Entrada = {
  phoneNumberId: string;
  waMessageId: string;
  waId: string; // número do cliente, só dígitos
  nome: string | null;
  tipo: string;
  texto: string | null;
  /** id da mídia na Cloud API (áudio), para baixar e transcrever. */
  midiaId?: string;
  bruto: unknown;
};

export type Eco = { phoneNumberId: string; waMessageId: string; paraWaId: string; tipo: string; texto: string | null; bruto: unknown };

type Msg = {
  id?: string;
  from?: string;
  to?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
};

/** Texto legível da mensagem, quando ela tem. Áudio fica sem texto até a transcrição (etapa 4). */
export function textoDa(m: Msg): string | null {
  switch (m.type) {
    case 'text': return m.text?.body ?? null;
    case 'button': return m.button?.text ?? null;
    case 'interactive': return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
    case 'image': return m.image?.caption ?? null;
    case 'video': return m.video?.caption ?? null;
    case 'document': return m.document?.caption ?? null;
    default: return null;
  }
}

export function lerWebhook(corpo: unknown): { entradas: Entrada[]; ecos: Eco[] } {
  const entradas: Entrada[] = [];
  const ecos: Eco[] = [];
  const c = corpo as { object?: string; entry?: { changes?: { field?: string; value?: any }[] }[] };
  if (c?.object !== 'whatsapp_business_account') return { entradas, ecos };

  for (const entry of c.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      const pnid: string | undefined = v.metadata?.phone_number_id;
      if (!pnid) continue;

      if (change.field === 'messages') {
        const nomes = new Map<string, string>();
        for (const ct of v.contacts ?? []) if (ct?.wa_id && ct?.profile?.name) nomes.set(ct.wa_id, ct.profile.name);
        for (const m of (v.messages ?? []) as Msg[]) {
          if (!m.id || !m.from) continue;
          entradas.push({
            phoneNumberId: pnid, waMessageId: m.id, waId: m.from, nome: nomes.get(m.from) ?? null,
            tipo: m.type ?? 'desconhecido', texto: textoDa(m), bruto: m,
            ...(m.type === 'audio' && m.audio?.id ? { midiaId: m.audio.id } : {}),
          });
        }
      } else if (change.field === 'smb_message_echoes') {
        for (const m of (v.message_echoes ?? []) as Msg[]) {
          if (!m.id || !m.to) continue;
          ecos.push({ phoneNumberId: pnid, waMessageId: m.id, paraWaId: m.to, tipo: m.type ?? 'desconhecido', texto: textoDa(m), bruto: m });
        }
      }
    }
  }
  return { entradas, ecos };
}
