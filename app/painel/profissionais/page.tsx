import { contextoPainel } from '@/lib/painel';
import { Aviso, Titulo } from '@/components/painel';
import { nomeSemana } from '@/lib/datas';
import { brl } from '@/lib/dinheiro';
import { mensalidade } from '@/lib/planos';
import { novaProfissional, salvarProfissional } from '../actions';

type Props = { searchParams: Promise<{ ok?: string; erro?: string }> };
type Expediente = { profissional_id: string; dia_semana: number; inicio: string; fim: string };

const DIAS = [1, 2, 3, 4, 5, 6, 0];

export default async function Profissionais({ searchParams }: Props) {
  const { db, plano } = await contextoPainel();
  if (!plano) return null;
  const sp = await searchParams;
  const [profs, servs, vincs, exps] = await Promise.all([
    db.from('profissionais').select('id, nome, apelido, ativo').order('ativo', { ascending: false }).order('nome'),
    db.from('servicos').select('id, nome').eq('ativo', true).order('nome'),
    db.from('profissional_servicos').select('profissional_id, servico_id'),
    db.from('expedientes').select('profissional_id, dia_semana, inicio, fim').order('inicio').returns<Expediente[]>(),
  ]);
  const ativos = (profs.data ?? []).filter((p) => p.ativo).length;
  const limite = plano.profissionaisMax;
  const regra = limite
    ? `até ${limite}`
    : `${plano.profissionaisIncluidos} inclusas, ${brl(plano.extraPorProfissional)}/mês por profissional a mais`;

  return (
    <>
      <Aviso ok={sp.ok} erro={sp.erro} />
      <Titulo rotulo="Quem atende e quando">Profissionais</Titulo>
      <p className="mb-6 text-[14px] text-suave">
        {ativos} {ativos === 1 ? 'ativa' : 'ativas'} · plano {plano.nome}: {regra}
        {!limite && ativos > plano.profissionaisIncluidos ? ` · mensalidade atual ${brl(mensalidade(plano, ativos))}` : ''}
      </p>

      <div className="grid gap-4">
        {(profs.data ?? []).map((p) => {
          const meus = new Set((vincs.data ?? []).filter((v) => v.profissional_id === p.id).map((v) => v.servico_id));
          const turnos = (d: number) => (exps.data ?? []).filter((e) => e.profissional_id === p.id && e.dia_semana === d);
          return (
            <form key={p.id} action={salvarProfissional} className={`border border-linha p-5 ${p.ativo ? '' : 'opacity-60'}`}>
              <input type="hidden" name="id" value={p.id} />
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="grid gap-1.5">
                  <span className="text-[13px] text-suave">Nome</span>
                  <input name="nome" defaultValue={p.nome} required className="campo" />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[13px] text-suave">Como aparece na agenda</span>
                  <input name="apelido" defaultValue={p.apelido ?? ''} placeholder={p.nome} className="campo" />
                </label>
                <label className="flex items-center gap-2 pb-2.5 text-[14px]">
                  <input type="checkbox" name="ativo" defaultChecked={p.ativo} /> Atende
                </label>
              </div>

              <fieldset className="mt-5">
                <legend className="rotulo mb-2">Serviços</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
                  {(servs.data ?? []).map((s) => (
                    <label key={s.id} className="flex items-center gap-2">
                      <input type="checkbox" name="servicos" value={s.id} defaultChecked={meus.has(s.id)} /> {s.nome}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="mt-5">
                <legend className="rotulo mb-2">Expediente (dois turnos, com o almoço no meio)</legend>
                <div className="grid gap-1.5">
                  {DIAS.map((d) => {
                    const t = turnos(d);
                    return (
                      <div key={d} className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-1.5 text-[14px] sm:grid-cols-[110px_1fr_1fr]">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" name={`dia-${d}`} defaultChecked={t.length > 0} /> {nomeSemana(d)}
                        </label>
                        {[1, 2].map((n) => (
                          <div key={n} className={`flex items-center gap-1.5 ${n === 2 ? 'col-start-2 sm:col-start-auto' : ''}`}>
                            <input type="time" name={`d${d}-t${n}-ini`} defaultValue={t[n - 1]?.inicio.slice(0, 5)} className="campo !h-9 !px-2"
                              aria-label={`${nomeSemana(d)}, turno ${n}, início`} />
                            <span className="text-suave">–</span>
                            <input type="time" name={`d${d}-t${n}-fim`} defaultValue={t[n - 1]?.fim.slice(0, 5)} className="campo !h-9 !px-2"
                              aria-label={`${nomeSemana(d)}, turno ${n}, fim`} />
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
              <button className="mt-5 h-11 border border-texto px-6 font-medium">Salvar {p.apelido ?? p.nome}</button>
            </form>
          );
        })}
      </div>

      <form action={novaProfissional} className="mt-6 flex flex-wrap items-end gap-3 border border-dashed border-texto/40 p-4">
        <label className="grid min-w-60 flex-1 gap-1.5">
          <span className="text-[13px] text-suave">Nova profissional</span>
          <input name="nome" required className="campo" />
        </label>
        <button className="faceta h-11 bg-acento px-6 font-medium text-sobre-acento">Cadastrar</button>
      </form>
    </>
  );
}
