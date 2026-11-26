import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { assinar, assinaturaValida } from '../lib/whatsapp/assinatura.ts';
import { cifrarToken, decifrarToken } from '../lib/whatsapp/token.ts';
import { lerWebhook } from '../lib/whatsapp/payload.ts';
import { enviarTexto, baixarMidia } from '../lib/whatsapp/api.ts';
import { transcrever, provedorConfigurado, termosDoSalao } from '../lib/whatsapp/transcricao.ts';
import { processarWebhook, respostaFixa, DESCULPA, type Dependencias, type Recebida, type RespostaIA } from '../lib/whatsapp/processar.ts';

const PNID = '106540352242922';

/** Webhook no formato da Cloud API. */
export function webhookMensagens(msgs: { id: string; from: string; texto?: string; type?: string }[], nome = 'Maria Souza') {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'WABA',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '5554999990000', phone_number_id: PNID },
          contacts: [{ wa_id: msgs[0]?.from, profile: { name: nome } }],
          messages: msgs.map((m) => ({
            id: m.id, from: m.from, timestamp: '1764030000', type: m.type ?? 'text',
            ...(m.type === 'audio' ? { audio: { id: 'media1', mime_type: 'audio/ogg' } } : { text: { body: m.texto ?? 'oi' } }),
          })),
        },
      }],
    }],
  };
}

test('assinatura X-Hub-Signature-256', () => {
  const corpo = JSON.stringify({ a: 1 });
  assert.equal(assinaturaValida(corpo, assinar(corpo, 'segredo'), 'segredo'), true);
  assert.equal(assinaturaValida(corpo + ' ', assinar(corpo, 'segredo'), 'segredo'), false);
  assert.equal(assinaturaValida(corpo, assinar(corpo, 'outro'), 'segredo'), false);
  assert.equal(assinaturaValida(corpo, null, 'segredo'), false);
  assert.equal(assinaturaValida(corpo, 'sha256=zz', 'segredo'), false);
  assert.equal(assinaturaValida(corpo, assinar(corpo, ''), ''), false); // sem segredo configurado, recusa
});

test('token cifrado volta igual e não abre com outra chave', () => {
  process.env.WA_TOKEN_KEY = randomBytes(32).toString('base64');
  const c = cifrarToken('EAAG-token-de-teste');
  assert.ok(!c.includes('EAAG'));
  assert.equal(decifrarToken(c), 'EAAG-token-de-teste');
  assert.notEqual(cifrarToken('EAAG-token-de-teste'), c); // IV aleatório
  process.env.WA_TOKEN_KEY = randomBytes(32).toString('base64');
  assert.throws(() => decifrarToken(c));
});

test('lerWebhook: mensagens com nome, áudio sem texto, ecos, e ignora status e outros objetos', () => {
  const w = webhookMensagens([{ id: 'wamid.1', from: '5554999990001', texto: 'tem horário amanhã?' }, { id: 'wamid.2', from: '5554999990001', type: 'audio' }]);
  const { entradas } = lerWebhook(w);
  assert.deepEqual(entradas.map((e) => [e.waMessageId, e.nome, e.tipo, e.texto]), [
    ['wamid.1', 'Maria Souza', 'text', 'tem horário amanhã?'],
    ['wamid.2', 'Maria Souza', 'audio', null],
  ]);

  const eco = {
    object: 'whatsapp_business_account',
    entry: [{ changes: [
      { field: 'smb_message_echoes', value: { metadata: { phone_number_id: PNID }, message_echoes: [{ id: 'wamid.e1', from: '5554999990000', to: '5554999990001', type: 'text', text: { body: 'Oi, aqui é a Ketlyn' } }] } },
      { field: 'messages', value: { metadata: { phone_number_id: PNID }, statuses: [{ id: 'wamid.out', status: 'delivered' }] } },
    ] }],
  };
  const r = lerWebhook(eco);
  assert.deepEqual(r.ecos.map((e) => [e.paraWaId, e.texto]), [['5554999990001', 'Oi, aqui é a Ketlyn']]);
  assert.equal(r.entradas.length, 0);
  assert.deepEqual(lerWebhook({ object: 'page', entry: [] }), { entradas: [], ecos: [] });
});

test('enviarTexto monta a chamada da Cloud API e devolve o wamid', async () => {
  let chamada: { url: string; init: RequestInit } | null = null;
  const fake = (async (url: string, init: RequestInit) => {
    chamada = { url, init };
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.out1' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const id = await enviarTexto({ phoneNumberId: PNID, token: 'TK', para: '5554999990001', texto: 'Olá' }, fake);
  assert.equal(id, 'wamid.out1');
  assert.equal(chamada!.url, `https://graph.facebook.com/v26.0/${PNID}/messages`);
  assert.equal((chamada!.init.headers as Record<string, string>).Authorization, 'Bearer TK');
  assert.deepEqual(JSON.parse(String(chamada!.init.body)).text.body, 'Olá');

  const erro = (async () => new Response(JSON.stringify({ error: { message: 'Invalid token', code: 190 } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(enviarTexto({ phoneNumberId: PNID, token: 'x', para: '1', texto: 'a' }, erro), /401: Invalid token \(code 190\)/);
});

function fakes(recebida: Partial<Recebida>, opcoes: { falhaEnvio?: boolean } = {}) {
  const enviados: { para: string; texto: string }[] = [];
  const saidas: string[] = [];
  const d: Dependencias = {
    receber: async () => ({ ok: true, duplicada: false, salao_id: 's1', conversa_id: 'c1', responder: true, primeira_mensagem: true, ja_respondeu_recente: false, salao_nome: 'Espaço Teste', salao_slug: 'teste', ...recebida }),
    receberEco: async () => ({ ok: true }),
    enviar: async (_s, para, texto) => { if (opcoes.falhaEnvio) throw new Error('Cloud API 500'); enviados.push({ para, texto }); return `wamid.out${enviados.length}`; },
    registrarSaida: async (_c, id) => { saidas.push(id); },
    siteUrl: 'https://salon.glimweb.com',
  };
  return { d, enviados, saidas };
}

test('processarWebhook responde uma vez por conversa, com aviso e link da agenda', async () => {
  const { d, enviados, saidas } = fakes({});
  const w = webhookMensagens([{ id: 'w1', from: '5554999990001', texto: 'oi' }, { id: 'w2', from: '5554999990001', texto: 'queria marcar' }]);
  const r = await processarWebhook(w, d);
  assert.deepEqual(r, { recebidas: 2, duplicadas: 0, ecos: 0, transcritos: 0, respostas: 1, erros: 0 });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, '5554999990001');
  assert.match(enviados[0].texto, /^Olá, Maria! Aqui é o atendimento automático do Espaço Teste\. Seus dados são usados só para agendamentos\./);
  assert.match(enviados[0].texto, /https:\/\/salon\.glimweb\.com\/teste/);
  assert.deepEqual(saidas, ['wamid.out1']);
});

test('processarWebhook não responde se o banco disser que não (plano, modo humano, já respondeu, duplicada)', async () => {
  for (const r of [{ responder: false }, { ja_respondeu_recente: true }, { duplicada: true }]) {
    const { d, enviados } = fakes(r);
    await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), d);
    assert.equal(enviados.length, 0, JSON.stringify(r));
  }
});

test('falha no envio não derruba o processamento e não grava saída', async () => {
  const { d, saidas } = fakes({}, { falhaEnvio: true });
  const r = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), d);
  assert.equal(r.erros, 1);
  assert.equal(r.recebidas, 1);
  assert.deepEqual(saidas, []);
});

test('resposta fixa sem link quando o site não está configurado', () => {
  const t = respostaFixa({ salao: 'Espaço Teste', slug: 'teste', nome: null, primeira: false });
  assert.equal(t, 'Olá! Aqui é o atendimento automático do Espaço Teste.\n\nSe preferir, é só responder aqui que a equipe te atende.');
});

// ───────────── Com o atendente de IA ─────────────

function fakesIA(o: { ultimas?: (string | null)[]; trava?: boolean[]; respostas?: Partial<RespostaIA>[] } = {}) {
  const base = fakes({});
  const chamadas: string[] = [];
  const ultimas = [...(o.ultimas ?? ['w1', 'w1'])];
  const trava = [...(o.trava ?? [true, true, true])];
  const respostas = [...(o.respostas ?? [{ texto: 'Tenho 14h ou 15h30. Qual prefere?' }])];
  base.d.ia = {
    esperaRajadaMs: 0,
    responder: async () => { chamadas.push('responder'); const r = respostas.shift() ?? { texto: 'ok' }; return { texto: '', chamouHumano: false, ferramentas: [], ...r }; },
    ultimaEntrada: async () => (ultimas.length > 1 ? ultimas.shift()! : ultimas[0]) ?? null,
    reservarTurno: async () => { chamadas.push('reservar'); return trava.shift() ?? true; },
    liberarTurno: async () => { chamadas.push('liberar'); },
    chamarHumano: async (_c, motivo) => { chamadas.push(`humano:${motivo.slice(0, 40)}`); },
  };
  return { ...base, chamadas };
}

test('IA: espera a rajada e manda uma resposta para várias mensagens seguidas', async () => {
  const f = fakesIA({ ultimas: ['w2', 'w2'] });
  const w = webhookMensagens([{ id: 'w1', from: '5554999990001', texto: 'oi' }, { id: 'w2', from: '5554999990001', texto: 'queria marcar unha amanhã' }]);
  const r = await processarWebhook(w, f.d);
  assert.equal(r.respostas, 1);
  assert.deepEqual(f.enviados.map((e) => e.texto), ['Tenho 14h ou 15h30. Qual prefere?']);
  assert.deepEqual(f.chamadas, ['reservar', 'responder', 'liberar']);
});

test('IA: se chegou mensagem mais nova durante a espera, deixa o webhook dela responder', async () => {
  const f = fakesIA({ ultimas: ['w9'] });
  const r = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), f.d);
  assert.equal(r.respostas, 0);
  assert.deepEqual(f.chamadas, []);
});

test('IA: outra resposta em andamento (trava) não gera resposta duplicada', async () => {
  const f = fakesIA({ trava: [false] });
  await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), f.d);
  assert.equal(f.enviados.length, 0);
});

test('IA: cliente escreveu enquanto respondíamos → responde de novo, com tudo', async () => {
  const f = fakesIA({ ultimas: ['w1', 'w3', 'w3'], respostas: [{ texto: 'Qual serviço?' }, { texto: 'Manicure, ótimo! Tenho 14h.' }] });
  const r = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), f.d);
  assert.equal(r.respostas, 2);
  assert.deepEqual(f.enviados.map((e) => e.texto), ['Qual serviço?', 'Manicure, ótimo! Tenho 14h.']);
  assert.deepEqual(f.chamadas, ['reservar', 'responder', 'liberar', 'reservar', 'responder', 'liberar']);
});

test('IA: falha ou recusa → pede desculpas, chama a equipe, libera a trava', async () => {
  const f = fakesIA({ respostas: [{ problema: 'recusa' }] });
  await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), f.d);
  assert.deepEqual(f.enviados.map((e) => e.texto), [DESCULPA]);
  assert.ok(f.chamadas.some((c) => c.startsWith('humano:')));
  assert.equal(f.chamadas.at(-1), 'liberar');

  const g = fakesIA();
  g.d.ia!.responder = async () => { throw new Error('API 529 overloaded'); };
  await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), g.d);
  assert.deepEqual(g.enviados.map((e) => e.texto), [DESCULPA]);
});

test('IA: depois de chamar a equipe, não responde de novo na mesma rodada', async () => {
  const f = fakesIA({ ultimas: ['w1', 'w5', 'w5'], respostas: [{ texto: 'Já chamei a equipe, alguém vai te responder por aqui.', chamouHumano: true }] });
  const r = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001' }]), f.d);
  assert.equal(r.respostas, 1);
});

// ───────────── Áudio (etapa 4) ─────────────

test('lerWebhook: áudio traz o id da mídia para baixar', () => {
  const w = webhookMensagens([{ id: 'wamid.a1', from: '5554999990001', type: 'audio' }]);
  const [e] = lerWebhook(w).entradas;
  assert.equal(e.tipo, 'audio');
  assert.equal(e.midiaId, 'media1');
  assert.equal(e.texto, null);
});

test('baixarMidia: pede a url com o token, baixa o arquivo, renova a url se expirou', async () => {
  const chamadas: string[] = [];
  let downloads = 0;
  const fake = (async (url: string, init: RequestInit) => {
    chamadas.push(`${url} ${(init.headers as Record<string, string>).Authorization}`);
    if (url.includes('/v26.0/media1')) return new Response(JSON.stringify({ url: 'https://lookaside.fbsbx.com/x', mime_type: 'audio/ogg; codecs=opus', file_size: '3' }));
    downloads++;
    return downloads === 1 ? new Response('expirou', { status: 404 }) : new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/ogg' } });
  }) as unknown as typeof fetch;
  const m = await baixarMidia({ mediaId: 'media1', token: 'TK', phoneNumberId: PNID }, fake);
  assert.equal(m.bytes.byteLength, 3);
  assert.equal(m.mime, 'audio/ogg');
  assert.equal(chamadas.length, 4); // url, 404, url de novo, arquivo
  assert.ok(chamadas.every((c) => c.endsWith('Bearer TK')));
  assert.ok(chamadas[0].startsWith(`https://graph.facebook.com/v26.0/media1?phone_number_id=${PNID} `));
  await assert.rejects(baixarMidia({ mediaId: 'media1', token: 'TK', phoneNumberId: PNID, maxBytes: 2 }, fake), /grande demais/);
});

const VOC = { salao: 'Studio Aurora', servicos: ['Manicure', 'Design de sobrancelha'], profissionais: ['Ketlyn', 'Rafaelle'] };

function capturar(resposta: unknown, status = 200) {
  const c = { url: '', auth: '', form: null as FormData | null };
  const fake = (async (u: string, init: RequestInit) => {
    c.url = u; c.auth = (init.headers as Record<string, string>).Authorization; c.form = init.body as FormData;
    return new Response(JSON.stringify(resposta), { status });
  }) as unknown as typeof fetch;
  return { c, fake };
}

test('provedor: xAI se tiver XAI_API_KEY, senão Groq, senão nenhum', () => {
  assert.deepEqual(provedorConfigurado({ XAI_API_KEY: 'xai-1', GROQ_API_KEY: 'gsk' }), { provedor: 'xai', apiKey: 'xai-1' });
  assert.deepEqual(provedorConfigurado({ GROQ_API_KEY: 'gsk' }), { provedor: 'groq', apiKey: 'gsk' });
  assert.equal(provedorConfigurado({}), null);
  assert.deepEqual(termosDoSalao({ ...VOC, profissionais: ['Ketlyn', 'Ketlyn', 'x'.repeat(60)] }), ['Studio Aurora', 'Manicure', 'Design de sobrancelha', 'Ketlyn']);
});

test('transcrever com xAI: /v1/stt, modelo, pt, termos do salão, arquivo por último', async () => {
  const { c, fake } = capturar({ text: ' Quero marcar manicure sábado de manhã. ', language: 'pt' });
  const t = await transcrever({ bytes: new Uint8Array([1, 2]).buffer, mime: 'audio/ogg', provedor: 'xai', apiKey: 'xai-k', vocabulario: VOC }, fake);
  assert.equal(t, 'Quero marcar manicure sábado de manhã.');
  assert.equal(c.url, 'https://api.x.ai/v1/stt');
  assert.equal(c.auth, 'Bearer xai-k');
  assert.equal(c.form!.get('model'), 'grok-voice-transcribe-2.0');
  assert.equal(c.form!.get('language'), 'pt');
  assert.deepEqual(c.form!.getAll('keyterm'), ['Studio Aurora', 'Manicure', 'Design de sobrancelha', 'Ketlyn', 'Rafaelle']);
  assert.equal([...c.form!.keys()].at(-1), 'file'); // exigência da xAI
  assert.equal((c.form!.get('file') as File).name, 'audio.ogg');
});

test('transcrever com Groq: whisper turbo, pt, dica no prompt', async () => {
  const { c, fake } = capturar({ text: 'oi' });
  assert.equal(await transcrever({ bytes: new ArrayBuffer(2), mime: 'audio/wav', provedor: 'groq', apiKey: 'gsk', vocabulario: VOC }, fake), 'oi');
  assert.equal(c.url, 'https://api.groq.com/openai/v1/audio/transcriptions');
  assert.equal(c.form!.get('model'), 'whisper-large-v3-turbo');
  assert.match(String(c.form!.get('prompt')), /Ketlyn, Rafaelle/);
  assert.equal((c.form!.get('file') as File).name, 'audio.wav');
});

test('transcrever: sem fala vira null; erro do provedor vira exceção legível', async () => {
  assert.equal(await transcrever({ bytes: new ArrayBuffer(1), mime: 'audio/ogg', provedor: 'xai', apiKey: 'k' }, capturar({ text: '  ' }).fake), null);
  await assert.rejects(transcrever({ bytes: new ArrayBuffer(1), mime: 'audio/ogg', provedor: 'xai', apiKey: 'k' }, capturar({ error: 'Incorrect API key' }, 401).fake), /xai 401: Incorrect API key/);
  await assert.rejects(transcrever({ bytes: new ArrayBuffer(1), mime: 'audio/ogg', provedor: 'groq', apiKey: 'k' }, capturar({ error: { message: 'invalid api key' } }, 401).fake), /groq 401: invalid api key/);
});

test('processarWebhook: áudio é transcrito antes de a IA responder; falha não derruba nada', async () => {
  const f = fakesIA();
  const ordem: string[] = [];
  f.d.audio = {
    transcrever: async (e) => { ordem.push(`transcrever:${e.midiaId}`); return 'queria marcar sobrancelha sexta'; },
    registrarTranscricao: async (id, t) => { ordem.push(`registrar:${id}:${t}`); },
  };
  const responder = f.d.ia!.responder;
  f.d.ia!.responder = async (o) => { ordem.push('responder'); return responder(o); };
  const r = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001', type: 'audio' }]), f.d);
  assert.equal(r.transcritos, 1);
  assert.deepEqual(ordem, ['transcrever:media1', 'registrar:w1:queria marcar sobrancelha sexta', 'responder']);

  const g = fakesIA();
  g.d.audio = { transcrever: async () => { throw new Error('Groq 503'); }, registrarTranscricao: async () => { throw new Error('não devia'); } };
  const r2 = await processarWebhook(webhookMensagens([{ id: 'w1', from: '5554999990001', type: 'audio' }]), g.d);
  assert.equal(r2.transcritos, 0);
  assert.equal(g.enviados.length, 1); // o atendente responde mesmo assim (pede para escrever)
});
