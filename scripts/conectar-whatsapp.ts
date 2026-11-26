// Liga o número de WhatsApp (Cloud API) a um salão. O token vai cifrado para o banco.
// Uso: npm run conectar-whatsapp -- <slug> <phone_number_id> <waba_id> [numero_e164]
// O token de acesso vem de WHATSAPP_TOKEN no .env.local (nunca pela linha de comando).
import { createClient } from '@supabase/supabase-js';
import { cifrarToken } from '../lib/whatsapp/token.ts';

const [slug, phoneNumberId, wabaId, numero] = process.argv.slice(2);
if (!slug || !phoneNumberId || !wabaId) {
  console.error('Uso: npm run conectar-whatsapp -- <slug> <phone_number_id> <waba_id> [+55DDDNUMERO]');
  process.exit(1);
}
const token = process.env.WHATSAPP_TOKEN;
if (!token) throw new Error('Defina WHATSAPP_TOKEN no .env.local.');

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const { data: salao, error: e1 } = await db.from('saloes').select('id, nome').eq('slug', slug).single();
if (e1 || !salao) throw new Error(`Salão "${slug}" não encontrado.`);

const { error } = await db.from('wa_contas').upsert(
  { salao_id: salao.id, phone_number_id: phoneNumberId, waba_id: wabaId, numero_e164: numero ?? null, token_cifrado: cifrarToken(token), status: 'teste' },
  { onConflict: 'salao_id' },
);
if (error) throw new Error(error.message);
console.log(`WhatsApp ${phoneNumberId} ligado a ${salao.nome} (status: teste).`);
