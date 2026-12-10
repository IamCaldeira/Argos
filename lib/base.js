// Importação do relatório "Itens por Placa - Completa" para a base.
import { readAll } from './pdf.js';
import { normalizar } from '../comum/regras.js';

export const lerRelatorio = readAll;

const secretaria = (bem) => bem.localizacao.codigo.split('.')[0];
const assinatura = ({ baixado, ...bem }) => JSON.stringify(bem);

export function planejar(atuais, itens, tipo) {
  const porCodigo = new Map(atuais.map((b) => [b.codigo, b]));
  const noArquivo = new Set(itens.map((i) => i.codigo));
  const plano = {
    total: itens.length,
    salvar: [],
    novos: 0,
    atualizados: 0,
    iguais: 0,
    reativados: 0,
    baixas: [],
    placasRepetidas: [],
  };

  for (const item of itens) {
    const atual = porCodigo.get(item.codigo);
    if (!atual) plano.novos++;
    else if (atual.baixado) plano.reativados++;
    else if (assinatura(atual) !== assinatura(item)) plano.atualizados++;
    else {
      plano.iguais++;
      continue;
    }
    plano.salvar.push(item);
  }

  // Só o relatório completo dá baixa, e só nas secretarias que ele traz.
  if (tipo === 'completo') {
    const presentes = new Set(itens.map(secretaria));
    plano.baixas = atuais.filter((b) => !b.baixado && !noArquivo.has(b.codigo) && presentes.has(secretaria(b)));
  }

  const donos = new Map();
  for (const bem of [...atuais.filter((b) => !b.baixado && !noArquivo.has(b.codigo)), ...itens]) {
    const placa = normalizar(bem.placa);
    if (!placa) continue; // bem sem placa não é repetição
    donos.set(placa, (donos.get(placa) ?? 0) + 1);
  }
  plano.placasRepetidas = [...donos].filter(([, n]) => n > 1).map(([placa]) => placa);
  return plano;
}

export function aplicar(db, itens, tipo) {
  const { salvar, ...plano } = planejar(db.bens(), itens, tipo);
  db.copiaDeSeguranca();
  db.gravarBens(salvar, plano.baixas, { tipo, total: plano.total, novos: plano.novos, atualizados: plano.atualizados });
  return plano;
}
