// Brasões da cidade fictícia de Caldeira de Minas (MG), usada nas demonstrações do Argos.
// Uso: node marca/gerar-brasoes.mjs   → marca/rascunhos/brasao-caldeira-{a,b,c}.svg
//   e o escolhido (A), recortado, em marca/brasao-caldeira.svg.
// O PNG usado no site, no app e no PDF (marca/brasao-caldeira.png, 744 × 786) é esse SVG
// exportado num navegador em 2×.
// Heráldica municipal brasileira: coroa mural, escudo, suportes de ramos e listel com o nome.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = join(dirname(fileURLToPath(import.meta.url)), 'rascunhos');
mkdirSync(pasta, { recursive: true });
const W = 480;
const H = 500;
const CX = 240;
const ESCOLHIDO = 'a';
const RECORTE = [54, 41, 372, 393]; // limites do desenho do brasão A, com folga para o contorno
const f = (n) => +n.toFixed(1);

// ---------- Esmaltes ----------
const OURO = '#E2AE1C';
const OURO_ESC = '#7a5600';
const PRATA = '#EEF1F4';
const BLAU = '#1F4FA8';
const GOLES = '#C0262D';
const SINOPLE = '#2E7D32';
const CONTORNO = '#1d1d1f';

// ---------- Geometria ----------
const bez = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]);
};
const tang = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((i) => 3 * u * u * (p1[i] - p0[i]) + 6 * u * t * (p2[i] - p1[i]) + 3 * t * t * (p3[i] - p2[i]));
};

// Coroa mural: cinco torres visíveis (cidade), com ameias e portas.
function coroa(y, larg, cor, escuro) {
  const x0 = CX - larg / 2;
  const tw = larg / 7.2;
  const vao = (larg - 5 * tw) / 4;
  let torres = '';
  for (let i = 0; i < 5; i++) {
    const x = x0 + i * (tw + vao);
    const alto = i === 2 ? 6 : 0;
    const topo = y + 10 - alto;
    const m = tw / 5;
    torres += `<path d="M ${f(x)} ${y + 44} V ${f(topo)} h ${f(m)} v -9 h ${f(m)} v 9 h ${f(m)} v -9 h ${f(m)} v 9 h ${f(m)} V ${y + 44} Z" fill="${cor}" stroke="${CONTORNO}" stroke-width="2.2" stroke-linejoin="round"/>`;
    torres += `<path d="M ${f(x + tw / 2 - 5)} ${y + 44} v -11 a 5 5 0 0 1 10 0 v 11 Z" fill="${escuro}"/>`;
    torres += `<rect x="${f(x + tw / 2 - 2)}" y="${f(topo + 8)}" width="4" height="7" rx="2" fill="${escuro}"/>`;
  }
  return `<g>${torres}
    <rect x="${f(x0 - 8)}" y="${y + 42}" width="${f(larg + 16)}" height="20" rx="3" fill="${cor}" stroke="${CONTORNO}" stroke-width="2.2"/>
    <path d="M ${f(x0 - 8)} ${y + 52} H ${f(x0 + larg + 8)} ${Array.from({ length: 11 }, (_, i) => `M ${f(x0 + i * ((larg + 16) / 10) - 8 + (i % 2) * 8)} ${y + 42} v 10`).join(' ')}" stroke="${escuro}" stroke-width="1.4" opacity=".55"/>
  </g>`;
}

// Escudos.
const ESCUDO = {
  // Português: lados retos e base arredondada.
  portugues: `M 150 116 H 330 V 262 Q 330 346 240 356 Q 150 346 150 262 Z`,
  // Samnítico (o mais comum nos brasões municipais): base com ponta.
  samnitico: `M 148 116 H 332 V 276 Q 332 326 284 338 Q 252 345 240 364 Q 228 345 196 338 Q 148 326 148 276 Z`,
  // Redondo, para a versão moderna.
  moderno: `M 154 116 H 326 Q 334 116 334 124 V 250 Q 334 350 240 362 Q 146 350 146 250 V 124 Q 146 116 154 116 Z`,
};

// Ramo de café (folhas e frutos), de baixo do escudo subindo pela lateral.
function ramo(lado, folha, fruto) {
  const s = lado === 'e' ? -1 : 1;
  const p0 = [CX + s * 18, 392];
  const p1 = [CX + s * 150, 388];
  const p2 = [CX + s * 150, 250];
  const p3 = [CX + s * 112, 128];
  const c = (p) => p.map(f).join(' ');
  let g = `<path d="M ${c(p0)} C ${c(p1)} ${c(p2)} ${c(p3)}" fill="none" stroke="#5b3a1a" stroke-width="4" stroke-linecap="round"/>`;
  let k = 0;
  for (let t = 0.1; t < 0.98; t += 0.075) {
    const [x, y] = bez(p0, p1, p2, p3, t);
    const [dx, dy] = tang(p0, p1, p2, p3, t);
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    const lado2 = k++ % 2 ? 1 : -1;
    const tam = 1 - t * 0.35;
    const rot = ang + lado2 * 48;
    g += `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">
      <path d="M 0 0 Q ${f(14 * tam)} ${f(-9 * tam)} ${f(30 * tam)} 0 Q ${f(14 * tam)} ${f(9 * tam)} 0 0 Z" fill="${folha}" stroke="${CONTORNO}" stroke-width="1.3"/>
      <path d="M 2 0 H ${f(26 * tam)}" stroke="${CONTORNO}" stroke-width=".8" opacity=".55"/></g>`;
    if (fruto && k % 2 === 0 && t < 0.85) {
      const nx = x - lado2 * Math.sin((ang * Math.PI) / 180) * 7;
      const ny = y + lado2 * Math.cos((ang * Math.PI) / 180) * 7;
      g += `<circle cx="${f(nx)}" cy="${f(ny)}" r="4.6" fill="${fruto}" stroke="${CONTORNO}" stroke-width="1"/><circle cx="${f(nx + 6)}" cy="${f(ny + 3)}" r="4" fill="${fruto}" stroke="${CONTORNO}" stroke-width="1"/>`;
    }
  }
  return g;
}

// Listel: faixa curva com o nome, pontas dobradas e datas.
function listel(cor, escuro, texto, esquerda, direita, y = 404) {
  const curva = `M 92 ${y - 14} Q 240 ${y + 40} 388 ${y - 14}`;
  const ponta = (x, s) =>
    `<path d="M ${x} ${y - 30} l ${s * 40} 6 l ${s * -12} 18 l ${s * 12} 18 l ${s * -40} -6 Z" fill="${escuro}" stroke="${CONTORNO}" stroke-width="2" stroke-linejoin="round"/>`;
  return `<g>
    ${ponta(100, -1)}${ponta(380, 1)}
    <path d="${curva}" fill="none" stroke="${CONTORNO}" stroke-width="38"/>
    <path d="${curva}" fill="none" stroke="${cor}" stroke-width="33.5"/>
    <path id="curvaListel" d="M 92 ${y - 8} Q 240 ${y + 46} 388 ${y - 8}" fill="none"/>
    <text font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="21" letter-spacing="2" fill="#fff">
      <textPath href="#curvaListel" startOffset="50%" text-anchor="middle">${texto}</textPath></text>
  </g>`;
}

// Caldeirão de ouro com três vapores.
function caldeirao(cx, cy, e, cor = OURO, vapor = PRATA) {
  return `<g transform="translate(${cx} ${cy}) scale(${e})">
    <path d="M -26 -40 q -8 -10 0 -20 q 8 -10 0 -20 M 0 -42 q -8 -10 0 -20 q 8 -10 0 -20 M 26 -40 q -8 -10 0 -20 q 8 -10 0 -20" fill="none" stroke="${vapor}" stroke-width="6" stroke-linecap="round"/>
    <path d="M -50 -26 q -16 0 -16 14 q 0 12 14 12" fill="none" stroke="${CONTORNO}" stroke-width="9"/><path d="M -50 -26 q -16 0 -16 14 q 0 12 14 12" fill="none" stroke="${cor}" stroke-width="5"/>
    <path d="M 50 -26 q 16 0 16 14 q 0 12 -14 12" fill="none" stroke="${CONTORNO}" stroke-width="9"/><path d="M 50 -26 q 16 0 16 14 q 0 12 -14 12" fill="none" stroke="${cor}" stroke-width="5"/>
    <path d="M -36 28 l -10 22 M 36 28 l 10 22 M 0 34 v 18" stroke="${CONTORNO}" stroke-width="7" stroke-linecap="round"/>
    <path d="M -52 -28 H 52 Q 54 34 0 38 Q -54 34 -52 -28 Z" fill="${cor}" stroke="${CONTORNO}" stroke-width="3"/>
    <path d="M -40 -8 Q -36 22 -8 28" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/>
    <rect x="-58" y="-34" width="116" height="13" rx="6.5" fill="${cor}" stroke="${CONTORNO}" stroke-width="3"/>
  </g>`;
}

// Serra: silhueta contínua de picos, com vales entre eles.
function serra(y, cor, picos = [[178, 52], [240, 78], [302, 52]], x0 = 130, x1 = 350) {
  let d = `M ${x0} ${y} L ${picos[0][0] - 50} ${y}`;
  picos.forEach(([x, h], i) => {
    d += ` L ${x} ${y - h}`;
    const prox = picos[i + 1];
    if (prox) d += ` L ${f((x + prox[0]) / 2)} ${f(y - Math.min(h, prox[1]) * 0.4)}`;
  });
  d += ` L ${picos.at(-1)[0] + 50} ${y} L ${x1} ${y} V ${y + 120} H ${x0} Z`;
  // Neve (ou brilho) no alto de cada pico.
  const topos = picos.map(([x, h]) => `<path d="M ${x - h * 0.28} ${f(y - h * 0.62)} L ${x} ${y - h} L ${x + h * 0.28} ${f(y - h * 0.62)} L ${x + h * 0.1} ${f(y - h * 0.68)} L ${x} ${f(y - h * 0.6)} L ${x - h * 0.1} ${f(y - h * 0.68)} Z" fill="#fff" opacity=".55"/>`).join('');
  return `<path d="${d}" fill="${cor}" stroke="${CONTORNO}" stroke-width="2.5" stroke-linejoin="round"/>${topos}`;
}

// Ondas (águas termais).
const ondas = (y0, n, cor1, cor2) =>
  Array.from({ length: n }, (_, i) => {
    const y = y0 + i * 18;
    let d = `M 130 ${y}`;
    for (let x = 130; x < 350; x += 30) d += ` q 7.5 -8 15 0 q 7.5 8 15 0`;
    return `<path d="${d} V ${y + 18} H 130 Z" fill="${i % 2 ? cor2 : cor1}"/>`;
  }).join('');

// Sol nascente.
const sol = (cx, cy, r, cor) =>
  `<g>${Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI + (i * Math.PI) / 12;
    return `<path d="M ${f(cx + Math.cos(a) * (r + 6))} ${f(cy + Math.sin(a) * (r + 6))} L ${f(cx + Math.cos(a) * (r + 24))} ${f(cy + Math.sin(a) * (r + 24))}" stroke="${cor}" stroke-width="5" stroke-linecap="round"/>`;
  }).join('')}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cor}" stroke="${CONTORNO}" stroke-width="2"/></g>`;

// Picareta e martelo cruzados (mineração).
const mineracao = (cx, cy, e, cor) => `<g transform="translate(${cx} ${cy}) scale(${e})" stroke="${CONTORNO}" stroke-width="2.5" stroke-linejoin="round">
  <g transform="rotate(45)"><rect x="-4.5" y="-52" width="9" height="104" rx="3" fill="#8a5a2b"/><path d="M -40 -46 Q 0 -66 40 -46 Q 0 -56 -40 -46 Z" fill="${cor}"/></g>
  <g transform="rotate(-45)"><rect x="-4.5" y="-52" width="9" height="104" rx="3" fill="#8a5a2b"/><rect x="-22" y="-62" width="44" height="20" rx="3" fill="${cor}"/></g>
</g>`;

function brasao(nome, { escudo, campo, suportes, coroaCor, listelCor }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Brasão de Caldeira de Minas">
<title>Brasão do Município de Caldeira de Minas (fictício)</title>
<defs><clipPath id="campo"><path d="${ESCUDO[escudo]}"/></clipPath></defs>
${suportes ?? ''}
${coroa(52, 196, ...coroaCor)}
<g clip-path="url(#campo)">${campo}</g>
<path d="${ESCUDO[escudo]}" fill="none" stroke="${OURO}" stroke-width="9"/>
<path d="${ESCUDO[escudo]}" fill="none" stroke="${CONTORNO}" stroke-width="3"/>
${listel(...listelCor, 'CALDEIRA DE MINAS', '1891', '1948')}
</svg>`;
  writeFileSync(join(pasta, `brasao-caldeira-${nome}.svg`), svg);
  // O escolhido vai recortado no desenho (sem a margem do quadro de rascunho).
  if (nome === ESCOLHIDO)
    writeFileSync(join(pasta, '..', 'brasao-caldeira.svg'), svg.replace(`viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"`, `viewBox="${RECORTE.join(' ')}" width="${RECORTE[2]}" height="${RECORTE[3]}"`));
  console.log('ok', nome);
}

// A — Clássico mineiro: céu azul com caldeirão de ouro, serra verde e águas termais.
brasao('a', {
  escudo: 'samnitico',
  campo: `<rect x="130" y="100" width="220" height="280" fill="${BLAU}"/>
    ${caldeirao(240, 196, 0.78)}
    ${serra(292, SINOPLE, [[186, 34], [240, 52], [294, 34]])}
    ${ondas(300, 4, PRATA, BLAU)}`,
  suportes: ramo('e', SINOPLE, GOLES) + ramo('d', SINOPLE, GOLES),
  coroaCor: [OURO, OURO_ESC],
  listelCor: [GOLES, '#8e1b20'],
});

// B — Moderno: formas planas, sol nascente atrás da caldeira (cratera) fumegante.
brasao('b', {
  escudo: 'moderno',
  campo: `<rect x="130" y="100" width="220" height="280" fill="#173a7a"/>
    ${sol(240, 214, 34, OURO)}
    <path d="M 130 300 L 180 226 L 208 240 Q 240 222 272 240 L 300 226 L 350 300 Z" fill="#2f8a4a" stroke="${CONTORNO}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M 222 236 q -5 -9 2 -17 M 240 232 q -5 -10 2 -19 M 258 236 q -5 -9 2 -17" fill="none" stroke="${PRATA}" stroke-width="5" stroke-linecap="round"/>
    <rect x="130" y="300" width="220" height="80" fill="#1f6d3a"/>
    ${ondas(318, 3, '#7fb6e6', '#1f6d3a')}`,
  coroaCor: [PRATA, '#7c8794'],
  listelCor: ['#173a7a', '#0f2752'],
});

// C — Esquartelado: caldeirão, mineração, café e serra.
brasao('c', {
  escudo: 'portugues',
  campo: `<rect x="130" y="100" width="110" height="130" fill="${GOLES}"/>
    <rect x="240" y="100" width="110" height="130" fill="${BLAU}"/>
    <rect x="130" y="230" width="110" height="150" fill="${BLAU}"/>
    <rect x="240" y="230" width="110" height="150" fill="${GOLES}"/>
    ${caldeirao(195, 186, 0.5)}
    ${mineracao(285, 172, 0.62, PRATA)}
    ${serra(318, PRATA, [[160, 34], [188, 54], [216, 34]], 130, 240)}
    <g transform="translate(295 305)" stroke="${CONTORNO}" stroke-width="1.6" stroke-linejoin="round">
      <path d="M 0 48 Q -4 0 6 -52" fill="none" stroke="${OURO}" stroke-width="4"/>
      ${[[-30, 34, -1], [-6, 26, 1], [-34, 8, -1], [-18, 4, 1], [-44, -18, -1], [-48, -20, 1]].map(([y, a, s], i) => `<path transform="translate(${i % 2 ? 4 : -2} ${y + 10}) rotate(${s > 0 ? -35 : 215})" d="M 0 0 Q 12 -8 26 0 Q 12 8 0 0 Z" fill="${OURO}"/>`).join('')}
      <circle cx="-9" cy="20" r="5.5" fill="${OURO}"/><circle cx="12" cy="10" r="5.5" fill="${OURO}"/><circle cx="-7" cy="-8" r="5.5" fill="${OURO}"/><circle cx="13" cy="-18" r="5" fill="${OURO}"/>
    </g>
    <path d="M 240 100 V 380 M 130 230 H 350" stroke="${CONTORNO}" stroke-width="2.5"/>`,
  suportes: ramo('e', OURO, null) + ramo('d', OURO, null),
  coroaCor: [OURO, OURO_ESC],
  listelCor: [BLAU, '#163a7d'],
});
