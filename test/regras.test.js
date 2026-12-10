import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexar, classificar, validarCadastro, juntar, apurar, comparar, ehNaoEncontrados } from '../comum/regras.js';

const local = (codigo, nome) => ({ codigo, reduzido: codigo.slice(-1), nome });
const SALA = local('01.03.001', 'Assessoria');
const GAB = local('01.03.005', 'Gabinete');
const NE = local('01.03.010', 'Nao Emcontrados - Gabinete');
const bem = (codigo, placa, localizacao, extra = {}) => ({
  codigo,
  placa,
  localizacao,
  descricao: `Bem ${codigo}`,
  estadoConservacao: 'BOM',
  classificacao: { codigo: '019.387', reduzido: '846', nome: 'Computador' },
  ...extra,
});
const BENS = [
  bem('1', '101', SALA),
  bem('2', '102', SALA),
  bem('3', '103', SALA),
  bem('4', '201', GAB),
  bem('5', '301', NE),
];
const idx = indexar(BENS);

let relogio = 0;
const leitura = (placa, unidade, extra = {}) => {
  const aparelho = extra.aparelho ?? 'a';
  return {
    id: `L|${aparelho}|${unidade}|${placa}`,
    tipo: 'leitura',
    placa,
    unidade,
    aparelho,
    ts: ++relogio,
    ...extra,
  };
};
const situacaoUnidade = (unidade, situacao, aparelho = 'a') => ({
  id: `U|${aparelho}|${unidade}`,
  tipo: 'unidade',
  unidade,
  situacao,
  aparelho,
  ts: ++relogio,
});
const como = (...lista) => Object.fromEntries(lista.map((r) => [r.id, r]));
const cadastro = (dados, registros = {}) =>
  validarCadastro(idx, registros, { unidade: SALA.codigo, descricao: 'x', ...dados }, 'a', ++relogio);

test('reconhece as localizações "Não Encontrados", com o erro de digitação do sistema', () => {
  assert.ok(ehNaoEncontrados('Nao Emcontrados - Gabinete'));
  assert.ok(ehNaoEncontrados('NÃO ENCONTRADOS - Dep Informatica'));
  assert.ok(!ehNaoEncontrados('Gabinete do Prefeito'));
});

test('classifica a placa lida na unidade', () => {
  const ver = (placa) => classificar(idx, {}, SALA.codigo, placa);
  assert.deepEqual([ver('000101').cor, ver('000101').situacao], ['verde', 'conferido']);
  assert.deepEqual([ver('201').cor, ver('201').situacao], ['amarelo', 'outra-unidade']);
  assert.match(ver('201').detalhe, /Gabinete/);
  assert.deepEqual([ver('301').cor, ver('301').situacao], ['verde', 'reencontrado']);
  assert.deepEqual([ver('999').cor, ver('999').situacao], ['amarelo', 'sem-cadastro']);
  assert.equal(
    classificar(indexar([bem('9', '9', SALA, { baixado: true })]), {}, SALA.codigo, '9').situacao,
    'baixado',
  );
});

test('cadastro exige placa nova, descrição e, na substituição, o bem antigo', () => {
  assert.throws(() => cadastro({ tipo: 'novo', placa: '' }), /placa/i);
  assert.throws(() => cadastro({ tipo: 'novo', placa: '900', descricao: ' ' }), /descrição/i);
  assert.throws(() => cadastro({ tipo: 'novo', placa: '101' }), /já consta/i);
  assert.throws(() => cadastro({ tipo: 'substituido', placa: '900' }), /antigo/i);
  const primeiro = cadastro({ tipo: 'substituido', placa: '900', codigoAntigo: '1' });
  assert.throws(() => cadastro({ tipo: 'novo', placa: '900' }, como(primeiro)), /já foi cadastrada/i);
  assert.throws(
    () => cadastro({ tipo: 'substituido', placa: '901', codigoAntigo: '1' }, como(primeiro)),
    /já foi substituíd/i,
  );
  assert.equal(classificar(idx, como(primeiro), SALA.codigo, '900').cor, 'verde');
  assert.equal(classificar(idx, como(primeiro), SALA.codigo, '101').situacao, 'antiga');
});

test('juntar mantém o registro mais recente e não duplica', () => {
  const l = leitura('101', SALA.codigo);
  assert.equal(Object.keys(juntar(como(l), como(l))).length, 1);
  const removida = { ...l, removido: true, ts: l.ts + 100 };
  assert.equal(juntar(como(removida), como(l))[l.id].removido, true);
});

test('não encontrado só vale com a unidade concluída', () => {
  const r = apurar(BENS, como(leitura('101', SALA.codigo)));
  const u = r.unidades.get(SALA.codigo);
  assert.equal(u.situacao, 'andamento');
  assert.equal(u.pendentes.length, 2);
  assert.equal(r.roteiro.naoEncontrados.length, 0);

  const fim = apurar(BENS, como(leitura('101', SALA.codigo), situacaoUnidade(SALA.codigo, 'concluida')));
  assert.equal(fim.unidades.get(SALA.codigo).situacao, 'concluida');
  assert.deepEqual(
    fim.roteiro.naoEncontrados.map((n) => n.bem.codigo),
    ['2', '3'],
  );
  assert.equal(fim.roteiro.naoEncontrados[0].destino.codigo, NE.codigo);
});

test('bem lido em outra unidade vira transferência, nunca "não encontrado"', () => {
  const r = apurar(BENS, como(leitura('102', GAB.codigo), situacaoUnidade(SALA.codigo, 'concluida')));
  assert.deepEqual(
    r.roteiro.naoEncontrados.map((n) => n.bem.codigo),
    ['1', '3'],
  );
  const [t] = r.roteiro.transferencias;
  assert.deepEqual([t.bem.codigo, t.de.codigo, t.para.codigo], ['2', SALA.codigo, GAB.codigo]);
  assert.equal(r.unidades.get(SALA.codigo).saiu.length, 1);
  assert.equal(r.unidades.get(GAB.codigo).vieram.length, 1);
});

test('reencontrados, estado alterado, placa sem cadastro e cadastros entram no roteiro', () => {
  const registros = como(
    leitura('301', SALA.codigo),
    leitura('101', SALA.codigo, { estado: 'REGULAR' }),
    leitura('777', SALA.codigo),
    cadastro({ tipo: 'novo', placa: '900' }),
    cadastro({ tipo: 'substituido', placa: '901', codigoAntigo: '4' }),
  );
  const { roteiro } = apurar(BENS, registros);
  assert.equal(roteiro.reencontrados[0].bem.codigo, '5');
  assert.deepEqual([roteiro.estados[0].antigo, roteiro.estados[0].novo], ['BOM', 'REGULAR']);
  assert.equal(roteiro.semCadastro[0].placa, '777');
  assert.equal(roteiro.cadastros[0].placa, '900');
  assert.equal(roteiro.substituicoes[0].bem.codigo, '4');
  // o bem 4 era do Gabinete e foi substituído na Assessoria: também é transferência
  assert.equal(roteiro.transferencias[0].bem.codigo, '4');
});

test('duas duplas: unidade fica aguardando o computador concluir', () => {
  const duas = como(
    leitura('101', SALA.codigo),
    leitura('102', SALA.codigo, { aparelho: 'b' }),
    situacaoUnidade(SALA.codigo, 'concluida', 'a'),
    situacaoUnidade(SALA.codigo, 'concluida', 'b'),
  );
  assert.equal(apurar(BENS, duas).unidades.get(SALA.codigo).situacao, 'aguardando');
  const comPc = juntar(duas, como(situacaoUnidade(SALA.codigo, 'concluida', 'pc')));
  assert.equal(apurar(BENS, comPc).unidades.get(SALA.codigo).situacao, 'concluida');
  const parte = como(situacaoUnidade(SALA.codigo, 'parte', 'a'));
  assert.equal(apurar(BENS, parte).unidades.get(SALA.codigo).situacao, 'aguardando');
});

test('conflitos entre duplas são apontados', () => {
  const a = cadastro({ tipo: 'substituido', placa: '900', codigoAntigo: '1' });
  const b = { ...cadastro({ tipo: 'novo', placa: '900' }), id: 'C|b|900', aparelho: 'b' };
  const c = { ...cadastro({ tipo: 'substituido', placa: '901', codigoAntigo: '1' }), id: 'C|b|901', aparelho: 'b' };
  const { conflitos, roteiro } = apurar(BENS, como(a, b, c));
  assert.equal(conflitos.length, 2);
  assert.equal(roteiro.substituicoes.length, 1);
});

test('compara dois inventários', () => {
  const fechado = (...l) => apurar(BENS, como(...l, situacaoUnidade(SALA.codigo, 'concluida'))).situacoes;
  const dif = comparar(fechado(leitura('101', SALA.codigo)), fechado(leitura('102', SALA.codigo)));
  assert.deepEqual(dif.recuperados, ['2']);
  assert.deepEqual(dif.sumiram, ['1']);
});

test('bem sem placa não entra no índice por placa nem confere com leitura vazia', () => {
  const indice = indexar([...BENS, bem('8', '', SALA), bem('9', '', GAB)]);
  assert.equal(indice.porPlaca.has(''), false);
  assert.equal(indice.porCodigo.get('8').placa, '');
});

test('placa repetida na base vira conflito e a leitura vale para os dois bens', () => {
  const bens = [...BENS, bem('7', '101', SALA)];
  const ap = apurar(bens, { l: leitura('101', SALA.codigo) });
  assert.ok(ap.conflitos.some((c) => c.aviso.includes('101') && c.aviso.includes('mais de um bem') && c.oQueFazer));
  assert.equal(ap.situacoes['1'].situacao, 'conferido');
  assert.equal(ap.situacoes['7'].situacao, 'conferido');
});
