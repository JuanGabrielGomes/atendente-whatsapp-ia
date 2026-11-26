import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { carregarSalaoPublico } from '@/lib/salao-publico';
import { AgendaCliente } from './agenda-cliente';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const salao = await carregarSalaoPublico((await params).slug);
  return { title: salao ? `Agendar · ${salao.nome}` : 'Agenda' };
}

export const dynamic = 'force-dynamic';

export default async function PaginaAgendar({ params }: Props) {
  const salao = await carregarSalaoPublico((await params).slug);
  if (!salao) notFound();
  const estilo = {
    '--acento': salao.cores.acento,
    '--acento-texto': salao.cores.acento,
    '--fundo': salao.cores.fundo,
    '--texto': salao.cores.texto,
    '--texto-suave': `color-mix(in srgb, ${salao.cores.texto} 62%, ${salao.cores.fundo})`,
    '--linha': `color-mix(in srgb, ${salao.cores.texto} 16%, ${salao.cores.fundo})`,
    '--fundo-alt': `color-mix(in srgb, ${salao.cores.texto} 6%, ${salao.cores.fundo})`,
    '--sobre-acento': salao.cores.fundo,
  } as React.CSSProperties;

  return (
    <div style={estilo} className="min-h-dvh bg-fundo text-texto">
      <AgendaCliente salao={salao} />
    </div>
  );
}
