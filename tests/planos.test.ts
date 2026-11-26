import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANOS, mensalidade, planoIndicado } from '../lib/planos.ts';
import { novoBanco, salaoExemplo, um } from './db.ts';

test('tabela planos no banco é igual a lib/planos.ts', async () => {
  const db = await novoBanco();
  const { rows } = await db.query<any>('select * from planos order by ordem');
  assert.deepEqual(
    rows.map((r) => ({
      id: r.id,
      nome: r.nome,
      mensal: Number(r.mensal),
      implantacao: Number(r.implantacao),
      profissionaisIncluidos: r.profissionais_incluidos,
      profissionaisMax: r.profissionais_max,
      extraPorProfissional: Number(r.extra_por_profissional),
      recursosPlus: r.recursos_plus,
      atendenteWhatsapp: r.atendente_whatsapp,
    })),
    Object.values(PLANOS).map(({ para, ...p }) => p),
  );
});

test('mensalidade e plano indicado', () => {
  assert.equal(mensalidade(PLANOS.essencial, 3), 59);
  assert.equal(mensalidade(PLANOS.plus, 6), 79);
  assert.equal(mensalidade(PLANOS.plus, 8), 109);
  assert.equal(mensalidade(PLANOS.pro, 7), 244);
  assert.equal(planoIndicado(2).id, 'essencial');
  assert.equal(planoIndicado(4).id, 'plus');
  assert.equal(planoIndicado(2, true).id, 'pro');
});

test('Essencial: no máximo 3 profissionais ativos; Plus libera mais', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db); // 2 profissionais
  await db.query(`insert into profissionais (salao_id, nome) values ($1, 'Bia')`, [k.salao]);
  await assert.rejects(
    db.query(`insert into profissionais (salao_id, nome) values ($1, 'Carla')`, [k.salao]),
    /limite_profissionais/,
  );
  // inativo não conta
  await db.query(`insert into profissionais (salao_id, nome, ativo) values ($1, 'Carla', false)`, [k.salao]);
  await assert.rejects(
    db.query(`update profissionais set ativo = true where nome = 'Carla'`),
    /limite_profissionais/,
  );
  await db.query(`update saloes set plano = 'plus' where id = $1`, [k.salao]);
  await db.query(`update profissionais set ativo = true where nome = 'Carla'`);
  // voltar para o Essencial com 4 ativos não pode
  await assert.rejects(db.query(`update saloes set plano = 'essencial' where id = $1`, [k.salao]), /limite_profissionais/);
});

test('atendente no WhatsApp só liga no Pro', async () => {
  const db = await novoBanco();
  const k = await salaoExemplo(db, 'aurora', 'plus');
  await assert.rejects(db.query(`update saloes set bot_ativo = true where id = $1`, [k.salao]), /plano_sem_atendente/);
  await db.query(`update saloes set plano = 'pro', bot_ativo = true where id = $1`, [k.salao]);
  await assert.rejects(db.query(`update saloes set plano = 'plus' where id = $1`, [k.salao]), /plano_sem_atendente/);
  await db.query(`update saloes set plano = 'plus', bot_ativo = false where id = $1`, [k.salao]);
});

test('RLS: membro vê só o próprio salão e não troca o plano', async () => {
  const db = await novoBanco();
  const a = await salaoExemplo(db, 'aurora', 'pro');
  await salaoExemplo(db, 'paiol');
  const dono = '11111111-1111-1111-1111-111111111111';
  await db.query(`insert into membros (salao_id, user_id) values ($1, $2)`, [a.salao, dono]);

  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${dono}', false);`);
  const { rows } = await db.query<any>('select slug from saloes');
  assert.deepEqual(rows.map((r) => r.slug), ['aurora']);
  const profs = await um<any>(db, 'select count(*)::int n from profissionais');
  assert.equal(profs.n, 2);
  await db.query(`update saloes set instrucoes_extras = 'Tom leve' where id = $1`, [a.salao]);
  await assert.rejects(db.query(`update saloes set plano = 'essencial' where id = $1`, [a.salao]), /permission denied/);
  await assert.rejects(db.query(`select * from horarios_livres($1, $2)`, [a.salao, a.mao]), /permission denied/);

  await db.exec(`reset role; set role anon;`);
  assert.equal((await db.query('select * from saloes')).rows.length, 0);
  assert.equal((await db.query('select * from planos')).rows.length, 3);
  await db.exec('reset role');
});
