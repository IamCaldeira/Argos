// Partes do aplicativo do celular que não dependem do aparelho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidatosDePlaca } from '../app/src/texto.js';
import { resumoDoDia } from '../app/src/resumo.js';
import { criarPin, conferirPin, esperaAposErros } from '../app/src/pin.js';
import { indexar } from '../comum/regras.js';

test('OCR: tira o número da placa do texto lido, mesmo com prefixo, pontos e letras trocadas', () => {
  const naBase = new Set(['12345']);
  const lista = candidatosDePlaca(['PREFEITURA DE CALDEIRA DE MINAS', 'PATRIMÔNIO', 'PMC 012.345'], (p) => naBase.has(p));
  assert.equal(lista[0].placa, '12345');
  assert.equal(lista[0].naBase, true);
  assert.ok(!lista.some((c) => c.placa === 'PATRIMONIO'), 'palavra sem número não é placa');
  assert.equal(candidatosDePlaca(['0I2 345'])[0].placa, '12345', 'I lido no lugar de 1');
  assert.equal(candidatosDePlaca(['Nº 7O81'])[0].placa, '7081', 'O lido no lugar de 0');
  assert.deepEqual(candidatosDePlaca(['SALA DE REUNIÕES']), []);
  const prefere = candidatosDePlaca(['99', '4521', '45210'], (p) => p === '4521');
  assert.equal(prefere[0].placa, '4521', 'a que existe na base vem primeiro');
});

test('resumo do dia conta só o que este celular fez hoje', () => {
  const local = (codigo, nome) => ({ codigo, nome, reduzido: '' });
  const SALA = local('01', 'Sala');
  const GAB = local('02', 'Gabinete');
  const bem = (codigo, placa, l) => ({
    codigo,
    placa,
    descricao: `Bem ${codigo}`,
    localizacao: l,
    estadoConservacao: 'BOM',
    classificacao: { codigo: '1', nome: 'X' },
  });
  const indice = indexar([bem('1', '101', SALA), bem('2', '102', SALA), bem('3', '201', GAB)]);
  const hoje = Date.UTC(2026, 11, 11, 12);
  const desde = hoje - 3600_000;
  const r = (id, extra) => ({ id, aparelho: 'eu', ts: hoje, ...extra });
  const registros = Object.fromEntries(
    [
      r('L1', { tipo: 'leitura', placa: '101', unidade: '01', estado: 'PESSIMO', temFoto: true }),
      r('L2', { tipo: 'leitura', placa: '201', unidade: '01', manual: true }),
      r('L3', { tipo: 'leitura', placa: '999', unidade: '01' }),
      r('L4', { tipo: 'leitura', placa: '102', unidade: '01', removido: true }),
      r('L5', { tipo: 'leitura', placa: '102', unidade: '01', lidoEm: desde - 1 }), // lido ontem, estado mudado hoje
      r('L6', { tipo: 'leitura', placa: '201', unidade: '02', aparelho: 'outro' }),
      r('C1', { tipo: 'cadastro', placa: '900', unidade: '01', temFoto: true }),
      r('C2', { tipo: 'cadastro', placa: '901', unidade: '01', codigoAntigo: '2', temFoto: true }),
      r('U1', { tipo: 'unidade', unidade: '01', situacao: 'concluida' }),
    ].map((x) => [x.id, x]),
  );
  const resumo = resumoDoDia(registros, { indice, aparelho: 'eu', desde, locais: indice.locais });
  assert.equal(resumo.leituras, 3);
  assert.equal(resumo.conferidos, 1);
  assert.equal(resumo.outraUnidade, 1);
  assert.equal(resumo.semCadastro, 1);
  assert.equal(resumo.novos, 1);
  assert.equal(resumo.substituidas, 1);
  assert.equal(resumo.estados, 1);
  assert.equal(resumo.fotos, 3);
  assert.equal(resumo.digitadas, 1);
  assert.equal(resumo.concluidas, 1);
  assert.deepEqual(
    resumo.unidades.map((u) => [u.codigo, u.nome, u.leituras, u.cadastros, u.situacao]),
    [['01', 'Sala', 3, 2, 'concluida']],
  );
  assert.equal(resumoDoDia({}, { indice, aparelho: 'eu' }).inicio, null);
});

test('PIN: guarda só o resumo, confere e espera cada vez mais depois de errar', async () => {
  const guardado = await criarPin('482915');
  assert.ok(!JSON.stringify(guardado).includes('482915'));
  assert.equal(await conferirPin('482915', guardado), true);
  assert.equal(await conferirPin('482916', guardado), false);
  assert.equal(await conferirPin('abc', guardado), false);
  assert.equal(await conferirPin('482915', null), false);
  await assert.rejects(criarPin('12'), /4 a 8/);
  assert.notEqual((await criarPin('482915')).sal, guardado.sal, 'sal novo a cada PIN');
  assert.equal(esperaAposErros(4), 0);
  assert.equal(esperaAposErros(5), 30_000);
  assert.equal(esperaAposErros(6), 60_000);
  assert.equal(esperaAposErros(30), 15 * 60_000);
});
