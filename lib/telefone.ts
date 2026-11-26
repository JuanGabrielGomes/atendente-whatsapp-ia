/**
 * Normaliza um telefone digitado no Brasil para E.164 (+55DDDNÚMERO).
 * Aceita "(54) 99999-0000", "54999990000", "+55 54 99999-0000". Devolve null se não der.
 */
export function telefoneE164(entrada: string): string | null {
  const t = entrada.trim();
  const digitos = t.replace(/\D/g, '');
  if (t.startsWith('+')) return /^[1-9]\d{7,14}$/.test(digitos) ? `+${digitos}` : null;
  if (/^\d{10,11}$/.test(digitos)) return `+55${digitos}`;
  if (/^55\d{10,11}$/.test(digitos)) return `+${digitos}`;
  return null;
}

/** +5554999990000 → (54) 99999-0000 */
export function telefoneLegivel(e164: string): string {
  const m = e164.match(/^\+55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
