// Junta o código do aplicativo em www/ e copia o leitor reserva (ZXing) e a marca.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'esm',
  outfile: 'www/app.js',
  target: 'chrome100',
  logLevel: 'info',
  // Endereço do Argos de produção (ex.: ARGOS_URL=https://argos.caldeirademinas.mg.gov.br npm run build).
  define: { __ARGOS_URL__: JSON.stringify(process.env.ARGOS_URL ?? '') },
});
const zxing = 'node_modules/zxing-wasm/dist';
copyFileSync('../node_modules/zxing-wasm/dist/iife/reader/index.js', 'www/zxing.js');
copyFileSync('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'www/zxing_reader.wasm');
copyFileSync('../marca/argos-slogan.svg', 'www/logo.svg');
copyFileSync('../marca/argos-simbolo.svg', 'www/icone.svg');
copyFileSync('../marca/brasao-caldeira.png', 'www/brasao.png');
copyFileSync('../marca/argos-animada.svg', 'www/abertura.svg');
mkdirSync('www/fontes', { recursive: true });
for (const fonte of ['Inter-Regular.ttf', 'Inter-SemiBold.ttf', 'Inter-ExtraBold.ttf', 'LICENSE.txt'])
  copyFileSync(`../public/fontes/${fonte}`, `www/fontes/${fonte}`);
const fa = '../node_modules/@fortawesome/fontawesome-free';
mkdirSync('www/fa/css', { recursive: true });
mkdirSync('www/fa/webfonts', { recursive: true });
for (const css of ['fontawesome.min.css', 'solid.min.css']) copyFileSync(`${fa}/css/${css}`, `www/fa/css/${css}`);
copyFileSync(`${fa}/webfonts/fa-solid-900.woff2`, 'www/fa/webfonts/fa-solid-900.woff2');
