import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { tabelasRoteiro, roteiroXlsx, roteiroPdf, unidadePdf } from '../lib/relatorios.js';
import { apurar, validarCadastro, indexar } from '../comum/regras.js';

const local = (codigo, reduzido, nome) => ({ codigo, reduzido, nome });
const SALA = local('01.03.001', '7', 'Assessoria');
const GAB = local('01.03.005', '9', 'Gabinete');
const bem = (codigo, placa, localizacao) => ({
  codigo,
  placa,
  localizacao,
  descricao: `CADEIRA ${codigo}`,
  estadoConservacao: 'BOM',
  classificacao: { codigo: '019.387', reduzido: '846', nome: 'Computador' },
  responsavel: 'Pessoa Ficticia',
});
const BENS = [bem('1', '101', SALA), bem('2', '102', SALA), bem('3', '201', GAB)];
const leitura = (placa, unidade) => ({
  id: `L|a|${unidade}|${placa}`,
  tipo: 'leitura',
  placa,
  unidade,
  aparelho: 'a',
  ts: 1,
  dupla: 'Ana e Bia',
});
const novo = validarCadastro(
  indexar(BENS),
  {},
  { tipo: 'novo', placa: '900', descricao: '=VENTILADOR', unidade: SALA.codigo, nf: '55' },
  'a',
  2,
);
const registros = Object.fromEntries(
  [
    leitura('101', SALA.codigo),
    leitura('201', SALA.codigo),
    novo,
    { id: `U|a|${SALA.codigo}`, tipo: 'unidade', unidade: SALA.codigo, situacao: 'concluida', aparelho: 'a', ts: 3 },
  ].map((r) => [r.id, r]),
);
const apuracao = apurar(BENS, registros);

async function texto(buffer) {
  const doc = await getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  let saida = '';
  for (let n = 1; n <= doc.numPages; n++)
    saida += (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(' ');
  return saida.replace(/\s+/g, ' ');
}

test('roteiro separa por ação e tem coluna "Lançado"', () => {
  const tabelas = tabelasRoteiro(apuracao);
  assert.deepEqual(
    tabelas.map((t) => t.nome),
    [
      'Transferências',
      'Cadastros novos',
      'Substituições',
      'Estado de conservação',
      'Não encontrados',
      'Reencontrados',
      'Verificar',
    ],
  );
  assert.ok(tabelas.slice(0, 6).every((t) => t.colunas.at(-1) === 'Lançado'));
  const [transferencia] = tabelas[0].linhas;
  assert.deepEqual(transferencia.slice(0, 5), [
    '3',
    '201',
    'CADEIRA 3',
    '9 · 01.03.005 Gabinete',
    '7 · 01.03.001 Assessoria',
  ]);
  assert.equal(tabelas[4].linhas[0][1], '102');
});

test('gera o roteiro em Excel e PDF', async () => {
  assert.equal((await roteiroXlsx(apuracao)).subarray(0, 2).toString(), 'PK');
  const pdf = await texto(await roteiroPdf(apuracao, 'Inventário 2027'));
  for (const trecho of [
    'Argos',
    'Prefeitura Municipal de Caldeira de Minas',
    'Inventário 2027',
    'Transferências',
    'CADEIRA 3',
    '=VENTILADOR',
  ])
    assert.ok(pdf.includes(trecho), trecho);
});

test('relatório da unidade traz o que veio de outra unidade e o termo para assinar', async () => {
  const pdf = await texto(await unidadePdf(apuracao, SALA.codigo, 'Inventário 2027', registros));
  for (const trecho of [
    'Assessoria',
    'Não encontrados',
    'De outra unidade',
    'Gabinete',
    'Termo de vistoria',
    'Responsável pela unidade',
    'Ana e Bia',
  ]) {
    assert.ok(pdf.includes(trecho), trecho);
  }
});

test('relatório da unidade traz as fotos da vistoria (item novo e bem em mau estado)', async () => {
  const foto = readFileSync(new URL('../marca/brasao-caldeira.png', import.meta.url));
  const ruim = { ...leitura('101', SALA.codigo), estado: 'PESSIMO', temFoto: true };
  const comFotos = { ...registros, [ruim.id]: ruim, [novo.id]: { ...novo, temFoto: true } };
  const ap = apurar(BENS, comFotos);
  const fotos = new Map([
    [ruim.id, foto],
    [novo.id, foto],
  ]);
  const pdf = await texto(await unidadePdf(ap, SALA.codigo, 'Inventário 2027', comFotos, fotos));
  for (const trecho of ['Fotos da vistoria', 'Estado: pessimo', 'Item novo', 'Termo de vistoria'])
    assert.ok(pdf.includes(trecho), trecho);
  const semFotos = await texto(await unidadePdf(ap, SALA.codigo, 'Inventário 2027', comFotos));
  assert.ok(!semFotos.includes('Fotos da vistoria'), 'sem arquivo de foto, a seção não aparece');
});
