'use client';

import { usePathname } from 'next/navigation';
import { NavPainel } from '@/components/painel';
import type { PlanoId } from '@/lib/planos';
import { sair } from '@/app/entrar/actions';

export function CabecalhoPainel({ salao, plano, planoNome, pedidos }: { salao: { nome: string; slug: string }; plano: PlanoId; planoNome: string; pedidos: number }) {
  const caminho = usePathname();
  return (
    <header className="sticky top-0 z-10 -mx-5 border-b border-linha bg-fundo/95 px-5 pt-4 backdrop-blur">
      <div className="flex items-center justify-between gap-4 pb-3">
        <div className="min-w-0">
          <p className="truncate text-[17px] font-semibold tracking-[-0.02em]">{salao.nome}</p>
          <p className="rotulo !text-[10px]">glim. salon · plano {planoNome}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <a href={`/${salao.slug}/agendar`} target="_blank" className="rotulo hidden underline-offset-4 hover:underline sm:inline">Ver agenda online ↗</a>
          <form action={sair}><button className="rotulo underline-offset-4 hover:underline">Sair</button></form>
        </div>
      </div>
      <NavPainel atual={caminho} plano={plano} pedidos={pedidos} />
    </header>
  );
}
