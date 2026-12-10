// Recupera o acesso quando ninguém consegue entrar como administrador (senha esquecida ou
// celular do autenticador perdido). Exige acesso ao servidor.
//   npm run senha -- <login>            senha provisória nova e verificação em duas etapas zerada
//   npm run senha -- <login> --admin    também torna o usuário administrador ativo
// No Docker:
//   docker compose exec argos npm run senha -- <login>
import { definirSenhaProvisoria, validarLogin } from '../lib/usuarios.js';
import { abrirContas, falhar } from './console.mjs';

const [loginInformado, ...opcoes] = process.argv.slice(2);
if (!loginInformado) falhar('Uso: npm run senha -- <login> [--admin]');

const { db, conexao, contas } = abrirContas();
let login;
try {
  login = validarLogin(loginInformado);
} catch (erro) {
  db.fechar();
  falhar(erro.message);
}
const admin = opcoes.includes('--admin');
const senha = await definirSenhaProvisoria(conexao, login, { tornarAdmin: admin });
if (!senha) {
  const existentes = contas
    .listar()
    .map((x) => x.login)
    .join(', ');
  db.fechar();
  falhar(`Não existe usuário "${login}". Usuários: ${existentes || 'nenhum'}`);
}
contas.registrar(
  { login: 'console' },
  'senha.redefinida',
  `${login} pelo console${admin ? ' (virou administrador)' : ''}`,
);
db.fechar();
console.log(`
Senha provisória de ${login}: ${senha}
Ela deve ser trocada no primeiro login. A verificação em duas etapas foi zerada e será configurada de novo.
`);
