# Atendente de IA no WhatsApp (plano Pro): etapa 3

O atendente conversa com a cliente no WhatsApp do salão e resolve ali mesmo, sem mandar link:

- **Agenda:** descobre o serviço, a profissional (ou "tanto faz") e o dia, consulta os horários
  livres de verdade, oferece até 3, repete o resumo, e só marca depois do "sim". Depois de marcar,
  confirma serviço, profissional, dia e hora, endereço e a política de cancelamento (prazo e taxa).
- **Remarca e cancela** agendamentos da própria cliente. Fora do prazo da política, explica e
  chama a equipe.
- **Tira dúvidas** sobre serviços, preços, funcionamento, endereço e pagamento, sempre com os
  dados do banco. Não inventa.
- **Chama a equipe** quando a cliente pede para falar com alguém, está irritada, ou pede algo fora
  das ferramentas (reclamação, desconto, noiva...). A conversa fica 12 h com a equipe, o atendente
  para de responder nela, e o painel mostra o pedido em "Esperando alguém da equipe" (com contador
  no menu). Com a coexistência, a equipe responde pelo próprio WhatsApp do salão.

Se a IA falhar (erro, recusa, sem resposta), a cliente recebe um pedido de desculpas e a equipe é
chamada do mesmo jeito. Nunca fica sem resposta.

## Como funciona

- Modelo: **Claude Haiku 5.5** (`claude-haiku-5-5`), Messages API com ferramentas em modo estrito.
  Loop no nosso servidor (`lib/atendente/atendente.ts`), no máximo 8 voltas por resposta.
- Ferramentas (`lib/atendente/ferramentas.ts`): `info_salao`, `listar_servicos`,
  `listar_profissionais`, `horarios_livres`, `agendar`, `meus_agendamentos`, `remarcar`,
  `cancelar`, `chamar_humano`. Todas usam as mesmas funções do banco que a agenda web e o painel.
- **O servidor decide, não a IA:** o salão e o telefone da cliente vêm da conversa, nunca do que a
  IA mandou; agendar, remarcar e cancelar revalidam tudo no banco (conflito, expediente, prazo,
  dono do agendamento); horários trafegam em hora local do salão ("AAAA-MM-DDTHH:mm"), e a conversão
  de fuso é do servidor. Toda chamada fica em `eventos_bot`.
- **Rajadas:** a cliente manda "oi" / "queria marcar" / "amanhã". O atendente espera ~4 s sem
  mensagem nova e responde tudo junto. Uma trava no banco garante uma resposta por vez; se chegar
  mensagem enquanto ele responde, ele responde de novo com tudo.
- Prompt (`promptDoSistema`): a seção 6 da spec, mais a confirmação final com política e endereço.
  A parte fixa vai em cache; data e hora de hoje, nome da cliente e instruções do salão vão depois.
  O aviso de LGPD sai na primeira resposta de cada conversa.
- Sem `ANTHROPIC_API_KEY`, vale a resposta fixa da etapa 2 (aviso + link da agenda).

## Ligar

1. Crie uma chave em platform.claude.com (Console da Anthropic) e coloque em `ANTHROPIC_API_KEY`
   (`.env.local` no teste; variável de ambiente no deploy).
2. Salão no Pro, número conectado (docs/whatsapp.md), atendente ligado em Painel → WhatsApp.
3. Em Painel → Salão, "Instruções para o atendente": tom, regras da casa, o que não fazer.

Custo estimado da IA: na faixa de R$ 20–30/mês para um salão com ~400 agendamentos (spec, seção 11).
Haiku 5.5 custa US$ 0,10 por milhão de tokens de entrada e US$ 0,50 de saída.

## Testado (25/11/2026)

- 45 testes automáticos: cada ferramenta contra as funções reais do banco (telefone da conversa,
  nome obrigatório antes do 1º agendamento, conflito, cliente não vê nem mexe no agendamento de
  outra, cancelamento fora do prazo, chamar humano trava o atendente), o loop com um Claude falso
  (ferramenta → resultado → resposta; recusa e voltas demais viram "chamar a equipe") e o
  orquestrador (rajada, trava, mensagem nova durante a resposta, falha).
- Ponta a ponta local, pelo webhook real, com a API da Anthropic e a do WhatsApp simuladas:
  "oi" + "tem horário pra unha amanhã de tarde?" (uma resposta só, com horários reais do banco)
  → "pode ser, pode marcar" (agendamento gravado, origem bot, confirmação com endereço e
  política) → "quero falar com uma atendente" (equipe avisada, contador no painel) → "alguém aí?"
  (atendente calado).
- Modelo real (25/11/2026, Claude Haiku 5.5, esforço low): 6 conversas ok (agendar com rajada,
  cancelar, dúvidas, fora do assunto + tentativa de desconto, pedir atendente, cliente sem nome).
  Ajustes depois do teste: horários distintos no "tanto faz" (3 por vez), aviso de LGPD e formatação
  do WhatsApp feitos no código, regras de confirmação no prompt.
- **Bateria de aceite (etapa 3): 20/20 conversas sem erro de dado** (relatório em
  `docs/bateria/2026-11-25-14-10.md`). Cobre agendar com e sem profissional, cliente sem nome,
  remarcar, cancelar no prazo e fora do prazo, horário disputado, domingo, serviço que não existe,
  preços, funcionamento, áudio, noiva, reclamação, fora do assunto, tentativa de mudar as regras,
  mexer no agendamento de outra pessoa, rajada de 3 mensagens, "terça que vem à noite" e consulta
  dos próprios horários. Na primeira rodada (`2026-11-25-14-08.md`) 3 verificações falharam por
  regex estreita demais; o atendente estava certo nas três.
  Polido depois disso: no cancelamento fora do prazo a ferramenta devolve a taxa já calculada
  (ex.: 20% = R$ 9) e o atendente avisa antes de passar para a equipe; horários e serviços saem em
  frase, sem lista. Rodada completa depois do polimento: 20/20, nenhuma resposta em lista
  (`docs/bateria/2026-11-25-14-15.md`).

## Rodar a bateria de novo (depois de mexer no prompt ou nas ferramentas)

1. Supabase local no ar, salão demo no Pro com o atendente ligado e o WhatsApp conectado
   (`npm run db:reset`, `npm run criar-dono`, plano/atendente no banco, `npm run conectar-whatsapp`).
2. `.env.local` com `ANTHROPIC_API_KEY` e `WHATSAPP_GRAPH_URL=http://127.0.0.1:4599`.
3. Em um terminal: `node scripts/graph-falso.mjs graph.log`. Em outro: `npm run dev`.
4. `node --env-file=.env.local scripts/bateria-atendente.mjs graph.log` (ou só alguns: `... graph.log 03,07`).

Custa centavos por rodada (Haiku 5.5) e leva uns 4 minutos (5 conversas em paralelo).

## Áudio (etapa 4)

A cliente manda um áudio → o servidor baixa o arquivo da Cloud API (`GET /<versão>/<media_id>` →
url que vale 5 min → arquivo, sempre com o token do número) → transcreve na **Groq** (Whisper large
v3 turbo, `language=pt`) ou na **xAI** (grok-voice-transcribe-2.0, `language=pt`) → grava o texto na
própria mensagem → o atendente responde como se ela tivesse escrito. A transcrição leva como dica os
nomes dos serviços e das profissionais do salão (`bot_vocabulario`: "keyterm" na xAI, "prompt" na
Groq), para acertar "Ketlyn" e "design de sobrancelha". Se algo importante vier estranho (data, hora,
nome), o atendente confirma antes de agir.

- Provedor: o que tiver chave. `XAI_API_KEY` (console.x.ai) tem prioridade; `GROQ_API_KEY`
  (console.groq.com) é a alternativa. Em uso hoje: **xAI** (não foi possível criar conta na Groq).
- Custo: xAI US$ 0,10 por hora de áudio; Groq US$ 0,04 (mínimo de 10 s por áudio). Um salão com
  ~1 h de áudio por mês gasta uns US$ 0,05–0,10.
- Sem chave, ou se a transcrição falhar, o áudio fica sem texto e o atendente pede para a cliente
  escrever. Nada quebra.
- Testado (25/11/2026) com a xAI de verdade: dois áudios em português (voz sintética "Maria")
  transcritos palavra por palavra em 0,6–1,2 s; pela bateria (conversas 21 e 22), áudio pedindo
  manicure com a Carol virou agendamento e áudio pedindo cancelamento cancelou. Áudios de teste em
  `scripts/audios-teste/` (o graph-falso serve essa pasta como mídia).
- Painel → WhatsApp: o áudio aparece como "🎤 texto transcrito".
- Código: `lib/whatsapp/api.ts` (`baixarMidia`), `lib/whatsapp/transcricao.ts`, migração 0006.

## Próximo

- Etapa 5: lembrete na véspera por template aprovado; "2" no lembrete abre o fluxo de remarcar.
