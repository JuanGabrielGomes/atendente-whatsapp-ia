// Banco de teste: Postgres em memória (PGlite) com as migrações aplicadas.
// Cria o mínimo do Supabase que as migrações usam: os papéis e auth.uid().
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRACOES = join(import.meta.dirname, '..', 'supabase', 'migrations');

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  -- Como no Supabase: tabelas novas já nascem com grant total; quem limita é a RLS.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export async function novoBanco() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(SUPABASE_STUB);
  for (const f of readdirSync(MIGRACOES).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRACOES, f), 'utf8'));
  }
  return db;
}

/** Data (YYYY-MM-DD) daqui a `dias` dias no fuso de São Paulo. */
export function diaSP(dias: number): string {
  const d = new Date(Date.now() + dias * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
}

/** Instante ISO para um horário de parede em São Paulo (UTC−3, sem horário de verão desde 2019). */
export const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();

type Q = Awaited<ReturnType<typeof novoBanco>>;

export async function um<T = any>(db: Q, sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}

/**
 * Salão de exemplo: Ketlyn (manicure 60 min, pedicure 45 min) e Ana (manicure em 90 min).
 * Todo dia: 09h–12h e 13h–18h (almoço 12h–13h).
 */
export async function salaoExemplo(db: Q, slug = 'aurora', plano = 'essencial') {
  const s = await um<{ id: string }>(db,
    `insert into saloes (slug, nome, plano, politica_cancelamento_horas) values ($1, $2, $3, 24) returning id`,
    [slug, `Salão ${slug}`, plano]);
  const ketlyn = await um<{ id: string }>(db, `insert into profissionais (salao_id, nome) values ($1, 'Ketlyn') returning id`, [s.id]);
  const ana = await um<{ id: string }>(db, `insert into profissionais (salao_id, nome) values ($1, 'Ana') returning id`, [s.id]);
  const mao = await um<{ id: string }>(db,
    `insert into servicos (salao_id, nome, duracao_min, preco) values ($1, 'Manicure', 60, 45) returning id`, [s.id]);
  const pe = await um<{ id: string }>(db,
    `insert into servicos (salao_id, nome, duracao_min, preco) values ($1, 'Pedicure', 45, 50) returning id`, [s.id]);
  await db.query(
    `insert into profissional_servicos (salao_id, profissional_id, servico_id, duracao_min_override) values
       ($1, $2, $3, null), ($1, $2, $4, null), ($1, $5, $3, 90)`,
    [s.id, ketlyn.id, mao.id, pe.id, ana.id]);
  for (const p of [ketlyn.id, ana.id]) {
    await db.query(
      `insert into expedientes (salao_id, profissional_id, dia_semana, inicio, fim)
       select $1, $2, d, t.i::time, t.f::time
       from generate_series(0, 6) d, (values ('09:00', '12:00'), ('13:00', '18:00')) t(i, f)`,
      [s.id, p]);
  }
  return { salao: s.id, ketlyn: ketlyn.id, ana: ana.id, mao: mao.id, pe: pe.id };
}
