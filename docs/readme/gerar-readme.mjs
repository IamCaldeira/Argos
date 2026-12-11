// Gera as imagens do README (identidade visual "plaqueta e leitor").
// Uso: node docs/readme/gerar-readme.mjs
// Tema: a plaqueta de patrimônio, a mira do leitor e os cem olhos de Argos.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const pasta = dirname(fileURLToPath(import.meta.url));
const raiz = join(pasta, '..', '..');
const require = createRequire(join(raiz, 'package.json'));
const bwip = require('bwip-js');

// ---------- Paleta (a mesma do site e do aplicativo) ----------
const NAVY = '#082045';
const NAVY_2 = '#0d2a5a';
const AZUL = '#2055E0';
const LARANJA = '#FE7206';
const PAPEL = '#F4F7FC';
const LINHA = '#D5E0F7';
const TEXTO = '#0f172a';
const SUAVE = '#55657e';
const VERDE = '#15803d';
const AMARELO = '#f5b400';
const VERMELHO = '#b91c1c';
const FONTE = "'Segoe UI', Inter, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Cascadia Mono', Consolas, 'SFMono-Regular', Menlo, monospace";
const SEM_MOVIMENTO = '@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }';

const salvar = (nome, svg) => {
  writeFileSync(join(pasta, nome), svg.replace(/\n\s*\n/g, '\n'));
  console.log('ok', nome);
};

// Ícone do Font Awesome Free (CC BY 4.0) como <svg> aninhado.
function icone(nome, x, y, tamanho, cor) {
  const arq = readFileSync(join(raiz, 'node_modules/@fortawesome/fontawesome-free/svgs/solid', `${nome}.svg`), 'utf8');
  const viewBox = arq.match(/viewBox="([^"]+)"/)[1];
  const d = arq.match(/ d="([^"]+)"/)[1];
  return `<svg x="${x}" y="${y}" width="${tamanho}" height="${tamanho}" viewBox="${viewBox}"><path fill="${cor}" d="${d}"/></svg>`;
}

// Código de barras Code 128 de verdade (bwip-js), encaixado num retângulo.
function barras(texto, x, y, w, h, cor = '#16191d') {
  const svg = bwip.toSVG({ bcid: 'code128', text: texto, height: 10, includetext: false });
  const viewBox = svg.match(/viewBox="([^"]+)"/)[1];
  const corpo = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replaceAll('#000000', cor);
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${viewBox}" preserveAspectRatio="none">${corpo}</svg>`;
}

// Gradiente de alumínio escovado, com id próprio.
const aluminio = (id) => `
  <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#b9bdc1"/><stop offset=".22" stop-color="#eef0f1"/><stop offset=".45" stop-color="#c3c7ca"/>
    <stop offset=".62" stop-color="#a3a8ad"/><stop offset=".82" stop-color="#dfe2e4"/><stop offset="1" stop-color="#b0b5b9"/>
  </linearGradient>
  <pattern id="${id}-escovado" width="4" height="4" patternUnits="userSpaceOnUse">
    <rect width="1" height="4" fill="#fff" opacity=".16"/><rect x="2" width="1" height="4" fill="#000" opacity=".05"/>
  </pattern>`;

// Olho em amêndoa (os cem olhos de Argos).
const olho = (cx, cy, w, cor = '#fff', iris = LARANJA, classe = '') => {
  const h = w * 0.42;
  return `<g class="${classe}" style="transform-origin:${cx}px ${cy}px">
    <path d="M ${cx - w / 2} ${cy} Q ${cx} ${cy - h} ${cx + w / 2} ${cy} Q ${cx} ${cy + h} ${cx - w / 2} ${cy} Z" fill="${cor}"/>
    <circle cx="${cx}" cy="${cy}" r="${w * 0.15}" fill="${iris}"/><circle cx="${cx + w * 0.05}" cy="${cy - w * 0.05}" r="${w * 0.05}" fill="#fff"/></g>`;
};

// Símbolo do Argos (marca/argos-simbolo.svg), com ids renomeados para não colidir.
const simbolo = (x, y, w, h, sufixo) =>
  readFileSync(join(raiz, 'marca/argos-simbolo.svg'), 'utf8')
    .replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${h}" `)
    .replaceAll('foldShadow', `foldShadow${sufixo}`)
    .replaceAll('scleraClip', `scleraClip${sufixo}`);

// Sorteio fixo (as imagens saem sempre iguais).
let semente = 7;
const sorte = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;

// ================= Cabeçalho =================
{
  const W = 1200;
  const H = 340;
  // Campo de olhos: grade discreta; alguns piscam.
  let campo = '';
  let n = 0;
  for (let y = 26; y < H; y += 38)
    for (let x = 22 + ((y / 38) % 2) * 23; x < W; x += 46) {
      n++;
      const vivo = n % 17 === 5;
      campo += vivo
        ? olho(x, y, 22, '#ffffff', LARANJA, `pisca p${n % 4}`).replace('<g ', '<g opacity=".55" ')
        : `<path d="M ${x - 9} ${y} Q ${x} ${y - 7} ${x + 9} ${y} Q ${x} ${y + 7} ${x - 9} ${y} Z" fill="none" stroke="#8fa8d8" stroke-width="1.2" opacity=".22"/>`;
    }
  const mx = 742;
  const my = 46;
  const mw = 400;
  const mh = 190;
  const canto = (x, y, dx, dy) => `<path d="M ${x} ${y + dy * 30} L ${x} ${y} L ${x + dx * 30} ${y}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`;
  const px = mx + 30;
  const py = my + 34;
  const pw = mw - 60;
  const ph = mh - 68;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
<title id="t">Argos: cem olhos, sem perdas. Vistoria patrimonial de bens móveis.</title>
<style>
  .pisca { animation: pisca 6s ease-in-out infinite; }
  .p1 { animation-delay: 1.5s; } .p2 { animation-delay: 3s; } .p3 { animation-delay: 4.5s; }
  .laser { animation: varre 3.2s ease-in-out infinite alternate; }
  .chip { animation: chip 3.2s ease-in-out infinite; }
  @keyframes pisca { 0%, 44%, 52%, 100% { transform: scaleY(1); } 48% { transform: scaleY(.08); } }
  @keyframes varre { from { transform: translateY(0); } to { transform: translateY(${ph - 8}px); } }
  @keyframes chip { 0%, 40% { opacity: .25; } 55%, 90% { opacity: 1; } 100% { opacity: .25; } }
  ${SEM_MOVIMENTO}
</style>
<defs>
  <clipPath id="cartao"><rect width="${W}" height="${H}" rx="24"/></clipPath>
  <radialGradient id="brilho" cx=".78" cy=".45" r=".55"><stop offset="0" stop-color="${AZUL}" stop-opacity=".45"/><stop offset="1" stop-color="${AZUL}" stop-opacity="0"/></radialGradient>
  <linearGradient id="veu" x1="0" x2="1"><stop offset="0" stop-color="${NAVY}" stop-opacity=".2"/><stop offset=".25" stop-color="${NAVY}" stop-opacity=".92"/><stop offset=".55" stop-color="${NAVY}" stop-opacity=".92"/><stop offset=".62" stop-color="${NAVY}" stop-opacity=".35"/><stop offset="1" stop-color="${NAVY}" stop-opacity=".2"/></linearGradient>
  <linearGradient id="feixe" x1="0" x2="1"><stop offset="0" stop-color="${LARANJA}" stop-opacity="0"/><stop offset=".15" stop-color="${LARANJA}"/><stop offset=".85" stop-color="${LARANJA}"/><stop offset="1" stop-color="${LARANJA}" stop-opacity="0"/></linearGradient>
  ${aluminio('alu')}
</defs>
<g clip-path="url(#cartao)">
  <rect width="${W}" height="${H}" fill="${NAVY}"/>
  <rect width="${W}" height="${H}" fill="url(#brilho)"/>
  ${campo}
  <rect width="${W}" height="${H}" fill="url(#veu)"/>
  <rect y="${H - 6}" width="${W}" height="6" fill="${LARANJA}"/>
</g>
<rect x="64" y="86" width="150" height="150" rx="34" fill="#fff"/>
${simbolo(82, 112, 114, 94, 'Cab')}
<text x="250" y="176" font-family="${FONTE}" font-weight="800" font-size="104" letter-spacing="12" fill="#fff">ARGOS</text>
<text x="254" y="226" font-family="${FONTE}" font-weight="600" font-size="31" fill="${LARANJA}">Cem olhos, sem perdas</text>
<text x="255" y="270" font-family="${MONO}" font-size="15" letter-spacing="3" fill="#9fb3d9">VISTORIA PATRIMONIAL · BENS MÓVEIS</text>
<g>
  <rect x="${mx}" y="${my}" width="${mw}" height="${mh}" rx="18" fill="#000" opacity=".18"/>
  ${canto(mx, my, 1, 1)}${canto(mx + mw, my, -1, 1)}${canto(mx, my + mh, 1, -1)}${canto(mx + mw, my + mh, -1, -1)}
  <g transform="rotate(-1.5 ${px + pw / 2} ${py + ph / 2})">
    <rect x="${px + 3}" y="${py + 6}" width="${pw}" height="${ph}" rx="14" fill="#000" opacity=".35"/>
    <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="14" fill="url(#alu)" stroke="#2c3035" stroke-width="2"/>
    <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="14" fill="url(#alu-escovado)"/>
    <circle cx="${px + 62}" cy="${py + ph / 2}" r="42" fill="#fff" stroke="#2c3035" stroke-opacity=".25"/>
    ${simbolo(px + 28, py + ph / 2 - 30, 68, 56, 'Placa')}
    <text x="${px + 222}" y="${py + 32}" text-anchor="middle" font-family="${FONTE}" font-weight="800" font-size="19" letter-spacing="1" fill="#16191d">PATRIMÔNIO</text>
    ${barras('000100', px + 128, py + 42, 188, 40)}
    <text x="${px + 222}" y="${py + 112}" text-anchor="middle" font-family="${FONTE}" font-weight="800" font-size="27" letter-spacing="4" fill="#16191d">000100</text>
  </g>
  <g class="laser"><rect x="${mx + 14}" y="${py - 2}" width="${mw - 28}" height="4" rx="2" fill="url(#feixe)"/><rect x="${mx + 14}" y="${py - 8}" width="${mw - 28}" height="16" rx="8" fill="${LARANJA}" opacity=".16"/></g>
  <g class="chip">
    <rect x="${mx + mw / 2 - 118}" y="${my + mh + 20}" width="236" height="40" rx="20" fill="${VERDE}"/>
    ${icone('circle-check', mx + mw / 2 - 100, my + mh + 30, 20, '#fff')}
    <text x="${mx + mw / 2 + 12}" y="${my + mh + 47}" text-anchor="middle" font-family="${FONTE}" font-weight="700" font-size="17" fill="#fff">Confere · 000100</text>
  </g>
</g>
</svg>`;
  salvar('cabecalho.svg', svg);
}

// ================= Divisor: tira de código de barras com um olho no meio =================
{
  const W = 1200;
  let x = 0;
  let tiras = '';
  while (x < W) {
    const larg = 1 + Math.floor(sorte() * 3);
    const vao = 2 + Math.floor(sorte() * 4);
    const dist = Math.abs(x + larg / 2 - W / 2);
    if (dist > 52) {
      const op = Math.max(0, 0.75 - (dist / (W / 2)) * 0.75);
      tiras += `<rect x="${x}" y="8" width="${larg}" height="14" fill="#7d93bd" opacity="${op.toFixed(2)}"/>`;
    }
    x += larg + vao;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 30" width="${W}" height="30" role="presentation">
${tiras}
<rect x="${W / 2 - 40}" y="2" width="80" height="26" rx="13" fill="${NAVY}"/>
${olho(W / 2, 15, 40, '#fff', LARANJA)}
</svg>`;
  salvar('divisor.svg', svg);
}

// ================= Selos de seção: plaqueta pequena com número =================
for (let i = 1; i <= 9; i++) {
  const nn = String(i).padStart(2, '0');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 92 36" width="92" height="36" role="img" aria-label="${nn}">
<defs>${aluminio('a')}</defs>
<rect x="1" y="1" width="90" height="34" rx="7" fill="url(#a)" stroke="#2c3035" stroke-width="1.4"/>
<rect x="1" y="1" width="90" height="34" rx="7" fill="url(#a-escovado)"/>
${barras(`0000${nn}`, 9, 8, 40, 20)}
<text x="71" y="25.5" text-anchor="middle" font-family="${FONTE}" font-weight="800" font-size="18" fill="#16191d">${nn}</text>
</svg>`;
  salvar(`secao-${nn}.svg`, svg);
}

// ================= Fluxo: como a vistoria anda =================
{
  const W = 1200;
  const H = 300;
  const passos = [
    ['cloud-arrow-down', 'Baixe a base', 'Usuário e senha no aplicativo'],
    ['barcode', 'Leia as placas', 'Sala por sala, sem internet'],
    ['paper-plane', 'Envie ao Argos', 'Sozinho, quando houver sinal'],
    ['list-check', 'Lance e relate', 'Roteiro pronto e relatórios'],
  ];
  const cx = (i) => 150 + i * 300;
  const cy = 128;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
<title id="t">Como a vistoria anda: baixe a base, leia as placas, envie ao Argos, lance e relate.</title>
<style>
  .ponto { animation: anda 6s ease-in-out infinite; }
  @keyframes anda { 0% { transform: translateX(0); } 100% { transform: translateX(900px); } }
  ${SEM_MOVIMENTO}
</style>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="22" fill="${PAPEL}" stroke="${LINHA}" stroke-width="2"/>
<rect x="40" y="34" width="6" height="22" rx="3" fill="${LARANJA}"/>
<text x="58" y="52" font-family="${MONO}" font-size="16" letter-spacing="4" fill="${NAVY}">COMO A VISTORIA ANDA</text>
<line x1="${cx(0)}" y1="${cy}" x2="${cx(3)}" y2="${cy}" stroke="${LARANJA}" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round"/>
<g class="ponto"><circle cx="${cx(0)}" cy="${cy}" r="7" fill="${LARANJA}"/><circle cx="${cx(0)}" cy="${cy}" r="14" fill="${LARANJA}" opacity=".2"/></g>
${passos
  .map(
    ([ic, titulo, desc], i) => `
<circle cx="${cx(i)}" cy="${cy}" r="44" fill="${NAVY}"/>
${icone(ic, cx(i) - 20, cy - 20, 40, '#fff')}
<circle cx="${cx(i) + 34}" cy="${cy - 32}" r="15" fill="${LARANJA}" stroke="${PAPEL}" stroke-width="3"/>
<text x="${cx(i) + 34}" y="${cy - 26}" text-anchor="middle" font-family="${FONTE}" font-weight="800" font-size="16" fill="#fff">${i + 1}</text>
<text x="${cx(i)}" y="${cy + 88}" text-anchor="middle" font-family="${FONTE}" font-weight="700" font-size="25" fill="${NAVY}">${titulo}</text>
<text x="${cx(i)}" y="${cy + 118}" text-anchor="middle" font-family="${FONTE}" font-size="17" fill="${SUAVE}">${desc}</text>`,
  )
  .join('')}
</svg>`;
  salvar('fluxo.svg', svg);
}

// ================= Cores: o que o celular responde =================
{
  const W = 1200;
  const H = 280;
  const cartoes = [
    [VERDE, '#fff', 'Confere', '20409', 'Bebedouro industrial inox'],
    [AZUL, '#fff', 'Placa nova', '90123', 'Sem cadastro: registre ali'],
    [AMARELO, '#1c1f23', 'Outra unidade', '20088', 'Pertence a 02.01.003'],
    [VERMELHO, '#fff', 'Não lido', '?', 'Digite ou leia o número'],
  ];
  const cw = 264;
  const gap = (W - 80 - cw * 4) / 3;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
<title id="t">O que o celular responde: verde confere, azul placa nova, amarelo outra unidade, vermelho não lido.</title>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="22" fill="${NAVY}"/>
<rect x="40" y="34" width="6" height="22" rx="3" fill="${LARANJA}"/>
<text x="58" y="52" font-family="${MONO}" font-size="16" letter-spacing="4" fill="#c9d6f2">O QUE O CELULAR RESPONDE</text>
${cartoes
  .map(([fundo, cor, rotulo, num, desc], i) => {
    const x = 40 + i * (cw + gap);
    const m = x + cw / 2;
    return `
<rect x="${x}" y="80" width="${cw}" height="164" rx="20" fill="${fundo}"/>
<text x="${m}" y="114" text-anchor="middle" font-family="${FONTE}" font-size="19" fill="${cor}">${rotulo}</text>
<text x="${m}" y="170" text-anchor="middle" font-family="${FONTE}" font-weight="800" font-size="50" letter-spacing="2" fill="${cor}">${num}</text>
<text x="${m}" y="210" text-anchor="middle" font-family="${FONTE}" font-size="16" fill="${cor}" opacity=".92">${desc}</text>`;
  })
  .join('')}
</svg>`;
  salvar('cores.svg', svg);
}

// ================= Recursos =================
{
  const itens = [
    ['plane', 'Sem internet', 'A base vai no celular e a vistoria segue sem sinal.'],
    ['barcode', 'Leitura pela câmera', 'Toque para focar, pinça para zoom, uma placa por vez.'],
    ['font', 'Número impresso', 'Código riscado? O app lê o número e sugere placas.'],
    ['rotate-left', 'Desfazer e resumo', 'Corrige uma leitura e mostra o dia da dupla.'],
    ['camera', 'Foto do estado', 'Bens regulares ou péssimos ganham foto no relatório.'],
    ['users', 'Várias duplas', 'As leituras se juntam, com quem leu e quando.'],
    ['paper-plane', 'Envio automático', 'Com sinal, tudo vai ao Argos a cada minuto.'],
    ['list-check', 'Roteiro de lançamento', 'Transferências, novos e substituições separados.'],
    ['file-pdf', 'Relatórios', 'PDF e Excel por unidade e do inventário inteiro.'],
    ['code-compare', 'Comparar inventários', 'O que foi recuperado, sumiu ou mudou de unidade.'],
    ['shield-halved', 'Acesso seguro', 'Perfis, verificação em duas etapas e PIN no celular.'],
    ['server', 'Servidor próprio', 'Docker, HTTPS automático e backup cifrado.'],
  ];
  const W = 1200;
  const linhas = Math.ceil(itens.length / 2);
  const ch = 104;
  const H = 96 + linhas * (ch + 16) + 20;
  const cw = (W - 80 - 20) / 2;
  const acentos = [AZUL, LARANJA, VERDE, AZUL, AMARELO, AZUL, LARANJA, VERDE, AZUL, AMARELO, VERDE, LARANJA];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
<title id="t">Recursos do Argos</title>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="22" fill="${PAPEL}" stroke="${LINHA}" stroke-width="2"/>
<rect x="40" y="34" width="6" height="22" rx="3" fill="${LARANJA}"/>
<text x="58" y="52" font-family="${MONO}" font-size="16" letter-spacing="4" fill="${NAVY}">O QUE O ARGOS FAZ</text>
${itens
  .map(([ic, titulo, desc], i) => {
    const x = 40 + (i % 2) * (cw + 20);
    const y = 86 + Math.floor(i / 2) * (ch + 16);
    const ac = acentos[i];
    return `
<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="16" fill="#fff" stroke="${LINHA}" stroke-width="1.5"/>
<rect x="${x + 8}" y="${y + 18}" width="6" height="${ch - 36}" rx="3" fill="${ac}"/>
<rect x="${x + 28}" y="${y + 22}" width="60" height="60" rx="16" fill="${NAVY}"/>
${icone(ic, x + 44, y + 38, 28, '#fff')}
<text x="${x + 108}" y="${y + 47}" font-family="${FONTE}" font-weight="700" font-size="23" fill="${NAVY}">${titulo}</text>
<text x="${x + 108}" y="${y + 76}" font-family="${FONTE}" font-size="17" fill="${SUAVE}">${desc}</text>`;
  })
  .join('')}
</svg>`;
  salvar('recursos.svg', svg);
}
