import Link from 'next/link';
import { contextoPainel } from '@/lib/painel';
import { Aviso, Titulo } from '@/components/painel';
import { diaLongo, diaNoFuso, horaNoFuso, inicioDoDia, somaDias } from '@/lib/datas';
import { telefoneLegivel } from '@/lib/telefone';
import { brl } from '@/lib/dinheiro';
import { mudarStatus, novoAgendamento, novoBloqueio, removerBloqueio } from './actions';

type Props = { searchParams: Promise<{ dia?: string; ok?: string; erro?: string }> };

type Linha = {
  id: string; inicio: string; fim: string; status: string; origem: string; preco: number | null; forma_pagamento: string | null;
  clientes: { nome: string | null; telefone_e164: string } | null;
  servicos: { nome: string } | null;
  profissionais: { id: string; nome: string; apelido: string | null } | null;
};

const STATUS: Record<string, string> = { confirmado: 'Confirmado', concluido: 'Atendido', faltou: 'Faltou', cancelado: 'Cancelado' };
const ORIGEM: Record<string, string> = { web: 'agenda online', bot: 'WhatsApp', painel: 'painel' };

export default async function AgendaDoDia({ searchParams }: Props) {
  const { db, salao } = await contextoPainel();
  if (!salao) return null;
  const sp = await searchParams;
  const hoje = diaNoFuso(new Date(), salao.fuso);
  const dia = sp.dia && /^\d{4}-\d{2}-\d{2}$/.test(sp.dia) ? sp.dia : hoje;
  const de = inicioDoDia(dia, salao.fuso);
  const ate = inicioDoDia(somaDias(dia, 1), salao.fuso);

  const [ags, profs, servs, blqs] = await Promise.all([
    db.from('agendamentos')
      .select('id, inicio, fim, status, origem, preco, forma_pagamento, clientes(nome, telefone_e164), servicos(nome), profissionais(id, nome, apelido)')
      .gte('inicio', de).lt('inicio', ate).order('inicio')
      .returns<Linha[]>(),
    db.from('profissionais').select('id, nome, apelido').eq('ativo', true).order('nome'),
    db.from('servicos').select('id, nome').eq('ativo', true).order('nome'),
    db.from('bloqueios').select('id, inicio, fim, motivo, profissional_id').lt('inicio', ate).gt('fim', de).order('inicio'),
  ]);

  const lista = ags.data ?? [];
  const ativos = lista.filter((a) => a.status !== 'cancelado');
  const nomeProf = (id: string | null) => {
    const p = (profs.data ?? []).find((x) => x.id === id);
    return p ? p.apelido ?? p.nome : 'Salão todo';
  };

  return (
    <>
      <Aviso ok={sp.ok} erro={sp.erro} />
      <Titulo rotulo="Agenda do dia" extra={
        <div className="flex items-center gap-2">
          <Link href={`/painel?dia=${somaDias(dia, -1)}`} className="border border-linha px-3 py-2 text-[14px]" aria-label="Dia anterior">←</Link>
          {dia !== hoje && <Link href="/painel" className="border border-linha px-3 py-2 text-[14px]">Hoje</Link>}
          <Link href={`/painel?dia=${somaDias(dia, 1)}`} className="border border-linha px-3 py-2 text-[14px]" aria-label="Próximo dia">→</Link>
          <form className="ml-1"><input type="date" name="dia" defaultValue={dia} className="campo !h-10 !w-auto" aria-label="Ir para o dia" /></form>
        </div>
      }>
        {diaLongo(dia)}
      </Titulo>

      <p className="rotulo mb-4">{ativos.length} {ativos.length === 1 ? 'agendamento' : 'agendamentos'}</p>
      {lista.length === 0 && <p className="border border-dashed border-linha px-4 py-8 text-center text-suave">Nenhum agendamento neste dia.</p>}
      <ul className="grid gap-2">
        {lista.map((a) => (
          <li key={a.id} className={`grid gap-3 border border-linha p-4 sm:grid-cols-[88px_1fr_auto] sm:items-center ${a.status === 'cancelado' ? 'opacity-50' : ''}`}>
            <div>
              <p className="text-[20px] font-medium tracking-[-0.02em]">{horaNoFuso(a.inicio, salao.fuso)}</p>
              <p className="text-[12px] text-suave">até {horaNoFuso(a.fim, salao.fuso)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[15px]"><span className="font-medium">{a.servicos?.nome}</span> com {a.profissionais?.apelido ?? a.profissionais?.nome}</p>
              <p className="text-[14px] text-suave">
                {a.clientes?.nome ?? 'Cliente'} · {a.clientes ? telefoneLegivel(a.clientes.telefone_e164) : ''}
              </p>
              <p className="rotulo mt-1 !text-[10px]">
                {STATUS[a.status]} · via {ORIGEM[a.origem]}{a.preco !== null ? ` · ${brl(Number(a.preco))}` : ''}{a.forma_pagamento ? ` · ${a.forma_pagamento}` : ''}
              </p>
            </div>
            {a.status === 'confirmado' ? (
              <div className="flex flex-wrap gap-1.5">
                {(['concluido', 'faltou', 'cancelado'] as const).map((s) => (
                  <form key={s} action={mudarStatus}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="dia" value={dia} />
                    <input type="hidden" name="status" value={s} />
                    <button className="border border-linha px-3 py-1.5 text-[13px] hover:border-texto">{s === 'concluido' ? 'Atendido' : s === 'faltou' ? 'Faltou' : 'Cancelar'}</button>
                  </form>
                ))}
              </div>
            ) : (
              <form action={mudarStatus}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="dia" value={dia} />
                <input type="hidden" name="status" value="confirmado" />
                <button className="rotulo underline-offset-4 hover:underline">Desfazer</button>
              </form>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-12 grid gap-10 lg:grid-cols-2">
        <section>
          <h2 className="rotulo mb-4">Agendar para um cliente</h2>
          <form action={novoAgendamento} className="grid gap-3 border border-linha p-4">
            <input type="hidden" name="dia" value={dia} />
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">Serviço</span>
                <select name="servico" required className="campo">{(servs.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
              </label>
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">Profissional</span>
                <select name="profissional" required className="campo">{(profs.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.apelido ?? p.nome}</option>)}</select>
              </label>
            </div>
            <div className="grid grid-cols-[1fr_1fr] gap-3">
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">Hora ({diaLongo(dia)})</span>
                <input type="time" name="hora" required step={300} className="campo" />
              </label>
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">WhatsApp</span>
                <input name="telefone" required inputMode="tel" placeholder="(54) 99999-0000" className="campo" />
              </label>
            </div>
            <label className="grid gap-1.5"><span className="text-[13px] text-suave">Nome do cliente</span>
              <input name="nome" className="campo" />
            </label>
            <button className="faceta h-11 bg-acento px-6 font-medium text-sobre-acento">Agendar</button>
          </form>
        </section>

        <section>
          <h2 className="rotulo mb-4">Bloquear horário (folga, compromisso, feriado)</h2>
          <form action={novoBloqueio} className="grid gap-3 border border-linha p-4">
            <input type="hidden" name="dia" value={dia} />
            <label className="grid gap-1.5"><span className="text-[13px] text-suave">Quem</span>
              <select name="profissional" className="campo">
                <option value="todos">Salão todo</option>
                {(profs.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.apelido ?? p.nome}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">De</span><input type="time" name="de" className="campo" /></label>
              <label className="grid gap-1.5"><span className="text-[13px] text-suave">Até</span><input type="time" name="ate" className="campo" /></label>
            </div>
            <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" name="dia_todo" /> O dia todo</label>
            <label className="grid gap-1.5"><span className="text-[13px] text-suave">Motivo (opcional)</span><input name="motivo" className="campo" /></label>
            <button className="h-11 border border-texto px-6 font-medium">Bloquear</button>
          </form>
          {(blqs.data ?? []).length > 0 && (
            <ul className="mt-3 grid gap-1.5">
              {(blqs.data ?? []).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 bg-fundo-alt px-3 py-2 text-[14px]">
                  <span>{nomeProf(b.profissional_id)} · {horaNoFuso(b.inicio, salao.fuso)}–{horaNoFuso(b.fim, salao.fuso)}{b.motivo ? ` · ${b.motivo}` : ''}</span>
                  <form action={removerBloqueio}>
                    <input type="hidden" name="id" value={b.id} /><input type="hidden" name="dia" value={dia} />
                    <button className="rotulo underline-offset-4 hover:underline">Remover</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
