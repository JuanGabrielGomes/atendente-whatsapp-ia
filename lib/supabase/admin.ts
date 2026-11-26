import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Cliente com a service role: ignora a RLS e é o único que chama as funções da agenda.
 * Só em código de servidor, e sempre com o salão vindo da URL ou da sessão, nunca do navegador.
 */
export function clienteAdmin() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) throw new Error('SUPABASE_SERVICE_ROLE_KEY não configurada.');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, chave, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
