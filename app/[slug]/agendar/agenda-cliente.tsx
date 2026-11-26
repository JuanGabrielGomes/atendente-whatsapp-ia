'use client';

import { useEffect, useState, useTransition } from 'react';
import type { SalaoPublico } from '@/lib/salao-publico';
import { brl } from '@/lib/dinheiro';
import { diaLongo, siglaSemana } from '@/lib/datas';
import { buscarHorarios, reservar, type Horario, type Reserva } from './actions';

// Agenda real do glim. salon: serviço → profissional → dia e horário → pagamento → seus dados → Reservar.
// Os horários vêm do servidor (horarios_livres) e a reserva é gravada na hora (agendar), com bloqueio de conflito.

const TANTO_FAZ = 'tanto-faz';

export function AgendaCliente({ salao }: { salao: SalaoPublico }) {
  const [servicoId, setServicoId] = useState<string | null>(null);
  const [profId, setProfId] = useState<string>(TANTO_FAZ);
  const [dia, setDia] = useState(salao.dias[0] ?? '');
  const [horarios, setHorarios] = useState<Horario[] | null>(null);
  const [horario, setHorario] = useState<Horario | null>(null);
  const [forma, setForma] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [feito, setFeito] = useState<Extract<Reserva, { ok: true }> | null>(null);
  const [carregando, iniciarBusca] = useTransition();
  const [enviando, iniciarEnvio] = useTransition();
  const [versao, setVersao] = useState(0);

  const servico = salao.servicos.find((s) => s.id === servicoId) ?? null;
  const profsDoServico = salao.profissionais.filter((p) => servicoId && p.servicos.includes(servicoId));

  useEffect(() => {
    setHorario(null);
    if (!servicoId || !dia) return setHorarios(null);
    iniciarBusca(async () => {
      setHorarios(await buscarHorarios(salao.slug, servicoId, profId === TANTO_FAZ ? null : profId, dia));
    });
  }, [salao.slug, servicoId, profId, dia, versao]);

  const precisaForma = salao.formasPagamento.length > 0;
  const pronto = Boolean(servico && horario && (!precisaForma || forma) && nome.trim().length >= 2 && telefone.replace(/\D/g, '').length >= 10);
  const valor = servico?.preco ?? null;
  const taxa = salao.taxaCancelamentoPct;
  const politica = taxa
    ? `Cancelamento com taxa de ${taxa}% do valor${valor !== null ? ` (${brl((valor * taxa) / 100)})` : ''}. Sem taxa até ${salao.politicaHoras} h antes.`
    : salao.politicaHoras
      ? `Cancelamento gratuito até ${salao.politicaHoras} h antes.`
      : null;

  function enviar() {
    if (!servico || !horario) return;
    setAviso(null);
    iniciarEnvio(async () => {
      const r = await reservar(salao.slug, {
        servicoId: servico.id, profissionalId: horario.profissionalId, profissional: horario.profissional,
        inicio: horario.inicio, nome, telefone, forma,
      });
      if (r.ok) return setFeito(r);
      setAviso(r.erro);
      if (r.ocupado) setVersao((v) => v + 1); // recarrega a grade
    });
  }

  const chip = (on: boolean) =>
    `border px-4 py-3 text-left text-[14px] transition ${on ? 'border-acento bg-acento text-sobre-acento' : 'border-linha bg-fundo-alt/60 hover:border-texto/40'}`;
  const passo = 'rotulo mb-3 flex items-baseline gap-3';

  if (feito && servico && horario) {
    const zap = salao.telefone
      ? `https://wa.me/${salao.telefone.replace(/\D/g, '')}?text=${encodeURIComponent(
          `Olá! Reservei ${servico.nome} com ${feito.profissional}, ${diaLongo(dia)} às ${horario.hora}. Nome: ${nome.trim()}. (reservado pela agenda online)`,
        )}`
      : null;
    return (
      <Moldura salao={salao}>
        <div role="status" className="py-6">
          <p className="rotulo !text-acento">Horário reservado</p>
          <h2 className="mt-3 text-[30px] font-medium leading-[1.05] tracking-[-0.03em]">Tudo certo, {nome.trim().split(' ')[0]}.</h2>
          <p className="mt-5 text-[15px] leading-relaxed">
            <span className="font-medium">{servico.nome}</span> com {feito.profissional}
            <br />
            {diaLongo(dia)} às {horario.hora}
            {(valor !== null || forma) && (
              <>
                <br />
                {[valor !== null ? `${servico.aPartirDe ? 'a partir de ' : ''}${brl(valor)}` : null, forma].filter(Boolean).join(' · ')}
              </>
            )}
          </p>
          {salao.endereco && <p className="mt-3 text-[14px] text-suave">{salao.endereco}</p>}
          {politica && <p className="mt-3 text-[12px] leading-snug text-suave">{politica}</p>}
          {zap && (
            <a href={zap} className="mt-6 flex items-center justify-center gap-2 border border-texto/25 px-6 py-3.5 text-[14px] font-medium transition hover:border-texto">
              Avisar o salão no WhatsApp <span aria-hidden>→</span>
            </a>
          )}
          <p className="rotulo mt-3 text-center !text-[10px]">O horário já está reservado · o aviso é opcional</p>
        </div>
      </Moldura>
    );
  }

  return (
    <Moldura salao={salao}>
      <h1 className="mb-8 text-[34px] font-medium leading-none tracking-[-0.04em]">{destaque(salao.titulo)}</h1>

      <p className={passo}><span className="text-acento">01</span> Serviço</p>
      {salao.servicos.length === 0 && <p className="text-[14px] text-suave">Nenhum serviço disponível para agendar agora.</p>}
      <div className="grid gap-2">
        {salao.servicos.map((sv) => (
          <button key={sv.id} type="button" aria-pressed={servicoId === sv.id}
            onClick={() => { setServicoId(sv.id); if (profId !== TANTO_FAZ && !salao.profissionais.find((p) => p.id === profId)?.servicos.includes(sv.id)) setProfId(TANTO_FAZ); }}
            className={`${chip(servicoId === sv.id)} flex items-center justify-between gap-3`}>
            <span className="font-medium">{sv.nome}</span>
            <span className="whitespace-nowrap text-[12px] opacity-80">
              {[`${sv.duracao} min`, sv.preco !== null ? `${sv.aPartirDe ? 'a partir de ' : ''}${brl(sv.preco)}` : null].filter(Boolean).join(' · ')}
            </span>
          </button>
        ))}
      </div>

      {servico && (
        <>
          <p className={`${passo} mt-8`}><span className="text-acento">02</span> Profissional</p>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {[{ id: TANTO_FAZ, nome: 'Tanto faz' }, ...profsDoServico].map((p) => (
              <button key={p.id} type="button" aria-pressed={profId === p.id} onClick={() => setProfId(p.id)}
                className="flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
                <span className={`flex h-[64px] w-[64px] items-center justify-center rounded-full border-2 bg-fundo-alt font-serif text-[24px] ${profId === p.id ? 'border-acento' : 'border-transparent'}`}>
                  {p.id === TANTO_FAZ ? '✳' : p.nome.slice(0, 1)}
                </span>
                <span className={`text-[12px] leading-tight ${profId === p.id ? 'text-texto' : 'text-suave'}`}>{p.nome}</span>
              </button>
            ))}
          </div>

          <p className={`${passo} mt-8`}><span className="text-acento">03</span> Dia e horário</p>
          <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
            {salao.dias.map((d) => (
              <button key={d} type="button" aria-pressed={dia === d} onClick={() => setDia(d)}
                className={`${chip(dia === d)} w-[52px] shrink-0 !px-0 !py-2 text-center`}>
                <span className="block text-[10px] uppercase opacity-70">{siglaSemana(d)}</span>
                <span className="block text-[16px] font-medium">{Number(d.slice(8))}</span>
              </button>
            ))}
          </div>
          <div aria-live="polite" className={carregando ? 'opacity-50 transition-opacity' : ''}>
            {horarios && horarios.length === 0 && !carregando && (
              <p className="py-3 text-[14px] text-suave">Sem horários livres neste dia. Tente outro dia{profId !== TANTO_FAZ ? ' ou outra profissional' : ''}.</p>
            )}
            <div className="grid grid-cols-4 gap-1.5">
              {(horarios ?? []).map((h) => (
                <button key={h.inicio} type="button" aria-pressed={horario?.inicio === h.inicio} onClick={() => setHorario(h)}
                  className={`${chip(horario?.inicio === h.inicio)} !px-0 !py-2.5 text-center text-[13px]`}>
                  {h.hora}
                </button>
              ))}
            </div>
            {horario && profId === TANTO_FAZ && <p className="mt-2 text-[12px] text-suave">Com {horario.profissional}.</p>}
          </div>
        </>
      )}

      {horario && (
        <>
          {precisaForma && (
            <>
              <p className={`${passo} mt-8`}><span className="text-acento">04</span> Forma de pagamento</p>
              <div className="grid gap-1.5" role="radiogroup" aria-label="Forma de pagamento">
                {salao.formasPagamento.map((f) => (
                  <button key={f} type="button" role="radio" aria-checked={forma === f} onClick={() => setForma(f)} className={chip(forma === f)}>{f}</button>
                ))}
              </div>
            </>
          )}

          <p className={`${passo} mt-8`}><span className="text-acento">{precisaForma ? '05' : '04'}</span> Seus dados</p>
          <div className="grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[13px] text-suave">Nome</span>
              <input className="campo" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" maxLength={80} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[13px] text-suave">WhatsApp com DDD</span>
              <input className="campo" value={telefone} onChange={(e) => setTelefone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="(54) 99999-0000" maxLength={20} />
            </label>
          </div>
        </>
      )}

      <div className="sticky bottom-0 -mx-5 mt-8 border-t border-linha bg-fundo/95 px-5 pb-5 pt-4 backdrop-blur">
        {servico && horario ? (
          <p className="text-[14px] leading-relaxed">
            <span className="font-medium">{servico.nome}</span> com {horario.profissional}
            <br />
            {diaLongo(dia)} às {horario.hora}
            {valor !== null && <> · {servico.aPartirDe ? 'a partir de ' : ''}{brl(valor)}</>}
          </p>
        ) : (
          <p className="text-[14px] text-suave">Escolha serviço, profissional e horário.</p>
        )}
        {politica && servico && <p className="mt-2 text-[12px] leading-snug text-suave">{politica}</p>}
        {aviso && <p role="alert" className="mt-3 text-[14px] font-medium text-acento">{aviso}</p>}
        <button type="button" disabled={!pronto || enviando} onClick={enviar}
          className={`faceta mt-4 flex w-full items-center justify-center px-6 py-4 text-[15px] font-medium transition ${pronto && !enviando ? 'bg-acento text-sobre-acento hover:brightness-110' : 'cursor-not-allowed bg-fundo-alt text-suave'}`}>
          {enviando ? 'Reservando…' : 'Reservar horário'}
        </button>
        <p className="rotulo mt-3 text-center !text-[10px]">A reserva é na hora · sem precisar chamar no WhatsApp</p>
      </div>
    </Moldura>
  );
}

function Moldura({ salao, children }: { salao: SalaoPublico; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[560px]">
      <header className="flex items-center justify-between border-b border-linha px-5 py-5">
        <span className="text-[17px] font-semibold tracking-[-0.02em]">{salao.nome}</span>
        <span className="rotulo !text-[10px]">Agendar</span>
      </header>
      <main className="px-5 pt-7">{children}</main>
      <footer className="px-5 pb-6 pt-2 text-center">
        <span className="rotulo !text-[10px]">agenda por glim. salon</span>
      </footer>
    </div>
  );
}

function destaque(txt: string) {
  return txt.split(/(\*[^*]+\*)/g).map((t, i) =>
    t.startsWith('*') ? <em key={i} className="font-serif font-normal italic text-acento">{t.slice(1, -1)}</em> : <span key={i}>{t}</span>,
  );
}
