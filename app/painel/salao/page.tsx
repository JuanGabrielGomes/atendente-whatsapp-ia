import { contextoPainel } from '@/lib/painel';
import { Aviso, Titulo } from '@/components/painel';
import { PLANOS, type PlanoId } from '@/lib/planos';
import { brl } from '@/lib/dinheiro';
import { telefoneLegivel } from '@/lib/telefone';
import { salvarSalao } from '../actions';

type Props = { searchParams: Promise<{ ok?: string; erro?: string }> };

const RECURSOS: { nome: string; a: PlanoId }[] = [
  { nome: 'Agenda online com a marca do salão', a: 'essencial' },
  { nome: 'Painel de horários, serviços e profissionais', a: 'essencial' },
  { nome: 'Ficha do cliente e relatório mensal', a: 'plus' },
  { nome: 'Acesso por profissional', a: 'plus' },
  { nome: 'Atendente de IA e lembretes no WhatsApp', a: 'pro' },
];
const ORDEM: PlanoId[] = ['essencial', 'plus', 'pro'];

export default async function Salao({ searchParams }: Props) {
  const { salao, plano } = await contextoPainel();
  if (!salao || !plano) return null;
  const sp = await searchParams;
  const tem = (a: PlanoId) => ORDEM.indexOf(plano.id) >= ORDEM.indexOf(a);

  return (
    <>
      <Aviso ok={sp.ok} erro={sp.erro} />
      <Titulo rotulo="Dados, regras e aparência">Salão</Titulo>

      <div className="grid gap-10 lg:grid-cols-[1fr_320px]">
        <form action={salvarSalao} className="grid gap-5">
          <Campo nome="nome" rotulo="Nome do salão" valor={salao.nome} obrigatorio />
          <Campo nome="endereco" rotulo="Endereço" valor={salao.endereco} />
          <Campo nome="telefone" rotulo="WhatsApp do salão (aparece no aviso depois da reserva)" valor={salao.telefone ? telefoneLegivel(salao.telefone) : ''} />
          <div className="grid grid-cols-2 gap-3">
            <Campo nome="politica" rotulo="Cancelar sem taxa até (horas antes)" valor={salao.politica_cancelamento_horas} tipo="number" />
            <Campo nome="taxa" rotulo="Taxa de cancelamento (% do valor)" valor={salao.taxa_cancelamento_pct ?? ''} tipo="number" />
          </div>
          <label className="grid gap-1.5">
            <span className="text-[13px] text-suave">Formas de pagamento (uma por linha)</span>
            <textarea name="formas" rows={4} defaultValue={salao.formas_pagamento.join('\n')} className="campo !h-auto py-2" />
          </label>

          <fieldset className="grid gap-3 border-t border-linha pt-5">
            <legend className="rotulo pr-3">Agenda online</legend>
            <Campo nome="titulo" rotulo="Título (entre *asteriscos* fica em destaque)" valor={salao.titulo_agenda ?? ''} />
            <div className="grid grid-cols-3 gap-3">
              <Cor nome="cor_acento" rotulo="Destaque" valor={salao.cor_acento} />
              <Cor nome="cor_fundo" rotulo="Fundo" valor={salao.cor_fundo} />
              <Cor nome="cor_texto" rotulo="Texto" valor={salao.cor_texto} />
            </div>
            <p className="text-[13px] text-suave">Link para a bio: <a className="underline" href={`/${salao.slug}`} target="_blank">/{salao.slug}</a></p>
          </fieldset>

          {plano.atendenteWhatsapp && (
            <fieldset className="grid gap-3 border-t border-linha pt-5">
              <legend className="rotulo pr-3">Atendente no WhatsApp</legend>
              <label className="grid gap-1.5">
                <span className="text-[13px] text-suave">Instruções para o atendente (tom, regras do salão, o que não fazer)</span>
                <textarea name="instrucoes" rows={4} defaultValue={salao.instrucoes_extras ?? ''} className="campo !h-auto py-2" />
              </label>
            </fieldset>
          )}

          <button className="faceta h-11 w-fit bg-acento px-8 font-medium text-sobre-acento">Salvar</button>
        </form>

        <aside className="h-fit border border-linha p-5">
          <p className="rotulo">Seu plano</p>
          <p className="mt-2 text-[28px] font-medium tracking-[-0.03em]">{plano.nome}</p>
          <p className="text-[14px] text-suave">{brl(plano.mensal)}/mês · {plano.para}</p>
          <ul className="mt-5 grid gap-2 text-[14px]">
            {RECURSOS.map((r) => (
              <li key={r.nome} className={tem(r.a) ? '' : 'text-suave'}>
                {tem(r.a) ? '✓' : '◇'} {r.nome}
                {!tem(r.a) && <span className="rotulo ml-1 !text-[9px]">{PLANOS[r.a].nome}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[12px] text-suave">Para mudar de plano, fale com a glim.</p>
        </aside>
      </div>
    </>
  );
}

function Campo({ nome, rotulo, valor, tipo = 'text', obrigatorio }: { nome: string; rotulo: string; valor: string | number | null; tipo?: string; obrigatorio?: boolean }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] text-suave">{rotulo}</span>
      <input name={nome} type={tipo} defaultValue={valor ?? ''} required={obrigatorio} className="campo" />
    </label>
  );
}

function Cor({ nome, rotulo, valor }: { nome: string; rotulo: string; valor: string }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] text-suave">{rotulo}</span>
      <input name={nome} type="color" defaultValue={valor} className="h-11 w-full cursor-pointer border border-linha bg-transparent p-1" />
    </label>
  );
}
