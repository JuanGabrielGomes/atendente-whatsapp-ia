import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, salaoExemplo, um } from './db.ts';

const PNID = '106540352242922';

async function salaoComWhatsapp(plano = 'pro', botAtivo = true) {
  const db = await novoBanco();
  const k = await salaoExemplo(db, 'aurora', plano);
  if (botAtivo) await db.query(`update saloes set bot_ativo = true where id = $1`, [k.salao]);
  await db.query(`insert into wa_contas (salao_id, waba_id, phone_number_id, token_cifrado) values ($1, 'waba1', $2, 'x')`, [k.salao, PNID]);
  return { db, k };
}

const receber = (db: any, id: string, texto = 'oi', waId = '5554999990001', nome = 'Maria') =>
  um<{ r: any }>(db, `select wa_receber($1, $2, $3, $4, 'text', $5) r`, [PNID, id, waId, nome, texto]).then((x) => x.r);

test('mensagem nova cria cliente e conversa; a mesma mensagem de novo é duplicada', async () => {
  const { db, k } = await salaoComWhatsapp();
  const r1 = await receber(db, 'wamid.1');
  assert.equal(r1.ok, true);
  assert.equal(r1.duplicada, false);
  assert.equal(r1.responder, true);
  assert.equal(r1.primeira_mensagem, true);
  assert.equal(r1.salao_id, k.salao);
  assert.deepEqual(await receber(db, 'wamid.1'), { ok: true, duplicada: true });

  const c = await um<any>(db, `select nome, telefone_e164 from clientes where salao_id = $1 and telefone_e164 = '+5554999990001'`, [k.salao]);
  assert.deepEqual(c, { nome: 'Maria', telefone_e164: '+5554999990001' });
  const n = await um<any>(db, `select count(*)::int n from mensagens`);
  assert.equal(n.n, 1);
});

test('só responde no Pro com o atendente ligado', async () => {
  for (const [plano, bot, esperado] of [['plus', false, false], ['pro', false, false], ['pro', true, true]] as const) {
    const { db } = await salaoComWhatsapp(plano, bot);
    assert.equal((await receber(db, `wamid.${plano}.${bot}`)).responder, esperado, `${plano} bot=${bot}`);
  }
});

test('conta pausada ou número desconhecido não responde', async () => {
  const { db } = await salaoComWhatsapp();
  assert.deepEqual(
    await um<any>(db, `select wa_receber('999', 'wamid.x', '5554999990001', null, 'text', 'oi') r`).then((x) => x.r),
    { ok: false, erro: 'conta_desconhecida' },
  );
  await db.query(`update wa_contas set status = 'pausado'`);
  assert.equal((await receber(db, 'wamid.2')).responder, false);
});

test('eco da equipe pelo app põe a conversa em modo humano por 2 h; depois o atendente volta', async () => {
  const { db } = await salaoComWhatsapp();
  await receber(db, 'wamid.1');
  const eco = await um<any>(db, `select wa_receber_eco($1, 'wamid.eco1', '5554999990001', 'text', 'Oi Maria, aqui é a Ketlyn!') r`, [PNID]);
  assert.equal(eco.r.ok, true);
  const cv = await um<any>(db, `select modo, humano_ate > now() + interval '119 minutes' as duas_horas from conversas`);
  assert.deepEqual(cv, { modo: 'humano', duas_horas: true });
  assert.equal((await receber(db, 'wamid.2', 'pode ser às 15h?')).responder, false);

  // passou o prazo: volta para o bot na próxima mensagem
  await db.query(`update conversas set humano_ate = now() - interval '1 minute'`);
  assert.equal((await receber(db, 'wamid.3')).responder, true);
  assert.equal((await um<any>(db, `select modo from conversas`)).modo, 'bot');

  const autores = await db.query<any>(`select autor, direcao from mensagens order by criado_em, wa_message_id`);
  assert.deepEqual(autores.rows.map((r) => `${r.direcao}:${r.autor}`).sort(), ['in:cliente', 'in:cliente', 'in:cliente', 'out:humano']);
});

test('saída do atendente é registrada e marca "respondeu recente"', async () => {
  const { db } = await salaoComWhatsapp();
  const r = await receber(db, 'wamid.1');
  await db.query(`select wa_registrar_saida($1, 'wamid.out1', 'Olá!')`, [r.conversa_id]);
  const r2 = await receber(db, 'wamid.2');
  assert.equal(r2.primeira_mensagem, false);
  assert.equal(r2.ja_respondeu_recente, true);
});

test('RLS: membro do salão lê as conversas, não lê wa_contas, e não chama as funções', async () => {
  const { db, k } = await salaoComWhatsapp();
  await receber(db, 'wamid.1');
  const dono = '11111111-1111-1111-1111-111111111111';
  await db.query(`insert into membros (salao_id, user_id) values ($1, $2)`, [k.salao, dono]);
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${dono}', false);`);
  assert.equal((await db.query('select * from conversas')).rows.length, 1);
  assert.equal((await db.query('select * from mensagens')).rows.length, 1);
  assert.equal((await db.query('select * from wa_contas')).rows.length, 0);
  await db.query(`update conversas set modo = 'humano'`);
  await assert.rejects(db.query(`update conversas set wa_id = '1'`), /permission denied/);
  await assert.rejects(receber(db, 'wamid.9'), /permission denied/);
  await db.exec('reset role');
});

test('transcrição: texto entra na mensagem de áudio; só em áudio recebido', async () => {
  const { db } = await salaoComWhatsapp();
  await um<any>(db, `select wa_receber($1, 'wamid.au', '5554999990001', 'Maria', 'audio', null) r`, [PNID]);
  await receber(db, 'wamid.tx', 'texto normal');
  assert.equal((await um<any>(db, `select wa_registrar_transcricao('wamid.au', 'quero marcar unha sábado') r`)).r, true);
  assert.equal((await um<any>(db, `select wa_registrar_transcricao('wamid.tx', 'não pode') r`)).r, null);
  const m = await db.query<any>(`select wa_message_id, tipo, texto, transcrito from mensagens order by wa_message_id`);
  assert.deepEqual(m.rows.map((x) => [x.wa_message_id, x.texto, x.transcrito]), [['wamid.au', 'quero marcar unha sábado', true], ['wamid.tx', 'texto normal', false]]);
  const voc = (await um<any>(db, `select bot_vocabulario(salao_id) v from wa_contas`)).v;
  assert.deepEqual(voc.profissionais, ['Ana', 'Ketlyn']);
  assert.deepEqual(voc.servicos, ['Manicure', 'Pedicure']);
});
