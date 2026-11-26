-- glim. salon · 0005: o plano passa a se chamar "Pro" (não "PRO"), igual ao site e à proposta.
-- Espelho de lib/planos.ts (tests/planos.test.ts compara os dois).
update planos set nome = 'Pro' where id = 'pro';
