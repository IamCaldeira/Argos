import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { criarServidor } from '../lib/servidor.js';
import { gerarPdf } from './ficha.js';

const dir = mkdtempSync(join(tmpdir(), 'argos-srv-'));
const servers = [];
let pc, cel, token, app;
let cookie = '';
// Site e aplicativo usam o mesmo endereço. O site entra com a sessão de um operador;
// o aplicativo, com o token do aparelho.
const fetch = (url, opcoes = {}) =>
  globalThis.fetch(
    url,
    String(url).startsWith(pc) && !String(url).includes('/api/celular/')
      ? { ...opcoes, headers: { cookie, ...opcoes.headers } }
      : opcoes,
  );

const ouvir = (handler) =>
  new Promise((ok) => {
    const s = createServer(handler).listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`));
    servers.push(s);
  });
const json = (url, corpo, extra = {}) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...extra },
    body: JSON.stringify(corpo),
  });
const doCel = (caminho, opcoes = {}) =>
  fetch(`${cel}/api/celular${caminho}`, {
    ...opcoes,
    headers: { authorization: `Bearer ${token}`, ...opcoes.headers },
  });
const enviarPdf = (tipo, itens) =>
  gerarPdf(itens).then((corpo) =>
    fetch(`${pc}/api/base/previa?tipo=${tipo}`, {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: corpo,
    }),
  );
const A = { codigo: 1, placa: 101 };
const B = { codigo: 2, placa: 102 };

before(async () => {
  app = criarServidor({ dataDir: dir, chaveMestra: randomBytes(32), urlPublica: 'https://argos.exemplo.gov.br' });
  pc = cel = await ouvir(app.tratar);
  await app.contas.criar({
    nome: 'Operadora de Teste',
    login: 'operadora',
    perfil: 'operador',
    senha: 'senha-forte-123',
    trocarSenha: false,
  });
  const res = await json(`${pc}/api/sessao/entrar`, { login: 'operadora', senha: 'senha-forte-123' });
  assert.equal(res.status, 200);
  cookie = res.headers.get('set-cookie').split(';')[0];
  const cel1 = await json(`${cel}/api/celular/entrar`, {
    login: 'operadora',
    senha: 'senha-forte-123',
    aparelho: 'Celular de teste',
  });
  token = (await cel1.json()).token;
  assert.ok(token);
});
after(() => {
  servers.forEach((s) => s.close());
  app.fechar();
  rmSync(dir, { recursive: true, force: true });
});

test('envio do relatório: prévia, aplicar e painel', async () => {
  const previa = await (await enviarPdf('completo', [A, B])).json();
  assert.equal(previa.plano.novos, 2);
  assert.equal((await json(`${pc}/api/base/aplicar`, { token: previa.token })).status, 200);
  assert.equal((await json(`${pc}/api/base/aplicar`, { token: previa.token })).status, 400, 'a prévia só vale uma vez');
  const painel = await (await fetch(`${pc}/api/painel`)).json();
  assert.equal(painel.base.total, 2);
  assert.ok(!painel.pendencias.some((p) => p.id === 'relatorio-completo'), 'enviar o completo resolve o aviso');
});

test('PDF inválido é recusado com mensagem e a base fica intacta', async () => {
  const res = await fetch(`${pc}/api/base/previa?tipo=mensal`, {
    method: 'POST',
    headers: { 'content-type': 'application/pdf' },
    body: 'lixo',
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /PDF/);
  assert.equal((await (await fetch(`${pc}/api/painel`)).json()).base.total, 2);
});

test('o celular precisa do token e só recebe quando há inventário aberto', async () => {
  assert.equal((await fetch(`${cel}/api/celular/sincronizar`)).status, 401);
  assert.equal(
    (await fetch(`${cel}/api/celular/sincronizar`, { headers: { authorization: 'Bearer errada' } })).status,
    401,
  );
  assert.equal((await doCel('/sincronizar')).status, 409);
  const antigo = await fetch(`${cel}/api/sincronizar`);
  assert.equal(antigo.status, 410, 'aplicativo antigo é avisado para atualizar');
});

test('ciclo completo: inventário, sincronizar, enviar duas vezes, concluir e relatórios', async () => {
  const { id } = await (await json(`${pc}/api/inventarios`, { nome: 'Inventário 2027' })).json();
  assert.equal((await json(`${pc}/api/inventarios`, { nome: 'Outro' })).status, 400, 'só um inventário aberto');

  const sync = await (await doCel('/sincronizar')).json();
  assert.equal(sync.inventario.id, id);
  assert.equal(sync.bens.length, 2);

  const registros = {
    'L|tel1|01.03.001|101': {
      id: 'L|tel1|01.03.001|101',
      tipo: 'leitura',
      placa: '101',
      unidade: '01.03.001',
      aparelho: 'tel1',
      ts: 10,
      dupla: 'Ana e Bia',
    },
    'C|tel1|900': {
      id: 'C|tel1|900',
      tipo: 'cadastro',
      modo: 'novo',
      placa: '900',
      descricao: 'Ventilador',
      unidade: '01.03.001',
      aparelho: 'tel1',
      ts: 11,
      temFoto: true,
    },
  };
  const corpo = { inventario: id, registros, fotos: { 'C|tel1|900': Buffer.from('jpeg').toString('base64') } };
  assert.equal(
    (
      await doCel('/enviar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(corpo),
      })
    ).status,
    200,
  );
  await doCel('/enviar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  });

  assert.equal(Object.keys((await (await doCel('/sincronizar')).json()).registros).length, 2);
  await json(`${pc}/api/unidades`, { inventario: id, unidade: '01.03.001', situacao: 'concluida' });
  const painel = await (await fetch(`${pc}/api/painel`)).json();
  const unidade = painel.unidades.find((u) => u.codigo === '01.03.001');
  assert.deepEqual(
    [unidade.situacao, unidade.conferidos, unidade.naoEncontrados, unidade.novos],
    ['concluida', 1, 1, 1],
  );

  const xlsx = await fetch(`${pc}/api/inventarios/${id}/roteiro.xlsx`);
  assert.equal(xlsx.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(
    Buffer.from(await xlsx.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  // Lançamentos: marca um item do roteiro como lançado no sistema patrimonial.
  const lancUrl = `${pc}/api/inventarios/${id}/lancamentos`;
  const lanc = await (await fetch(lancUrl)).json();
  assert.ok(lanc.total > 0 && lanc.lancados === 0);
  const chave = lanc.itens[0].chave;
  const salvo = await (await json(lancUrl, { marcar: [chave] })).json();
  assert.equal(salvo.lancados, 1);
  assert.ok(salvo.itens.find((i) => i.chave === chave).lancado.quem);
  assert.equal((await json(lancUrl, { marcar: ['T|nao-existe|0'] })).status, 409);
  assert.equal((await (await json(lancUrl, { desmarcar: [chave] })).json()).lancados, 0);
  await json(lancUrl, { marcar: [chave] });

  for (const caminho of [`relatorio.pdf`, `roteiro.pdf`, `unidade/01.03.001.pdf`]) {
    const pdf = Buffer.from(await (await fetch(`${pc}/api/inventarios/${id}/${caminho}`)).arrayBuffer());
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF', caminho);
  }
  assert.equal((await fetch(`${pc}/api/inventarios/${id}/fotos/${encodeURIComponent('C|tel1|900')}`)).status, 200);

  assert.equal((await json(`${pc}/api/inventarios/${id}/encerrar`, {})).status, 200);
  const novo = await (await json(`${pc}/api/inventarios`, { nome: 'Inventário 2028' })).json();
  await json(`${pc}/api/unidades`, { inventario: novo.id, unidade: '01.03.001', situacao: 'concluida' });
  const comparacao = await (await fetch(`${pc}/api/comparar?a=${id}&b=${novo.id}`)).json();
  assert.deepEqual(comparacao.sumiram, ['1']);
});

test('arquivo reserva: o computador aceita o envio feito por arquivo', async () => {
  const inv = (await (await fetch(`${pc}/api/painel`)).json()).inventarioAberto;
  const registros = {
    'L|tel2|x|102': { id: 'L|tel2|x|102', tipo: 'leitura', placa: '102', unidade: 'x', aparelho: 'tel2', ts: 5 },
  };
  assert.equal((await json(`${pc}/api/importar-arquivo`, { inventario: inv.id, registros, fotos: {} })).status, 200);
  assert.equal((await json(`${pc}/api/importar-arquivo`, { inventario: 'inexistente', registros })).status, 404);
});

test('pareamento só mostra o endereço público (sem chave); formato inválido é recusado', async () => {
  const p = await (await fetch(`${pc}/api/pareamento`)).json();
  assert.equal(p.url, 'https://argos.exemplo.gov.br');
  assert.match(p.qr, /^data:image\/png/);
  assert.equal(p.chave, undefined);
  assert.equal(
    (
      await doCel('/enviar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ registros: { a: null } }),
      })
    ).status,
    400,
  );
});

test('segurança: token do celular não abre o site; Host desconhecido é recusado', async () => {
  const comToken = (caminho, opcoes = {}) =>
    globalThis.fetch(`${pc}${caminho}`, { ...opcoes, headers: { authorization: `Bearer ${token}` } });
  assert.equal((await comToken('/api/painel')).status, 401);
  assert.equal((await comToken('/api/base/previa', { method: 'POST' })).status, 401);
  assert.equal((await doCel('/painel')).status, 404);
  const status = await new Promise((ok) =>
    request(`${pc}/api/painel`, { headers: { host: 'malicioso.com' } }, (r) => {
      r.resume();
      ok(r.statusCode);
    }).end(),
  );
  assert.equal(status, 403);
});

test('página de placas de teste usa os bens reais da base', async () => {
  const res = await fetch(`${pc}/placas?unidade=01.03.001`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<svg/);
  assert.match(html, /CADEIRA|MESA/);
  assert.match(html, /Placas novas em branco/);
});

// Vários PDFs de uma vez: cada arquivo entra no mesmo lote, e a prévia vale para todos juntos.
const enviarAoLote = (tipo, itens, nome, lote = '') =>
  gerarPdf(itens).then((corpo) =>
    fetch(`${pc}/api/base/previa?tipo=${tipo}${lote ? `&lote=${lote}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/pdf', 'x-arquivo': encodeURIComponent(nome) },
      body: corpo,
    }).then((r) => r.json()),
  );
const X = { codigo: 701, placa: 7001, local: '70.01.001', nomeLocal: 'Sec 70' };
const Y = { codigo: 711, placa: 7101, local: '71.01.001', nomeLocal: 'Sec 71' };
const Z = { codigo: 712, placa: 7102, local: '71.01.001', nomeLocal: 'Sec 71' };

test('vários arquivos num lote: uma prévia só, e o completo dá baixa nas secretarias de todos', async () => {
  const um = await enviarAoLote('completo', [X], 'SEC 70.pdf');
  const dois = await enviarAoLote('completo', [Y], 'SEC 71.pdf', um.token);
  assert.equal(dois.token, um.token, 'o segundo arquivo entra no mesmo lote');
  assert.deepEqual(
    dois.arquivos.map((a) => [a.nome, a.total]),
    [
      ['SEC 70.pdf', 1],
      ['SEC 71.pdf', 1],
    ],
  );
  assert.equal(dois.plano.novos, 2);
  assert.equal((await json(`${pc}/api/base/aplicar`, { token: dois.token })).status, 200);

  // Agora o 71 vem com Z no lugar de Y: Y sai porque a secretaria 71 está no lote, mesmo vindo no 2º arquivo.
  const a = await enviarAoLote('completo', [X], 'SEC 70.pdf');
  const b = await enviarAoLote('completo', [Z], 'SEC 71.pdf', a.token);
  assert.equal(b.plano.baixas, 1);
  assert.equal(b.plano.exemploBaixas[0].codigo, '711');
  assert.equal(b.plano.baixas, 1, 'nenhuma baixa fora das secretarias 70 e 71');
});

test('lote: o mesmo bem em dois arquivos é avisado e conta uma vez; lote desconhecido é recusado', async () => {
  const a = await enviarAoLote('mensal', [X], 'um.pdf');
  const b = await enviarAoLote('mensal', [X, Z], 'dois.pdf', a.token);
  assert.equal(b.plano.total, 2);
  assert.deepEqual(b.repetidos, ['701']);
  const res = await gerarPdf([X]).then((corpo) =>
    fetch(`${pc}/api/base/previa?tipo=mensal&lote=naoexiste`, {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: corpo,
    }),
  );
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /expirou/);
});

test('versão do aplicativo: o celular confere sem login e baixa o APK publicado', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  assert.deepEqual(await (await fetch(`${cel}/api/celular/versao`)).json(), {}, 'nada publicado ainda');
  assert.equal((await fetch(`${cel}/app/Argos.apk`)).status, 404);

  mkdirSync(join(dir, 'app'), { recursive: true });
  writeFileSync(join(dir, 'app', 'Argos.apk'), 'PK-apk-de-teste');
  writeFileSync(join(dir, 'app', 'versao.json'), JSON.stringify({ versao: '1.2.0', codigo: 10200, tamanho: 15 }));
  const resposta = await fetch(`${cel}/api/celular/versao`);
  assert.equal(resposta.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await resposta.json(), { versao: '1.2.0', codigo: 10200, tamanho: 15, url: '/app/Argos.apk' });

  const apk = await fetch(`${cel}/app/Argos.apk`);
  assert.equal(apk.status, 200);
  assert.equal(apk.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(apk.headers.get('content-disposition'), /Argos-1\.2\.0\.apk/);
  assert.equal(await apk.text(), 'PK-apk-de-teste');

  writeFileSync(join(dir, 'app', 'versao.json'), '{ quebrado');
  assert.deepEqual(await (await fetch(`${cel}/api/celular/versao`)).json(), {}, 'arquivo inválido: sem aviso');
});
