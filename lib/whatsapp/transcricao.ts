// Transcrição de áudio (etapa 4). Dois provedores, escolhidos pela chave que estiver configurada:
// - xAI (XAI_API_KEY): grok-voice-transcribe-2.0, POST /v1/stt. US$ 0,10 por hora de áudio.
//   Dica de vocabulário em "keyterm" (até 100 termos de até 50 caracteres).
// - Groq (GROQ_API_KEY): whisper-large-v3-turbo, compatível com a OpenAI. US$ 0,04 por hora.
//   Dica de vocabulário no campo "prompt". Plano grátis: arquivos até 25 MB.
// XAI_URL / GROQ_URL trocam o endereço (testes locais com um servidor falso).

export type Provedor = 'xai' | 'groq';
export type Vocabulario = { salao: string; servicos: string[]; profissionais: string[] };

export const MAX_BYTES_TRANSCRICAO = 25 * 1024 * 1024; // menor limite entre os dois (áudio do WhatsApp vai até 16 MB)
export const MODELO: Record<Provedor, string> = { xai: 'grok-voice-transcribe-2.0', groq: 'whisper-large-v3-turbo' };

const EXTENSAO: Record<string, string> = {
  'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
  'audio/amr': 'amr', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac',
};

/** Qual provedor usar, pela chave configurada (xAI primeiro). */
export function provedorConfigurado(env: Record<string, string | undefined> = process.env): { provedor: Provedor; apiKey: string } | null {
  if (env.XAI_API_KEY) return { provedor: 'xai', apiKey: env.XAI_API_KEY };
  if (env.GROQ_API_KEY) return { provedor: 'groq', apiKey: env.GROQ_API_KEY };
  return null;
}

/** Termos curtos para o reconhecimento: nome do salão, serviços e profissionais. */
export function termosDoSalao(v: Vocabulario): string[] {
  const termos = [v.salao, ...v.servicos, ...v.profissionais].map((t) => t.trim()).filter((t) => t && t.length <= 50);
  return [...new Set(termos)].slice(0, 100);
}

export function dicaDoSalao(salao: string, servicos: string[], profissionais: string[]): string {
  return `Mensagem de WhatsApp para o ${salao}, sobre agendamento. Serviços: ${servicos.join(', ')}. Profissionais: ${profissionais.join(', ')}.`;
}

/** Devolve o texto falado, ou null se não havia fala. */
export async function transcrever(
  a: { bytes: ArrayBuffer; mime: string; provedor: Provedor; apiKey: string; vocabulario?: Vocabulario },
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (a.bytes.byteLength > MAX_BYTES_TRANSCRICAO) throw new Error('áudio acima de 25 MB');
  const arquivo = new Blob([a.bytes], { type: a.mime });
  const nome = `audio.${EXTENSAO[a.mime] ?? 'ogg'}`;
  const form = new FormData();
  let url: string;

  if (a.provedor === 'xai') {
    url = `${process.env.XAI_URL ?? 'https://api.x.ai/v1'}/stt`;
    form.append('model', MODELO.xai);
    form.append('language', 'pt');
    form.append('format', 'true'); // números e horários como dígitos ("15h30", "R$ 45")
    if (a.vocabulario) for (const t of termosDoSalao(a.vocabulario)) form.append('keyterm', t);
    form.append('file', arquivo, nome); // a xAI exige o arquivo como último campo
  } else {
    url = `${process.env.GROQ_URL ?? 'https://api.groq.com/openai/v1'}/audio/transcriptions`;
    form.append('file', arquivo, nome);
    form.append('model', MODELO.groq);
    form.append('language', 'pt');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    if (a.vocabulario) form.append('prompt', dicaDoSalao(a.vocabulario.salao, a.vocabulario.servicos, a.vocabulario.profissionais).slice(0, 600));
  }

  const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${a.apiKey}` }, body: form });
  const corpo = (await r.json().catch(() => null)) as { text?: string; error?: { message?: string } | string } | null;
  if (!r.ok) {
    const msg = typeof corpo?.error === 'string' ? corpo.error : corpo?.error?.message;
    throw new Error(`${a.provedor} ${r.status}: ${msg ?? 'resposta inesperada'}`);
  }
  const texto = corpo?.text?.trim() ?? '';
  return texto.length > 0 ? texto : null;
}
