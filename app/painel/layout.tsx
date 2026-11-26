import type { Metadata } from 'next';
import { contextoPainel } from '@/lib/painel';
import { sair } from '@/app/entrar/actions';
import { CabecalhoPainel } from './cabecalho';

export const metadata: Metadata = { title: 'Painel · glim. salon', robots: { index: false, follow: false } };

export default async function LayoutPainel({ children }: { children: React.ReactNode }) {
  const { db, salao, plano, email } = await contextoPainel();
  if (!salao || !plano) {
    return (
      <main className="mx-auto max-w-md px-6 py-16">
        <h1 className="text-[32px] font-medium tracking-[-0.03em]">Nenhum salão ligado a este login.</h1>
        <p className="mt-3 text-suave">{email} ainda não tem acesso a um salão. Fale com a glim.</p>
        <form action={sair} className="mt-8"><button className="rotulo underline">Sair</button></form>
      </main>
    );
  }
  // Clientes esperando alguém da equipe (o atendente chamou um humano).
  const { count: pedidos } = plano.atendenteWhatsapp
    ? await db.from('avisos').select('id', { count: 'exact', head: true }).is('visto_em', null)
    : { count: 0 };
  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-16">
      <CabecalhoPainel salao={{ nome: salao.nome, slug: salao.slug }} plano={plano.id} planoNome={plano.nome} pedidos={pedidos ?? 0} />
      <div className="pt-8">{children}</div>
    </div>
  );
}
