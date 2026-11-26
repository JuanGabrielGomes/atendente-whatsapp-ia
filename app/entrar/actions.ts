'use server';

import { redirect } from 'next/navigation';
import { clienteSessao } from '@/lib/supabase/server';

export type EstadoLogin = { erro: string | null };

export async function entrar(_: EstadoLogin, form: FormData): Promise<EstadoLogin> {
  const email = String(form.get('email') ?? '').trim();
  const senha = String(form.get('senha') ?? '');
  if (!email || !senha) return { erro: 'Informe e-mail e senha.' };
  const db = await clienteSessao();
  const { error } = await db.auth.signInWithPassword({ email, password: senha });
  if (error) return { erro: 'E-mail ou senha incorretos.' };
  redirect('/painel');
}

export async function sair() {
  const db = await clienteSessao();
  await db.auth.signOut();
  redirect('/entrar');
}
