// Gera os ícones e a tela de abertura (PNG) do Android a partir dos SVG da marca, usando o Microsoft Edge.
// Uso: node marca/gerar-icones.mjs
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const pasta = dirname(fileURLToPath(import.meta.url));
const res = join(pasta, '..', 'app', 'android', 'app', 'src', 'main', 'res');
const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!EDGE) throw new Error('Microsoft Edge não encontrado.');
const FUNDO = '#F4F7FC';
const tmp = mkdtempSync(join(tmpdir(), 'argos-'));
const ler = (nome) => readFileSync(join(pasta, nome), 'utf8');
const dentro = (svg, atributos) => svg.replace('<svg ', `<svg ${atributos} `);

function renderizar(corpo, largura, altura, saida, fundo = 'transparent') {
  const html = join(tmp, 'p.html');
  writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${largura}px;height:${altura}px;background:${fundo};overflow:hidden}</style>${corpo}`,
  );
  execFileSync(
    EDGE,
    [
      '--headless',
      '--disable-gpu',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      `--window-size=${largura},${altura}`,
      `--screenshot=${saida}`,
      pathToFileURL(html).href,
    ],
    { stdio: 'ignore' },
  );
}

const simbolo = ler('argos-simbolo.svg');
const icone = ler('argos-icone.svg');
const completa = ler('argos-completa.svg');
const densidades = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

for (const [d, k] of Object.entries(densidades)) {
  const lado = 48 * k;
  const frente = 108 * k;
  // Ícone quadrado (aparelhos antigos) e redondo
  renderizar(
    dentro(icone, `width="${lado}" height="${lado}" style="display:block"`),
    lado,
    lado,
    join(res, `mipmap-${d}`, 'ic_launcher.png'),
  );
  renderizar(
    `<div style="width:${lado}px;height:${lado}px;border-radius:50%;overflow:hidden;background:${FUNDO};display:flex;align-items:center;justify-content:center">${dentro(simbolo, `width="${lado * 0.62}" style="display:block"`)}</div>`,
    lado,
    lado,
    join(res, `mipmap-${d}`, 'ic_launcher_round.png'),
  );
  // Primeiro plano do ícone adaptável (o símbolo fica na área segura, 60% do quadro)
  renderizar(
    `<div style="width:${frente}px;height:${frente}px;display:flex;align-items:center;justify-content:center">${dentro(simbolo, `width="${frente * 0.56}" style="display:block"`)}</div>`,
    frente,
    frente,
    join(res, `mipmap-${d}`, 'ic_launcher_foreground.png'),
  );
}

// Tela de abertura
const abertura = (l, a) =>
  `<div style="width:${l}px;height:${a}px;display:flex;align-items:center;justify-content:center">${dentro(completa, `width="${Math.min(l, a) * 0.62}" style="display:block"`)}</div>`;
renderizar(abertura(1080, 1920), 1080, 1920, join(res, 'drawable', 'splash.png'), '#ffffff');
for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  renderizar(abertura(1080, 1920), 1080, 1920, join(res, `drawable-port-${d}`, 'splash.png'), '#ffffff');
  renderizar(abertura(1920, 1080), 1920, 1080, join(res, `drawable-land-${d}`, 'splash.png'), '#ffffff');
}
writeFileSync(
  join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${FUNDO}</color>\n</resources>\n`,
);
rmSync(tmp, { recursive: true, force: true });
console.log('ícones gerados');
