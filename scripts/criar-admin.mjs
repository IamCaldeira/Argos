// Cria um administrador. É o único jeito de criar o primeiro: exige acesso ao servidor.
//   npm run criar-admin -- <login> "<Nome completo>"
// No Docker:
//   docker compose exec argos npm run criar-admin -- <login> "<Nome completo>"
import { senhaProvisoria } from '../lib/usuarios.js';
import { abrirContas, falhar } from './console.mjs';

const [login, ...partesNome] = process.argv.slice(2);
const nome = partesNome.join(' ').trim();
if (!login || !nome) falhar('Uso: npm run criar-admin -- <login> "<Nome completo>"');

const { db, contas } = abrirContas();
const senha = senhaProvisoria();
try {
  await contas.criar({ login, nome, perfil: 'admin', senha, trocarSenha: true });
} catch (erro) {
  db.fechar();
  falhar(erro.message);
}
db.fechar();
console.log(`
Administrador criado: ${login.toLowerCase()} (${nome})
Senha provisória: ${senha}

No primeiro login, a pessoa troca a senha e ativa a verificação em duas etapas
(aplicativo autenticador no celular, como Google Authenticator ou Microsoft Authenticator).
`);
