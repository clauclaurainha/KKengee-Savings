// Site de mentira para o emulador: a função de verdade (dados.mjs), com armazenamento em memória e HTTPS próprio.
import https from 'node:https'; import fs from 'node:fs'; import { _m } from '@vercel/blob';
import h from './dados.mjs';
const aqui = new URL('.', import.meta.url).pathname; let nova = null, pedidos = [];
https.createServer({ key: fs.readFileSync(aqui + 'chave.pem'), cert: fs.readFileSync(aqui + 'cert.pem') }, async (q, r) => {
  let b = ''; for await (const c of q) b += c;
  pedidos.push(q.method + ' ' + q.url + (b ? ' ' + (JSON.parse(b).acao || '') : ''));
  if (q.url === '/_ve') return r.end(JSON.stringify({ pedidos, cofre: _m.has('cofre.json') ? JSON.parse(_m.get('cofre.json').v) : null }));
  if (q.url === '/_nova') { nova = fs.readFileSync(aqui + '../assets/index.html', 'utf8').replace(/(app-versao" content=")\d+/, '$12099010101'); return r.end('ok'); }
  if (q.url === '/api/dados') { q.body = b ? JSON.parse(b) : undefined;
    r.status = c => { r.statusCode = c; return r; }; r.json = o => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); }; r.send = t => r.end(t); return h(q, r); }
  if (q.url === '/' && nova) { r.setHeader('etag', '"nova"'); return r.end(nova); }
  r.statusCode = 404; r.end();
}).listen(8443, () => console.log('servidor no ar'));
