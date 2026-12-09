// Abertura do Argos no terminal: símbolo da logo em cores, nome e slogan.
import { LINHAS, PALETA } from './banner-arte.js';

const ESC = '\x1b[';
const cor = (rgb) => rgb.join(';');
const reset = `${ESC}0m`;

// Duas linhas de pixels viram uma linha de texto (meio bloco em cima e em baixo).
function desenhar(colorido) {
  const saida = [];
  for (let y = 0; y < LINHAS.length; y += 2) {
    let linha = '';
    for (let x = 0; x < LINHAS[y].length; x++) {
      const cima = LINHAS[y][x];
      const baixo = LINHAS[y + 1]?.[x] ?? '.';
      if (!colorido) {
        linha += cima === '.' && baixo === '.' ? ' ' : '#';
      } else if (cima === '.' && baixo === '.') {
        linha += `${reset} `;
      } else if (baixo === '.') {
        linha += `${ESC}38;2;${cor(PALETA[cima])}m${ESC}49m\u2580`;
      } else if (cima === '.') {
        linha += `${ESC}38;2;${cor(PALETA[baixo])}m${ESC}49m\u2584`;
      } else {
        linha += `${ESC}38;2;${cor(PALETA[cima])}m${ESC}48;2;${cor(PALETA[baixo])}m\u2580`;
      }
    }
    saida.push(linha + (colorido ? reset : ''));
  }
  return saida;
}

export function montarBanner({ colorido = true, largura = 100 } = {}) {
  const arte = desenhar(colorido);
  const azul = (t) => (colorido ? `${ESC}1;38;2;96;140;255m${t}${reset}` : t);
  const laranja = (t) => (colorido ? `${ESC}38;2;254;114;6m${t}${reset}` : t);
  const suave = (t) => (colorido ? `${ESC}2m${t}${reset}` : t);
  const texto = [azul('A R G O S'), '', laranja('VISTORIA PATRIMONIAL'), suave('Cem olhos, sem perdas')];
  const lado = largura >= 88;
  if (!lado)
    return ['', ...arte.map((l) => `  ${l}`), '', `  ${texto[0]}`, `  ${texto[2]}`, `  ${texto[3]}`, ''].join('\n');
  const inicio = Math.floor((arte.length - texto.length) / 2);
  return [
    '',
    ...arte.map((l, i) => `  ${l}${i >= inicio && texto[i - inicio] !== undefined ? `   ${texto[i - inicio]}` : ''}`),
    '',
  ].join('\n');
}

export function mostrarBanner(saida = process.stdout) {
  const colorido = Boolean(saida.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
  if (colorido) saida.write('\x1b]0;Argos - Vistoria Patrimonial\x07');
  saida.write(`${montarBanner({ colorido, largura: saida.columns ?? 100 })}\n`);
}
