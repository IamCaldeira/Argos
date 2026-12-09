import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from '../lib/servidor.js';
import { gerarPdf } from './ficha.js';

const dir = mkdtempSync(join(tmpdir(), 'argos-srv-'));
const servers = [];
let pc, cel, chave, app;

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
  fetch(`${cel}${caminho}`, { ...opcoes, headers: { authorization: `Bearer ${chave}`, ...opcoes.headers } });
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
  app = criarServidor({ dataDir: dir, urlsCelular: () => ['http://192.168.0.10:3444'] });
  chave = app.chave;
  pc = await ouvir(app.pc);
  cel = await ouvir(app.celular);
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

test('o celular precisa da chave e só recebe quando há inventário aberto', async () => {
  assert.equal((await fetch(`${cel}/api/sincronizar`)).status, 401);
  assert.equal((await fetch(`${cel}/api/sincronizar`, { headers: { authorization: 'Bearer errada' } })).status, 401);
  assert.equal((await doCel('/api/sincronizar')).status, 409);
});

test('ciclo completo: inventário, sincronizar, enviar duas vezes, concluir e relatórios', async () => {
  const { id } = await (await json(`${pc}/api/inventarios`, { nome: 'Inventário 2027' })).json();
  assert.equal((await json(`${pc}/api/inventarios`, { nome: 'Outro' })).status, 400, 'só um inventário aberto');

  const sync = await (await doCel('/api/sincronizar')).json();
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
      await doCel('/api/enviar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(corpo),
      })
    ).status,
    200,
  );
  await doCel('/api/enviar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  });

  assert.equal(Object.keys((await (await doCel('/api/sincronizar')).json()).registros).length, 2);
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
  for (const caminho of [`roteiro.pdf`, `unidade/01.03.001.pdf`]) {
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

test('pareamento devolve QR com endereço e chave; formato inválido é recusado', async () => {
  const p = await (await fetch(`${pc}/api/pareamento`)).json();
  assert.equal(p.chave, chave);
  assert.match(p.links[0].qr, /^data:image\/png/);
  assert.equal(
    (
      await doCel('/api/enviar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ registros: { a: null } }),
      })
    ).status,
    400,
  );
});

test('segurança: celular não alcança funções do computador; computador recusa outros hosts', async () => {
  assert.equal((await doCel('/api/painel')).status, 404);
  assert.equal((await doCel('/api/base/previa', { method: 'POST' })).status, 404);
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
  assert.match(html, /Placa nova em branco/);
});
