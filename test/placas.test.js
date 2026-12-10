import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginaDePlacas, placasLivres } from '../lib/placas.js';

const local = (codigo, nome) => ({ codigo, reduzido: '1', nome });
const SALA = local('01.03.001', 'Assessoria');
const GAB = local('01.03.005', 'Gabinete');
const bem = (codigo, placa, localizacao, descricao = `Bem ${codigo}`) => ({ codigo, placa, localizacao, descricao });

test('bem sem placa não derruba a página e não vira código de barras', () => {
  const html = paginaDePlacas([bem('1', '', SALA, 'TERRENO'), bem('2', '101', SALA, 'MESA')], '01.03.001');
  assert.match(html, /MESA/);
  assert.doesNotMatch(html, /TERRENO/);
});

test('placas "sem cadastro" e "novas" nunca são placas que já existem na base', () => {
  const bens = ['777777', '900001', '900002'].map((p, i) => bem(String(i), p, SALA));
  const livres = placasLivres(bens, 4);
  assert.equal(livres.length, 4);
  for (const p of livres) assert.ok(!bens.some((b) => b.placa === p), `${p} já existe`);
});

test('separa o que deve dar verde, amarelo e as placas novas, e lista as unidades para escolher', () => {
  const html = paginaDePlacas([bem('1', '101', SALA, 'MESA'), bem('2', '201', GAB, 'ARMARIO')], '01.03.001');
  assert.match(html, /Devem dar verde/);
  assert.match(html, /Devem dar amarelo/);
  assert.match(html, /Placas novas em branco/);
  assert.match(html, /ARMARIO/, 'um bem de outra unidade');
  assert.match(html, /<option value="01.03.005"/);
  assert.match(html, /<option value="01.03.001" selected/);
});

test('sem base, a página explica o que fazer', () => {
  assert.match(paginaDePlacas([], null), /Envie o relatório de bens/);
});
