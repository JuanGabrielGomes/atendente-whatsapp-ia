// Envio pela WhatsApp Cloud API. Versão do Graph configurável (WHATSAPP_GRAPH_VERSION, padrão v26.0).
// WHATSAPP_GRAPH_URL troca o endereço (testes locais com um servidor falso).

export type Envio = { phoneNumberId: string; token: string; para: string; texto: string };

export async function enviarTexto(e: Envio, fetchImpl: typeof fetch = fetch): Promise<string> {
  const base = process.env.WHATSAPP_GRAPH_URL ?? 'https://graph.facebook.com';
  const versao = process.env.WHATSAPP_GRAPH_VERSION ?? 'v26.0';
  const r = await fetchImpl(`${base}/${versao}/${encodeURIComponent(e.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${e.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: e.para,
      type: 'text',
      text: { body: e.texto, preview_url: true },
    }),
  });
  const corpo = (await r.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } } | null;
  if (!r.ok || !corpo?.messages?.[0]?.id) {
    throw new Error(`Cloud API ${r.status}: ${corpo?.error?.message ?? 'resposta inesperada'} (code ${corpo?.error?.code ?? '?'})`);
  }
  return corpo.messages[0].id;
}

export type Midia = { bytes: ArrayBuffer; mime: string };

/**
 * Baixa uma mídia recebida (ex.: áudio). Dois passos, os dois com o token do número:
 * GET /<versão>/<media_id> devolve uma url (vale 5 min) → GET na url devolve o arquivo.
 * Se a url já expirou (404), pede outra uma vez.
 */
export async function baixarMidia(
  m: { mediaId: string; token: string; phoneNumberId: string; maxBytes?: number },
  fetchImpl: typeof fetch = fetch,
): Promise<Midia> {
  const base = process.env.WHATSAPP_GRAPH_URL ?? 'https://graph.facebook.com';
  const versao = process.env.WHATSAPP_GRAPH_VERSION ?? 'v26.0';
  const auth = { Authorization: `Bearer ${m.token}` };
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r1 = await fetchImpl(`${base}/${versao}/${encodeURIComponent(m.mediaId)}?phone_number_id=${encodeURIComponent(m.phoneNumberId)}`, { headers: auth });
    const info = (await r1.json().catch(() => null)) as { url?: string; mime_type?: string; file_size?: string | number; error?: { message?: string } } | null;
    if (!r1.ok || !info?.url) throw new Error(`mídia ${r1.status}: ${info?.error?.message ?? 'sem url'}`);
    if (m.maxBytes && Number(info.file_size ?? 0) > m.maxBytes) throw new Error(`mídia grande demais (${info.file_size} bytes)`);
    const r2 = await fetchImpl(info.url, { headers: auth });
    if (r2.status === 404 && tentativa === 0) continue; // url expirou: pede outra
    if (!r2.ok) throw new Error(`download da mídia ${r2.status}`);
    const bytes = await r2.arrayBuffer();
    if (m.maxBytes && bytes.byteLength > m.maxBytes) throw new Error(`mídia grande demais (${bytes.byteLength} bytes)`);
    return { bytes, mime: (info.mime_type ?? r2.headers.get('content-type') ?? 'audio/ogg').split(';')[0].trim() };
  }
  throw new Error('download da mídia: url expirada duas vezes');
}
