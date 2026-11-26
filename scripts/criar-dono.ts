// Cria (ou reaproveita) o login de quem administra um salão e liga ao salão em `membros`.
// Uso: npm run criar-dono -- <slug> <email> <senha>
// Sem e-mail e senha, usa o login de desenvolvimento do salão "demo" (só para o Supabase local).
import { createClient } from '@supabase/supabase-js';

const [slug = 'demo', email = 'dono@salao-demo.test', senha = 'salao-demo-local'] = process.argv.slice(2);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

const { data: salao, error: e1 } = await db.from('saloes').select('id, nome').eq('slug', slug).single();
if (e1 || !salao) throw new Error(`Salão "${slug}" não encontrado.`);

let userId: string | undefined;
const criado = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
if (criado.data.user) userId = criado.data.user.id;
else {
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  userId = data.users.find((u) => u.email === email)?.id;
}
if (!userId) throw new Error(criado.error?.message ?? 'Não foi possível criar o usuário.');

const { error: e2 } = await db.from('membros').upsert({ salao_id: salao.id, user_id: userId, papel: 'dono' });
if (e2) throw new Error(e2.message);
console.log(`Login de ${email} ligado a ${salao.nome}.`);
