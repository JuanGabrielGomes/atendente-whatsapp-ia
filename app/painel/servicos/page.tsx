import { contextoPainel } from '@/lib/painel';
import { Aviso, Titulo } from '@/components/painel';
import { salvarServico } from '../actions';

type Props = { searchParams: Promise<{ ok?: string; erro?: string }> };
type Servico = { id: string; nome: string; descricao: string | null; duracao_min: number; preco: number | null; preco_a_partir_de: boolean; ativo: boolean };

export default async function Servicos({ searchParams }: Props) {
  const { db } = await contextoPainel();
  const sp = await searchParams;
  const { data } = await db
    .from('servicos')
    .select('id, nome, descricao, duracao_min, preco, preco_a_partir_de, ativo')
    .order('ativo', { ascending: false })
    .order('nome')
    .returns<Servico[]>();

  return (
    <>
      <Aviso ok={sp.ok} erro={sp.erro} />
      <Titulo rotulo="O que o cliente pode agendar">Serviços</Titulo>
      <p className="mb-6 max-w-prose text-[14px] text-suave">
        Duração e valor aparecem para o cliente na agenda online. Para mudar quem faz cada serviço, use Profissionais.
      </p>
      <div className="grid gap-2">
        {(data ?? []).map((s) => <LinhaServico key={s.id} s={s} />)}
        <LinhaServico />
      </div>
    </>
  );
}

function LinhaServico({ s }: { s?: Servico }) {
  return (
    <form
      action={salvarServico}
      className={`grid gap-3 border p-4 md:grid-cols-[1.6fr_100px_120px_auto_auto] md:items-end ${s ? 'border-linha' : 'border-dashed border-texto/40'} ${s && !s.ativo ? 'opacity-60' : ''}`}
    >
      {s && <input type="hidden" name="id" value={s.id} />}
      <label className="grid gap-1.5">
        <span className="text-[13px] text-suave">{s ? 'Serviço' : 'Novo serviço'}</span>
        <input name="nome" defaultValue={s?.nome} required className="campo" placeholder={s ? undefined : 'Ex.: Escova'} />
      </label>
      <label className="grid gap-1.5">
        <span className="text-[13px] text-suave">Minutos</span>
        <input name="duracao" type="number" min={5} max={600} step={5} defaultValue={s?.duracao_min ?? 60} required className="campo" />
      </label>
      <label className="grid gap-1.5">
        <span className="text-[13px] text-suave">Valor (R$)</span>
        <input name="preco" inputMode="decimal" defaultValue={s?.preco ?? ''} className="campo" placeholder="opcional" />
      </label>
      <div className="flex flex-wrap gap-x-4 gap-y-1 pb-2 text-[13px]">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="a_partir_de" defaultChecked={s?.preco_a_partir_de} /> a partir de
        </label>
        {s && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="ativo" defaultChecked={s.ativo} /> na agenda
          </label>
        )}
      </div>
      <button className={`h-11 px-5 font-medium ${s ? 'border border-texto' : 'faceta bg-acento text-sobre-acento'}`}>{s ? 'Salvar' : 'Criar'}</button>
    </form>
  );
}
