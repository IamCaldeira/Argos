import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerRelatorio, planejar, aplicar } from '../lib/base.js';
import { abrirBase } from '../lib/db.js';
import { gerarPdf } from './ficha.js';

const pasta = () => mkdtempSync(join(tmpdir(), 'argos-'));
const A = { codigo: 1, placa: 101 };
const B = { codigo: 2, placa: 102, local: '02.01.001', nomeLocal: 'Escola' };
const C = { codigo: 3, placa: 103 };
const ler = async (itens, opcoes) => (await lerRelatorio(await gerarPdf(itens, opcoes))).itens;

async function comBase(fn) {
  const dir = pasta();
  const db = abrirBase(dir);
  try {
    await fn(db, dir);
  } finally {
    db.fechar();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('lê todas as fichas e confere o total da última página', async () => {
  const itens = await ler([A, B]);
  assert.deepEqual(
    itens.map((i) => [i.codigo, i.placa, i.localizacao.codigo]),
    [
      ['1', '101', '01.03.001'],
      ['2', '102', '02.01.001'],
    ],
  );
});

test('recusa arquivo com total diferente ou que não é a ficha', async () => {
  await assert.rejects(async () => ler([A], { total: 5 }), /total/i);
  await assert.rejects(() => lerRelatorio(Buffer.from('isto não é um pdf')), /PDF/);
});

test('reenviar o mesmo relatório mensal não muda nada', () =>
  comBase(async (db) => {
    const itens = await ler([A, B]);
    assert.equal(aplicar(db, itens, 'mensal').novos, 2);
    const segundo = aplicar(db, itens, 'mensal');
    assert.deepEqual([segundo.novos, segundo.atualizados, segundo.iguais], [0, 0, 2]);
    assert.equal(db.bens().length, 2);
  }));

test('mensal acrescenta e atualiza sem dar baixa', () =>
  comBase(async (db) => {
    aplicar(db, await ler([A, B]), 'mensal');
    const r = aplicar(db, await ler([{ ...A, descricao: 'MESA GRANDE' }, C]), 'mensal');
    assert.deepEqual([r.novos, r.atualizados, r.baixas.length], [1, 1, 0]);
    assert.equal(db.bens().filter((b) => b.baixado).length, 0);
  }));

test('completo de uma secretaria não dá baixa nas outras, e o bem que volta é reativado', () =>
  comBase(async (db) => {
    aplicar(db, await ler([A, B, C]), 'completo');
    const r = aplicar(db, await ler([A]), 'completo');
    assert.deepEqual(
      r.baixas.map((b) => b.codigo),
      ['3'],
    );
    assert.equal(db.bens().find((b) => b.codigo === '2').baixado, false);
    assert.equal(db.bens().find((b) => b.codigo === '3').baixado, true);
    assert.equal(aplicar(db, await ler([A, C]), 'completo').reativados, 1);
    assert.equal(db.bens().find((b) => b.codigo === '3').baixado, false);
  }));

test('a prévia não grava nada e aponta placas repetidas', () =>
  comBase(async (db) => {
    const plano = planejar(db.bens(), await ler([A, { codigo: 9, placa: 101 }]), 'mensal');
    assert.deepEqual(plano.placasRepetidas, ['101']);
    assert.equal(db.bens().length, 0);
  }));

test('faz cópia de segurança antes de alterar', () =>
  comBase(async (db, dir) => {
    aplicar(db, await ler([A]), 'mensal');
    aplicar(db, await ler([C]), 'mensal');
    assert.ok(readdirSync(join(dir, 'copias')).length >= 1);
  }));

test('registros enviados duas vezes não duplicam', () =>
  comBase(async (db) => {
    const { id } = db.criarInventario('Teste');
    const r = { 'L|a|x|1': { id: 'L|a|x|1', tipo: 'leitura', placa: '1', unidade: 'x', aparelho: 'a', ts: 5 } };
    db.gravarRegistros(id, r);
    db.gravarRegistros(id, r);
    db.gravarRegistros(id, { 'L|a|x|1': { ...r['L|a|x|1'], removido: true, ts: 2 } });
    assert.equal(Object.keys(db.registros(id)).length, 1);
    assert.equal(db.registros(id)['L|a|x|1'].removido, undefined);
  }));

const real = new URL('../arquivos-teste/GABINETE.pdf', import.meta.url);
test('lê o relatório real do Gabinete', { skip: !existsSync(real) }, async () => {
  const { itens } = await lerRelatorio(readFileSync(real));
  assert.equal(itens.length, 613);
  assert.equal(new Set(itens.map((i) => i.codigo)).size, 613);
});

test('bens sem placa não aparecem como placa repetida', () =>
  comBase(async (db) => {
    const plano = planejar(db.bens(), await ler([A, { codigo: 7, placa: '' }, { codigo: 8, placa: '' }]), 'mensal');
    assert.deepEqual(plano.placasRepetidas, []);
    assert.deepEqual(
      (await ler([{ codigo: 7, placa: '' }])).map((b) => b.placa),
      [''],
    );
  }));

test('a leitura do relatório informa o progresso e não trava o servidor', async () => {
  const pdf = await gerarPdf(Array.from({ length: 30 }, (_, i) => ({ codigo: i + 1, placa: 500 + i })));
  const paginas = [];
  let atendeu = false;
  setTimeout(() => (atendeu = true), 0);
  await lerRelatorio(pdf, (pagina, total) => paginas.push([pagina, total]));
  assert.ok(atendeu, 'um timer precisa rodar durante a leitura');
  assert.deepEqual(paginas.at(-1), [31, 31]);
});
