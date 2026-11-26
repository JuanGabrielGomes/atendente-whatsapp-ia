/** Datas sempre no fuso do salão (padrão America/Sao_Paulo). */

export const FUSO_PADRAO = 'America/Sao_Paulo';
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const SEMANA_LONGA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** YYYY-MM-DD de um instante no fuso dado. */
export function diaNoFuso(instante: Date | string, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso }).format(new Date(instante));
}

/** HH:mm de um instante no fuso dado. */
export function horaNoFuso(instante: Date | string, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instante),
  );
}

/** Soma dias a uma data YYYY-MM-DD (sem fuso: é data de calendário). */
export function somaDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = domingo, de uma data de calendário YYYY-MM-DD. */
export const diaDaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

/** "qua 25/11" */
export function diaCurto(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${SEMANA[diaDaSemana(dia)]} ${d}/${m}`;
}

/** "quarta, 25/11" */
export function diaLongo(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${SEMANA_LONGA[diaDaSemana(dia)]}, ${d}/${m}`;
}

export const siglaSemana = (dia: string) => SEMANA[diaDaSemana(dia)];
export const nomeSemana = (n: number) => SEMANA_LONGA[n];

/**
 * Instante (ISO) do começo de um dia de calendário no fuso. Para limites de consulta.
 * Usa o deslocamento do fuso naquele dia (São Paulo não tem horário de verão desde 2019).
 */
export function inicioDoDia(dia: string, fuso = FUSO_PADRAO): string {
  const meioDiaUtc = new Date(`${dia}T12:00:00Z`);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(meioDiaUtc).map((x) => [x.type, x.value]),
  );
  const localComoUtc = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  const offsetMin = Math.round((localComoUtc - meioDiaUtc.getTime()) / 60000);
  return new Date(Date.parse(`${dia}T00:00:00Z`) - offsetMin * 60000).toISOString();
}
