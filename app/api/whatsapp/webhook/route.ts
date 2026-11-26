import { after } from 'next/server';
import { assinaturaValida } from '@/lib/whatsapp/assinatura';
import { processarWebhook } from '@/lib/whatsapp/processar';
import { dependenciasReais } from '@/lib/whatsapp/servidor';

// Webhook da WhatsApp Cloud API (um endereço para todos os salões; o salão vem do phone_number_id).
// GET: verificação da Meta ao cadastrar o webhook. POST: mensagens, status e ecos.
// O POST responde 200 na hora e processa depois (after); a Meta reenvia se demorar, e o dedup
// por wa_message_id segura as repetições.

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // espera da rajada + conversa com a IA

export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const esperado = process.env.WHATSAPP_VERIFY_TOKEN;
  if (esperado && p.get('hub.mode') === 'subscribe' && p.get('hub.verify_token') === esperado) {
    return new Response(p.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(req: Request) {
  const corpoCru = await req.text();
  if (!assinaturaValida(corpoCru, req.headers.get('x-hub-signature-256'), process.env.WHATSAPP_APP_SECRET ?? '')) {
    return new Response('Assinatura inválida', { status: 401 });
  }
  let corpo: unknown;
  try {
    corpo = JSON.parse(corpoCru);
  } catch {
    return new Response('JSON inválido', { status: 400 });
  }

  after(async () => {
    try {
      const resumo = await processarWebhook(corpo, dependenciasReais());
      if (resumo.erros) console.error('[whatsapp] webhook com erros', resumo);
    } catch (e) {
      console.error('[whatsapp] falha ao processar webhook', (e as Error).message);
    }
  });
  return new Response('ok', { status: 200 });
}
