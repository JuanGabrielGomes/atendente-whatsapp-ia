# WhatsApp (atendente do plano Pro): etapa 2

O que já funciona no código: o webhook da Cloud API recebe as mensagens de todos os salões num
endereço só, valida a assinatura da Meta, descarta repetições e grava cliente, conversa e mensagens.
No **Pro com o atendente ligado**, responde com uma mensagem fixa (aviso de atendimento automático e
link da agenda online), no máximo uma vez a cada 12 h por conversa. Quando alguém da equipe responde
pelo app WhatsApp Business (coexistência), a conversa fica 2 h com a equipe e o atendente não fala.
Com `ANTHROPIC_API_KEY`, o atendente de IA (etapa 3, docs/atendente.md) responde no lugar da resposta fixa.

Endereço do webhook: `https://<domínio do app>/api/whatsapp/webhook`

## Peças

- `supabase/migrations/0003_whatsapp.sql`: `wa_contas` (token cifrado), `conversas`, `mensagens`,
  `eventos_bot` e as funções `wa_receber`, `wa_receber_eco` e `wa_registrar_saida`, que decidem
  duplicada, modo humano e se responde.
- `app/api/whatsapp/webhook/route.ts`: GET de verificação; POST valida `X-Hub-Signature-256`,
  responde 200 na hora e processa depois (`after`).
- `lib/whatsapp/`: leitura do payload (`messages` e `smb_message_echoes`), envio pela Graph API
  (v26.0), token cifrado com AES-256-GCM e o orquestrador.
- Painel → WhatsApp (só Pro): conversas, "Assumir a conversa" e "Devolver para o atendente".

## Ligar com o número de teste da Meta (sua parte, precisa do seu login na Meta)

1. Em developers.facebook.com: **Criar app** → tipo **Business** → adicionar o produto **WhatsApp**.
   A Meta cria um número de teste e um WABA de teste.
2. Em **WhatsApp → API Setup**: anote o **Phone number ID** e o **WhatsApp Business Account ID**,
   gere um token de acesso e cadastre o seu celular como destinatário de teste.
   O token temporário dura 24 h. Para algo estável, use um token de **System User** no Business Manager.
3. Em **App settings → Basic**: copie o **App Secret**.
4. No `.env` do app publicado (ou no `.env.local` com um túnel, ex.: `cloudflared tunnel --url
   http://localhost:3200`):
   `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (texto que você inventa), `WA_TOKEN_KEY`
   (`openssl rand -base64 32`) e `NEXT_PUBLIC_SITE_URL`.
5. Em **WhatsApp → Configuration → Webhook**: URL acima, Verify token = `WHATSAPP_VERIFY_TOKEN`,
   e assine o campo **messages**. Para o número de um salão em coexistência, assine também
   **smb_message_echoes**.
6. Ligue o número ao salão (o token vai cifrado para o banco). Coloque `WHATSAPP_TOKEN` no `.env.local`
   e rode:

   ```
   npm run conectar-whatsapp -- <slug> <phone_number_id> <waba_id> +55DDDNUMERO
   ```

7. Salão no plano Pro, atendente ligado em Painel → WhatsApp. Mande "oi" do seu celular para o
   número de teste: a resposta fixa chega, e a conversa aparece no painel.

Critério de aceite da etapa 2 (spec): a mensagem recebida aparece em `mensagens` e a resposta fixa
chega no celular.

## Testado (25/11/2026, local, com um servidor falso no lugar da Graph API)

Verificação do webhook (200 com o challenge; 403 com token errado), assinatura falsa recusada (401),
primeira mensagem respondida uma vez (aviso + link, token decifrado no envio), reenvio do mesmo
webhook sem duplicar, eco da equipe pondo a conversa em modo humano por 2 h e o atendente calado
depois disso, conversa no painel com "Devolver para o atendente" funcionando.
Testes automáticos: `tests/whatsapp.test.ts` e `tests/whatsapp-banco.test.ts`.

## Ainda não (próximas etapas)

- Juntar mensagens em rajada (~4 s) antes de responder: entra com a IA (etapa 3).
- Transcrição de áudio (etapa 4). Hoje o áudio é gravado como "🎤 Áudio", sem texto.
- Lembretes por template aprovado (etapa 5).
- Status de entrega (`statuses`): chegam no webhook e são ignorados.
