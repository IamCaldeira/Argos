// Gera o APK de produção, assinado com a chave da prefeitura, em entregas/:
//   entregas/Argos.apk    o aplicativo
//   entregas/versao.json  versão que o servidor anuncia aos celulares (aviso de atualização)
// Uso: ARGOS_URL=https://argos.caldeirademinas.mg.gov.br npm run apk
// Antes de cada nova versão, suba "version" no app/package.json (ex.: 1.0.0 → 1.0.1).
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

if (!existsSync('android/keystore.properties')) {
  console.error('Falta a chave de assinatura (app/android/keystore.properties e argos-release.jks).');
  process.exit(1);
}
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const [maior, menor, correcao] = version.split('.').map(Number);
const codigo = maior * 10000 + menor * 100 + correcao;

const rodar = (comando, cwd = '.') => execSync(comando, { stdio: 'inherit', cwd });
rodar('node build.mjs');
rodar('npx cap sync android');
rodar(process.platform === 'win32' ? '.\\gradlew.bat assembleRelease --no-daemon' : './gradlew assembleRelease --no-daemon', 'android');

const apk = 'android/app/build/outputs/apk/release/app-release.apk';
mkdirSync('../entregas', { recursive: true });
copyFileSync(apk, '../entregas/Argos.apk');
const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex');
writeFileSync(
  '../entregas/versao.json',
  `${JSON.stringify({ versao: version, codigo, tamanho: statSync(apk).size, sha256, gerado: new Date().toISOString() }, null, 2)}\n`,
);
console.log(`\nArgos ${version} (código ${codigo}) em entregas/Argos.apk`);
console.log('Para os celulares receberem o aviso, copie entregas/Argos.apk e entregas/versao.json para dados/app/ no servidor.');
