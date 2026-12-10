// Abre o banco com a mesma configuração do servidor, para os comandos de console.
import { fileURLToPath } from 'node:url';
import { abrirBase } from '../lib/db.js';
import { criarContas } from '../lib/usuarios.js';
import { lerConfig, ErroConfig } from '../lib/config.js';

export function abrirContas() {
  let config;
  try {
    config = lerConfig(process.env, fileURLToPath(new URL('../dados', import.meta.url)));
  } catch (erro) {
    if (!(erro instanceof ErroConfig)) throw erro;
    console.error(`Configuração incompleta: ${erro.message}`);
    process.exit(1);
  }
  const db = abrirBase(config.dataDir);
  return { db, conexao: db.conexao, contas: criarContas(db.conexao, { chaveMestra: config.chaveMestra }) };
}

export function falhar(mensagem) {
  console.error(`\n${mensagem}\n`);
  process.exit(1);
}
