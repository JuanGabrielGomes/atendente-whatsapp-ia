import { contextoPainel } from '@/lib/painel';
import { Aviso, Convite, Titulo } from '@/components/painel';
import { telefoneLegivel } from '@/lib/telefone';
import { diaCurto, diaNoFuso, horaNoFuso } from '@/lib/datas';
import { alternarAtendente, marcarAvisoVisto, mudarModoConversa } from '../actions';

type Props = { searchParams: Promise<{ ok?: string; erro?: string }> };
type Conversa = {
  id: string; wa_id: string; modo: 'bot' | 'humano'; humano_ate: string | null; ultima_msg_em: string;
  clientes: { nome: string | null; telefone_e164: string } | null;
  mensagens: { direcao: 'in' | 'out'; autor: 'cliente' | 'bot' | 'humano'; tipo: string; texto: string | null; criado_em: string }[];
};

// Atendente de IA no WhatsApp: só no Pro. Nos outros planos, convite ("Entrar na lista").
// Lista as conversas (últimas 6 mensagens de cada). A equipe pode assumir ou devolver ao atendente.
export default async function Conversas({ searchParams }: Props) {
  const { db, salao, plano } = await contextoPainel();
  if (!salao || !plano) return null;
  const sp = await searchParams;
  const agora = new Date().toISOString();

  if (!plano.atendenteWhatsapp) {
    return (
      <>
        <Titulo rotulo="Atendente de IA">WhatsApp</Titulo>
        <Convite para="pro" atual={plano.id} />
      </>
    );
  }

  const { data } = await db
    .from('conversas')
    .select('id, wa_id, modo, humano_ate, ultima_msg_em, clientes(nome, telefone_e164), mensagens(direcao, autor, tipo, texto, criado_em)')
    .order('ultima_msg_em', { ascending: false })
    .order('criado_em', { referencedTable: 'mensagens', ascending: false })
    .limit(6, { referencedTable: 'mensagens' })
    .limit(30)
    .returns<Conversa[]>();
  const conversas = data ?? [];
  const { data: pedidos } = await db
    .from('avisos')
    .select('id, texto, criado_em, conversas(wa_id, clientes(nome, telefone_e164))')
    .is('visto_em', null)
    .order('criado_em', { ascending: false })
    .returns<{ id: string; texto: string; criado_em: string; conversas: { wa_id: string; clientes: { nome: string | null; telefone_e164: string } | null } | null }[]>();

  return (
    <>
      <Aviso ok={sp.ok} erro={sp.erro} />
      <Titulo rotulo="Atendente de IA">WhatsApp</Titulo>
      {(pedidos ?? []).length > 0 && (
        <section aria-label="Clientes esperando a equipe" className="mb-6 border-2 border-acento p-5">
          <p className="rotulo !text-acento-texto">Esperando alguém da equipe</p>
          <ul className="mt-3 grid gap-3">
            {(pedidos ?? []).map((p) => {
              const cli = p.conversas?.clientes;
              return (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 border-t border-linha pt-3 first:border-0 first:pt-0">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {cli?.nome ?? 'Cliente'} <span className="font-normal text-suave">· {cli ? telefoneLegivel(cli.telefone_e164) : p.conversas?.wa_id}</span>
                    </p>
                    <p className="text-[14px]">{p.texto}</p>
                    <p className="rotulo mt-1 !text-[10px]">{diaCurto(diaNoFuso(p.criado_em, salao.fuso))} {horaNoFuso(p.criado_em, salao.fuso)} · responda pelo WhatsApp do salão</p>
                  </div>
                  <form action={marcarAvisoVisto}>
                    <input type="hidden" name="id" value={p.id} />
                    <button className="border border-linha px-3 py-1.5 text-[13px] hover:border-texto">Já atendi</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section className="flex flex-wrap items-center justify-between gap-4 border border-linha p-5">
        <div>
          <p className="text-[17px] font-medium">Atendente {salao.bot_ativo ? 'ligado' : 'pausado'}</p>
          <p className="mt-1 max-w-prose text-[14px] text-suave">
            {salao.bot_ativo
              ? 'Responde, agenda, remarca e cancela pelo WhatsApp do salão. Quando alguém da equipe responde pelo celular, ele para naquela conversa.'
              : 'Pausado: as mensagens chegam no WhatsApp do salão normalmente e ninguém responde automaticamente.'}
          </p>
        </div>
        <form action={alternarAtendente}>
          <input type="hidden" name="ligar" value={salao.bot_ativo ? '0' : '1'} />
          <button className={`h-11 px-6 font-medium ${salao.bot_ativo ? 'border border-texto' : 'faceta bg-acento text-sobre-acento'}`}>
            {salao.bot_ativo ? 'Pausar atendente' : 'Ligar atendente'}
          </button>
        </form>
      </section>
      <h2 className="rotulo mb-4 mt-10">Conversas</h2>
      {conversas.length === 0 && (
        <p className="border border-dashed border-linha px-4 py-8 text-center text-suave">
          As conversas do WhatsApp aparecem aqui quando o número do salão estiver conectado.
        </p>
      )}
      <ul className="grid gap-3">
        {conversas.map((c) => {
          const humano = c.modo === 'humano' && (!c.humano_ate || c.humano_ate > agora);
          const msgs = [...c.mensagens].reverse();
          return (
            <li key={c.id} className="border border-linha">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linha px-4 py-3">
                <div>
                  <p className="font-medium">{c.clientes?.nome ?? 'Cliente'} <span className="font-normal text-suave">· {c.clientes ? telefoneLegivel(c.clientes.telefone_e164) : c.wa_id}</span></p>
                  <p className="rotulo !text-[10px]">
                    {humano ? `Equipe atendendo${c.humano_ate ? ` até ${horaNoFuso(c.humano_ate, salao.fuso)}` : ''}` : 'Atendente respondendo'} · última em {diaCurto(diaNoFuso(c.ultima_msg_em, salao.fuso))} {horaNoFuso(c.ultima_msg_em, salao.fuso)}
                  </p>
                </div>
                <form action={mudarModoConversa}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="modo" value={humano ? 'bot' : 'humano'} />
                  <button className="border border-linha px-3 py-1.5 text-[13px] hover:border-texto">{humano ? 'Devolver para o atendente' : 'Assumir a conversa'}</button>
                </form>
              </div>
              <ol className="grid gap-2 px-4 py-3">
                {msgs.map((m, i) => (
                  <li key={i} className={`max-w-[85%] px-3 py-2 text-[14px] leading-snug ${m.direcao === 'in' ? 'justify-self-start bg-fundo-alt' : 'justify-self-end border border-linha'}`}>
                    <span className="rotulo mb-0.5 block !text-[9px]">{m.autor === 'cliente' ? 'Cliente' : m.autor === 'bot' ? 'Atendente' : 'Equipe'} · {horaNoFuso(m.criado_em, salao.fuso)}</span>
                    <span className="whitespace-pre-line">
                      {m.tipo === 'audio'
                        ? (m.texto ? <><span className="text-suave">🎤 </span>{m.texto}</> : '🎤 Áudio (não deu para transcrever)')
                        : (m.texto ?? `[${m.tipo}]`)}
                    </span>
                  </li>
                ))}
              </ol>
            </li>
          );
        })}
      </ul>
    </>
  );
}
