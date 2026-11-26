import Link from 'next/link';
import { PLANOS, type PlanoId } from '@/lib/planos';
import { brl } from '@/lib/dinheiro';

/** Aviso que volta das ações (?ok= / ?erro=). */
export function Aviso({ ok, erro }: { ok?: string; erro?: string }) {
  if (!ok && !erro) return null;
  return (
    <p role={erro ? 'alert' : 'status'}
      className={`mb-6 border px-4 py-3 text-[14px] ${erro ? 'border-acento bg-acento/10 text-acento-texto' : 'border-linha bg-fundo-alt'}`}>
      {erro ?? ok}
    </p>
  );
}

export function Titulo({ rotulo, children, extra }: { rotulo: string; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-linha pb-5">
      <div>
        <p className="rotulo">{rotulo}</p>
        <h1 className="mt-2 text-[36px] font-medium leading-none tracking-[-0.04em]">{children}</h1>
      </div>
      {extra}
    </div>
  );
}

const ITENS: Record<'plus' | 'pro', { titulo: string; texto: string; itens: string[] }> = {
  plus: {
    titulo: 'Disponível no plano Plus',
    texto: 'Ficha de cada cliente com o histórico de visitas, acesso por profissional e relatório mensal.',
    itens: ['Ficha do cliente', 'Acesso por profissional', 'Relatório mensal', 'Google configurado', 'Até 6 profissionais'],
  },
  pro: {
    titulo: 'Disponível no plano Pro',
    texto: 'Um atendente de IA no WhatsApp do salão: responde, agenda, remarca, cancela e manda lembrete, inclusive à noite e no domingo.',
    itens: ['Atendente de IA no WhatsApp', 'Lembrete na véspera', 'A equipe assume a conversa quando quiser', 'Tudo do Plus'],
  },
};

/** Convite para subir de plano no lugar de um recurso bloqueado. */
export function Convite({ para, atual }: { para: 'plus' | 'pro'; atual: PlanoId }) {
  const c = ITENS[para];
  const plano = PLANOS[para];
  const zap = `https://wa.me/5554992181886?text=${encodeURIComponent(`Oi, Juan! Quero saber do plano ${plano.nome} do glim. salon.`)}`;
  return (
    <section className={`border p-6 ${para === 'pro' ? 'border-texto bg-texto text-fundo' : 'border-linha bg-fundo-alt'}`}>
      <p className={`rotulo ${para === 'pro' ? '!text-fundo/60' : ''}`}>Seu plano: {PLANOS[atual].nome}</p>
      <h2 className="mt-3 text-[26px] font-medium leading-tight tracking-[-0.03em]">{c.titulo}</h2>
      <p className={`mt-3 max-w-prose text-[15px] leading-relaxed ${para === 'pro' ? 'text-fundo/80' : 'text-suave'}`}>{c.texto}</p>
      <ul className="mt-5 grid gap-1.5 text-[14px]">
        {c.itens.map((i) => <li key={i}>· {i}</li>)}
      </ul>
      <p className="mt-5 text-[15px]">
        <span className="font-medium">{brl(plano.mensal)}/mês</span>
        <span className={para === 'pro' ? 'text-fundo/70' : 'text-suave'}> · implantação {brl(plano.implantacao)}</span>
      </p>
      <a href={zap} className={`faceta mt-5 inline-flex h-11 items-center px-6 font-medium ${para === 'pro' ? 'bg-acento text-sobre-acento' : 'bg-acento text-sobre-acento'}`}>
        {para === 'pro' ? 'Entrar na lista' : 'Quero o Plus'}
      </a>
    </section>
  );
}

export function NavPainel({ atual, plano, pedidos = 0 }: { atual: string; plano: PlanoId; pedidos?: number }) {
  const itens = [
    { href: '/painel', nome: 'Agenda' },
    { href: '/painel/servicos', nome: 'Serviços' },
    { href: '/painel/profissionais', nome: 'Profissionais' },
    { href: '/painel/clientes', nome: 'Clientes', trava: !PLANOS[plano].recursosPlus },
    { href: '/painel/conversas', nome: 'WhatsApp', trava: !PLANOS[plano].atendenteWhatsapp, contador: pedidos },
    { href: '/painel/salao', nome: 'Salão' },
  ];
  return (
    <nav aria-label="Painel" className="-mx-5 flex gap-1 overflow-x-auto px-5 pb-1">
      {itens.map((i) => (
        <Link key={i.href} href={i.href} aria-current={atual === i.href ? 'page' : undefined}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-[14px] ${atual === i.href ? 'border-acento font-medium' : 'border-transparent text-suave hover:text-texto'}`}>
          {i.nome}{i.trava && <span aria-label="(outro plano)" className="ml-1 text-[11px] opacity-60">◇</span>}
          {'contador' in i && i.contador ? <span aria-label={`${i.contador} esperando a equipe`} className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-acento px-1.5 text-[11px] font-semibold text-sobre-acento">{i.contador}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
