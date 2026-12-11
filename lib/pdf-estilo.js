// Peças visuais dos PDFs do Argos: página com cabeçalho e rodapé, títulos, tabelas, cartões de número,
// barra dividida em partes, medidor e gráfico de colunas. Tudo desenhado com o PDFKit e a fonte Inter.
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const arquivo = (caminho) => fileURLToPath(new URL(caminho, import.meta.url));
const FONTES = {
  R: arquivo('../public/fontes/Inter-Regular.ttf'),
  S: arquivo('../public/fontes/Inter-SemiBold.ttf'),
  B: arquivo('../public/fontes/Inter-ExtraBold.ttf'),
};
const BRASAO = arquivo('../marca/brasao-caldeira.png');

export const MARGEM = 36;
export const COR = {
  marinho: '#082045',
  destaque: '#fe7206',
  texto: '#0f172a',
  suave: '#64748b',
  borda: '#e2e8f0',
  fundo: '#f8fafc',
  trilho: '#e2e8f0',
  branco: '#ffffff',
};
// Situação dos bens e das unidades. Ordem e tons validados para daltonismo (verde, azul, amarelo, vermelho).
export const SITUACAO = {
  conferido: '#008a17',
  substituido: '#257de0',
  outra: '#f2a600',
  naoEncontrado: '#ec4647',
  pendente: '#cbd5e1',
};
// Cor do texto impresso dentro de cada parte da barra.
const TINTA = { '#008a17': '#ffffff', '#257de0': '#ffffff', '#ec4647': '#ffffff' };

export const num = (n) => Number(n ?? 0).toLocaleString('pt-BR');
export function pct(parte, total) {
  if (!total) return '—';
  const p = (parte / total) * 100;
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
}
export const quando = (ts) =>
  ts ? new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

// ---------- Marca do Argos, desenhada em vetor (caminhos copiados de marca/argos-nome.svg) ----------
const poligono = (pontos) => `M ${pontos.trim().split(/s+/).join(' L ').replaceAll(',', ' ')} Z`;
const ESCLERA = 'M 335 245.5 Q 400 197 465 245.5 Q 400 294 335 245.5 Z';
const SIMBOLO = { x: 215, y: 45, w: 370, h: 303 }; // viewBox do símbolo
const NOME = { x: 145, y: 382, w: 512, h: 91 }; // caixa das letras ARGOS
const LETRAS = [
  ['M 145 472 L 187 391 C 191 384 195 382 199 382 C 203 382 207 384 211 391 L 253 472 L 236 472 L 199 401 L 162 472 Z'],
  [poligono('199,436 189,454 209,454')],
  [
    'M 263 383 L 319 383 C 337 383 348 394 348 411 C 348 426 339 437 325 440 L 350 472 L 331 472 L 308 442 L 278 442 L 278 472 L 263 472 Z M 278 397 L 278 428 L 317 428 C 327 428 333 421 333 412 C 333 403 327 397 317 397 Z',
    'even-odd',
  ],
  [
    'M 445 383 L 445 397 L 399 397 C 383 397 374 410 374 427.5 C 374 445 383 458 399 458 L 432 458 L 432 434 L 403 434 L 403 420 L 447 420 L 447 472 L 398 472 C 373 472 358 453 358 427.5 C 358 402 373 383 398 383 Z',
  ],
  [
    'M 500 382 L 520 382 C 545 382 560 401 560 427.5 C 560 454 545 473 520 473 L 500 473 C 475 473 460 454 460 427.5 C 460 401 475 382 500 382 Z M 501 397 C 485 397 476 410 476 427.5 C 476 445 485 458 501 458 L 519 458 C 535 458 544 445 544 427.5 C 544 410 535 397 519 397 Z',
    'even-odd',
  ],
  [
    'M 651 383 L 651 397 L 597 397 C 590 397 586 402 586 408 C 586 414 590 419 597 419 L 631 419 C 647 419 657 430 657 445.5 C 657 461 647 472 631 472 L 572 472 L 572 458 L 629 458 C 637 458 642 453 642 445.5 C 642 438 637 433 629 433 L 596 433 C 580 433 571 422 571 408 C 571 393 580 383 596 383 Z',
  ],
];

// O símbolo (olho com a dobra) em cores originais, com altura "altura" a partir de (x, y).
export function simbolo(doc, x, y, altura) {
  const s = altura / SIMBOLO.h;
  doc.save().translate(x, y).scale(s).translate(-SIMBOLO.x, -SIMBOLO.y);
  const dobra = doc.linearGradient(400, 60, 433, 165);
  dobra.stop(0, '#143D99').stop(0.55, '#1B4EC2').stop(1, '#2055E0');
  doc.path(poligono('400,121 431.5,60 494.5,183.5 432,183.5')).fill(dobra);
  doc.path('M 368.5 60 L 431.5 60 L 364 189 C 344 195 316 211 278 239 Z').fill('#2055E0');
  doc.path(poligono('250.5,293 314.5,293 294,333 230,333')).fill('#2055E0');
  doc.path(poligono('479,277.5 526,246 570,333 506,333')).fill('#2055E0');
  doc
    .path(
      'M 252 290.5 C 262 268 282 248 312 228 C 342 208 370 199 400 199 L 503 199 L 519.5 231 C 496 248 472 265 448 278 C 426 289 408 291 388 291 L 252 291 Z',
    )
    .fill('#FE7206');
  doc.path(ESCLERA).fill('#FFFFFF');
  doc.save();
  doc.path(ESCLERA).clip();
  doc.circle(400, 245.5, 26.5).fill('#FE7206');
  doc.circle(413.5, 232, 10.5).fill('#FFFFFF');
  doc.restore();
  doc.restore();
  return SIMBOLO.w * s;
}

// O nome ARGOS com as letras da marca, na cor pedida. Devolve a largura ocupada.
export function nomeDaMarca(doc, x, y, altura, cor) {
  const s = altura / NOME.h;
  doc.save().translate(x, y).scale(s).translate(-NOME.x, -NOME.y);
  for (const [d, regra] of LETRAS) doc.path(d).fill(cor, regra ?? 'nonzero');
  doc.restore();
  return NOME.w * s;
}

export const largura = (doc) => doc.page.width - 2 * MARGEM;
export const fimDaPagina = (doc) => doc.page.height - 44;

// Documento A4 deitado. A primeira página leva a faixa com o brasão; as outras, um cabeçalho discreto.
export function documento({ titulo, subtitulo }, montar) {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: MARGEM,
    bufferPages: true,
    info: { Title: titulo, Author: 'Argos · Prefeitura de Caldeira de Minas', Creator: 'Argos' },
  });
  for (const [nome, caminho] of Object.entries(FONTES)) doc.registerFont(nome, caminho);
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const pronto = new Promise((ok, falha) => {
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', falha);
  });

  const W = doc.page.width;
  const gerado = new Date().toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
  doc.rect(0, 0, W, 66).fill(COR.marinho);
  doc.rect(0, 66, W, 3).fill(COR.destaque);
  // Esquerda: a marca do Argos (símbolo num quadrado branco, como no aplicativo, e o nome em branco).
  doc.roundedRect(MARGEM, 10, 46, 46, 10).fill(COR.branco);
  simbolo(doc, MARGEM + 5, 10 + (46 - 36 * (SIMBOLO.h / SIMBOLO.w)) / 2, 36 * (SIMBOLO.h / SIMBOLO.w));
  nomeDaMarca(doc, MARGEM + 58, 15, 19, COR.branco);
  doc
    .font('R')
    .fontSize(8)
    .fillColor('#cbd5e1')
    .text('Cem olhos, sem perdas · vistoria patrimonial', MARGEM + 58, 41, { lineBreak: false });
  // Direita: o brasão da prefeitura com o nome do órgão.
  const larguraBrasao = 46 * (372 / 393);
  const xBrasao = W - MARGEM - larguraBrasao;
  doc.image(BRASAO, xBrasao, 10, { height: 46 });
  const xTexto = xBrasao - 12 - 300;
  doc
    .font('S')
    .fontSize(9.5)
    .fillColor(COR.branco)
    .text('Prefeitura Municipal de Caldeira de Minas', xTexto, 14, { width: 300, align: 'right', lineBreak: false });
  doc
    .font('R')
    .fontSize(8)
    .fillColor('#cbd5e1')
    .text('Departamento de Patrimônio', xTexto, 28, { width: 300, align: 'right', lineBreak: false });
  doc
    .font('R')
    .fontSize(7.5)
    .fillColor('#94a3b8')
    .text(`Gerado em ${gerado}`, xTexto, 41, { width: 300, align: 'right', lineBreak: false });

  doc
    .font('B')
    .fontSize(17)
    .fillColor(COR.texto)
    .text(titulo, MARGEM, 84, { width: largura(doc) });
  if (subtitulo)
    doc
      .font('R')
      .fontSize(9)
      .fillColor(COR.suave)
      .text(subtitulo, MARGEM, doc.y + 2, { width: largura(doc) });
  doc.x = MARGEM;
  doc.y += 8;

  doc.on('pageAdded', () => {
    doc.rect(0, 0, W, 5).fill(COR.marinho);
    simbolo(doc, MARGEM, 14, 12);
    nomeDaMarca(doc, MARGEM + 19, 16.5, 7.5, COR.marinho);
    doc
      .font('S')
      .fontSize(8)
      .fillColor(COR.suave)
      .text(`·  ${titulo}`, MARGEM + 70, 16.5, { width: largura(doc) - 170, lineBreak: false, ellipsis: true });
    doc.image(BRASAO, W - MARGEM - 13.5, 12, { height: 14 });
    doc
      .moveTo(MARGEM, 32)
      .lineTo(W - MARGEM, 32)
      .lineWidth(0.5)
      .stroke(COR.borda);
    doc.x = MARGEM;
    doc.y = 44;
  });

  montar(doc);

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 24;
    doc
      .font('R')
      .fontSize(7.5)
      .fillColor(COR.suave)
      .text('Argos · vistoria patrimonial', MARGEM, y, { lineBreak: false });
    doc.text(`Página ${i + 1} de ${count}`, W - MARGEM - 120, y, { width: 120, align: 'right', lineBreak: false });
  }
  doc.end();
  return pronto;
}

// Título de seção com a marca laranja à esquerda. "extra" sai ao lado, em cinza.
export function titulo(doc, texto, extra = '', { espacoMinimo = 90 } = {}) {
  if (doc.y > fimDaPagina(doc) - espacoMinimo) doc.addPage();
  const y = doc.y + 14;
  doc.rect(MARGEM, y + 1, 3.5, 13).fill(COR.destaque);
  doc
    .font('B')
    .fontSize(12.5)
    .fillColor(COR.marinho)
    .text(texto, MARGEM + 10, y, { lineBreak: false });
  if (extra) {
    const x = MARGEM + 10 + doc.widthOfString(texto) + 8;
    doc
      .font('R')
      .fontSize(9)
      .fillColor(COR.suave)
      .text(extra, x, y + 3, { lineBreak: false });
  }
  doc.x = MARGEM;
  doc.y = y + 22;
}

export function texto(doc, conteudo, { tamanho = 9, cor = COR.suave } = {}) {
  doc
    .font('R')
    .fontSize(tamanho)
    .fillColor(cor)
    .text(conteudo, MARGEM, doc.y, { width: largura(doc) });
  doc.y += 4;
}

// Largura de cada coluna pelo conteúdo: mede o cabeçalho (palavra mais longa) e as células (até 400 linhas),
// com teto para textos longos, e reparte a largura da página na mesma proporção.
function largurasPeloConteudo(doc, colunas, linhas, util) {
  const amostra = linhas.slice(0, 400);
  const naturais = colunas.map((c, i) => {
    doc.font('S').fontSize(7.5);
    const cabeca = Math.max(...c.split(' ').map((p) => doc.widthOfString(p)));
    doc.font('R').fontSize(7.5);
    const corpo = Math.max(0, ...amostra.map((l) => doc.widthOfString(String(l[i] ?? ''))));
    return { minimo: cabeca + 10, natural: Math.max(cabeca, Math.min(corpo, 240)) + 12 };
  });
  const soma = naturais.reduce((s, n) => s + n.natural, 0);
  if (soma <= util) return naturais.map((n) => (n.natural * util) / soma);
  // Não cabe: encolhe só o que passa do mínimo, na proporção do que cada coluna pode ceder.
  const folga = naturais.reduce((s, n) => s + n.natural - n.minimo, 0);
  const cortar = soma - util;
  return naturais.map((n) => n.natural - ((n.natural - n.minimo) * cortar) / (folga || 1));
}

// Tabela com cabeçalho marinho que se repete a cada página e linhas zebradas.
// numericas: índices das colunas alinhadas à direita. celula(i, valor, caixa) desenha uma célula especial
// e devolve true quando cuidou dela. Sem "pesos", as larguras saem do conteúdo.
export function tabela(doc, { colunas, linhas, pesos, numericas = [], celula, vazio = 'Nada aqui.' }) {
  const util = largura(doc);
  const larguras = pesos
    ? pesos.map((v) => (util * v) / pesos.reduce((s, x) => s + x, 0))
    : largurasPeloConteudo(doc, colunas, linhas, util);
  const alinhar = (i) => (numericas.includes(i) ? 'right' : 'left');

  if (!linhas.length) {
    doc.font('R').fontSize(8.5).fillColor(COR.suave).text(vazio, MARGEM, doc.y);
    doc.y += 4;
    return;
  }

  const cabecalho = () => {
    doc.font('S').fontSize(7.5);
    const h = Math.max(...colunas.map((c, i) => doc.heightOfString(c, { width: larguras[i] - 10 }))) + 10;
    const y = doc.y;
    doc.roundedRect(MARGEM, y, util, h, 4).fill(COR.marinho);
    let x = MARGEM;
    colunas.forEach((c, i) => {
      doc.fillColor(COR.branco).text(c, x + 5, y + 5, { width: larguras[i] - 10, align: alinhar(i) });
      x += larguras[i];
    });
    doc.x = MARGEM;
    doc.y = y + h;
  };

  if (doc.y > fimDaPagina(doc) - 40) doc.addPage();
  cabecalho();
  linhas.forEach((valores, n) => {
    doc.font('R').fontSize(7.5);
    const h =
      Math.max(...valores.map((v, i) => doc.heightOfString(String(v ?? '') || ' ', { width: larguras[i] - 10 }))) + 8;
    if (doc.y + h > fimDaPagina(doc)) {
      doc.addPage();
      cabecalho();
      doc.font('R').fontSize(7.5);
    }
    const y = doc.y;
    if (n % 2) doc.rect(MARGEM, y, util, h).fill(COR.fundo);
    doc
      .moveTo(MARGEM, y + h)
      .lineTo(MARGEM + util, y + h)
      .lineWidth(0.4)
      .stroke(COR.borda);
    let x = MARGEM;
    valores.forEach((v, i) => {
      const caixa = { x: x + 5, y: y + 4, w: larguras[i] - 10, h: h - 8 };
      if (!celula?.(i, v, caixa)) {
        doc
          .font('R')
          .fontSize(7.5)
          .fillColor(COR.texto)
          .text(String(v ?? ''), caixa.x, caixa.y, { width: caixa.w, align: alinhar(i) });
      }
      x += larguras[i];
    });
    doc.x = MARGEM;
    doc.y = y + h;
  });
  doc.y += 4;
}

export function cartao(doc, x, y, w, h) {
  doc.roundedRect(x, y, w, h, 8).lineWidth(0.75).fillAndStroke(COR.branco, COR.borda);
}

// Cartão com um número. "cor" põe uma bolinha que liga o número à mesma cor do gráfico.
// linhas: quantas linhas o rótulo pode ocupar (cartões estreitos usam 2).
export function indicador(doc, { x, y, w, h, rotulo, valor, nota, cor, tamanho = 19, linhas = 1 }) {
  cartao(doc, x, y, w, h);
  const recuo = cor ? 22 : 12;
  if (cor) doc.circle(x + 14, y + 16.5, 3.6).fill(cor);
  doc
    .font('S')
    .fontSize(7.8)
    .fillColor(COR.suave)
    .text(rotulo, x + recuo, y + 12, { width: w - recuo - 8, height: 10 * linhas, ellipsis: true });
  doc
    .font('B')
    .fontSize(tamanho)
    .fillColor(COR.texto)
    .text(valor, x + 12, y + 25 + (linhas - 1) * 9.5, { width: w - 24, lineBreak: false });
  if (nota)
    doc
      .font('R')
      .fontSize(7.2)
      .fillColor(COR.suave)
      .text(nota, x + 12, y + h - 16, { width: w - 24, height: 9, ellipsis: true });
}

// Medidor fino: trilho claro e preenchimento na cor da situação.
export function medidor(doc, { x, y, w, h = 6, parte, total, cor = SITUACAO.substituido, trilho = '#dbeafe' }) {
  doc.roundedRect(x, y, w, h, h / 2).fill(trilho);
  const fracao = total ? Math.min(parte / total, 1) : 0;
  if (fracao > 0) doc.roundedRect(x, y, Math.max(w * fracao, h), h, h / 2).fill(cor);
}

// Barra de um todo dividido em partes (2pt de folga entre elas), com a porcentagem dentro de cada parte
// que tiver espaço. A legenda embaixo dá o nome e a quantidade de cada parte.
export function barraDividida(doc, { x, y, w, h = 26, partes, legenda = true, rotulos = h >= 18 }) {
  const total = partes.reduce((s, p) => s + p.valor, 0);
  const visiveis = partes.filter((p) => p.valor > 0);
  if (!total) {
    doc.roundedRect(x, y, w, h, 4).fill(COR.trilho);
  } else {
    const folga = 2;
    const disponivel = w - folga * (visiveis.length - 1);
    const minimo = 3;
    let larguras = visiveis.map((p) => Math.max((disponivel * p.valor) / total, minimo));
    const excesso = larguras.reduce((s, v) => s + v, 0) - disponivel;
    const maior = larguras.indexOf(Math.max(...larguras));
    larguras[maior] -= excesso;
    let cx = x;
    visiveis.forEach((p, i) => {
      const lw = larguras[i];
      doc.roundedRect(cx, y, lw, h, Math.min(4, lw / 2)).fill(p.cor);
      const rotulo = pct(p.valor, total);
      doc.font('S').fontSize(8.5);
      if (rotulos && doc.widthOfString(rotulo) + 12 < lw)
        doc.fillColor(TINTA[p.cor] ?? COR.texto).text(rotulo, cx + 6, y + h / 2 - 5, { lineBreak: false });
      cx += lw + folga;
    });
  }
  if (!legenda) return y + h;
  let lx = x;
  let ly = y + h + 9;
  for (const p of partes) {
    const rotulo = `${p.nome}  `;
    const valor = num(p.valor);
    doc.font('R').fontSize(8);
    const larg = 12 + doc.widthOfString(rotulo) + doc.font('S').widthOfString(valor) + 18;
    if (lx + larg > x + w) {
      lx = x;
      ly += 14;
    }
    doc.roundedRect(lx, ly + 1, 8, 8, 2).fill(p.cor);
    doc
      .font('R')
      .fontSize(8)
      .fillColor(COR.texto)
      .text(rotulo, lx + 12, ly, { lineBreak: false, continued: true })
      .font('S')
      .text(valor, { lineBreak: false });
    lx += larg;
  }
  return ly + 12;
}

// Colunas verticais (uma série): base marcada, topo arredondado, rótulo só no maior valor
// e no eixo de baixo só alguns rótulos, para não amontoar.
export function colunas(doc, { x, y, w, h, dados, cor = SITUACAO.substituido }) {
  const base = y + h - 14;
  const alto = h - 30;
  const maximo = Math.max(1, ...dados.map((d) => d.valor));
  const passo = w / Math.max(dados.length, 1);
  const larg = Math.min(26, passo * 0.68);
  const cada = Math.max(1, Math.ceil(dados.length / 8));
  const iMax = dados.findIndex((d) => d.valor === maximo);
  dados.forEach((d, i) => {
    const cx = x + passo * i + (passo - larg) / 2;
    const ch = (alto * d.valor) / maximo;
    if (ch > 0) {
      const r = Math.min(3, larg / 2, ch);
      doc.roundedRect(cx, base - ch, larg, ch, r).fill(cor);
      if (ch > r) doc.rect(cx, base - r, larg, r).fill(cor); // base reta, topo arredondado
    }
    if (i === iMax && d.valor)
      doc
        .font('S')
        .fontSize(7.5)
        .fillColor(COR.texto)
        .text(num(d.valor), cx - 20, base - ch - 11, { width: larg + 40, align: 'center', lineBreak: false });
    if (i % cada === 0 || i === dados.length - 1)
      doc
        .font('R')
        .fontSize(6.8)
        .fillColor(COR.suave)
        .text(d.rotulo, x + passo * i - 10, base + 4, { width: passo + 20, align: 'center', lineBreak: false });
  });
  doc
    .moveTo(x, base)
    .lineTo(x + w, base)
    .lineWidth(0.6)
    .stroke('#94a3b8');
}
