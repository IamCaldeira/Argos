// Gera os arquivos da logo aprovada do Argos (SVG, com todo o texto em curvas).
// Uso: node marca/gerar-marca.mjs   (precisa das fontes Segoe UI do Windows para desenhar os textos)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as fontkit from 'fontkit';

const pasta = dirname(fileURLToPath(import.meta.url));
const AZUL = '#2055E0';
const NAVY = '#082045';
const FONTES = 'C:/Windows/Fonts/';
const semibold = fontkit.openSync(FONTES + 'seguisb.ttf');
const regular = fontkit.openSync(FONTES + 'segoeui.ttf');
const f = (n) => +n.toFixed(2);

// Texto centralizado em x, transformado em contorno (sem depender de fonte instalada).
function texto(str, fonte, tamanho, espaco, cx, base, cor) {
  const escala = tamanho / fonte.unitsPerEm;
  const { glyphs, positions } = fonte.layout(str);
  const larguras = positions.map((p) => p.xAdvance * escala + espaco);
  const total = larguras.reduce((a, b) => a + b, 0) - espaco;
  let x = cx - total / 2;
  let d = '';
  glyphs.forEach((g, i) => {
    const cmd = g.path.scale(escala, -escala).translate(x, base).toSVG();
    d += cmd;
    x += larguras[i];
  });
  return `<path fill="${cor}" d="${d.replace(/(\d+\.\d{2})\d+/g, '$1')}"/>`;
}

const DEFS = `<defs><linearGradient id="foldShadow" x1="0%" y1="0%" x2="35%" y2="85%"><stop offset="0%" stop-color="#143D99"/><stop offset="55%" stop-color="#1B4EC2"/><stop offset="100%" stop-color="#2055E0"/></linearGradient><clipPath id="scleraClip"><path d="M 335 245.5 Q 400 197 465 245.5 Q 400 294 335 245.5 Z"/></clipPath></defs>`;

const SIMBOLO = `<g>
<polygon points="400,121 431.5,60 494.5,183.5 432,183.5" fill="url(#foldShadow)"/>
<path d="M 368.5 60 L 431.5 60 L 364 189 C 344 195 316 211 278 239 Z" fill="#2055E0"/>
<polygon points="250.5,293 314.5,293 294,333 230,333" fill="#2055E0"/>
<polygon points="479,277.5 526,246 570,333 506,333" fill="#2055E0"/>
<path d="M 252 290.5 C 262 268, 282 248, 312 228 C 342 208, 370 199, 400 199 L 503 199 L 519.5 231 C 496 248, 472 265, 448 278 C 426 289, 408 291, 388 291 L 252 291 Z" fill="#FE7206"/>
<path d="M 335 245.5 Q 400 197 465 245.5 Q 400 294 335 245.5 Z" fill="#FFFFFF"/>
<g clip-path="url(#scleraClip)"><circle cx="400" cy="245.5" r="26.5" fill="#FE7206"/><circle cx="413.5" cy="232" r="10.5" fill="#FFFFFF"/></g>
</g>`;

const NOME = `<g fill="${AZUL}">
<path d="M 145 472 L 187 391 C 191 384 195 382 199 382 C 203 382 207 384 211 391 L 253 472 L 236 472 L 199 401 L 162 472 Z"/>
<polygon points="199,436 189,454 209,454"/>
<path fill-rule="evenodd" d="M 263 383 L 319 383 C 337 383 348 394 348 411 C 348 426 339 437 325 440 L 350 472 L 331 472 L 308 442 L 278 442 L 278 472 L 263 472 Z M 278 397 L 278 428 L 317 428 C 327 428 333 421 333 412 C 333 403 327 397 317 397 Z"/>
<path d="M 445 383 L 445 397 L 399 397 C 383 397 374 410 374 427.5 C 374 445 383 458 399 458 L 432 458 L 432 434 L 403 434 L 403 420 L 447 420 L 447 472 L 398 472 C 373 472 358 453 358 427.5 C 358 402 373 383 398 383 Z"/>
<path fill-rule="evenodd" d="M 500 382 L 520 382 C 545 382 560 401 560 427.5 C 560 454 545 473 520 473 L 500 473 C 475 473 460 454 460 427.5 C 460 401 475 382 500 382 Z M 501 397 C 485 397 476 410 476 427.5 C 476 445 485 458 501 458 L 519 458 C 535 458 544 445 544 427.5 C 544 410 535 397 519 397 Z"/>
<path d="M 651 383 L 651 397 L 597 397 C 590 397 586 402 586 408 C 586 414 590 419 597 419 L 631 419 C 647 419 657 430 657 445.5 C 657 461 647 472 631 472 L 572 472 L 572 458 L 629 458 C 637 458 642 453 642 445.5 C 642 438 637 433 629 433 L 596 433 C 580 433 571 422 571 408 C 571 393 580 383 596 383 Z"/>
</g>`;

const DESCRITOR = texto('VISTORIA PATRIMONIAL', semibold, 33, 2.2, 400, 522, NAVY);
const SLOGAN = texto('CEM OLHOS, SEM PERDAS', regular, 23.5, 1.2, 400, 562, NAVY);
const SLOGAN_SOZINHO = texto('CEM OLHOS, SEM PERDAS', semibold, 29, 2.4, 400, 522, NAVY);

const svg = (viewBox, corpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${DEFS}${corpo}</svg>\n`;

// Versão animada (SVG com CSS): as peças entram, o olho abre, olha para os lados e pisca.
const CICLO = 9;
const ESTILO = `<style>
svg *{transform-box:fill-box;transform-origin:center}
.p-e,.p-d,.dobra{animation:cai ${CICLO}s cubic-bezier(.2,.8,.2,1) infinite both}
.p-d{animation-delay:.12s}.dobra{animation-delay:.2s}
.faixa{animation:faixa ${CICLO}s cubic-bezier(.2,.8,.2,1) infinite both}
.abre{animation:abre ${CICLO}s ease-in-out infinite both}
.iris{animation:olha ${CICLO}s ease-in-out infinite both}
.nome{animation:sobe ${CICLO}s ease-out infinite both}
.texto{animation:sobe2 ${CICLO}s ease-out infinite both}
@keyframes cai{0%{opacity:0;transform:translateY(-40px)}9%{opacity:1;transform:none}93%{opacity:1}100%{opacity:0}}
@keyframes faixa{0%,6%{opacity:0;transform:scaleX(.1)}17%{opacity:1;transform:none}93%{opacity:1}100%{opacity:0}}
@keyframes abre{0%,15%{transform:scaleY(.04)}22%{transform:none}50%{transform:none}51.5%{transform:scaleY(.08)}53%{transform:none}93%{opacity:1}100%{opacity:0}}
@keyframes olha{0%,26%{transform:none}32%{transform:translateX(-17px)}40%{transform:translateX(17px)}47%{transform:none}100%{transform:none}}
@keyframes sobe{0%,20%{opacity:0;transform:translateY(14px)}30%{opacity:1;transform:none}93%{opacity:1}100%{opacity:0}}
@keyframes sobe2{0%,28%{opacity:0;transform:translateY(10px)}38%{opacity:1;transform:none}93%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>`;
const ANIMADO = SIMBOLO.replace('<polygon points="400,121', '<polygon class="dobra" points="400,121')
  .replace('<path d="M 368.5 60', '<path class="p-e" d="M 368.5 60')
  .replace('<polygon points="250.5', '<polygon class="p-e" points="250.5')
  .replace('<polygon points="479', '<polygon class="p-d" points="479')
  .replace('<path d="M 252 290.5', '<path class="faixa" d="M 252 290.5')
  .replace(
    '<path d="M 335 245.5 Q 400 197 465 245.5 Q 400 294 335 245.5 Z" fill="#FFFFFF"/>',
    '<g class="abre"><path d="M 335 245.5 Q 400 197 465 245.5 Q 400 294 335 245.5 Z" fill="#FFFFFF"/>',
  )
  .replace('<g clip-path="url(#scleraClip)">', '<g clip-path="url(#scleraClip)"><g class="iris">')
  .replace('r="10.5" fill="#FFFFFF"/></g>', 'r="10.5" fill="#FFFFFF"/></g></g></g>');

const arquivos = {
  // Principal: símbolo, nome e descritor
  'argos.svg': svg('100 30 600 515', `${SIMBOLO}${NOME}${DESCRITOR}`),
  // Com slogan, para a abertura do app e os relatórios
  'argos-slogan.svg': svg('100 30 600 515', `${SIMBOLO}${NOME}${SLOGAN_SOZINHO}`),
  // Completa (descritor + slogan)
  'argos-completa.svg': svg('100 30 600 550', `${SIMBOLO}${NOME}${DESCRITOR}${SLOGAN}`),
  // Só o nome, sem texto de apoio
  'argos-nome.svg': svg('100 30 600 465', `${SIMBOLO}${NOME}`),
  // Animada, para o README
  'argos-animada.svg': svg(
    '100 30 600 515',
    `${ESTILO}${ANIMADO}<g class="nome">${NOME}</g><g class="texto">${DESCRITOR}</g>`,
  ),
  // Símbolo (o A com o olho)
  'argos-simbolo.svg': svg('215 45 370 303', SIMBOLO),
  // Ícone do aplicativo: fundo claro arredondado e o símbolo no centro
  'argos-icone.svg': svg(
    '0 0 256 256',
    `<rect width="256" height="256" rx="56" fill="#F4F7FC"/><g transform="translate(13.5 34) scale(.62)"><g transform="translate(-215 -45)">${SIMBOLO}</g></g>`,
  ),
};
for (const [nome, conteudo] of Object.entries(arquivos)) writeFileSync(join(pasta, nome), conteudo);
// Versões para fundo escuro: só o texto de apoio (azul-marinho) passa para um tom claro.
const CLARO = '#D5E0F7';
for (const nome of ['argos.svg', 'argos-slogan.svg', 'argos-completa.svg', 'argos-animada.svg']) {
  const escura = nome.replace('.svg', '-escura.svg');
  writeFileSync(join(pasta, escura), arquivos[nome].replaceAll(NAVY, CLARO));
  arquivos[escura] = '';
}
console.log(Object.keys(arquivos).join('\n'));
