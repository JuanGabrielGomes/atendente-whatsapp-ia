import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaSP, novoBanco, salaoExemplo, sp, um } from './db.ts';

const TEL = '+5554999990001';
const TEL2 = '+5554999990002';
const DIA = diaSP(8); // longe o bastante de "agora" e do prazo de cancelamento

const livres = (db: any, k: any, extra = '', params: unknown[] = []) =>
  db.query(`select * from horarios_livres($1, $2, ${extra || 'null'}, $3::date, $3::date, null, 50)`, [k.salao, k.mao, DIA, ...params])
    .then((r: any) => r.rows.map((x: any) => ({ prof: x.profissional, ini: new Date(x.inicio).toISOString() })));

const agendar = (db: any, k: any, prof: string, hora: string, tel = TEL, servico = k.mao, dia = DIA) =>
  um<{ r: any }>(db, `select agendar($1, $2, $3, $4, $5, 'Maria', 'web') r`, [k.salao, servico, prof, sp(dia, hora), tel]).then((x) => x.r);

test('horarios_livres respeita expediente, almoço, duração e período', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  const ket = (await livres(db, k, '$4', [k.ketlyn])).map((x: any) => x.ini);
  // manicure 60 min, grade de 30 min: 09:00..11:00 e 13:00..17:00
  const esperado = ['09:00', '09:30', '10:00', '10:30', '11:00', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00'].map((h) => sp(DIA, h));
  assert.deepEqual(ket, esperado);

  // Ana faz manicure em 90 min: termina no máximo às 12:00 e 18:00
  const ana = (await livres(db, k, '$4', [k.ana])).map((x: any) => x.ini);
  assert.equal(ana.at(0), sp(DIA, '09:00'));
  assert.ok(ana.includes(sp(DIA, '10:30')) && !ana.includes(sp(DIA, '11:00')));
  assert.equal(ana.at(-1), sp(DIA, '16:30'));

  const tarde = await db.query<any>(`select * from horarios_livres($1, $2, $3, $4::date, $4::date, 'tarde', 50)`, [k.salao, k.mao, k.ketlyn, DIA]);
  assert.equal(new Date(tarde.rows[0].inicio).toISOString(), sp(DIA, '13:00'));
  assert.equal(tarde.rows.length, 9); // 13:00 a 17:00

  // "tanto faz": limite de 6 opções, já com profissional
  const tantoFaz = await db.query<any>(`select * from horarios_livres($1, $2, null, $3::date, $3::date)`, [k.salao, k.mao, DIA]);
  assert.equal(tantoFaz.rows.length, 6);
  assert.ok(tantoFaz.rows.every((r: any) => r.profissional));
});

test('agendar ocupa o horário; o mesmo horário vira conflito', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  const r1 = await agendar(db, k, k.ketlyn, '14:00');
  assert.equal(r1.ok, true);
  assert.deepEqual(await agendar(db, k, k.ketlyn, '14:00', TEL2), { ok: false, erro: 'conflito' });
  assert.deepEqual(await agendar(db, k, k.ketlyn, '14:30', TEL2), { ok: false, erro: 'conflito' }); // sobreposição parcial
  assert.equal((await agendar(db, k, k.ketlyn, '15:00', TEL2)).ok, true); // encostado, sem sobrepor
  assert.equal((await agendar(db, k, k.ana, '14:00', TEL2)).ok, true); // outra profissional

  const ket = (await livres(db, k, '$4', [k.ketlyn])).map((x: any) => x.ini);
  for (const h of ['13:30', '14:00', '14:30', '15:00', '15:30']) assert.ok(!ket.includes(sp(DIA, h)), h);
  assert.ok(ket.includes(sp(DIA, '16:00')));

  // cliente criado uma vez, com nome
  const c = await um<any>(db, `select count(*)::int n, max(nome) nome from clientes where telefone_e164 = $1`, [TEL]);
  assert.deepEqual(c, { n: 1, nome: 'Maria' });
});

test('dois clientes no mesmo horário ao mesmo tempo: um entra, o outro recebe conflito', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  const rs = await Promise.all([agendar(db, k, k.ketlyn, '10:00', TEL), agendar(db, k, k.ketlyn, '10:00', TEL2)]);
  assert.deepEqual(rs.map((r) => r.ok).sort(), [false, true]);
  assert.equal(rs.find((r) => !r.ok).erro, 'conflito');
  const n = await um<any>(db, `select count(*)::int n from agendamentos where status = 'confirmado'`);
  assert.equal(n.n, 1);
});

test('agendar recusa fora do expediente, passado, bloqueio, serviço de outro salão e telefone inválido', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  const outro = await salaoExemplo(db, 'paiol');
  assert.deepEqual(await agendar(db, k, k.ketlyn, '11:30'), { ok: false, erro: 'fora_expediente' }); // atravessa o almoço
  assert.deepEqual(await agendar(db, k, k.ketlyn, '07:00'), { ok: false, erro: 'fora_expediente' });
  assert.deepEqual(await agendar(db, k, k.ketlyn, '17:30'), { ok: false, erro: 'fora_expediente' });
  assert.deepEqual(await agendar(db, k, k.ketlyn, '10:00', TEL, k.mao, diaSP(-1)), { ok: false, erro: 'passado' });
  assert.deepEqual(await agendar(db, k, k.ana, '10:00', TEL, k.pe), { ok: false, erro: 'servico_invalido' }); // Ana não faz pé
  assert.deepEqual(await agendar(db, k, k.ketlyn, '10:00', TEL, outro.mao), { ok: false, erro: 'servico_invalido' });
  assert.deepEqual(await agendar(db, k, outro.ketlyn, '10:00'), { ok: false, erro: 'servico_invalido' });
  assert.deepEqual(await agendar(db, k, k.ketlyn, '10:00', '54999990001'), { ok: false, erro: 'telefone_invalido' });

  await db.query(`insert into bloqueios (salao_id, profissional_id, inicio, fim, motivo) values ($1, null, $2, $3, 'feriado')`,
    [k.salao, sp(DIA, '00:00'), sp(DIA, '23:59')]);
  assert.deepEqual(await agendar(db, k, k.ketlyn, '10:00'), { ok: false, erro: 'fora_expediente' });
  assert.equal((await livres(db, k)).length, 0);
});

test('meus_agendamentos, remarcar e cancelar só agem sobre o próprio cliente', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  const { agendamento_id: id } = await agendar(db, k, k.ketlyn, '09:00');
  await agendar(db, k, k.ketlyn, '13:00', TEL2);

  const meus = await db.query<any>(`select * from meus_agendamentos($1, $2)`, [k.salao, TEL]);
  assert.deepEqual(meus.rows.map((r) => [r.servico, r.profissional]), [['Manicure', 'Ketlyn']]);

  const remarcar = (tel: string, hora: string, prof: string | null = null) =>
    um<any>(db, `select remarcar($1, $2, $3, $4, $5) r`, [k.salao, id, tel, sp(DIA, hora), prof]).then((x) => x.r);

  assert.deepEqual(await remarcar(TEL2, '15:00'), { ok: false, erro: 'nao_encontrado' });
  assert.deepEqual(await remarcar(TEL, '13:30'), { ok: false, erro: 'conflito' });
  assert.equal((await remarcar(TEL, '09:30')).ok, true); // sobrepõe o próprio horário antigo: pode
  assert.equal((await remarcar(TEL, '13:00', k.ana)).ok, true); // troca de profissional (Ana: 90 min)
  const a = await um<any>(db, `select profissional_id, fim from agendamentos where id = $1`, [id]);
  assert.equal(a.profissional_id, k.ana);
  assert.equal(new Date(a.fim).toISOString(), sp(DIA, '14:30'));

  const cancelar = (tel: string) => um<any>(db, `select cancelar($1, $2, $3) r`, [k.salao, id, tel]).then((x) => x.r);
  assert.deepEqual(await cancelar(TEL2), { ok: false, erro: 'nao_encontrado' });
  assert.equal((await cancelar(TEL)).ok, true);
  assert.equal((await db.query(`select * from meus_agendamentos($1, $2)`, [k.salao, TEL])).rows.length, 0);
  // horário volta a ficar livre
  assert.ok((await livres(db, k, '$4', [k.ana])).some((x: any) => x.ini === sp(DIA, '13:00')));
});

test('cancelar fora do prazo da política devolve fora_do_prazo', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db);
  await db.query(`update saloes set politica_cancelamento_horas = 240 where id = $1`, [k.salao]); // 10 dias
  const { agendamento_id } = await agendar(db, k, k.ketlyn, '09:00');
  const r = await um<any>(db, `select cancelar($1, $2, $3) r`, [k.salao, agendamento_id, TEL]);
  assert.deepEqual(r.r, { ok: false, erro: 'fora_do_prazo', prazo_horas: 240 });
});
