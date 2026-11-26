import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telefoneE164, telefoneLegivel } from '../lib/telefone.ts';
import { diaCurto, horaNoFuso, inicioDoDia, somaDias, diaNoFuso } from '../lib/datas.ts';

test('telefone digitado vira E.164', () => {
  assert.equal(telefoneE164('(54) 99999-0000'), '+5554999990000');
  assert.equal(telefoneE164('54 3333-0000'), '+555433330000');
  assert.equal(telefoneE164('+55 54 99999-0000'), '+5554999990000');
  assert.equal(telefoneE164('5554999990000'), '+5554999990000');
  assert.equal(telefoneE164('99999-0000'), null);
  assert.equal(telefoneE164('abc'), null);
  assert.equal(telefoneLegivel('+5554999990000'), '(54) 99999-0000');
});

test('datas no fuso de São Paulo', () => {
  assert.equal(inicioDoDia('2026-11-25'), '2026-11-25T03:00:00.000Z');
  assert.equal(horaNoFuso('2026-11-25T17:30:00Z'), '14:30');
  assert.equal(diaNoFuso('2026-11-26T02:00:00Z'), '2026-11-25');
  assert.equal(somaDias('2026-11-30', 1), '2026-12-01');
  assert.equal(diaCurto('2026-11-25'), 'qua 25/11');
});
