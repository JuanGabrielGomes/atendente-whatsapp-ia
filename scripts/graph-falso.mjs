// Cloud API do WhatsApp falsa, para testes locais (porta 4599).
// - POST /<versão>/<phone_number_id>/messages: registra o envio (uma linha JSON por mensagem) e responde como a Meta.
// - GET /<versão>/<media_id>: devolve a url da mídia, como a Meta. GET /arquivo/<media_id>: o arquivo.
//   As mídias vêm de uma pasta: <media_id>.wav / .ogg / .mp3 (o media_id é o nome sem extensão).
// Uso: node scripts/graph-falso.mjs <arquivo.log> [pasta-de-midias]
// No .env.local: WHATSAPP_GRAPH_URL=http://127.0.0.1:4599
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOG = process.argv[2] ?? 'graph-falso.log';
const MIDIAS = process.argv[3];
const MIME = { wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' };
const acharMidia = (id) => {
  if (!MIDIAS) return null;
  for (const ext of Object.keys(MIME)) {
    const f = join(MIDIAS, `${id}.${ext}`);
    if (existsSync(f)) return { f, mime: MIME[ext] };
  }
  return null;
};

let n = 0;
createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:4599');
  if (req.method === 'GET') {
    const autorizado = (req.headers.authorization ?? '').startsWith('Bearer ');
    const arquivo = url.pathname.match(/^\/arquivo\/([^/]+)$/);
    const info = url.pathname.match(/^\/v[\d.]+\/([^/]+)$/);
    const m = acharMidia(decodeURIComponent((arquivo ?? info)?.[1] ?? ''));
    if (!autorizado) { res.writeHead(401); res.end('{"error":{"message":"sem token"}}'); return; }
    if (!m) { res.writeHead(404); res.end('{"error":{"message":"mídia não encontrada"}}'); return; }
    if (arquivo) { res.writeHead(200, { 'Content-Type': m.mime }); res.end(readFileSync(m.f)); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ messaging_product: 'whatsapp', url: `http://127.0.0.1:4599/arquivo/${info[1]}`, mime_type: m.mime, file_size: String(readFileSync(m.f).length), id: info[1] }));
    return;
  }
  let corpo = '';
  req.on('data', (c) => (corpo += c));
  req.on('end', () => {
    n++;
    let json = {};
    try { json = JSON.parse(corpo || '{}'); } catch {}
    appendFileSync(LOG, JSON.stringify({ quando: new Date().toISOString(), url: req.url, corpo: json }) + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: `wamid.falso.${Date.now()}.${n}` }] }));
  });
}).listen(4599, '127.0.0.1', () => console.log('Cloud API falsa em http://127.0.0.1:4599'));
