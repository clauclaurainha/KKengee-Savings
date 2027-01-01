/* ==========================================================
   Kkengee's Savings — guarda os dados e confere o PIN.
   Este arquivo faz três coisas:
     POST /api/dados  → ler e gravar os dados (protegido por PIN)
                        e fazer as cópias automáticas
     GET  /api/dados  → entrega o service worker (modo offline)
   Por isso o app tem só 3 arquivos no total.
   ========================================================== */
import * as blob from '@vercel/blob';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const COFRE = 'cofre.json';     // os dados e o PIN embaralhado
const ACESSO = 'acesso.json';   // aparelhos liberados e tentativas erradas
const PIN_MIN = 6;
const TENTATIVAS = 5;           // erros seguidos antes de bloquear
const MAX_APARELHOS = 20;
const COPIAS_DIA = 7;           // últimas 7 cópias diárias, mais uma por mês do ano

const resumo = t => createHash('sha256').update(t).digest('hex');
const embaralhar = (pin, sal) => resumo(sal + '::' + pin);
const iguais = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
const texto = e => String((e && e.message) || e);

/* ---------- leitura e gravação ---------- */
async function ler(nome) {
  const r = await blob.get(nome, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const corpo = await new Response(r.stream).json();
  return { corpo, etag: (r.blob && r.blob.etag) || null };
}
const gravar = (nome, obj, extra) => blob.put(nome, JSON.stringify(obj), {
  access: 'private', allowOverwrite: true, contentType: 'application/json', ...extra
});
const mudouNoMeio = e =>
  (blob.BlobPreconditionFailedError && e instanceof blob.BlobPreconditionFailedError) || /precondition/i.test(texto(e));

/* Grava só se ninguém mexeu desde a leitura. `mudar` recebe o conteúdo atual e
   devolve o novo, ou null para desistir. Devolve { novo } ou { atual }. */
async function atualizar(nome, lido, mudar) {
  let semCondicao = false;
  for (let volta = 0; ; volta++) {
    const novo = mudar(lido ? lido.corpo : null);
    if (!novo) return { atual: lido };
    try {
      await gravar(nome, novo, lido && lido.etag && !semCondicao ? { ifMatch: lido.etag } : {});
      return { novo };
    } catch (e) {
      if (!mudouNoMeio(e) || volta >= 4) throw e;
      const antes = JSON.stringify(lido && lido.corpo);
      lido = await ler(nome);
      /* nada mudou de verdade: o etag é que não serve para comparar; grava sem ele */
      semCondicao = JSON.stringify(lido && lido.corpo) === antes;
    }
  }
}

/* ---------- PIN e aparelhos ----------
   Quem acerta o PIN recebe uma chave longa, guardada no aparelho. Assim o bloqueio
   por tentativas erradas nunca atrapalha um aparelho que já entrou. */
async function conferirPin(pin, cofre, querChave) {
  const agora = Date.now();
  let lido = await ler(ACESSO), bloqueado = 0;
  /* conta a tentativa antes de conferir, para não dar para testar vários PINs ao mesmo tempo */
  const r = await atualizar(ACESSO, lido, a => {
    a = a || { aparelhos: [], erros: 0, ate: 0 };
    if (a.ate > agora) { bloqueado = a.ate; return null; }
    const erros = (a.erros || 0) + 1;
    const espera = erros >= TENTATIVAS ? Math.min(24 * 60, 15 * 2 ** (erros - TENTATIVAS)) * 60000 : 0;
    return { ...a, erros, ate: espera ? agora + espera : 0 };
  });
  if (!r.novo) return { ok: false, status: 429, corpo: { erro: 'bloqueado', ate: bloqueado } };

  if (!pin || !iguais(embaralhar(String(pin), cofre.sal), cofre.hash)) {
    await new Promise(f => setTimeout(f, 700));
    if (r.novo.ate) return { ok: false, status: 429, corpo: { erro: 'bloqueado', ate: r.novo.ate } };
    return { ok: false, status: 401, corpo: { erro: 'pin-invalido', restam: TENTATIVAS - r.novo.erros } };
  }
  const chave = querChave ? randomBytes(32).toString('hex') : null;
  await atualizar(ACESSO, await ler(ACESSO), (a) => ({
    ...(a || {}), erros: 0, ate: 0,
    aparelhos: chave ? [...((a && a.aparelhos) || []), { h: resumo(chave), em: new Date().toISOString() }].slice(-MAX_APARELHOS) : ((a && a.aparelhos) || [])
  }));
  return { ok: true, chave };
}
async function conferirChave(chave) {
  const a = await ler(ACESSO), h = resumo(String(chave));
  return !!a && (a.corpo.aparelhos || []).some(x => iguais(x.h, h));
}

/* ---------- cópias automáticas ---------- */
const diaBr = d => new Date(d || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const quantos = d => ((d && d.gastos) || []).length;

async function copiarAntes(cofre, dadosNovos) {
  const copias = (cofre.copias || []).slice();
  const hoje = diaBr(), feitas = {};
  const guardar = async (nome, motivo) => {
    await gravar(nome, { em: cofre.atualizadoEm, dados: cofre.dados });
    const i = copias.findIndex(c => c.nome === nome);
    if (i >= 0) copias.splice(i, 1);
    copias.push({ nome, motivo, em: cofre.atualizadoEm, gastos: quantos(cofre.dados) });
  };
  /* uma cópia falhar nunca pode impedir o salvamento */
  try {
    if (cofre.diaCopia !== hoje) {
      const n = ((cofre.nCopia || 0) % COPIAS_DIA) + 1;
      await guardar(`copias/dia-${n}.json`, 'dia');
      feitas.diaCopia = hoje; feitas.nCopia = n;
    }
    if (cofre.mesCopia !== hoje.slice(0, 7)) {
      await guardar(`copias/mes-${hoje.slice(5, 7)}.json`, 'mes');
      feitas.mesCopia = hoje.slice(0, 7);
    }
    const a = quantos(cofre.dados), b = quantos(dadosNovos);
    if (a - b >= 5 && b < a * 0.8) await guardar('copias/antes.json', 'antes');
  } catch (e) { console.error('cópia automática falhou:', texto(e)); }
  return { ...feitas, copias };
}

/* ---------- o service worker, servido como texto ---------- */
const SW = `/* Kkengee's Savings — faz o app abrir sem internet */
const CACHE = 'kkengees-savings-v2';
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
  try { return await responder(corpo, res); }
  catch (e) { return res.status(500).json({ erro: 'armazenamento', detalhe: texto(e) }); }
}

async function responder({ acao, pin, chave, novoPin, dados, versao, nome }, res) {
  const lido = await ler(COFRE), cofre = lido && lido.corpo;

  if (acao === 'estado') return res.status(200).json({ existe: !!cofre });

  if (acao === 'criar') {
    if (cofre) return res.status(409).json({ erro: 'ja-existe' });
    if (!pin || String(pin).length < PIN_MIN) return res.status(400).json({ erro: 'pin-curto' });
    const sal = randomBytes(16).toString('hex'), nova = randomBytes(32).toString('hex');
    const agora = new Date().toISOString();
    const novo = { sal, hash: embaralhar(String(pin), sal), versao: 1, atualizadoEm: agora, dados: dados || {} };
    await gravar(COFRE, novo);
    await gravar(ACESSO, { aparelhos: [{ h: resumo(nova), em: agora }], erros: 0, ate: 0 });
    return res.status(200).json({ ok: true, versao: 1, dados: novo.dados, chave: nova });
  }

  if (!cofre) return res.status(404).json({ erro: 'sem-cofre' });

  /* ---------- quem está pedindo? ---------- */
  let chaveNova = null;
  if (acao !== 'entrar' && chave) {
    if (!await conferirChave(chave)) return res.status(401).json({ erro: 'aparelho' });
  } else {
    const r = await conferirPin(pin, cofre, acao === 'entrar');
    if (!r.ok) return res.status(r.status).json(r.corpo);
    chaveNova = r.chave;
  }
  const tudo = c => ({ ok: true, dados: c.dados, versao: c.versao, atualizadoEm: c.atualizadoEm });

  if (acao === 'entrar') return res.status(200).json({ ...tudo(cofre), chave: chaveNova, pinCurto: String(pin).length < PIN_MIN });
  if (acao === 'ler') return res.status(200).json(tudo(cofre));

  if (acao === 'salvar') {
    if (!dados || typeof dados !== 'object') return res.status(400).json({ erro: 'sem-dados' });
    const conflito = c => typeof versao === 'number' && versao !== c.versao;
    const responderConflito = c => res.status(409).json({ erro: 'conflito', versao: c.versao, dados: c.dados });
    if (conflito(cofre)) return responderConflito(cofre);
    const extra = await copiarAntes(cofre, dados);
    const r = await atualizar(COFRE, lido, c => conflito(c) ? null
      : { ...c, ...extra, dados, versao: (c.versao || 0) + 1, atualizadoEm: new Date().toISOString() });
    if (!r.novo) return responderConflito(r.atual.corpo);
    return res.status(200).json({ ok: true, versao: r.novo.versao, atualizadoEm: r.novo.atualizadoEm });
  }

  if (acao === 'copias')
    return res.status(200).json({ ok: true, copias: (cofre.copias || []).slice().sort((a, b) => a.em < b.em ? 1 : -1) });
  if (acao === 'copia') {
    if (!(cofre.copias || []).some(c => c.nome === nome)) return res.status(404).json({ erro: 'sem-copia' });
    const c = await ler(nome);
    if (!c) return res.status(404).json({ erro: 'sem-copia' });
    return res.status(200).json({ ok: true, em: c.corpo.em, dados: c.corpo.dados });
  }

  if (acao === 'trocar-pin') {
    if (!novoPin || String(novoPin).length < PIN_MIN) return res.status(400).json({ erro: 'pin-curto' });
    const sal = randomBytes(16).toString('hex'), nova = randomBytes(32).toString('hex');
    await atualizar(COFRE, lido, c => ({ ...c, sal, hash: embaralhar(String(novoPin), sal) }));
    /* os outros aparelhos precisam digitar o PIN novo */
    await gravar(ACESSO, { aparelhos: [{ h: resumo(nova), em: new Date().toISOString() }], erros: 0, ate: 0 });
    return res.status(200).json({ ok: true, chave: nova });
  }

  return res.status(400).json({ erro: 'acao' });
}
