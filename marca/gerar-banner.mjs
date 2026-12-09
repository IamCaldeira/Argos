// Converte o símbolo da logo em "pixel art" para o terminal (lib/banner-arte.js).
// Uso: node marca/gerar-banner.mjs   (usa o Microsoft Edge para desenhar o SVG)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';

const pasta = dirname(fileURLToPath(import.meta.url));
const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!EDGE) throw new Error('Microsoft Edge não encontrado.');

const LARGURA = 58;
const ALTURA = 48;
const ESCALA = 3; // desenha 3x maior e reduz, para bordas mais limpas
const PALETA = { b: [32, 85, 224], d: [24, 70, 180], o: [254, 114, 6], w: [255, 255, 255] };

const tmp = mkdtempSync(join(tmpdir(), 'argos-'));
const html = join(tmp, 'p.html');
const png = join(tmp, 's.png');
const larg = LARGURA * ESCALA;
const alt = ALTURA * ESCALA;
const svg = readFileSync(join(pasta, 'argos-simbolo.svg'), 'utf8').replace(
  '<svg ',
  `<svg width="${larg}" height="${alt}" preserveAspectRatio="none" style="display:block" `,
);
writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}</style>${svg}`);
execFileSync(
  EDGE,
  [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--default-background-color=00000000',
    `--window-size=${larg},${alt}`,
    `--screenshot=${png}`,
    pathToFileURL(html).href,
  ],
  { stdio: 'ignore' },
);
const img = PNG.sync.read(readFileSync(png));

// Cor mais próxima da paleta (ou transparente) para um pixel.
function classificar(x, y) {
  const i = (y * img.width + x) * 4;
  const [r, g, b, a] = [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
  if (a < 128) return '.';
  let melhor = 'b';
  let menor = Infinity;
  for (const [k, [pr, pg, pb]] of Object.entries(PALETA)) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < menor) [menor, melhor] = [d, k];
  }
  return melhor;
}
// Cada célula final é o voto da maioria dos pixels do bloco.
const linhas = [];
for (let cy = 0; cy < ALTURA; cy++) {
  let linha = '';
  for (let cx = 0; cx < LARGURA; cx++) {
    const votos = {};
    for (let dy = 0; dy < ESCALA; dy++)
      for (let dx = 0; dx < ESCALA; dx++) {
        const k = classificar(cx * ESCALA + dx, cy * ESCALA + dy);
        votos[k] = (votos[k] ?? 0) + 1;
      }
    linha += Object.entries(votos).sort((a, b) => b[1] - a[1])[0][0];
  }
  linhas.push(linha);
}
writeFileSync(
  join(pasta, '..', 'lib', 'banner-arte.js'),
  `// Gerado por marca/gerar-banner.mjs: símbolo da logo em pixels (. = transparente).\nexport const PALETA = ${JSON.stringify(PALETA)};\nexport const LINHAS = ${JSON.stringify(linhas, null, 2)};\n`,
);
rmSync(tmp, { recursive: true, force: true });
console.log(linhas.join('\n').replaceAll('.', ' '));
