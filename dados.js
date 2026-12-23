/* ==========================================================
   Kkengee's Savings — guarda os dados e confere o PIN.
   Este arquivo faz duas coisas:
     POST /api/dados  → ler e gravar os dados (protegido por PIN)
     GET  /api/dados  → entrega o service worker (modo offline)
   Por isso o app tem só 3 arquivos no total.
   ========================================================== */
import { put, get } from '@vercel/blob';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const CHAVE = 'cofre.json';

const embaralhar = (pin, sal) => createHash('sha256').update(sal + '::' + pin).digest('hex');
const iguais = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

async function lerCofre() {
  const r = await get(CHAVE, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  return await new Response(r.stream).json();
}
async function gravarCofre(obj) {
  await put(CHAVE, JSON.stringify(obj), {
    access: 'private',
    allowOverwrite: true,
    contentType: 'application/json'
  });
}

/* ---------- o service worker, servido como texto ---------- */
const SW = `/* Kkengee's Savings — faz o app abrir sem internet */
const CACHE = 'kkengees-savings-v1';
const BASICO = ['/', '/index.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASICO)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(n => Promise.all(n.filter(x => x !== CACHE).map(x => caches.delete(x))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                      // nunca mexe no salvamento
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put('/index.html', c)); return r; })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(guardado => {
      const rede = fetch(req)
        .then(r => { if (r && r.status === 200) { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(req, c)); } return r; })
        .catch(() => guardado);
      return guardado || rede;
    })
  );
});
`;

export default async function handler(req, res) {
  /* GET = service worker. Precisa do cabeçalho abaixo para valer no site inteiro. */
  if (req.method === 'GET') {
    res.setHeader('content-type', 'application/javascript; charset=utf-8');
    res.setHeader('service-worker-allowed', '/');
    res.setHeader('cache-control', 'no-cache');
    return res.status(200).send(SW);
  }

  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ erro: 'metodo' });

  let corpo = req.body;
  if (typeof corpo === 'string') {
    try { corpo = JSON.parse(corpo); } catch { return res.status(400).json({ erro: 'json' }); }
  }
  if (!corpo || typeof corpo !== 'object') return res.status(400).json({ erro: 'json' });

  const { acao, pin, novoPin, dados, versao } = corpo;

  let cofre;
  try {
    cofre = await lerCofre();
  } catch (e) {
    return res.status(500).json({ erro: 'armazenamento', detalhe: String((e && e.message) || e) });
  }

  if (acao === 'estado') return res.status(200).json({ existe: !!cofre });

  if (acao === 'criar') {
    if (cofre) return res.status(409).json({ erro: 'ja-existe' });
    if (!pin || String(pin).length < 4) return res.status(400).json({ erro: 'pin-curto' });
    const sal = randomBytes(16).toString('hex');
    const novo = {
      sal,
      hash: embaralhar(String(pin), sal),
      versao: 1,
      atualizadoEm: new Date().toISOString(),
      dados: dados || {}
    };
    try { await gravarCofre(novo); }
    catch (e) { return res.status(500).json({ erro: 'armazenamento', detalhe: String((e && e.message) || e) }); }
    return res.status(200).json({ ok: true, versao: novo.versao, dados: novo.dados });
  }

  if (!cofre) return res.status(404).json({ erro: 'sem-cofre' });
  if (!pin || !iguais(embaralhar(String(pin), cofre.sal), cofre.hash)) {
    await new Promise(r => setTimeout(r, 700));
    return res.status(401).json({ erro: 'pin-invalido' });
  }

  if (acao === 'ler')
    return res.status(200).json({ ok: true, dados: cofre.dados, versao: cofre.versao, atualizadoEm: cofre.atualizadoEm });

  if (acao === 'salvar') {
    if (!dados || typeof dados !== 'object') return res.status(400).json({ erro: 'sem-dados' });
    if (typeof versao === 'number' && versao !== cofre.versao)
      return res.status(409).json({ erro: 'conflito', versao: cofre.versao, dados: cofre.dados });
    const atualizado = { ...cofre, dados, versao: (cofre.versao || 0) + 1, atualizadoEm: new Date().toISOString() };
    try { await gravarCofre(atualizado); }
    catch (e) { return res.status(500).json({ erro: 'armazenamento', detalhe: String((e && e.message) || e) }); }
    return res.status(200).json({ ok: true, versao: atualizado.versao, atualizadoEm: atualizado.atualizadoEm });
  }

  if (acao === 'trocar-pin') {
    if (!novoPin || String(novoPin).length < 4) return res.status(400).json({ erro: 'pin-curto' });
    const sal = randomBytes(16).toString('hex');
    try { await gravarCofre({ ...cofre, sal, hash: embaralhar(String(novoPin), sal) }); }
    catch (e) { return res.status(500).json({ erro: 'armazenamento', detalhe: String((e && e.message) || e) }); }
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ erro: 'acao' });
}
