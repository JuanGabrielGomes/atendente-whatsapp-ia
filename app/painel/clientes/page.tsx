import { contextoPainel } from '@/lib/painel';
import { Convite, Titulo } from '@/components/painel';
import { telefoneLegivel } from '@/lib/telefone';
import { diaNoFuso, diaCurto } from '@/lib/datas';

type Cliente = {
  id: string; nome: string | null; telefone_e164: string; criado_em: string;
  agendamentos: { inicio: string; status: string; servicos: { nome: string } | null }[];
};

// Ficha do cliente: recurso do Plus (e do Pro). No Essencial, convite para subir de plano.
export default async function Clientes() {
  const { db, salao, plano } = await contextoPainel();
  if (!salao || !plano) return null;
  if (!plano.recursosPlus) {
    return (
      <>
        <Titulo rotulo="Ficha do cliente">Clientes</Titulo>
        <Convite para="plus" atual={plano.id} />
      </>
    );
  }

  const { data } = await db
    .from('clientes')
    .select('id, nome, telefone_e164, criado_em, agendamentos(inicio, status, servicos(nome))')
    .order('nome')
    .returns<Cliente[]>();
  const agora = new Date().toISOString();

  return (
    <>
      <Titulo rotulo="Ficha do cliente">Clientes</Titulo>
      {(data ?? []).length === 0 && <p className="text-suave">Os clientes aparecem aqui a partir do primeiro agendamento.</p>}
      <ul className="grid gap-2">
        {(data ?? []).map((c) => {
          const visitas = c.agendamentos.filter((a) => a.status === 'concluido');
          const faltas = c.agendamentos.filter((a) => a.status === 'faltou').length;
          const proximo = c.agendamentos.filter((a) => a.status === 'confirmado' && a.inicio > agora).sort((a, b) => a.inicio.localeCompare(b.inicio))[0];
          const ultima = visitas.sort((a, b) => b.inicio.localeCompare(a.inicio))[0];
          return (
            <li key={c.id} className="grid gap-2 border border-linha p-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="text-[15px] font-medium">{c.nome ?? 'Sem nome'}</p>
                <p className="text-[14px] text-suave">{telefoneLegivel(c.telefone_e164)}</p>
              </div>
              <p className="rotulo !text-[10px] sm:text-right">
                {visitas.length} {visitas.length === 1 ? 'visita' : 'visitas'}
                {faltas ? ` · ${faltas} ${faltas === 1 ? 'falta' : 'faltas'}` : ''}
                {ultima ? ` · última ${diaCurto(diaNoFuso(ultima.inicio, salao.fuso))} (${ultima.servicos?.nome})` : ''}
                {proximo ? ` · próxima ${diaCurto(diaNoFuso(proximo.inicio, salao.fuso))}` : ''}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
