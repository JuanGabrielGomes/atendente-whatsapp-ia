import type { Metadata } from 'next';
import { FormEntrar } from './form';

export const metadata: Metadata = { title: 'Entrar · glim. salon' };

export default function Entrar() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-6 py-12">
      <header className="flex items-center justify-between border-b border-linha pb-4">
        <span className="text-[20px] font-semibold tracking-[-0.03em]">glim. <span className="font-serif font-normal italic text-acento">salon</span></span>
        <span className="rotulo !text-[10px]">painel do salão</span>
      </header>
      <div className="py-16">
        <h1 className="text-[56px] font-medium leading-none tracking-[-0.045em]">entrar</h1>
        <p className="mt-4 font-serif text-[22px] italic leading-tight text-suave">a agenda do salão, num só lugar.</p>
        <FormEntrar />
      </div>
      <footer className="rotulo border-t border-linha pt-4 !text-[10px]">glim.</footer>
    </main>
  );
}
