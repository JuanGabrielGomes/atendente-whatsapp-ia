'use client';

import { useActionState } from 'react';
import { entrar, type EstadoLogin } from './actions';

export function FormEntrar() {
  const [estado, acao, pendente] = useActionState<EstadoLogin, FormData>(entrar, { erro: null });
  return (
    <form action={acao} className="mt-10 grid gap-5">
      <label className="grid gap-2">
        <span className="rotulo">E-mail</span>
        <input name="email" type="email" autoComplete="email" required className="campo" />
      </label>
      <label className="grid gap-2">
        <span className="rotulo">Senha</span>
        <input name="senha" type="password" autoComplete="current-password" required className="campo" />
      </label>
      <p role="alert" className="min-h-5 text-sm text-acento-texto">{estado.erro}</p>
      <button type="submit" disabled={pendente} className="faceta h-11 bg-acento px-6 font-medium text-sobre-acento disabled:opacity-60">
        {pendente ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
