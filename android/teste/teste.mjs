// Usa o aplicativo num Android simulado, como uma pessoa usaria, e confere cada passo.
import { execFileSync as ex } from 'node:child_process'; import fs from 'node:fs'; import https from 'node:https';
const P = 'app.kkengee.savings', S = process.env.SAIDA || 'saida'; fs.mkdirSync(S, { recursive: true });
const adb = (...a) => { try { return ex('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return 'ERRO ' + (e.stdout || '') + (e.stderr || e.message); } };
const sh = c => adb('shell', c), dorme = s => new Promise(f => setTimeout(f, s * 1000));
let nfoto = 0; const foto = nome => { const f = `${S}/${String(++nfoto).padStart(2, '0')}-${nome}.png`; try { fs.writeFileSync(f, ex('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); } catch (e) { console.log('sem foto', nome); } };
const R = []; const ok = (nome, c, extra = '') => { R.push(!!c); console.log((c ? 'OK   ' : 'RUIM ') + nome + (c ? '' : ' | ' + extra)); };
const pede = u => new Promise((f, e) => https.get({ host: '127.0.0.1', port: 8443, path: u, rejectUnauthorized: false }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => f(b)); }).on('error', e));
const ve = async () => JSON.parse(await pede('/_ve'));
/* conversa com a página por dentro */
let ws, n = 0; const espera = new Map();
async function ligar() {
  for (let i = 0; i < 40; i++) {
    const pid = sh(`pidof ${P}`).trim(); if (pid && !pid.startsWith('ERRO')) {
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
      try { const l = await (await fetch('http://127.0.0.1:9222/json')).json(); const pg = l.find(x => x.type === 'page' && x.url.startsWith('https://'));
        if (pg) { ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise((f, e) => { ws.onopen = f; ws.onerror = e; });
          ws.onmessage = m => { const d = JSON.parse(m.data); if (espera.has(d.id)) { espera.get(d.id)(d); espera.delete(d.id); } }; return true; } } catch (e) { }
    } await dorme(1);
  } return false;
}
const js = e => Promise.race([new Promise(f => { const id = ++n; espera.set(id, d => f(d.result?.exceptionDetails ? 'EXC ' + JSON.stringify(d.result.exceptionDetails).slice(0, 300) : d.result?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true, userGesture: true } })); }), dorme(20).then(() => 'DEMOROU')]);
const ate = async (e, seg = 20) => { for (let i = 0; i < seg * 2; i++) { if (await js(e) === true) return true; await dorme(.5); } return false; };
const tela = () => { sh('uiautomator dump /sdcard/u.xml >/dev/null 2>&1'); return sh('cat /sdcard/u.xml'); };
const tocar = (re) => { const x = tela(), m = x.match(new RegExp(`<node[^>]*(?:text|content-desc)="(?:${re})"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i')); if (!m) return false; sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); return true; };
const frente = () => sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity|ResumedActivity"').trim();
const abrir = async () => { sh(`am start -W -n ${P}/.MainActivity`); await dorme(3); };
const api = +sh('getprop ro.build.version.sdk'); console.log('Android', sh('getprop ro.build.version.release').trim(), 'API', api, '| WebView', (sh('dumpsys package com.google.android.webview | grep -m1 versionName') || '').trim());

const fim = setTimeout(() => { console.log('tempo esgotado'); foto('tempo-esgotado'); process.exit(1); }, 14 * 60000);
try {
  sh('settings put global window_animation_scale 0'); sh('settings put system screen_off_timeout 1800000'); adb('logcat', '-c');
  ok('instala', /Success/.test(adb('install', '-r', `${S}/teste.apk`)));
  await abrir(); await dorme(2); foto('conectar'); ok('abre na tela de conexão', /Onde fica o seu site/.test(tela()), tela().slice(0, 300));
  tocar('seu-site.vercel.app') || tocar(''); sh('input text nao-existe.exemplo-kkengee.app'); sh('input keyevent 66'); await dorme(6); ok('endereço errado avisa', /Não (achei|consegui)/.test(tela())); foto('endereco-errado');
  sh('input keyevent 123'); for (let i = 0; i < 45; i++) sh('input keyevent 67'); sh('input text https://10.0.2.2:8443/qualquer'); sh('input keyevent 66'); await dorme(6);
  if (api >= 33) { let p = false; for (let i = 0; i < 8 && !p; i++) { p = /notifica/i.test(tela()); if (!p) await dorme(2); } ok('pede permissão de notificação', p); foto('permissao'); for (let i = 0; i < 5; i++) { await dorme(1); tocar('Permitir|Allow'); await dorme(1.5); if (/granted=true/.test(sh(`dumpsys package ${P} | grep POST_NOTIFICATIONS`))) break; } ok('permissão concedida', /granted=true/.test(sh(`dumpsys package ${P} | grep POST_NOTIFICATIONS`))); }
  ok('página abriu', await ligar()); ok('ponte com o celular', await js('!!window.AppAndroid && AppAndroid.site()') === '10.0.2.2:8443'); foto('criar-pin');
  ok('pede para criar o PIN', await ate("document.querySelector('#veu').classList.contains('ver')"));
  await js("document.querySelector('#cofrePin').value='123456';document.querySelector('#cofrePin2').value='123456';document.querySelector('#cofreOk').click()");
  ok('cria o cofre no site', await ate("document.querySelector('#txtSinc').textContent==='tudo salvo'"));
  await js(`(()=>{const c=estado.contas.find(x=>x.tipo==='cartao'),k=estado.categorias;Object.assign(c,{nome:'Nubank',fecha:3,vence:10});const cc=estado.contas.find(x=>x.tipo==='conta');
    estado.gastos.push(marca({id:'g1',data:isoDia(doN(nHoje()).ano,doN(nHoje()).mes,1),valor:812.4,contaId:c.id,categoriaId:k[1].id,parcelas:1,descricao:'Mercado'}));
    estado.fixos.push(marca({id:'f1',nome:'Aluguel',valor:1500,dia:28,categoriaId:k[0].id,contaId:cc.id,inicio:hoje().slice(0,7)}));estado.saldosAtuais[cc.id]=marca({valor:7120.44,em:hoje()});
    const m=doN(nHoje());mudarPlano(m.ano,m.mes,p=>{p.limites[k[0].id]=1800;p.limites[k[1].id]=900;p.renda=6000;p.guardar=1200});gerarFixos();agendarSalvar();montarAnos();desenharTudo()})()`);
  ok('salva no site', await ate("document.querySelector('#txtSinc').textContent==='tudo salvo'")); await dorme(2); ok('dados chegaram ao site', (await ve()).cofre?.dados?.gastos?.length === 2);
  foto('inicio'); await js("irTela('plano')"); await dorme(1.5); foto('plano');
  ok('fonte do tema carregou', await js("document.fonts.load('700 20px \"Plus Jakarta Sans\"').then(x=>x.length>0)") === true, 'sem internet no emulador?');
  /* botão voltar */
  await js('folhaGasto(null)'); await dorme(1.5); foto('novo-gasto'); sh('input keyevent 4'); await dorme(1); if (await js("$('folha').classList.contains('ver')")) { sh('input keyevent 4'); await dorme(1); }
  ok('voltar fecha a folha', await js("$('folha').classList.contains('ver')") === false); sh('input keyevent 4'); await dorme(1); ok('voltar vai ao Início', await js('telaAtual') === 'painel');
  sh('input keyevent 4'); await dorme(2); ok('voltar no Início sai do app', !frente().includes(P), frente());
  await abrir(); ok('volta de onde estava', await js('telaAtual') === 'painel');
  /* sair logo depois de lançar */
  await js("estado.gastos.push(marca({id:'g2',data:hoje(),valor:5,contaId:estado.contas[1].id,categoriaId:estado.categorias[1].id,parcelas:1,descricao:'cafe'}));agendarSalvar();1"); sh('input keyevent 3'); await dorme(4); ok('sair logo depois não perde o gasto', (await ve()).cofre.dados.gastos.some(g => g.id === 'g2')); await abrir();
  /* confirmação, salvar e escolher arquivo */
  js("setTimeout(()=>{window.__r=confirm('Apagar o gasto?')},50)"); await dorme(2.5); foto('confirmar'); ok('pergunta sem endereço de site', /Apagar o gasto/.test(tela()) && !/10\.0\.2\.2/.test(tela())); tocar('Sim'); await dorme(1); ok('resposta Sim', await js('window.__r') === true);
  await js("irTela('mais');$('btnBaixarJson').click()"); await dorme(4); foto('salvar'); ok('abre a tela de salvar', /documentsui/.test(frente()), frente()); tocar('Salvar|Save'); await dorme(4); ok('arquivo salvo', /kkengees-savings-.*json/.test(sh('find /sdcard/ -name "kkengees-savings*"')), frente()); if (/documentsui/.test(frente())) { sh('input keyevent 4'); await dorme(1); }
  await abrir(); await js("$('arqRestaurar').click()"); await dorme(4); ok('abre a escolha de arquivo', /documentsui/.test(frente()), frente()); foto('escolher'); sh('input keyevent 4'); await dorme(1); if (/documentsui/.test(frente())) { sh('input keyevent 4'); await dorme(1); } await abrir();
  await js("document.querySelector('#acoesApp').scrollIntoView({block:'center'})"); await dorme(1); foto('mais');
  /* notificações */
  ok('agenda montada', +(await js('montarAgenda().length')) >= 3); ok('alarme marcado', sh('dumpsys alarm').includes(P));
  await js("AppAndroid.agendar(JSON.stringify([{id:'x1',quando:Date.now()+6000,titulo:'Nubank vence amanhã',texto:'Fatura de R$ 812,40. Já pagou? Marque no app.',abrir:'plano',figura:'fatura'}]))"); sh('input keyevent 3');
  let veio = false; for (let i = 0; i < 40 && !veio; i++) { await dorme(3); veio = /Nubank vence amanh/.test(sh('dumpsys notification --noredact')); } ok('notificação chega com o app fechado', veio);
  sh('cmd statusbar expand-notifications'); await dorme(2); foto('notificacao'); ok('toque abre o Plano', tocar('Nubank vence amanh[^"]*')); await dorme(3); ok('no Plano', await js('telaAtual') === 'plano', await js('telaAtual')); foto('abriu-plano');
  /* reinício do celular */
  await js("AppAndroid.agendar(JSON.stringify([{id:'x2',quando:Date.now()+86400000,titulo:'a',texto:'b',abrir:'plano',figura:'fixos'}]))"); await dorme(1); const r0 = adb('root'); await dorme(4); adb('wait-for-device');
  sh(`am kill ${P}`); console.log('   reinício:', sh(`am broadcast -a android.intent.action.BOOT_COMPLETED -p ${P}`).trim().split('\n').pop()); await dorme(2); ok('alarme volta depois de reiniciar', new RegExp(P).test(sh('dumpsys alarm')));
  /* sem internet */
  sh('svc wifi disable'); sh('svc data disable'); await dorme(3); sh(`am force-stop ${P}`); await abrir(); ok('abre sem internet', await ligar()); ok('com os dados', await ate('estado.gastos.length===3')); await dorme(2); foto('sem-internet'); ok('avisa que está só no aparelho', await js("$('txtSinc').textContent") === 'só neste aparelho', await js("$('txtSinc').textContent"));
  await js("estado.gastos.push(marca({id:'g3',data:hoje(),valor:7,contaId:estado.contas[1].id,categoriaId:estado.categorias[1].id,parcelas:1,descricao:'offline'}));agendarSalvar();1");
  sh('svc wifi enable'); sh('svc data enable'); await dorme(10); sh('input keyevent 3'); await dorme(1); await abrir(); ok('voltou a internet: envia sozinho', await ate("$('txtSinc').textContent==='tudo salvo'", 30)); await dorme(2); ok('gasto feito sem internet chegou', (await ve()).cofre.dados.gastos.some(g => g.id === 'g3'));
  /* página nova publicada no site */
  ok('versão da página', await js("document.querySelector('meta[name=app-versao]').content") !== '2099010101'); await pede('/_nova'); sh(`am force-stop ${P}`); await abrir(); await dorme(5); sh(`am force-stop ${P}`); await abrir(); await ligar(); ok('usa a página nova do site', await js("document.querySelector('meta[name=app-versao]').content") === '2099010101'); ok('sem pedir PIN de novo', await ate("$('txtSinc').textContent==='tudo salvo'")); foto('pagina-nova');
  const log = adb('logcat', '-d'); fs.writeFileSync(`${S}/registro.txt`, log.split('\n').filter(l => /kkengee|AndroidRuntime|chromium/i.test(l)).slice(-400).join('\n'));
  ok('nenhuma queda', !/FATAL EXCEPTION[\s\S]{0,300}kkengee/.test(log)); ok('nenhum erro na página', !/chromium.*Uncaught/.test(log), (log.match(/.*chromium.*Uncaught.*/) || [''])[0]);
  ok('só /api/dados foi pedido ao site', (await ve()).pedidos.every(p => /^(POST \/api\/dados|GET \/( |$)|GET \/_)/.test(p)), JSON.stringify((await ve()).pedidos.slice(0, 20)));
} catch (e) { console.log('PAROU', e); foto('parou'); R.push(false); }
clearTimeout(fim); console.log(`${R.filter(Boolean).length} de ${R.length} ok`); process.exit(R.every(Boolean) ? 0 : 1);
