import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Confere o cabeçalho X-Hub-Signature-256 que a Meta manda em todo webhook:
 * "sha256=" + HMAC-SHA256 do corpo cru com o App Secret. Comparação em tempo constante.
 */
export function assinaturaValida(corpoCru: string, cabecalho: string | null, appSecret: string): boolean {
  if (!cabecalho?.startsWith('sha256=') || !appSecret) return false;
  const recebida = Buffer.from(cabecalho.slice(7), 'hex');
  const esperada = createHmac('sha256', appSecret).update(corpoCru, 'utf8').digest();
  return recebida.length === esperada.length && timingSafeEqual(recebida, esperada);
}

export function assinar(corpoCru: string, appSecret: string): string {
  return 'sha256=' + createHmac('sha256', appSecret).update(corpoCru, 'utf8').digest('hex');
}
