// Ponto de entrada do Argos. Toda a configuração vem de variáveis de ambiente (veja lib/config.js).
// Em produção roda dentro do Docker, atrás do Caddy (HTTPS); em desenvolvimento, em http://localhost:3000.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServidor } from './lib/servidor.js';
import { lerConfig, ErroConfig } from './lib/config.js';
import { mostrarBanner } from './lib/banner.js';

let config;
try {
  config = lerConfig(process.env, fileURLToPath(new URL('./dados', import.meta.url)));
} catch (erro) {
  if (!(erro instanceof ErroConfig)) throw erro;
  console.error(`\nConfiguração incompleta: ${erro.message}\n`);
  process.exit(1);
}

if (!config.producao) mostrarBanner();
const app = criarServidor(config);

// Cópia consistente do banco a cada 15 minutos, em dados/copia-para-backup/. É ela que o backup
// externo (restic) leva para fora do servidor; o arquivo vivo do banco nunca é copiado direto.
const copiaParaBackup = () => {
  try {
    app.copiaParaBackup(join(config.dataDir, 'copia-para-backup', 'argos.db'));
  } catch (erro) {
    console.error('Falha ao preparar a cópia para o backup:', erro.message);
  }
};
copiaParaBackup();
setInterval(copiaParaBackup, 15 * 60_000).unref();

// Em desenvolvimento, abre o site no navegador. ARGOS_SEM_NAVEGADOR=1 desliga.
function abrirNavegador(url) {
  if (config.producao || process.env.ARGOS_SEM_NAVEGADOR) return;
  const [comando, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]] // '' chega ao cmd como "" (título vazio do start)
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const aviso = () => console.log(`Não consegui abrir o navegador. Abra ${url} manualmente.`);
  try {
    const filho = spawn(comando, args, { detached: true, stdio: 'ignore', windowsHide: true });
    filho.on('error', aviso);
    filho.unref();
  } catch {
    aviso();
  }
}

const servidor = createServer(app.tratar);
// Limites contra conexões lentas ou penduradas (o envio de PDFs grandes cabe com folga).
servidor.headersTimeout = 30_000;
servidor.requestTimeout = 15 * 60_000;
servidor.keepAliveTimeout = 10_000;

servidor.on('error', (erro) => {
  if (erro.code !== 'EADDRINUSE' || config.producao) throw erro;
  console.log(`\nO Argos já está rodando em outra janela. Abrindo ${config.urlPublica} no navegador.`);
  abrirNavegador(config.urlPublica);
  process.exit(0);
});

// Em produção escuta em todas as interfaces do contêiner (que não publica a porta: só o Caddy a alcança).
const endereco = config.producao ? '0.0.0.0' : '127.0.0.1';
servidor.listen(config.porta, endereco, () => {
  console.log(`\nArgos no ar: ${config.urlPublica}${config.producao ? ' (produção)' : ''}`);
  if (!app.contas.existeAlguem())
    console.log(
      '\nNenhum usuário ainda. Crie o administrador com:\n  npm run criar-admin -- <login> "<Nome completo>"\n',
    );
  abrirNavegador(config.urlPublica);
});

// Desliga com calma quando o Docker manda parar: termina os pedidos em andamento e fecha o banco.
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    servidor.close(() => {
      app.fechar();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
