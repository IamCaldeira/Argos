// Relatórios: roteiro de lançamento (Excel e PDF), relatório da unidade e termo.
import PDFDocument from 'pdfkit';
import writeXlsxFile from 'write-excel-file/node';

const onde = (l) => (l ? `${l.reduzido ? `${l.reduzido} · ` : ''}${l.codigo} ${l.nome}` : '');
const item = (bem) => [bem.codigo, bem.placa, bem.descricao];
const BEM = ['Código', 'Placa', 'Descrição'];

export function tabelasRoteiro({ roteiro, conflitos }) {
  const tabela = (nome, colunas, linhas) => ({
    nome,
    colunas: [...colunas, 'Lançado'],
    linhas: linhas.map((l) => [...l, '']),
  });
  return [
    tabela(
      'Transferências',
      [...BEM, 'De', 'Para'],
      roteiro.transferencias.map((t) => [...item(t.bem), onde(t.de), onde(t.para)]),
    ),
    tabela(
      'Cadastros novos',
      ['Placa', 'Descrição', 'Local', 'Classificação', 'Estado', 'Nº NF', 'Fornecedor', 'Observações'],
      roteiro.cadastros.map((c) => [
        c.placa,
        c.descricao,
        onde(c.local),
        c.classificacao,
        c.estado,
        c.nf,
        c.fornecedor,
        c.observacoes,
      ]),
    ),
    tabela(
      'Substituições',
      ['Código', 'Placa antiga', 'Placa nova', 'Descrição', 'Local', 'Observações'],
      roteiro.substituicoes.map((s) => [
        s.bem.codigo,
        s.bem.placa,
        s.cadastro.placa,
        s.cadastro.descricao,
        onde(s.unidade),
        s.cadastro.observacoes,
      ]),
    ),
    tabela(
      'Estado de conservação',
      [...BEM, 'De', 'Para'],
      roteiro.estados.map((e) => [...item(e.bem), e.antigo, e.novo]),
    ),
    tabela(
      'Não encontrados',
      [...BEM, 'Local atual', 'Mover para'],
      roteiro.naoEncontrados.map((n) => [...item(n.bem), onde(n.bem.localizacao), onde(n.destino)]),
    ),
    tabela(
      'Reencontrados',
      [...BEM, 'Estava em', 'Mover para'],
      roteiro.reencontrados.map((r) => [...item(r.bem), onde(r.bem.localizacao), onde(r.para)]),
    ),
    {
      nome: 'Verificar',
      colunas: ['O que verificar', 'O que fazer'],
      linhas: [
        ...conflitos.map((c) => [c.aviso, c.oQueFazer]),
        ...roteiro.semCadastro.map((s) => [
          `Placa ${s.placa}, lida em ${onde(s.unidade)}, não consta na base e não foi cadastrada.`,
          'Localize o bem e cadastre-o no celular (Cadastrar item › Novo).',
        ]),
      ],
    },
  ];
}

export async function roteiroXlsx(apuracao) {
  const celula = (value, extra) => ({
    type: String,
    value: String(value ?? ''),
    wrap: true,
    alignVertical: 'top',
    ...extra,
  });
  const largura = (coluna) => ({
    width: /Descrição|Observações|verificar/.test(coluna) ? 50 : /^(De|Para|Local|Estava|Mover)/.test(coluna) ? 34 : 14,
  });
  const planilhas = tabelasRoteiro(apuracao).map((t) => ({
    sheet: t.nome,
    columns: t.colunas.map(largura),
    data: [t.colunas.map((c) => celula(c, { fontWeight: 'bold' })), ...t.linhas.map((l) => l.map((v) => celula(v)))],
  }));
  return writeXlsxFile(planilhas).toBuffer();
}

function documento(titulo, subtitulo, montar) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const pronto = new Promise((ok) => doc.on('end', () => ok(Buffer.concat(partes))));

  doc
    .fillColor('#082045')
    .font('Helvetica-Bold')
    .fontSize(18)
    .text('ARGOS  ', { continued: true })
    .font('Helvetica')
    .fontSize(10)
    .text('Cem olhos, sem perdas · Prefeitura de Caldeira de Minas');
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor('black').text(titulo);
  if (subtitulo) doc.font('Helvetica').fontSize(9).text(subtitulo);
  montar(doc);

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(8)
      .text(`Página ${i + 1} de ${count}`, 36, doc.page.height - 24, { lineBreak: false });
  }
  doc.end();
  return pronto;
}

function desenharTabela(doc, { nome, colunas, linhas }) {
  const util = doc.page.width - 72;
  const peso = (c) =>
    /Descrição|Observações|verificar/.test(c)
      ? 3
      : /Classificação|Fornecedor/.test(c)
        ? 2
        : /^(De|Para|Local|Estava|Mover)/.test(c)
          ? 2
          : 1;
  const total = colunas.reduce((s, c) => s + peso(c), 0);
  const larguras = colunas.map((c) => (util * peso(c)) / total);
  const limite = () => doc.page.height - 40;

  const linha = (valores, negrito) => {
    doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const altura =
      Math.max(...valores.map((v, i) => doc.heightOfString(String(v ?? '') || ' ', { width: larguras[i] - 6 }))) + 6;
    if (doc.y + altura > limite()) {
      doc.addPage();
      if (!negrito) linha(colunas, true);
      doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica');
    }
    const y = doc.y;
    let x = 36;
    valores.forEach((v, i) => {
      doc.rect(x, y, larguras[i], altura).lineWidth(0.5).stroke('#999999');
      doc.fillColor('black').text(String(v ?? ''), x + 3, y + 3, { width: larguras[i] - 6, height: altura });
      x += larguras[i];
    });
    doc.x = 36;
    doc.y = y + altura;
  };

  if (doc.y > limite() - 70) doc.addPage();
  doc.moveDown(0.8).font('Helvetica-Bold').fontSize(11).fillColor('#082045').text(`${nome} (${linhas.length})`, 36);
  doc.moveDown(0.2).fillColor('black');
  if (!linhas.length) return void doc.font('Helvetica').fontSize(8).text('Nada a lançar.');
  linha(colunas, true);
  for (const l of linhas) linha(l);
}

export function roteiroPdf(apuracao, inventario) {
  return documento(
    `Roteiro de lançamento · ${inventario}`,
    `Gerado em ${new Date().toLocaleString('pt-BR')}`,
    (doc) => {
      for (const tabela of tabelasRoteiro(apuracao)) desenharTabela(doc, tabela);
    },
  );
}

export function unidadePdf(apuracao, codigo, inventario, registros) {
  const u = apuracao.unidades.get(codigo);
  if (!u) throw new Error('Unidade não encontrada.');
  const duplas = [
    ...new Set(
      Object.values(registros)
        .filter((r) => r.unidade === codigo && r.dupla)
        .map((r) => r.dupla),
    ),
  ].join('; ');
  const secao = (nome, colunas, linhas) => ({ nome, colunas, linhas });
  const secoes = [
    secao(
      'Conferidos',
      BEM,
      u.conferidos.map((c) => item(c.bem)),
    ),
    secao(
      'Não encontrados',
      BEM,
      u.naoEncontrados.map((n) => item(n.bem)),
    ),
    secao(
      'Ainda pendentes',
      BEM,
      u.pendentes.map((n) => item(n.bem)),
    ),
    secao(
      'De outra unidade (encontrados aqui)',
      [...BEM, 'De'],
      u.vieram.map((v) => [...item(v.bem), onde(v.de)]),
    ),
    secao(
      'Desta unidade, encontrados em outra',
      [...BEM, 'Para'],
      u.saiu.map((v) => [...item(v.bem), onde(v.para)]),
    ),
    secao(
      'Novos / achamentos',
      ['Placa', 'Descrição'],
      u.novos.map((n) => [n.cadastro.placa, n.cadastro.descricao]),
    ),
    secao(
      'Placas substituídas',
      ['Placa antiga', 'Placa nova', 'Descrição'],
      u.substituidos.map((s) => [s.bem.placa, s.cadastro.placa, s.cadastro.descricao]),
    ),
  ];

  const aviso = u.situacao === 'concluida' ? '' : '  (PARCIAL: a unidade ainda não foi concluída)';
  return documento(
    `Relatório da unidade ${onde(u)}`,
    `${inventario} · Vistoria: ${duplas || 'não informada'}${aviso}`,
    (doc) => {
      for (const s of secoes.filter((x) => x.linhas.length)) desenharTabela(doc, s);

      if (doc.y > doc.page.height - 190) doc.addPage();
      doc.moveDown(1.5).font('Helvetica-Bold').fontSize(12).text('Termo de vistoria', 36);
      doc
        .moveDown(0.4)
        .font('Helvetica')
        .fontSize(10)
        .text(
          `Declaro ter ciência da vistoria dos bens móveis da unidade ${u.nome}: ${u.conferidos.length} conferidos, ` +
            `${u.naoEncontrados.length} não encontrados, ${u.vieram.length} de outra unidade, ${u.novos.length} novos e ` +
            `${u.substituidos.length} com placa substituída.`,
          { width: doc.page.width - 72 },
        );
      const y = doc.y + 55;
      [
        ['Responsável pela unidade', 36],
        ['Departamento de Patrimônio', 440],
      ].forEach(([quem, x]) => {
        doc
          .moveTo(x, y)
          .lineTo(x + 320, y)
          .stroke('black');
        doc.text(quem, x, y + 5, { width: 320, align: 'center' });
      });
      doc.text('Data: ____/____/________', 36, y + 30);
    },
  );
}
