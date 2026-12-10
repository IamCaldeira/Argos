// Lê a ficha "Itens por Placa - Completa" do sistema patrimonial (um bem por página).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Rótulos como saem no PDF (sem acentos). Só eles iniciam um campo novo,
// para uma descrição com ":" no meio não ser confundida com outro campo.
const LABELS = {
  codigo: 'Codigo',
  placa: 'Placa',
  agregado: 'Agregado a',
  descricao: 'Descricao',
  unidadeGestora: 'Unidade Gestora',
  localizacao: 'Localizacao',
  responsavel: 'Responsavel',
  classificacao: 'Classificacao',
  fornecedor: 'Fornecedor',
  dataAquisicao: 'Data de Aquisicao',
  tipoAquisicao: 'Tipo de Aquisicao',
  valorAquisicao: 'Valor de Aquisicao',
  estadoConservacao: 'Estado de Conservacao',
  valorAtual: 'Valor Atual',
  codigoContabil: 'Codigo Contabil',
  licitacao: 'Licitacao',
  empenho: 'Empenho',
  modelo: 'Modelo',
  marca: 'Marca',
  numeroSerie: 'Numero de Serie',
};
const STARTS = Object.entries(LABELS).map(([key, label]) => [key, new RegExp(String.raw`^${label}\s*\.*\s*:(.*)$`)]);

const EMPENHO = /(\d{2}\/\d{2}\/\d{4})\s+(\d+\/\d{4})\s+([\d.]+,\d{2})/g;

const noZeros = (text) => text.trim().replace(/^0+(?=\d)/, '');

// "04035-NOME" vira { codigo: '4035', nome: 'NOME' }
function codeAndName(text) {
  const match = text.match(/^(\d+)\s*-\s*(.*)$/);
  return match ? { codigo: noZeros(match[1]), nome: match[2].trim() } : { codigo: '', nome: text };
}

// "00000009 01.03.002-Nome" vira código reduzido, código completo e nome.
function doubleCode(text) {
  const match = text.match(/^(\d+)\s+([\d.]+)\s*-\s*(.*)$/);
  return match
    ? { codigo: match[2], reduzido: noZeros(match[1]), nome: match[3].trim() }
    : { codigo: '', reduzido: '', nome: text };
}

export function parseItem(lines) {
  const raw = {};
  let current = null;
  for (const line of lines) {
    if (/^PP - Emissao:/.test(line)) break; // rodapé
    const start = STARTS.find(([, pattern]) => pattern.test(line));
    if (start) {
      current = start[0];
      raw[current] = line.match(start[1])[1].trim();
    } else if (current) {
      raw[current] = `${raw[current]} ${line.trim()}`.trim();
    }
  }
  if (!raw.codigo || raw.placa === undefined)
    throw new Error('Esta página não é uma ficha de bem do sistema patrimonial.');

  const text = (key) => raw[key] ?? '';
  const [valorAquisicao, nf = ''] = text('valorAquisicao').split(/\s*NF\.*:\s*/);
  const [codigoContabil, convenio = ''] = text('codigoContabil').split(/\s*Convenio\.*:\s*/);

  return {
    codigo: noZeros(codeAndName(text('codigo')).codigo),
    placa: noZeros(text('placa')),
    descricao: text('descricao'),
    localizacao: doubleCode(text('localizacao')),
    classificacao: doubleCode(text('classificacao')),
    fornecedor: codeAndName(text('fornecedor')),
    responsavel: text('responsavel'),
    unidadeGestora: codeAndName(text('unidadeGestora')).nome,
    agregado: text('agregado').replace(/^-$/, ''),
    dataAquisicao: text('dataAquisicao'),
    tipoAquisicao: codeAndName(text('tipoAquisicao')).nome,
    valorAquisicao,
    nf,
    estadoConservacao: codeAndName(text('estadoConservacao')).nome,
    valorAtual: text('valorAtual'),
    codigoContabil: noZeros(codigoContabil),
    convenioRecursoFinanceiro: noZeros(convenio),
    licitacao: text('licitacao'),
    empenhos: [...text('empenho').matchAll(EMPENHO)].map(([, data, numero, valor]) => ({ data, numero, valor })),
    modelo: text('modelo'),
    marca: text('marca'),
    numeroSerie: text('numeroSerie'),
  };
}

// Margens do texto que quebra em várias linhas (a descrição): 59 caracteres de 7,2 pontos.
const WRAP_START = 109;
const WRAP_END = 533.8;

// Remonta as linhas da página a partir da posição de cada trecho de texto.
export function linesFromItems(items) {
  const rows = [];
  for (const { str, width, transform } of items) {
    if (!str.trim()) continue;
    const [x, y] = transform.slice(4);
    const charWidth = width / str.length;
    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) rows.push((row = { y, parts: [] }));
    row.parts.push({
      str: str.trim(),
      start: x + (str.length - str.trimStart().length) * charWidth,
      end: x + str.trimEnd().length * charWidth,
    });
  }

  const lines = [];
  for (const row of rows.sort((a, b) => b.y - a.y)) {
    row.parts.sort((a, b) => a.start - b.start);
    const line = {
      text: row.parts.map((p) => p.str).join(' '),
      start: row.parts[0].start,
      end: row.parts.at(-1).end,
    };
    const previous = lines.at(-1);
    // Linha que foi até a margem foi cortada no meio da palavra: junta sem espaço.
    if (previous && previous.end >= WRAP_END - 1 && Math.abs(line.start - WRAP_START) < 1) {
      previous.text += line.text;
      previous.end = line.end;
    } else {
      lines.push(line);
    }
  }
  return lines.map((l) => l.text);
}

async function pageLines(doc, number) {
  const { items } = await (await doc.getPage(number)).getTextContent();
  return linesFromItems(items);
}

export async function readPage(buffer, number = 1) {
  const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const doc = await task.promise;
    return { totalPaginas: doc.numPages, item: parseItem(await pageLines(doc, number)) };
  } finally {
    await task.destroy();
  }
}

// Lê o relatório inteiro e confere com o total impresso na última página.
// onProgress(página, total) é chamado a cada página: relatórios grandes levam minutos.
export async function readAll(buffer, onProgress = () => {}) {
  const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const doc = await task.promise.catch(() => {
      throw new Error('O arquivo não é um PDF válido.');
    });
    const itens = [];
    let total = null;
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress(n, doc.numPages);
      // O pdf.js só encadeia promessas: sem esta pausa o servidor não atende mais ninguém
      // (nem o celular) até o fim de um relatório que pode levar minutos.
      await new Promise((ok) => setImmediate(ok));
      const lines = await pageLines(doc, n);
      const resumo = lines.map((l) => l.match(/^Total de itens Cadastrados\.*:\s*([\d.]+)/)).find(Boolean);
      if (resumo) {
        total = Number(resumo[1].replaceAll('.', ''));
        continue;
      }
      try {
        itens.push(parseItem(lines));
      } catch (error) {
        throw new Error(`Página ${n}: ${error.message}`);
      }
    }
    if (total === null) throw new Error('Não encontrei o total de itens no fim do relatório. O arquivo está completo?');
    if (total !== itens.length)
      throw new Error(`O relatório informa um total de ${total} itens, mas foram lidos ${itens.length}.`);
    return { itens, total };
  } finally {
    await task.destroy();
  }
}
