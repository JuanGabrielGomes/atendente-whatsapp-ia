# Atendente de IA no WhatsApp para salões

[![Testes](https://github.com/JuanGabrielGomes/atendente-whatsapp-ia/actions/workflows/testes.yml/badge.svg)](https://github.com/JuanGabrielGomes/atendente-whatsapp-ia/actions/workflows/testes.yml)

Agenda online multi-salão com um atendente de IA que conversa com a cliente no WhatsApp do salão
e **resolve ali mesmo**: consulta os horários livres, agenda, remarca, cancela, tira dúvidas,
entende áudio e chama a equipe quando precisa. Não manda link e não inventa.

É o código do **glim. salon**, produto que eu (Juan Gabriel Gomes) construí na glim., minha
empresa de sites e sistemas. Este repositório é uma vitrine para portfólio: uma foto do código,
sem dados de clientes.

Trecho real da bateria de aceite, com o modelo de verdade
([relatório completo](docs/bateria/2026-11-25-14-15.md)):

```
👩 oi, queria fazer as unhas sexta à tarde
🤖 Oi, Paula! 💅 Para as unhas, temos manicure (R$ 45), pedicure (R$ 50) ou alongamento em gel
   (a partir de R$ 160). Qual você quer fazer na sexta à tarde?
👩 só mão
🤖 Certo, a manicure (R$ 45) fica ótima! Na sexta, 27/11, tenho 13h, 13h30 ou 14h, todos com a
   Bruna. Qual horário você prefere?
👩 pode ser o primeiro
🤖 Perfeito, Paula! Manicure (R$ 45) com a Bruna, sexta, 27/11, às 13h. Posso confirmar?
👩 sim
🤖 Agendado, Paula! 💅 Manicure com a Bruna, sexta, 27/11, às 13h, com preço de R$ 45.
   Endereço: Rua Exemplo, 100, Centro. Cancelamentos sem taxa até 24 horas antes; depois disso
   há taxa de 20%.
```

## O que tem aqui

- **Agenda real** (Postgres/Supabase): serviços, profissionais, expedientes, bloqueios, clientes
  e agendamentos. Conflito de horário é barrado pelo próprio banco (exclusion constraint com
  `btree_gist`), não pela aplicação. RLS por salão.
- **Agenda pública** (`/<salão>/agendar`) e **painel do salão** (agenda do dia, serviços,
  profissionais, clientes, conversas do WhatsApp), em Next.js 16 com server actions.
- **Webhook da WhatsApp Cloud API**: assinatura `X-Hub-Signature-256` conferida, mensagens
  idempotentes, processamento depois da resposta (`after()`), token de cada salão cifrado com
  AES-256-GCM e **coexistência** (quando a equipe responde pelo app do WhatsApp, o bot sai da
  conversa por 2 h).
- **Atendente com Claude** (Haiku 5.5, tool use em modo estrito): 9 ferramentas
  (`horarios_livres`, `agendar`, `remarcar`, `cancelar`, `meus_agendamentos`, `chamar_humano`…)
  que chamam as mesmas funções do banco usadas pela agenda web.
- **Áudio**: a mídia é baixada da Cloud API e transcrita (xAI ou Groq, conforme a chave), com os
  nomes dos serviços e das profissionais do salão como dica de vocabulário.
- **Rajadas**: "oi" / "queria marcar" / "amanhã" viram uma resposta só. Uma trava no banco
  garante um turno por vez; se chega mensagem nova no meio, ele responde de novo com tudo.

## Como o bot é mantido sob controle

O ponto central do projeto: **o servidor decide, não a IA.**

1. O salão e o telefone da cliente vêm da conversa, nunca do que o modelo escreveu. Uma cliente
   não consegue ver nem mexer no agendamento de outra, mesmo pedindo.
2. Agendar, remarcar e cancelar revalidam tudo no banco: expediente, conflito, prazo da política
   de cancelamento e dono do agendamento.
3. Preços, horários e funcionamento sempre saem de ferramentas. O modelo não tem de onde inventar.
4. Horários trafegam em hora local do salão (`AAAA-MM-DDTHH:mm`); a conversão de fuso é do servidor.
5. Erro, recusa ou voltas demais viram um pedido de desculpas para a cliente e o aviso para a
   equipe. A cliente nunca fica sem resposta.
6. Toda chamada de ferramenta fica registrada (`eventos_bot`).

## Testes

```
npm test        # 54 testes, ~20 s, sem Docker e sem internet
```

- **Banco de verdade em memória**: [PGlite](https://pglite.dev) roda as mesmas migrações SQL do
  Supabase dentro do Node, com um stub dos papéis e do `auth.uid()`. As regras que moram no
  banco (conflito, RLS, limites de plano, prazo de cancelamento) são testadas de verdade.
- **IA e APIs falsas**: o Claude, a transcrição e a Cloud API são trocados por respostas prontas
  para testar o loop de ferramentas, as falhas e o orquestrador (rajada, trava, áudio).
- **Bateria de aceite com o modelo real** (`scripts/bateria-atendente.mjs`): 22 conversas
  roteirizadas passam pelo webhook local assinado, com o WhatsApp simulado
  (`scripts/graph-falso.mjs`). Depois de cada uma, o script confere **no banco** o que aconteceu
  (agendamento certo, cancelado, equipe chamada). Cobre remarcar, cancelar fora do prazo, horário
  disputado, domingo, serviço inexistente, tentativa de mudar as regras, agendamento de outra
  pessoa, "terça que vem à noite" e áudio. Relatórios em [`docs/bateria/`](docs/bateria/).

## Stack

Next.js 16 · React 19 · TypeScript · Tailwind 4 · Supabase (Postgres, Auth, RLS) ·
Anthropic SDK (Claude Haiku 5.5) · WhatsApp Cloud API · xAI / Groq (speech-to-text) ·
PGlite + `node --test`

## Rodar localmente

Precisa de Node 24 e do Docker Desktop (Supabase local).

```
npm install
npm run db:start      # Supabase local; copie URL e chaves para .env.local (ver .env.example)
npm run db:reset      # migrações + salão fictício (supabase/seed.sql)
npm run criar-dono    # login do painel do salão "demo"
npm run dev           # http://localhost:3200  →  /demo/agendar  e  /painel
```

O atendente precisa de `ANTHROPIC_API_KEY`; sem ela, o webhook responde com o link da agenda.
Detalhes: [docs/whatsapp.md](docs/whatsapp.md) e [docs/atendente.md](docs/atendente.md).

## Estrutura

```
supabase/migrations/   esquema, RLS e funções da agenda e do WhatsApp (security definer)
lib/agenda.ts          chamadas tipadas às funções do banco
lib/atendente/         prompt, loop de tool use e as 9 ferramentas
lib/whatsapp/          webhook: assinatura, payload, orquestrador, envio, mídia, transcrição
app/[slug]/agendar/    agenda pública
app/painel/            painel do salão
tests/                 testes com Postgres em memória
scripts/               bateria de aceite, Cloud API falsa, utilitários
```

---

© Juan Gabriel Gomes. Código publicado para leitura e avaliação; todos os direitos reservados.
