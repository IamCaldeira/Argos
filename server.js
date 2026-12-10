import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarServidor } from './lib/servidor.js';
import { mostrarBanner } from './lib/banner.js';

const PORTA_PC = Number(process.env.PC_PORT) || 3000;
const PORTA_CELULAR = Number(process.env.CELULAR_PORT) || 3444;

// Endereços do computador na rede, deixando por último os de placas virtuais.
function enderecos() {
  const achados = [];
  for (const [nome, lista] of Object.entries(networkInterfaces())) {
    for (const rede of lista) {
      if (rede.family !== 'IPv4' || rede.internal || rede.address.startsWith('169.254.')) continue;
      const virtual = /vethernet|virtual|vmware|wsl|hyper-v|docker|vpn/i.test(nome);
      const rank =
        (virtual ? 10 : 0) + (rede.address.startsWith('192.168.') ? 0 : 2) + (/wi-?fi|wlan/i.test(nome) ? 0 : 1);
      achados.push({ endereco: rede.address, rank });
    }
  }
  return achados.sort((a, b) => a.rank - b.rank).map((a) => a.endereco);
}

mostrarBanner();

const app = criarServidor({
  dataDir: process.env.ARGOS_DADOS ?? fileURLToPath(new URL('./dados', import.meta.url)),
  urlsCelular: () => enderecos().map((e) => `http://${e}:${PORTA_CELULAR}`),
});

// Abre o site no navegador padrão assim que o servidor estiver pronto.
// ARGOS_SEM_NAVEGADOR=1 desliga (para quem roda o servidor sem tela).
function abrirNavegador(url) {
  if (process.env.ARGOS_SEM_NAVEGADOR) return;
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

const URL_PC = `http://localhost:${PORTA_PC}`;
const servidorPc = createServer(app.pc);
servidorPc.on('error', (erro) => {
  if (erro.code !== 'EADDRINUSE') throw erro;
  // O Argos já está aberto em outra janela: só mostra o site que já está rodando.
  console.log(`\nO Argos já está rodando em outra janela. Abrindo ${URL_PC} no navegador.`);
  abrirNavegador(URL_PC);
  process.exit(0);
});
servidorPc.listen(PORTA_PC, '127.0.0.1', () => {
  console.log(`\nArgos · no computador: ${URL_PC} (abrindo no navegador...)`);
  abrirNavegador(URL_PC);
});
createServer(app.celular).listen(PORTA_CELULAR, '0.0.0.0', () => {
  const [primeiro] = enderecos();
  console.log(
    primeiro
      ? `O celular sincroniza em: http://${primeiro}:${PORTA_CELULAR} (pelo QR code do aplicativo)\n`
      : 'Aviso: sem rede. O celular não conseguirá sincronizar.\n',
  );
});
