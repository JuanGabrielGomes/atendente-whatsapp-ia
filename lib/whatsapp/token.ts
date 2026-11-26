import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Token de acesso da Cloud API de cada salão, guardado cifrado em wa_contas.token_cifrado.
// Chave: WA_TOKEN_KEY (32 bytes em base64), só no servidor. Formato: v1.<iv>.<tag>.<conteúdo> (base64url).

function chave(): Buffer {
  const k = Buffer.from(process.env.WA_TOKEN_KEY ?? '', 'base64');
  if (k.length !== 32) throw new Error('WA_TOKEN_KEY precisa ter 32 bytes em base64 (openssl rand -base64 32).');
  return k;
}

export function cifrarToken(token: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave(), iv);
  const conteudo = Buffer.concat([c.update(token, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), conteudo].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}

export function decifrarToken(cifrado: string): string {
  const [versao, iv, tag, conteudo] = cifrado.split('.');
  if (versao !== 'v1' || !iv || !tag || !conteudo) throw new Error('Token cifrado em formato desconhecido.');
  const d = createDecipheriv('aes-256-gcm', chave(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(conteudo, 'base64url')), d.final()]).toString('utf8');
}
