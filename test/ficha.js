// Gera PDFs com o mesmo layout da ficha do sistema patrimonial, com dados fictícios.
import PDFDocument from 'pdfkit';

export const ficha = ({
  codigo,
  placa,
  descricao = 'MESA',
  local = '01.03.001',
  reduzido = 1,
  nomeLocal = 'Assessoria',
}) => [
  `Codigo........:${String(codigo).padStart(8, '0')}-${descricao}`,
  placa === '' ? 'Placa.........:' : `Placa.........: ${String(placa).padStart(12, '0')}`,
  `Descricao.....:${descricao}`,
  `Localizacao....:${String(reduzido).padStart(8, '0')}`,
  `${local}-${nomeLocal}`,
  'Responsavel....:Pessoa Ficticia',
  'Classificacao..:00000846',
  '019.387-Computador',
  'Estado de Conservacao..:0002-BOM',
];

export function gerarPdf(itens, { total = itens.length } = {}) {
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0 });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const pronto = new Promise((ok) => doc.on('end', () => ok(Buffer.concat(partes))));
  const pagina = (linhas) => {
    doc.addPage({ size: 'A4', margin: 0 });
    doc.font('Courier').fontSize(12);
    linhas.forEach((linha, i) => doc.text(linha, 1, 40 + i * 14, { lineBreak: false }));
  };
  for (const item of itens) pagina(['Itens por Placa - Completa - Patrimonial', ...ficha(item)]);
  pagina(['Itens por Placa - Completa - Patrimonial', `Total de itens Cadastrados...: ${total}`]);
  doc.end();
  return pronto;
}
