import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItem, linesFromItems } from '../lib/pdf.js';

// Mesmo layout da ficha do sistema patrimonial (nome do responsável é fictício).
const PAGE = [
  'Prefeitura Municipal de Caldeira de Minas Pag: 00001',
  'Itens por Placa - Completa - Patrimonial',
  'Codigo........:00065354-CPU ATX',
  'Placa.........: 000000010991',
  'Agregado a....: -',
  'Descricao.....:CPU ATX',
  'Unidade Gestora:0000-PREFEITURA MUNICIPAL DE CALDEIRA DE MINAS',
  'Localizacao....:00000009',
  '01.03.002-Assessoria de Projetos, Conv e Prest. C.',
  'Responsavel....:Fulana de Tal',
  'Classificacao..:00000846',
  '019.387-Computador',
  'Fornecedor.....:04035-PREFEITURA MUNICIPAL DE CALDEIRA DE MINAS-MG',
  'Data de Aquisicao......:27/07/2017',
  'Tipo de Aquisicao......:0001-Compra',
  'Valor de Aquisicao.....:1.500,00 NF..:',
  'Estado de Conservacao..:0002-BOM',
  'Valor Atual............:583,57',
  'Codigo Contabil........:00000964 Convenio..:0001',
  'Licitacao..............:',
  'Empenho: Data Numero/Ano Valor',
  'Modelo.................:',
  'Marca..................:',
  'Numero de Serie........:',
  'PP - Emissao: 08/12/2026 as 17h12min - Duracao: 0h00m00seg (11)',
];

test('extrai código, placa e descrição sem zeros à esquerda', () => {
  const item = parseItem(PAGE);
  assert.equal(item.codigo, '65354');
  assert.equal(item.placa, '10991');
  assert.equal(item.descricao, 'CPU ATX');
});

test('separa código completo, código reduzido e nome de localização e classificação', () => {
  const item = parseItem(PAGE);
  assert.deepEqual(item.localizacao, {
    codigo: '01.03.002',
    reduzido: '9',
    nome: 'Assessoria de Projetos, Conv e Prest. C.',
  });
  assert.deepEqual(item.classificacao, { codigo: '019.387', reduzido: '846', nome: 'Computador' });
});

test('separa código e nome do fornecedor', () => {
  assert.deepEqual(parseItem(PAGE).fornecedor, { codigo: '4035', nome: 'PREFEITURA MUNICIPAL DE CALDEIRA DE MINAS-MG' });
});

test('extrai os demais campos, deixando vazio o que não foi preenchido', () => {
  const item = parseItem(PAGE);
  assert.equal(item.dataAquisicao, '27/07/2017');
  assert.equal(item.valorAquisicao, '1.500,00');
  assert.equal(item.valorAtual, '583,57');
  assert.equal(item.estadoConservacao, 'BOM');
  assert.equal(item.nf, '');
  assert.equal(item.agregado, '');
  assert.equal(item.numeroSerie, '');
});

test('descrição em várias linhas é juntada, mesmo contendo dois-pontos', () => {
  const lines = PAGE.flatMap((l) =>
    l.startsWith('Descricao') ? ['Descricao.....:MESA EM MDF', 'COR: BRANCA, 2 GAVETAS'] : [l],
  );
  assert.equal(parseItem(lines).descricao, 'MESA EM MDF COR: BRANCA, 2 GAVETAS');
});

test('NF preenchida é separada do valor', () => {
  const lines = PAGE.map((l) => l.replace('NF..:', 'NF..:000123'));
  const item = parseItem(lines);
  assert.equal(item.nf, '000123');
  assert.equal(item.valorAquisicao, '1.500,00');
});

test('página sem placa gera erro em vez de dados vazios', () => {
  assert.throws(() => parseItem(['Outro relatório qualquer']), /ficha/i);
});

// Trecho de texto como o PDF entrega: fonte de largura fixa (7,2 por caractere).
const piece = (x, y, str) => ({ str, width: str.length * 7.2, transform: [12, 0, 0, 12, x, y] });

test('palavra cortada na margem é juntada sem espaço', () => {
  const lines = linesFromItems([
    piece(1, 715, 'Descricao.....:FIAT/MOBI LIKE - 2026/2027 - BRANCO - PLACA: UOR0B43 - RENA'),
    piece(109, 702, 'VAM: 01511135899 - No DO MOTOR: 463579069874120 - No DO'),
    piece(505, 702, ' '),
    piece(512.2, 702, 'CHA'),
    piece(109, 690, 'SSI: 9BD341AGWVYD36206'),
  ]);
  assert.deepEqual(lines, [
    'Descricao.....:FIAT/MOBI LIKE - 2026/2027 - BRANCO - PLACA: UOR0B43 - RENAVAM: 01511135899 - No DO MOTOR: 463579069874120 - No DO CHASSI: 9BD341AGWVYD36206',
  ]);
});

test('linha que termina antes da margem continua separada', () => {
  const lines = linesFromItems([piece(1, 715, 'Descricao.....:MESA EM MDF'), piece(109, 702, 'COR BRANCA')]);
  assert.deepEqual(lines, ['Descricao.....:MESA EM MDF', 'COR BRANCA']);
});

test('linha cheia seguida de espaço não gruda as palavras', () => {
  const full = 'Descricao.....:'.padEnd(74, 'A');
  const lines = linesFromItems([piece(1, 715, full), piece(116.2, 702, 'GAVETAS')]);
  assert.deepEqual(lines, [full, 'GAVETAS']);
});

test('extrai os empenhos', () => {
  const lines = PAGE.flatMap((l) => (l.startsWith('Empenho') ? [l, '15/08/2026 6770/2026 79.890,00'] : [l]));
  assert.deepEqual(parseItem(lines).empenhos, [{ data: '15/08/2026', numero: '6770/2026', valor: '79.890,00' }]);
  assert.deepEqual(parseItem(PAGE).empenhos, []);
});

test('o número de convênio é o campo Convênio/Recurso Financeiro', () => {
  const item = parseItem(PAGE);
  assert.equal(item.convenioRecursoFinanceiro, '1');
  assert.equal('convenio' in item, false);
});

// Imóveis e alguns equipamentos vêm do sistema patrimonial sem placa (ADMINISTRAÇÃO, SAÚDE, EDUCAÇÃO...).
test('aceita bem sem placa, com a placa vazia', () => {
  const item = parseItem(PAGE.map((l) => (l.startsWith('Placa') ? 'Placa.........:' : l)));
  assert.equal(item.codigo, '65354');
  assert.equal(item.placa, '');
});

test('página sem o campo Placa continua sendo recusada', () => {
  assert.throws(() => parseItem(PAGE.filter((l) => !l.startsWith('Placa'))), /não é uma ficha/);
});
