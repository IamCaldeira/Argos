// Relatórios: relatório geral do inventário (com painel), roteiro de lançamento (Excel e PDF),
// relatório da unidade e termo.
import writeXlsxFile from 'write-excel-file/node';
import { CHAVE, quandoLancado } from './lancamentos.js';
import {
  COR,
  MARGEM,
  SITUACAO,
  barraDividida,
  cartao,
  colunas,
  documento,
  fimDaPagina,
  indicador,
  largura,
  medidor,
  num,
  pct,
  quando,
  tabela,
  texto,
  titulo,
} from './pdf-estilo.js';

const onde = (l) => (l ? `${l.reduzido ? `${l.reduzido} · ` : ''}${l.codigo} ${l.nome}` : '');
const item = (bem) => [bem.codigo, bem.placa, bem.descricao];
const BEM = ['Código', 'Placa', 'Descrição'];

const UNIDADE = {
  concluida: ['Concluída', SITUACAO.conferido],
  andamento: ['Em andamento', SITUACAO.substituido],
  aguardando: ['Aguardando conclusão', SITUACAO.outra],
  'nao-iniciada': ['Não iniciada', SITUACAO.pendente],
};

// lancados: chave do item -> { em, quem }, vindo da tela de lançamentos. A coluna "Lançado" sai preenchida.
export function tabelasRoteiro({ roteiro, conflitos }, lancados = new Map()) {
  const tabela = (nome, colunas, tipo, linhas) => {
    const marcas = roteiro[tipo].map((x) => lancados.get(CHAVE[tipo](x)));
    return {
      nome,
      colunas: [...colunas, 'Lançado'],
      linhas: linhas.map((l, i) => [...l, quandoLancado(marcas[i])]),
      lancados: marcas.filter(Boolean).length,
    };
  };
  return [
    tabela(
      'Transferências',
      [...BEM, 'De', 'Para'],
      'transferencias',
      roteiro.transferencias.map((t) => [...item(t.bem), onde(t.de), onde(t.para)]),
    ),
    tabela(
      'Cadastros novos',
      ['Placa', 'Descrição', 'Local', 'Classificação', 'Estado', 'Nº NF', 'Fornecedor', 'Observações'],
      'cadastros',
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
      'substituicoes',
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
      'estados',
      roteiro.estados.map((e) => [...item(e.bem), e.antigo, e.novo]),
    ),
    tabela(
      'Não encontrados',
      [...BEM, 'Local atual', 'Mover para'],
      'naoEncontrados',
      roteiro.naoEncontrados.map((n) => [...item(n.bem), onde(n.bem.localizacao), onde(n.destino)]),
    ),
    tabela(
      'Reencontrados',
      [...BEM, 'Estava em', 'Mover para'],
      'reencontrados',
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

export async function roteiroXlsx(apuracao, lancados) {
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
  const planilhas = tabelasRoteiro(apuracao, lancados).map((t) => ({
    sheet: t.nome,
    columns: t.colunas.map(largura),
    data: [t.colunas.map((c) => celula(c, { fontWeight: 'bold' })), ...t.linhas.map((l) => l.map((v) => celula(v)))],
  }));
  return writeXlsxFile(planilhas).toBuffer();
}

// ---------- Números do inventário ----------

// Situação dos bens das unidades (cada bem conta uma vez, pela unidade de origem).
function situacaoDosBens(apuracao) {
  const c = { conferido: 0, substituido: 0, 'outra-unidade': 0, 'nao-encontrado': 0, pendente: 0 };
  let desaparecidos = 0;
  for (const s of Object.values(apuracao.situacoes)) {
    if (s.situacao === 'continua-sumido') desaparecidos++;
    if (!apuracao.unidades.has(s.origem ?? s.unidade)) continue;
    if (s.situacao in c) c[s.situacao]++;
  }
  const total = Object.values(c).reduce((s, v) => s + v, 0);
  return { ...c, total, vistoriados: total - c.pendente, desaparecidos };
}

const partesDosBens = (b) => [
  { nome: 'Conferidos no lugar', valor: b.conferido, cor: SITUACAO.conferido },
  { nome: 'Placa substituída', valor: b.substituido, cor: SITUACAO.substituido },
  { nome: 'Em outra unidade', valor: b['outra-unidade'], cor: SITUACAO.outra },
  { nome: 'Não encontrados', valor: b['nao-encontrado'], cor: SITUACAO.naoEncontrado },
  { nome: 'Pendentes', valor: b.pendente, cor: SITUACAO.pendente },
];

// Leituras e cadastros feitos nos celulares, agrupados por hora, dia ou semana conforme o período.
function atividade(registros) {
  const feitos = Object.values(registros).filter(
    (r) => ['leitura', 'cadastro'].includes(r.tipo) && !r.removido && r.ts,
  );
  if (!feitos.length) return { dados: [], escala: '' };
  const tss = feitos.map((r) => r.ts);
  const ini = Math.min(...tss);
  const fim = Math.max(...tss);
  const HORA = 3_600_000;
  const DIA = 24 * HORA;
  const inicioDoDia = (t) => new Date(new Date(t).toDateString()).getTime();
  let escala;
  let passo;
  let comeco;
  if (fim - ini <= 36 * HORA) {
    escala = 'por hora';
    passo = HORA;
    comeco = Math.floor(ini / HORA) * HORA;
  } else if (fim - ini <= 45 * DIA) {
    escala = 'por dia';
    passo = DIA;
    comeco = inicioDoDia(ini);
  } else {
    escala = 'por semana';
    passo = 7 * DIA;
    comeco = inicioDoDia(ini);
  }
  const n = Math.floor((fim - comeco) / passo) + 1;
  const dados = Array.from({ length: n }, (_, i) => {
    const t = new Date(comeco + i * passo);
    const rotulo =
      passo === HORA
        ? `${String(t.getHours()).padStart(2, '0')}h`
        : t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return { rotulo, valor: 0 };
  });
  for (const t of tss) dados[Math.floor((t - comeco) / passo)].valor++;
  return { dados, escala, ini, fim, total: feitos.length };
}

// Quem fez a vistoria: leituras, cadastros, unidades e período de cada dupla.
function equipes(registros) {
  const porDupla = new Map();
  for (const r of Object.values(registros)) {
    if (!['leitura', 'cadastro'].includes(r.tipo) || r.removido) continue;
    const nome = r.dupla?.trim() || 'Dupla não informada';
    const e = porDupla.get(nome) ?? { nome, leituras: 0, cadastros: 0, unidades: new Set(), ini: r.ts, fim: r.ts };
    if (r.tipo === 'leitura') e.leituras++;
    else e.cadastros++;
    if (r.unidade) e.unidades.add(r.unidade);
    e.ini = Math.min(e.ini ?? r.ts, r.ts ?? e.ini);
    e.fim = Math.max(e.fim ?? r.ts, r.ts ?? e.fim);
    porDupla.set(nome, e);
  }
  return [...porDupla.values()].sort((a, b) => b.leituras + b.cadastros - (a.leituras + a.cadastros));
}

const ROTULO_EVENTO = {
  'base.atualizada': 'Atualizou a base de bens',
  'inventario.criado': 'Abriu o inventário',
  'inventario.encerrado': 'Encerrou o inventário',
  'unidade.situacao': 'Mudou a situação de uma unidade',
  'celular.enviou': 'Celular enviou a vistoria',
  'celular.arquivo': 'Recebeu arquivo de um celular',
};

function detalheDoEvento(e, unidades) {
  if (e.acao !== 'unidade.situacao') return e.detalhe ?? '';
  const [codigo, situacao] = String(e.detalhe ?? '').split(': ');
  const u = unidades.get(codigo);
  return `${u ? `${u.codigo} ${u.nome}` : codigo}: ${UNIDADE[situacao]?.[0] ?? situacao}`;
}

// ---------- Relatório geral do inventário ----------

export function inventarioPdf({ apuracao, inventario, registros, eventos = [], lancamentos = new Map() }) {
  const bens = situacaoDosBens(apuracao);
  const unidades = [...apuracao.unidades.values()];
  const porSituacao = Object.fromEntries(
    Object.keys(UNIDADE).map((s) => [s, unidades.filter((u) => u.situacao === s).length]),
  );
  const { roteiro, conflitos } = apuracao;
  const avisos = conflitos.length + roteiro.semCadastro.length;
  const ativ = atividade(registros);
  const times = equipes(registros);
  const periodo = inventario.encerrado
    ? `de ${quando(inventario.criado)} a ${quando(inventario.encerrado)}`
    : `aberto em ${quando(inventario.criado)} · ainda em andamento`;

  return documento(
    {
      titulo: `Relatório do inventário · ${inventario.nome}`,
      subtitulo: `Inventário ${periodo}. Números apurados no momento em que este relatório foi gerado.`,
    },
    (doc) => {
      painel(doc, { bens, unidades, porSituacao, roteiro, avisos, ativ, times });

      // Unidades com vistoria
      doc.addPage();
      const ordem = ['andamento', 'aguardando', 'concluida'];
      const ativas = unidades
        .filter((u) => u.situacao !== 'nao-iniciada')
        .sort((a, b) => ordem.indexOf(a.situacao) - ordem.indexOf(b.situacao) || a.codigo.localeCompare(b.codigo));
      titulo(doc, 'Unidades vistoriadas', `${num(ativas.length)} de ${num(unidades.length)} unidades`);
      tabela(doc, {
        colunas: [
          'Unidade',
          'Situação',
          'Bens',
          'Conferidos',
          'Placa substituída',
          'Em outra unidade',
          'Vieram de outra',
          'Novos',
          'Não encontrados',
          'Pendentes',
          'Vistoriado',
        ],
        pesos: [3.2, 1.3, 0.7, 0.85, 0.9, 0.9, 0.9, 0.6, 1.15, 0.85, 1.4],
        numericas: [2, 3, 4, 5, 6, 7, 8, 9],
        vazio: 'Nenhuma unidade foi iniciada ainda.',
        linhas: ativas.map((u) => [
          onde(u),
          u.situacao,
          num(u.total),
          num(u.conferidos.length),
          num(u.substituidos.length),
          num(u.saiu.length),
          num(u.vieram.length),
          num(u.novos.length),
          num(u.naoEncontrados.length),
          num(u.pendentes.length),
          [u.total - u.pendentes.length, u.total],
        ]),
        celula: (i, v, c) => {
          if (i === 1) {
            const [nome, cor] = UNIDADE[v] ?? [v, COR.suave];
            doc.circle(c.x + 3, c.y + 4.5, 3).fill(cor);
            doc
              .font('R')
              .fontSize(7.5)
              .fillColor(COR.texto)
              .text(nome, c.x + 10, c.y, { width: c.w - 10 });
            return true;
          }
          if (i === 10) {
            const [feito, total] = v;
            medidor(doc, {
              x: c.x,
              y: c.y + 2.5,
              w: c.w - 30,
              h: 5,
              parte: feito,
              total,
              cor: SITUACAO.conferido,
              trilho: COR.trilho,
            });
            doc
              .font('S')
              .fontSize(7.5)
              .fillColor(COR.texto)
              .text(pct(feito, total), c.x + c.w - 26, c.y, { width: 26, align: 'right', lineBreak: false });
            return true;
          }
          return false;
        },
      });

      const paradas = unidades
        .filter((u) => u.situacao === 'nao-iniciada')
        .sort((a, b) => a.codigo.localeCompare(b.codigo));
      titulo(
        doc,
        'Unidades ainda não iniciadas',
        `${num(paradas.length)} unidades · ${num(paradas.reduce((s, u) => s + u.total, 0))} bens`,
      );
      const trios = [];
      for (let i = 0; i < paradas.length; i += 3)
        trios.push(paradas.slice(i, i + 3).flatMap((u) => [onde(u), num(u.total)]));
      for (const t of trios) while (t.length < 6) t.push('');
      tabela(doc, {
        colunas: ['Unidade', 'Bens', 'Unidade', 'Bens', 'Unidade', 'Bens'],
        pesos: [3, 0.6, 3, 0.6, 3, 0.6],
        numericas: [1, 3, 5],
        vazio: 'Todas as unidades já foram iniciadas.',
        linhas: trios,
      });

      // O que lançar no sistema de patrimônio
      doc.addPage();
      titulo(doc, 'Lançamentos no sistema de patrimônio');
      texto(
        doc,
        'O que a vistoria encontrou e precisa ser lançado no sistema patrimonial. A coluna "Lançado" mostra quando e por quem cada item foi marcado na tela de lançamentos do Argos.',
      );
      const listas = tabelasRoteiro(apuracao, lancamentos).filter((t) => t.nome !== 'Verificar');
      for (const t of listas) {
        titulo(doc, t.nome, `${num(t.lancados)} de ${num(t.linhas.length)} lançados`);
        tabela(doc, {
          colunas: t.colunas,
          linhas: t.linhas,
          vazio: 'Nada a lançar.',
        });
      }

      // Equipes e linha do tempo
      titulo(doc, 'Equipes de vistoria', `${num(times.length)}`);
      tabela(doc, {
        colunas: ['Dupla', 'Leituras', 'Cadastros', 'Unidades', 'Primeiro registro', 'Último registro'],
        pesos: [3, 1, 1, 1, 1.4, 1.4],
        numericas: [1, 2, 3],
        vazio: 'Nenhum celular enviou leituras ainda.',
        linhas: times.map((e) => [
          e.nome,
          num(e.leituras),
          num(e.cadastros),
          num(e.unidades.size),
          quando(e.ini),
          quando(e.fim),
        ]),
      });

      titulo(doc, 'Linha do tempo', `${num(eventos.length)} ${eventos.length === 1 ? 'evento' : 'eventos'}`);
      tabela(doc, {
        colunas: ['Quando', 'Quem', 'O que aconteceu', 'Detalhe'],
        pesos: [1.2, 1.6, 2.2, 4],
        vazio: 'Nenhum evento registrado no período.',
        linhas: eventos.map((e) => [
          quando(e.data),
          e.nome ?? e.login ?? '',
          ROTULO_EVENTO[e.acao] ?? e.acao,
          detalheDoEvento(e, apuracao.unidades),
        ]),
      });

      const verificar = tabelasRoteiro(apuracao).find((t) => t.nome === 'Verificar');
      titulo(doc, 'Pontos de atenção', `${num(verificar.linhas.length)}`);
      tabela(doc, { ...verificar, vazio: 'Nada a verificar.' });
    },
  );
}

// Primeira página: painel com os números do inventário.
function painel(doc, { bens, unidades, porSituacao, roteiro, avisos, ativ, times }) {
  const util = largura(doc);
  const topo = doc.y + 4;
  const gap = 10;

  // Número principal: quanto já foi vistoriado.
  const heroW = 200;
  const heroH = 150;
  cartao(doc, MARGEM, topo, heroW, heroH);
  doc
    .font('S')
    .fontSize(8.5)
    .fillColor(COR.suave)
    .text('Bens vistoriados', MARGEM + 16, topo + 16, { lineBreak: false });
  doc
    .font('B')
    .fontSize(50)
    .fillColor(COR.marinho)
    .text(pct(bens.vistoriados, bens.total), MARGEM + 14, topo + 32, { lineBreak: false });
  doc
    .font('R')
    .fontSize(8.5)
    .fillColor(COR.texto)
    .text(`${num(bens.vistoriados)} de ${num(bens.total)} bens das unidades`, MARGEM + 16, topo + 98, {
      width: heroW - 32,
    });
  medidor(doc, {
    x: MARGEM + 16,
    y: topo + 124,
    w: heroW - 32,
    h: 8,
    parte: bens.vistoriados,
    total: bens.total,
    cor: '#1f4fd1',
  });

  // Oito cartões em duas linhas.
  const gx = MARGEM + heroW + gap;
  const cw = (util - heroW - gap - 3 * gap) / 4;
  const ch = (heroH - gap) / 2;
  const concluidas = porSituacao.concluida;
  const cartoes = [
    {
      rotulo: 'Conferidos no lugar',
      valor: num(bens.conferido),
      nota: `${pct(bens.conferido, bens.total)} dos bens`,
      cor: SITUACAO.conferido,
    },
    {
      rotulo: 'Placa substituída',
      valor: num(bens.substituido),
      nota: 'etiqueta trocada na vistoria',
      cor: SITUACAO.substituido,
    },
    {
      rotulo: 'Em outra unidade',
      valor: num(bens['outra-unidade']),
      nota: 'vão para transferência',
      cor: SITUACAO.outra,
    },
    {
      rotulo: 'Não encontrados',
      valor: num(bens['nao-encontrado']),
      nota: bens.desaparecidos ? `+${num(bens.desaparecidos)} de anos anteriores` : 'em unidades concluídas',
      cor: SITUACAO.naoEncontrado,
    },
    { rotulo: 'Pendentes', valor: num(bens.pendente), nota: 'ainda não vistoriados', cor: SITUACAO.pendente },
    { rotulo: 'Bens novos cadastrados', valor: num(roteiro.cadastros.length), nota: 'sem placa na base' },
    { rotulo: 'Reencontrados', valor: num(roteiro.reencontrados.length), nota: 'eram não encontrados' },
    {
      rotulo: 'Unidades concluídas',
      valor: `${num(concluidas)} de ${num(unidades.length)}`,
      nota: `${num(porSituacao.andamento + porSituacao.aguardando)} em vistoria agora`,
    },
  ];
  cartoes.forEach((c, i) =>
    indicador(doc, { ...c, x: gx + (i % 4) * (cw + gap), y: topo + Math.floor(i / 4) * (ch + gap), w: cw, h: ch }),
  );

  // Situação de todos os bens das unidades.
  let y = topo + heroH + 20;
  doc
    .font('B')
    .fontSize(10.5)
    .fillColor(COR.marinho)
    .text('Situação dos bens das unidades', MARGEM, y, { lineBreak: false });
  doc
    .font('R')
    .fontSize(8)
    .fillColor(COR.suave)
    .text(`${num(bens.total)} bens`, MARGEM + util - 200, y + 2, { width: 200, align: 'right', lineBreak: false });
  y = barraDividida(doc, { x: MARGEM, y: y + 18, w: util, partes: partesDosBens(bens) });

  // Três quadros: unidades, atividade e equipes.
  const qy = y + 14;
  const qh = doc.page.height - 40 - qy;
  const qw = (util - 2 * gap) / 3;
  const quadro = (i, nome, nota) => {
    const x = MARGEM + i * (qw + gap);
    cartao(doc, x, qy, qw, qh);
    doc
      .font('B')
      .fontSize(9.5)
      .fillColor(COR.marinho)
      .text(nome, x + 14, qy + 12, { lineBreak: false });
    if (nota)
      doc
        .font('R')
        .fontSize(7.5)
        .fillColor(COR.suave)
        .text(nota, x + 14, qy + 12, { width: qw - 28, align: 'right', lineBreak: false });
    return { x: x + 14, y: qy + 32, w: qw - 28, h: qh - 44 };
  };

  // Unidades
  const u = quadro(0, 'Andamento das unidades', `${num(unidades.length)} unidades`);
  const ub = barraDividida(doc, {
    x: u.x,
    y: u.y,
    w: u.w,
    h: 8,
    legenda: true,
    partes: Object.entries(UNIDADE).map(([s, [nome, cor]]) => ({ nome, valor: porSituacao[s], cor })),
  });
  const emVistoria = unidades
    .filter((x) => x.situacao === 'andamento' || x.situacao === 'aguardando')
    .sort((a, b) => b.total - b.pendentes.length - (a.total - a.pendentes.length));
  let ly = ub + 10;
  doc
    .font('S')
    .fontSize(7.5)
    .fillColor(COR.suave)
    .text(emVistoria.length ? 'Em vistoria agora' : 'Nenhuma unidade em vistoria agora.', u.x, ly, {
      lineBreak: false,
    });
  ly += 13;
  for (const un of emVistoria) {
    if (ly + 20 > u.y + u.h) break;
    const feito = un.total - un.pendentes.length;
    doc
      .font('R')
      .fontSize(7.5)
      .fillColor(COR.texto)
      .text(`${un.codigo} ${un.nome}`, u.x, ly, { width: u.w - 34, lineBreak: false, ellipsis: true });
    doc
      .font('S')
      .fontSize(7.5)
      .text(pct(feito, un.total), u.x + u.w - 30, ly, { width: 30, align: 'right', lineBreak: false });
    medidor(doc, { x: u.x, y: ly + 11, w: u.w, h: 4, parte: feito, total: un.total, cor: SITUACAO.substituido });
    ly += 21;
  }

  // Atividade
  const a = quadro(1, 'Leituras e cadastros', ativ.escala ? `${num(ativ.total)} · ${ativ.escala}` : '');
  if (ativ.dados.length) colunas(doc, { x: a.x, y: a.y, w: a.w, h: a.h, dados: ativ.dados });
  else
    doc
      .font('R')
      .fontSize(8)
      .fillColor(COR.suave)
      .text('Nenhum celular enviou leituras ainda.', a.x, a.y, { width: a.w });

  // Equipes e pontos de atenção
  const e = quadro(2, 'Equipes de vistoria', `${num(times.length)} ${times.length === 1 ? 'dupla' : 'duplas'}`);
  let ey = e.y;
  const espacoAviso = 46;
  if (!times.length)
    doc.font('R').fontSize(8).fillColor(COR.suave).text('Nenhuma dupla registrada ainda.', e.x, ey, { width: e.w });
  for (const t of times) {
    if (ey + 26 > e.y + e.h - espacoAviso) break;
    doc
      .font('S')
      .fontSize(8)
      .fillColor(COR.texto)
      .text(t.nome, e.x, ey, { width: e.w, lineBreak: false, ellipsis: true });
    doc
      .font('R')
      .fontSize(7.3)
      .fillColor(COR.suave)
      .text(
        `${num(t.leituras)} leituras · ${num(t.cadastros)} cadastros · ${num(t.unidades.size)} ${t.unidades.size === 1 ? 'unidade' : 'unidades'}`,
        e.x,
        ey + 11,
        { width: e.w, lineBreak: false, ellipsis: true },
      );
    ey += 26;
  }
  // Aviso com ícone e texto (nunca só a cor).
  const ay = e.y + e.h - espacoAviso + 8;
  const temAviso = avisos > 0;
  doc
    .roundedRect(e.x, ay, e.w, 36, 6)
    .lineWidth(0.75)
    .fillAndStroke(temAviso ? '#fef3c7' : '#dcfce7', temAviso ? '#f2a600' : '#008a17');
  doc.circle(e.x + 14, ay + 18, 7).fill(temAviso ? '#b45309' : '#047857');
  doc
    .font('B')
    .fontSize(9)
    .fillColor(COR.branco)
    .text(temAviso ? '!' : '✓', e.x + 7, ay + 12.5, { width: 14, align: 'center', lineBreak: false });
  doc
    .font('S')
    .fontSize(8)
    .fillColor(COR.texto)
    .text(
      temAviso ? `${num(avisos)} ${avisos === 1 ? 'ponto' : 'pontos'} de atenção` : 'Nenhum ponto de atenção',
      e.x + 28,
      ay + 8,
      {
        width: e.w - 34,
        lineBreak: false,
      },
    );
  doc
    .font('R')
    .fontSize(7)
    .fillColor(COR.suave)
    .text(temAviso ? 'Detalhes no fim deste relatório.' : 'Nada para conferir antes de lançar.', e.x + 28, ay + 20, {
      width: e.w - 34,
      lineBreak: false,
    });
}

// ---------- Roteiro de lançamento ----------

export function roteiroPdf(apuracao, inventario, lancados) {
  const tabelas = tabelasRoteiro(apuracao, lancados);
  return documento(
    {
      titulo: `Roteiro de lançamento · ${inventario}`,
      subtitulo: 'O que lançar no sistema patrimonial. Marque a coluna "Lançado" à medida que cada item for lançado.',
    },
    (doc) => {
      const util = largura(doc);
      const gap = 8;
      const w = (util - gap * (tabelas.length - 1)) / tabelas.length;
      const y = doc.y + 2;
      tabelas.forEach((t, i) =>
        indicador(doc, {
          x: MARGEM + i * (w + gap),
          y,
          w,
          h: 62,
          linhas: 2,
          rotulo: t.nome,
          valor: num(t.linhas.length),
          tamanho: 16,
        }),
      );
      doc.y = y + 68;
      for (const t of tabelas) {
        titulo(
          doc,
          t.nome,
          t.lancados === undefined ? num(t.linhas.length) : `${num(t.lancados)} de ${num(t.linhas.length)} lançados`,
        );
        tabela(doc, { ...t, vazio: t.nome === 'Verificar' ? 'Nada a verificar.' : 'Nada a lançar.' });
      }
    },
  );
}

// ---------- Relatório da unidade ----------

// fotos: Map id do registro → JPEG (cadastros e bens em mau estado fotografados no celular).
export function unidadePdf(apuracao, codigo, inventario, registros, fotos = new Map()) {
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

  const parcial = u.situacao === 'concluida' ? '' : ' · PARCIAL: a unidade ainda não foi concluída';
  return documento(
    {
      titulo: `Relatório da unidade ${onde(u)}`,
      subtitulo: `${inventario} · Vistoria: ${duplas || 'não informada'} · ${UNIDADE[u.situacao]?.[0] ?? u.situacao}${parcial}`,
    },
    (doc) => {
      const util = largura(doc);
      const gap = 8;
      const numeros = [
        ['Bens da unidade', u.total],
        ['Conferidos', u.conferidos.length, SITUACAO.conferido],
        ['Não encontrados', u.naoEncontrados.length, SITUACAO.naoEncontrado],
        ['Pendentes', u.pendentes.length, SITUACAO.pendente],
        ['Em outra unidade', u.saiu.length, SITUACAO.outra],
        ['Vieram de outra', u.vieram.length],
        ['Novos', u.novos.length],
        ['Placa substituída', u.substituidos.length],
      ];
      const w = (util - gap * (numeros.length - 1)) / numeros.length;
      const y = doc.y + 2;
      numeros.forEach(([rotulo, valor, cor], i) =>
        indicador(doc, {
          x: MARGEM + i * (w + gap),
          y,
          w,
          h: 62,
          rotulo,
          valor: num(valor),
          cor,
          tamanho: 16,
          linhas: 2,
        }),
      );
      const outra = u.saiu.length;
      const fim = barraDividida(doc, {
        x: MARGEM,
        y: y + 74,
        w: util,
        h: 18,
        partes: [
          { nome: 'Conferidos no lugar', valor: u.conferidos.length, cor: SITUACAO.conferido },
          { nome: 'Em outra unidade', valor: outra, cor: SITUACAO.outra },
          { nome: 'Não encontrados', valor: u.naoEncontrados.length, cor: SITUACAO.naoEncontrado },
          { nome: 'Pendentes', valor: u.pendentes.length, cor: SITUACAO.pendente },
        ],
      });
      doc.y = fim + 4;

      for (const s of secoes.filter((x) => x.linhas.length)) {
        titulo(doc, s.nome, num(s.linhas.length));
        tabela(doc, s);
      }

      fotografias(doc, codigo, registros, fotos);

      if (doc.y > doc.page.height - 200) doc.addPage();
      titulo(doc, 'Termo de vistoria');
      doc
        .font('R')
        .fontSize(10)
        .fillColor(COR.texto)
        .text(
          `Declaro ter ciência da vistoria dos bens móveis da unidade ${u.nome}: ${u.conferidos.length} conferidos, ` +
            `${u.naoEncontrados.length} não encontrados, ${u.vieram.length} de outra unidade, ${u.novos.length} novos e ` +
            `${u.substituidos.length} com placa substituída.`,
          MARGEM,
          doc.y,
          { width: util },
        );
      const ly = doc.y + 55;
      [
        ['Responsável pela unidade', MARGEM],
        ['Departamento de Patrimônio', 440],
      ].forEach(([quem, x]) => {
        doc
          .moveTo(x, ly)
          .lineTo(x + 320, ly)
          .lineWidth(0.75)
          .stroke(COR.texto);
        doc
          .font('R')
          .fontSize(9)
          .fillColor(COR.texto)
          .text(quem, x, ly + 5, { width: 320, align: 'center' });
      });
      doc.text('Data: ____/____/________', MARGEM, ly + 30);
    },
  );
}

// Fotos tiradas na vistoria da unidade, em grade, com a placa e o motivo embaixo.
function fotografias(doc, codigo, registros, fotos) {
  const comFoto = Object.values(registros)
    .filter((r) => r.unidade === codigo && !r.removido && r.temFoto && fotos.has(r.id))
    .sort((a, b) => a.ts - b.ts);
  if (!comFoto.length) return;
  titulo(doc, 'Fotos da vistoria', num(comFoto.length), { espacoMinimo: 200 });
  const util = largura(doc);
  const porLinha = 5;
  const gap = 10;
  const w = (util - gap * (porLinha - 1)) / porLinha;
  const h = w * 0.75;
  let y = doc.y + 6;
  comFoto.forEach((r, i) => {
    const coluna = i % porLinha;
    if (coluna === 0 && i > 0) y += h + 34;
    if (coluna === 0 && y + h + 30 > fimDaPagina(doc)) {
      doc.addPage();
      y = doc.y + 6;
    }
    const x = MARGEM + coluna * (w + gap);
    doc.save().roundedRect(x, y, w, h, 4).fill('#f1f5f9').restore();
    try {
      doc.image(fotos.get(r.id), x, y, { fit: [w, h], align: 'center', valign: 'center' });
    } catch {
      doc.font('R').fontSize(8).fillColor(COR.suave).text('foto ilegível', x, y + h / 2 - 4, { width: w, align: 'center' });
    }
    const motivo =
      r.tipo === 'cadastro'
        ? r.codigoAntigo
          ? 'Placa substituída'
          : 'Item novo'
        : `Estado: ${String(r.estado || 'não informado').toLowerCase()}`;
    doc.font('B').fontSize(9).fillColor(COR.texto).text(r.placa || 'sem placa', x, y + h + 4, { width: w, lineBreak: false, ellipsis: true });
    doc
      .font('R')
      .fontSize(8)
      .fillColor(COR.suave)
      .text(r.tipo === 'cadastro' && r.descricao ? `${motivo} · ${r.descricao}` : motivo, x, y + h + 16, {
        width: w,
        height: 11,
        lineBreak: false,
        ellipsis: true,
      });
  });
  doc.x = MARGEM;
  doc.y = y + h + 34;
}
