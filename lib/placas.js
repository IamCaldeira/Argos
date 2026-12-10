// Página de placas de teste: códigos de barras dos bens reais de uma unidade, para testar a câmera
// do celular com a tela do computador ou com a folha impressa.
import bwipjs from 'bwip-js';
import { normalizar } from '../comum/regras.js';

export const escapar = (t) =>
  String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function codigoDeBarras(texto) {
  return bwipjs.toSVG({
    bcid: 'code128',
    text: String(texto),
    height: 13,
    includetext: false,
    paddingwidth: 10,
    paddingheight: 4,
    backgroundcolor: 'FFFFFF',
  });
}

// Números que não existem na base, para "sem cadastro" e "placa nova" darem o resultado esperado.
export function placasLivres(bens, quantas) {
  const usadas = new Set(bens.map((b) => normalizar(b.placa)));
  const livres = [];
  for (let n = 999_999; livres.length < quantas && n > 0; n--) if (!usadas.has(String(n))) livres.push(String(n));
  return livres;
}

const cartao = (placa, titulo, detalhe) => `
  <figure class="placa">
    <div class="barras">${codigoDeBarras(placa)}</div>
    <strong>${escapar(placa)}</strong>
    <figcaption><span>${escapar(titulo)}</span>${detalhe ? `<small>${escapar(detalhe)}</small>` : ''}</figcaption>
  </figure>`;

const grupo = (tom, icone, titulo, texto, cartoes) =>
  cartoes.length
    ? `<section class="grupo" data-tom="${tom}">
    <header><i class="fa-solid fa-${icone}" aria-hidden="true"></i><div><h2>${titulo}</h2><p>${texto}</p></div>
    <span class="conta">${cartoes.length}</span></header>
    <div class="grade">${cartoes.join('')}</div>
  </section>`
    : '';

export function paginaDePlacas(todos, unidade) {
  const bens = todos.filter((b) => !b.baixado);
  const comPlaca = bens.filter((b) => normalizar(b.placa));
  const locais = new Map();
  for (const b of bens) {
    const l = locais.get(b.localizacao.codigo) ?? { ...b.localizacao, total: 0 };
    l.total++;
    locais.set(b.localizacao.codigo, l);
  }
  const alvo = locais.has(unidade) ? unidade : (comPlaca[0]?.localizacao.codigo ?? null);
  const local = locais.get(alvo);

  let corpo;
  if (!alvo) {
    corpo = `<div class="vazio"><i class="fa-solid fa-box-open" aria-hidden="true"></i>
      <h2>Nenhum bem na base</h2><p>Envie o relatório de bens em <a href="/#/base">Base de bens</a> para gerar as placas de teste.</p></div>`;
  } else {
    const doLocal = comPlaca.filter((b) => b.localizacao.codigo === alvo).slice(0, 24);
    // Até dois bens de unidades diferentes, para ver o amarelo "pertence a outra unidade".
    const outros = [];
    for (const b of comPlaca) {
      if (b.localizacao.codigo === alvo || outros.some((o) => o.localizacao.codigo === b.localizacao.codigo)) continue;
      outros.push(b);
      if (outros.length === 2) break;
    }
    const [semCadastro, ...novas] = placasLivres(bens, 4);
    corpo = [
      grupo(
        'verde',
        'circle-check',
        'Devem dar verde',
        `Bens desta unidade: o celular responde "Confere".`,
        doLocal.map((b) => cartao(b.placa, b.descricao, b.localizacao.codigo)),
      ),
      grupo(
        'amarelo',
        'triangle-exclamation',
        'Devem dar amarelo',
        'Bem de outra unidade e placa que não existe na base.',
        [
          ...outros.map((b) =>
            cartao(b.placa, b.descricao, `de outra unidade: ${b.localizacao.codigo} ${b.localizacao.nome}`),
          ),
          cartao(semCadastro, 'Placa sem cadastro', 'não consta na base'),
        ],
      ),
      grupo(
        'azul',
        'tag',
        'Placas novas em branco',
        'Para testar "Cadastrar item" e a substituição de placa.',
        novas.map((p) => cartao(p, 'Placa nova', 'para cadastrar ou substituir')),
      ),
    ].join('');
  }

  const opcoes = [...locais.values()]
    .sort((a, b) => a.codigo.localeCompare(b.codigo))
    .map(
      (l) =>
        `<option value="${escapar(l.codigo)}"${l.codigo === alvo ? ' selected' : ''}>${escapar(`${l.codigo} ${l.nome} (${l.total})`)}</option>`,
    )
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Placas de teste · Argos</title>
<link rel="icon" href="/icone.svg" />
<link rel="stylesheet" href="/fa/css/fontawesome.min.css" />
<link rel="stylesheet" href="/fa/css/solid.min.css" />
<style>
@font-face { font-family: Inter; font-weight: 100 500; src: url('/fontes/Inter-Regular.ttf'); }
@font-face { font-family: Inter; font-weight: 600 700; src: url('/fontes/Inter-SemiBold.ttf'); }
@font-face { font-family: Inter; font-weight: 800 900; src: url('/fontes/Inter-ExtraBold.ttf'); }
:root { --marca: #082045; --primaria: #1f4fd1; --destaque: #fe7206; --borda: #e2e8f0; --suave: #64748b; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Inter, system-ui, sans-serif; color: #0f172a; background: #f8fafc; -webkit-font-smoothing: antialiased; }
.topo { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.7rem 1.5rem;
  background: var(--marca); color: #fff; border-bottom: 3px solid var(--destaque); }
.topo a { display: flex; align-items: center; gap: 0.7rem; color: #fff; text-decoration: none; }
.icone { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; background: #fff; }
.topo strong { font-size: 1.1rem; font-weight: 800; letter-spacing: 0.14em; }
.topo small { display: block; font-size: 0.75rem; color: #bfd0ea; letter-spacing: 0; font-weight: 500; }
.org { display: flex; align-items: center; gap: 0.6rem; font-size: 0.85rem; color: #dbe5f5; }
main { max-width: 1200px; margin: 0 auto; padding: 1.75rem 1.5rem 3rem; display: grid; gap: 1.25rem; }
.sobre { margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--primaria); }
h1 { margin: 0.2rem 0 0; font-size: 1.8rem; font-weight: 800; letter-spacing: -0.02em; }
.desc { margin: 0.4rem 0 0; color: var(--suave); font-size: 0.92rem; max-width: 70ch; }
.ferramentas { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; background: #fff; border: 1px solid var(--borda);
  border-radius: 12px; padding: 1rem 1.25rem; box-shadow: 0 1px 2px rgb(15 23 42 / 0.04), 0 8px 24px rgb(15 23 42 / 0.05); }
label { display: grid; gap: 0.35rem; flex: 1 1 360px; font-size: 0.85rem; font-weight: 600; color: #334155; }
select, .botao { font: inherit; font-size: 0.9rem; min-height: 42px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; }
select { padding: 0.5rem 0.75rem; font-weight: 400; }
.botao { display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.5rem 1rem; font-weight: 600; cursor: pointer; text-decoration: none; color: #334155; }
.botao:hover { background: #e8eefb; color: var(--primaria); border-color: rgb(32 85 224 / 0.4); }
.botao.primario { background: var(--primaria); border-color: var(--primaria); color: #fff; }
.botao.primario:hover { background: #2055e0; color: #fff; }
.grupo { background: #fff; border: 1px solid var(--borda); border-radius: 12px; overflow: hidden; break-inside: auto; }
.grupo > header { display: flex; align-items: center; gap: 0.85rem; padding: 0.9rem 1.25rem; border-bottom: 1px solid var(--borda); border-left: 5px solid; }
.grupo > header > i { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; }
.grupo h2 { margin: 0; font-size: 1rem; }
.grupo header p { margin: 0.15rem 0 0; font-size: 0.85rem; color: var(--suave); }
.conta { margin-left: auto; font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: 99px; background: #f1f5f9; color: #475569; }
.grupo[data-tom='verde'] > header { border-left-color: #15803d; }
.grupo[data-tom='verde'] > header > i { background: #d1fae5; color: #047857; }
.grupo[data-tom='amarelo'] > header { border-left-color: #f59e0b; }
.grupo[data-tom='amarelo'] > header > i { background: #fef3c7; color: #b45309; }
.grupo[data-tom='azul'] > header { border-left-color: var(--primaria); }
.grupo[data-tom='azul'] > header > i { background: #dbeafe; color: #1e40af; }
.grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 1rem; padding: 1.25rem; }
.placa { margin: 0; display: grid; justify-items: center; gap: 0.3rem; text-align: center; padding: 0.9rem 0.8rem 0.8rem;
  border: 1px solid var(--borda); border-radius: 10px; background: #fff; break-inside: avoid; }
.barras svg { width: 100%; max-width: 220px; height: auto; display: block; }
.placa strong { font-size: 1.35rem; font-weight: 800; letter-spacing: 0.08em; font-variant-numeric: tabular-nums; }
.placa figcaption { display: grid; gap: 0.1rem; font-size: 0.8rem; line-height: 1.3; }
.placa figcaption span { font-weight: 600; overflow-wrap: anywhere; }
.placa figcaption small { color: var(--suave); }
.vazio { text-align: center; padding: 3.5rem 1rem; background: #fff; border: 1px dashed #cbd5e1; border-radius: 12px; }
.vazio i { font-size: 2rem; color: #cbd5e1; }
.vazio h2 { font-size: 1.05rem; margin: 0.75rem 0 0.3rem; }
.vazio p { margin: 0; color: var(--suave); }
@media print {
  @page { margin: 12mm; }
  body { background: #fff; }
  .topo, .ferramentas, .desc { display: none; }
  main { padding: 0; max-width: none; gap: 0.75rem; }
  h1 { font-size: 1.2rem; }
  .grupo { border: 0; }
  .grupo > header { padding: 0.4rem 0.6rem; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .grade { grid-template-columns: repeat(3, 1fr); gap: 6mm; padding: 4mm 0; }
  .placa { border: 1px dashed #94a3b8; border-radius: 0; }
}
</style>
</head>
<body>
<header class="topo">
  <a href="/"><span class="icone"><img src="/icone.svg" alt="" width="28" height="28" /></span>
    <span><strong>ARGOS</strong><small>Voltar ao painel</small></span></a>
  <span class="org"><img src="/brasao.png" alt="Brasão do Município de Caldeira de Minas" width="38" height="39" /> Prefeitura Municipal de Caldeira de Minas</span>
</header>
<main>
  <div>
    <p class="sobre">Teste da câmera</p>
    <h1>Placas de teste${local ? ` · ${escapar(local.codigo)} ${escapar(local.nome)}` : ''}</h1>
    <p class="desc">Abra a unidade no aplicativo e aponte o celular para a tela ou para a folha impressa.
      Cada grupo mostra a cor que o aplicativo deve responder.</p>
  </div>
  ${
    alvo
      ? `<form class="ferramentas" method="get" action="/placas">
    <label>Unidade
      <select name="unidade" data-enviar>${opcoes}</select>
    </label>
    <noscript><button class="botao">Trocar</button></noscript>
    <button type="button" class="botao primario" data-imprimir><i class="fa-solid fa-print" aria-hidden="true"></i> Imprimir</button>
    <a class="botao" href="/#/base"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Voltar ao Argos</a>
  </form>`
      : ''
  }
  ${corpo}
</main>
<script src="/placas-pagina.js"></script>
</body>
</html>`;
}
