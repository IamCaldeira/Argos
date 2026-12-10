// Contas do Argos: senhas, sessões do site, celulares conectados, verificação em duas etapas,
// perfis e registro de ações.
//
// Decisões de segurança (servidor exposto na internet):
// - Senha com scrypt e sal próprio; nunca guardada nem registrada em texto.
// - Sessão do site: token aleatório de 32 bytes em cookie HttpOnly/Secure/SameSite=Strict; no banco, só o hash.
//   Expira com 2 h sem uso ou 12 h de idade.
// - Celular: cada aparelho recebe o próprio token (só o hash fica no banco), que pode ser revogado sozinho.
//   Expira com 30 dias sem uso.
// - 5 erros (senha ou código) bloqueiam o usuário por 15 minutos. O limite por IP fica em limite.js.
// - Administradores são obrigados a usar a verificação em duas etapas; os demais podem ativar.
//   O segredo fica cifrado com a chave mestra, que não fica no banco.
// - Trocar ou redefinir a senha, desativar ou mudar o perfil encerra as sessões e desconecta os celulares.
// - Sempre existe ao menos um administrador ativo.
import { randomBytes, randomInt, createHash, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import {
  novoSegredo,
  conferirCodigo,
  uriDoAutenticador,
  novosCodigosRecuperacao,
  hashRecuperacao,
  cifrar,
  decifrar,
} from './totp.js';

const scrypt = promisify(scryptCb);

export const PERFIS = {
  admin: 'Administrador',
  operador: 'Operador do patrimônio',
  consulta: 'Consulta',
  vistoriador: 'Vistoriador (só aplicativo)',
};
// Nível no site. O vistoriador não entra no site, só no aplicativo.
const NIVEL = { vistoriador: 0, consulta: 1, operador: 2, admin: 3 };
const USAM_CELULAR = ['vistoriador', 'operador', 'admin'];

export const SESSAO_INATIVA_MS = 2 * 60 * 60_000;
export const SESSAO_MAXIMA_MS = 12 * 60 * 60_000;
export const APARELHO_INATIVO_MS = 30 * 24 * 60 * 60_000;
const TENTATIVAS = 5;
const BLOQUEIO_MS = 15 * 60_000;
const SCRYPT = { N: 16384, r: 8, p: 1, tamanho: 64 };

export class ErroConta extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export const podeAo = (perfil, minimo) => (NIVEL[perfil] ?? -1) >= NIVEL[minimo];
export const usaCelular = (perfil) => USAM_CELULAR.includes(perfil);

const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

export async function gerarHash(senha) {
  const sal = randomBytes(16);
  const { N, r, p, tamanho } = SCRYPT;
  const hash = await scrypt(senha, sal, tamanho, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${sal.toString('base64')}$${hash.toString('base64')}`;
}

export async function conferirHash(senha, guardado) {
  const [alg, N, r, p, sal, hash] = String(guardado).split('$');
  if (alg !== 'scrypt') return false;
  const esperado = Buffer.from(hash, 'base64');
  const obtido = await scrypt(String(senha), Buffer.from(sal, 'base64'), esperado.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(obtido, esperado);
}

export function validarSenha(senha, login = '') {
  const s = String(senha ?? '');
  if (s.length < 10) throw new ErroConta(400, 'A senha precisa ter pelo menos 10 caracteres.');
  if (s.length > 200) throw new ErroConta(400, 'A senha é longa demais.');
  if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) throw new ErroConta(400, 'A senha precisa ter letras e números.');
  if (login && s.toLowerCase().includes(login.toLowerCase()))
    throw new ErroConta(400, 'A senha não pode conter o login.');
  return s;
}

export function validarLogin(login) {
  const l = String(login ?? '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(l))
    throw new ErroConta(400, 'O login deve ter de 3 a 32 letras sem acento, números, ponto, hífen ou sublinhado.');
  return l;
}

const validarNome = (nome) => {
  const n = String(nome ?? '').trim();
  if (n.length < 2 || n.length > 80) throw new ErroConta(400, 'Informe o nome completo (até 80 letras).');
  return n;
};
const validarPerfil = (perfil) => {
  if (!PERFIS[perfil]) throw new ErroConta(400, 'Perfil inválido.');
  return perfil;
};

// Senha provisória legível (sem 0/O, 1/l), com letras e números garantidos.
export function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const numeros = '23456789';
  const todos = letras + numeros;
  const sorteia = (alfabeto) => alfabeto[randomInt(alfabeto.length)];
  return sorteia(letras) + sorteia(numeros) + Array.from({ length: 10 }, () => sorteia(todos)).join('');
}

function migrar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login TEXT NOT NULL UNIQUE,
      nome TEXT NOT NULL,
      perfil TEXT NOT NULL,
      senha TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      trocar_senha INTEGER NOT NULL DEFAULT 0,
      falhas INTEGER NOT NULL DEFAULT 0,
      bloqueado_ate INTEGER NOT NULL DEFAULT 0,
      criado INTEGER NOT NULL,
      ultimo_acesso INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      token TEXT PRIMARY KEY,
      usuario INTEGER NOT NULL,
      criada INTEGER NOT NULL,
      usada INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aparelhos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      usuario INTEGER NOT NULL,
      nome TEXT NOT NULL,
      criado INTEGER NOT NULL,
      usado INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data INTEGER NOT NULL,
      usuario INTEGER,
      login TEXT,
      acao TEXT NOT NULL,
      detalhe TEXT,
      ip TEXT
    );
  `);
  // Colunas acrescentadas depois da primeira versão.
  const temColuna = (tabela, coluna) =>
    db
      .prepare(`PRAGMA table_info(${tabela})`)
      .all()
      .some((c) => c.name === coluna);
  for (const [tabela, coluna, tipo] of [
    ['usuarios', 'totp', 'TEXT'],
    ['usuarios', 'totp_pendente', 'TEXT'],
    ['usuarios', 'totp_passo', 'INTEGER NOT NULL DEFAULT -1'],
    ['usuarios', 'recuperacao', "TEXT NOT NULL DEFAULT '[]'"],
    ['auditoria', 'ip', 'TEXT'],
  ]) {
    if (!temColuna(tabela, coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
  }
}

export function criarContas(db, { chaveMestra, agora = () => Date.now() } = {}) {
  if (!chaveMestra || chaveMestra.length !== 32) throw new Error('A chave mestra precisa ter 32 bytes.');
  migrar(db);
  let hashFalso = null; // para um login inexistente levar o mesmo tempo que um existente

  const publico = (u) =>
    u && {
      id: u.id,
      login: u.login,
      nome: u.nome,
      perfil: u.perfil,
      ativo: Boolean(u.ativo),
      trocarSenha: Boolean(u.trocar_senha),
      doisFatores: Boolean(u.totp),
      configurar2fa: u.perfil === 'admin' && !u.totp,
      bloqueado: u.bloqueado_ate > agora(),
      criado: u.criado,
      ultimoAcesso: u.ultimo_acesso,
    };
  const porId = (id) => db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  const porLogin = (login) => db.prepare('SELECT * FROM usuarios WHERE login = ?').get(login);
  const adminsAtivos = () =>
    db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'admin' AND ativo = 1").get().n;
  const derrubarSessoes = (usuario, exceto = null) =>
    db.prepare('DELETE FROM sessoes WHERE usuario = ? AND token IS NOT ?').run(usuario, exceto);
  const desconectarAparelhos = (usuario) => db.prepare('DELETE FROM aparelhos WHERE usuario = ?').run(usuario);

  function registrar(quem, acao, detalhe = '', ip = null) {
    db.prepare('INSERT INTO auditoria (data, usuario, login, acao, detalhe, ip) VALUES (?, ?, ?, ?, ?, ?)').run(
      agora(),
      quem?.id ?? null,
      quem?.login ?? null,
      acao,
      String(detalhe).slice(0, 500),
      ip,
    );
  }

  function falhou(u, ip, motivo) {
    const falhas = u.falhas + 1;
    const bloquear = falhas >= TENTATIVAS;
    db.prepare('UPDATE usuarios SET falhas = ?, bloqueado_ate = ? WHERE id = ?').run(
      bloquear ? 0 : falhas,
      bloquear ? agora() + BLOQUEIO_MS : u.bloqueado_ate,
      u.id,
    );
    registrar(u, bloquear ? 'login.bloqueou' : 'login.falhou', motivo, ip);
  }

  // Confere o código do autenticador ou um código de recuperação. Grava o uso.
  function conferirSegundoFator(u, codigo, ip) {
    const segredo = decifrar(u.totp, chaveMestra);
    const passo = conferirCodigo(segredo, codigo, { agora: agora(), ultimoPasso: u.totp_passo });
    if (passo !== null) {
      db.prepare('UPDATE usuarios SET totp_passo = ? WHERE id = ?').run(passo, u.id);
      return true;
    }
    const lista = JSON.parse(u.recuperacao || '[]');
    const h = hashRecuperacao(codigo);
    if (lista.includes(h)) {
      const resto = lista.filter((x) => x !== h);
      db.prepare('UPDATE usuarios SET recuperacao = ? WHERE id = ?').run(JSON.stringify(resto), u.id);
      registrar(u, '2fa.recuperacao', `restam ${resto.length} códigos de recuperação`, ip);
      return true;
    }
    return false;
  }

  function abrirSessao(u) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessoes (token, usuario, criada, usada) VALUES (?, ?, ?, ?)').run(
      hashToken(token),
      u.id,
      agora(),
      agora(),
    );
    db.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').run(agora(), u.id);
    return token;
  }

  function conectarAparelho(u, nome) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO aparelhos (token, usuario, nome, criado, usado) VALUES (?, ?, ?, ?, ?)').run(
      hashToken(token),
      u.id,
      String(nome || 'Celular').slice(0, 60),
      agora(),
      agora(),
    );
    db.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').run(agora(), u.id);
    return token;
  }

  const contas = {
    existeAlguem: () => db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n > 0,

    async criar({ login, nome, perfil, senha, trocarSenha = true }, autor = null) {
      const l = validarLogin(login);
      const dados = { login: l, nome: validarNome(nome), perfil: validarPerfil(perfil) };
      validarSenha(senha, l);
      if (porLogin(l)) throw new ErroConta(409, 'Já existe um usuário com esse login.');
      const hash = await gerarHash(senha);
      if (porLogin(l)) throw new ErroConta(409, 'Já existe um usuário com esse login.');
      const { lastInsertRowid } = db
        .prepare('INSERT INTO usuarios (login, nome, perfil, senha, trocar_senha, criado) VALUES (?, ?, ?, ?, ?, ?)')
        .run(dados.login, dados.nome, dados.perfil, hash, trocarSenha ? 1 : 0, agora());
      const novo = publico(porId(lastInsertRowid));
      registrar(autor ?? { login: 'console' }, 'usuario.criado', `${novo.login} (${PERFIS[novo.perfil]})`);
      return novo;
    },

    // Login no site ("site") ou no aplicativo ("celular"). Pode pedir mais uma etapa:
    //   { etapa: 'codigo' }       falta o código do autenticador
    //   { etapa: 'trocarSenha' }  (só celular) falta a nova senha no lugar da provisória
    // Quando completa, devolve { usuario, token }.
    async entrar({ login, senha, codigo, novaSenha, aparelho } = {}, { canal = 'site', ip = null } = {}) {
      hashFalso ??= await gerarHash('senha-que-nao-existe-1');
      const l = String(login ?? '')
        .trim()
        .toLowerCase();
      const u = l ? porLogin(l) : null;
      const recusa = new ErroConta(401, 'Login ou senha incorretos.');
      if (!u) {
        await conferirHash(String(senha ?? ''), hashFalso);
        registrar({ login: l.slice(0, 40) }, 'login.falhou', 'usuário inexistente', ip);
        throw recusa;
      }
      if (u.bloqueado_ate > agora()) {
        registrar(u, 'login.bloqueado', '', ip);
        const min = Math.ceil((u.bloqueado_ate - agora()) / 60_000);
        throw new ErroConta(429, `Muitas tentativas erradas. Tente de novo em ${min} minuto(s).`);
      }
      if (!(await conferirHash(String(senha ?? ''), u.senha))) {
        falhou(u, ip, 'senha errada');
        throw recusa;
      }
      if (!u.ativo) {
        registrar(u, 'login.falhou', 'usuário desativado', ip);
        throw new ErroConta(403, 'Este usuário está desativado. Fale com o administrador.');
      }
      if (canal === 'site' && u.perfil === 'vistoriador')
        throw new ErroConta(403, 'Seu perfil usa só o aplicativo no celular.');
      if (canal === 'celular' && !usaCelular(u.perfil))
        throw new ErroConta(403, 'Seu perfil não usa o aplicativo. Entre pelo site.');
      if (canal === 'celular' && u.perfil === 'admin' && !u.totp)
        throw new ErroConta(403, 'Ative a verificação em duas etapas no site antes de usar o aplicativo.');

      if (u.totp) {
        if (!String(codigo ?? '').trim()) return { etapa: 'codigo' };
        if (!conferirSegundoFator(u, codigo, ip)) {
          falhou(u, ip, 'código errado');
          throw new ErroConta(401, 'Código de verificação incorreto.');
        }
      }
      if (canal === 'celular' && u.trocar_senha) {
        if (!novaSenha) return { etapa: 'trocarSenha' };
        validarSenha(novaSenha, u.login);
        if (await conferirHash(novaSenha, u.senha))
          throw new ErroConta(400, 'A nova senha deve ser diferente da provisória.');
        db.prepare('UPDATE usuarios SET senha = ?, trocar_senha = 0 WHERE id = ?').run(
          await gerarHash(novaSenha),
          u.id,
        );
        registrar(u, 'senha.trocada', 'no aplicativo', ip);
      }

      db.prepare('UPDATE usuarios SET falhas = 0, bloqueado_ate = 0 WHERE id = ?').run(u.id);
      if (canal === 'celular') {
        const token = conectarAparelho(u, aparelho);
        registrar(u, 'celular.conectado', String(aparelho || 'Celular').slice(0, 60), ip);
        return { usuario: publico(porId(u.id)), token };
      }
      registrar(u, 'login', '', ip);
      return { usuario: publico(porId(u.id)), token: abrirSessao(u) };
    },

    // Usuário da sessão do site, ou null. Renova o "último uso" no máximo uma vez por minuto.
    sessao(token) {
      if (!token) return null;
      const h = hashToken(token);
      const s = db.prepare('SELECT * FROM sessoes WHERE token = ?').get(h);
      if (!s) return null;
      const t = agora();
      const u = porId(s.usuario);
      if (!u || !u.ativo || t - s.usada > SESSAO_INATIVA_MS || t - s.criada > SESSAO_MAXIMA_MS) {
        db.prepare('DELETE FROM sessoes WHERE token = ?').run(h);
        return null;
      }
      if (t - s.usada > 60_000) db.prepare('UPDATE sessoes SET usada = ? WHERE token = ?').run(t, h);
      return { ...publico(u), sessao: h };
    },

    // Usuário e aparelho do token do celular, ou null.
    aparelho(token) {
      if (!token) return null;
      const h = hashToken(token);
      const a = db.prepare('SELECT * FROM aparelhos WHERE token = ?').get(h);
      if (!a) return null;
      const t = agora();
      const u = porId(a.usuario);
      if (!u || !u.ativo || !usaCelular(u.perfil) || t - a.usado > APARELHO_INATIVO_MS) {
        db.prepare('DELETE FROM aparelhos WHERE id = ?').run(a.id);
        return null;
      }
      if (t - a.usado > 60_000) db.prepare('UPDATE aparelhos SET usado = ? WHERE id = ?').run(t, a.id);
      return { usuario: publico(u), aparelho: { id: a.id, nome: a.nome } };
    },

    sair(token, quem, ip) {
      if (token) db.prepare('DELETE FROM sessoes WHERE token = ?').run(hashToken(token));
      if (quem) registrar(quem, 'logout', '', ip);
    },
    sairDoAparelho(token, quem, ip) {
      db.prepare('DELETE FROM aparelhos WHERE token = ?').run(hashToken(token));
      registrar(quem, 'celular.saiu', '', ip);
    },

    async trocarSenha(quem, atual, nova, ip) {
      const u = porId(quem.id);
      if (!(await conferirHash(String(atual ?? ''), u.senha))) throw new ErroConta(400, 'A senha atual não confere.');
      validarSenha(nova, u.login);
      if (await conferirHash(String(nova), u.senha))
        throw new ErroConta(400, 'A nova senha deve ser diferente da atual.');
      db.prepare('UPDATE usuarios SET senha = ?, trocar_senha = 0 WHERE id = ?').run(await gerarHash(nova), u.id);
      derrubarSessoes(u.id, quem.sessao);
      desconectarAparelhos(u.id);
      registrar(quem, 'senha.trocada', '', ip);
    },

    // Verificação em duas etapas: gera um segredo novo (ainda não vale) para a pessoa ler no autenticador.
    iniciar2fa(quem) {
      const segredo = novoSegredo();
      db.prepare('UPDATE usuarios SET totp_pendente = ? WHERE id = ?').run(cifrar(segredo, chaveMestra), quem.id);
      return { segredo, uri: uriDoAutenticador(segredo, quem.login) };
    },
    // Confirma com um código do autenticador. Devolve os códigos de recuperação (aparecem uma vez só).
    ativar2fa(quem, codigo, ip) {
      const u = porId(quem.id);
      if (!u.totp_pendente) throw new ErroConta(400, 'Comece lendo o QR code de novo.');
      const segredo = decifrar(u.totp_pendente, chaveMestra);
      const passo = conferirCodigo(segredo, codigo, { agora: agora() });
      if (passo === null)
        throw new ErroConta(400, 'Código incorreto. Confira se o relógio do celular está certo e tente de novo.');
      const recuperacao = novosCodigosRecuperacao();
      db.prepare(
        'UPDATE usuarios SET totp = totp_pendente, totp_pendente = NULL, totp_passo = ?, recuperacao = ? WHERE id = ?',
      ).run(passo, JSON.stringify(recuperacao.map(hashRecuperacao)), u.id);
      derrubarSessoes(u.id, quem.sessao);
      registrar(quem, '2fa.ativada', '', ip);
      return recuperacao;
    },

    listar: () => db.prepare('SELECT * FROM usuarios ORDER BY ativo DESC, nome COLLATE NOCASE').all().map(publico),

    alterar(id, { nome, perfil, ativo }, autor) {
      const u = porId(Number(id));
      if (!u) throw new ErroConta(404, 'Usuário não encontrado.');
      const novo = {
        nome: nome === undefined ? u.nome : validarNome(nome),
        perfil: perfil === undefined ? u.perfil : validarPerfil(perfil),
        ativo: ativo === undefined ? Boolean(u.ativo) : Boolean(ativo),
      };
      if (u.id === autor.id && (novo.perfil !== 'admin' || !novo.ativo))
        throw new ErroConta(400, 'Você não pode tirar o seu próprio acesso de administrador.');
      const deixaDeSerAdmin = u.perfil === 'admin' && u.ativo && (novo.perfil !== 'admin' || !novo.ativo);
      if (deixaDeSerAdmin && adminsAtivos() <= 1)
        throw new ErroConta(400, 'É preciso manter pelo menos um administrador ativo.');
      db.prepare('UPDATE usuarios SET nome = ?, perfil = ?, ativo = ? WHERE id = ?').run(
        novo.nome,
        novo.perfil,
        novo.ativo ? 1 : 0,
        u.id,
      );
      // Mudou o que a pessoa pode fazer: ela entra de novo para valer.
      if (novo.perfil !== u.perfil || !novo.ativo) {
        derrubarSessoes(u.id);
        desconectarAparelhos(u.id);
      }
      const mudancas = [
        novo.nome !== u.nome && `nome: ${novo.nome}`,
        novo.perfil !== u.perfil && `perfil: ${PERFIS[u.perfil]} → ${PERFIS[novo.perfil]}`,
        novo.ativo !== Boolean(u.ativo) && (novo.ativo ? 'reativado' : 'desativado'),
      ].filter(Boolean);
      if (mudancas.length) registrar(autor, 'usuario.alterado', `${u.login}: ${mudancas.join('; ')}`);
      return publico(porId(u.id));
    },

    // Senha provisória nova; também zera a verificação em duas etapas (celular perdido)
    // e desconecta sessões e aparelhos.
    async redefinir(id, autor, ip) {
      const u = porId(Number(id));
      if (!u) throw new ErroConta(404, 'Usuário não encontrado.');
      const senha = senhaProvisoria();
      db.prepare(
        `UPDATE usuarios SET senha = ?, trocar_senha = 1, falhas = 0, bloqueado_ate = 0,
           totp = NULL, totp_pendente = NULL, totp_passo = -1, recuperacao = '[]' WHERE id = ?`,
      ).run(await gerarHash(senha), u.id);
      derrubarSessoes(u.id);
      desconectarAparelhos(u.id);
      registrar(autor, 'senha.redefinida', u.login, ip);
      return senha;
    },

    aparelhos: () =>
      db
        .prepare(
          `SELECT a.id, a.nome, a.criado, a.usado, u.login, u.nome AS pessoa
           FROM aparelhos a JOIN usuarios u ON u.id = a.usuario ORDER BY a.usado DESC`,
        )
        .all(),
    revogarAparelho(id, autor, ip) {
      const a = db
        .prepare('SELECT a.nome, u.login FROM aparelhos a JOIN usuarios u ON u.id = a.usuario WHERE a.id = ?')
        .get(Number(id));
      if (!a) throw new ErroConta(404, 'Celular não encontrado.');
      db.prepare('DELETE FROM aparelhos WHERE id = ?').run(Number(id));
      registrar(autor, 'celular.revogado', `${a.nome} de ${a.login}`, ip);
    },

    registrar,

    // Eventos do trabalho (sem logins nem IPs) num período, para o relatório do inventário.
    eventos(de, ate) {
      const acoes = [
        'base.atualizada',
        'inventario.criado',
        'inventario.encerrado',
        'unidade.situacao',
        'celular.enviou',
        'celular.arquivo',
      ];
      return db
        .prepare(
          `SELECT a.data, a.login, u.nome, a.acao, a.detalhe FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario
           WHERE a.data BETWEEN ? AND ? AND a.acao IN (${acoes.map(() => '?').join(', ')}) ORDER BY a.id LIMIT 5000`,
        )
        .all(de, ate, ...acoes);
    },

    auditoria: (limite = 200) =>
      db
        .prepare('SELECT data, login, acao, detalhe, ip FROM auditoria ORDER BY id DESC LIMIT ?')
        .all(Math.min(Math.max(Number(limite) || 200, 1), 1000)),

    limparVencidos() {
      const t = agora();
      db.prepare('DELETE FROM sessoes WHERE usada < ? OR criada < ?').run(t - SESSAO_INATIVA_MS, t - SESSAO_MAXIMA_MS);
      db.prepare('DELETE FROM aparelhos WHERE usado < ?').run(t - APARELHO_INATIVO_MS);
    },
  };
  return contas;
}

// Usado pelos comandos de console (criar administrador, recuperar acesso).
export async function definirSenhaProvisoria(db, login, { tornarAdmin = false } = {}) {
  const u = db.prepare('SELECT * FROM usuarios WHERE login = ?').get(login);
  if (!u) return null;
  const senha = senhaProvisoria();
  db.prepare(
    `UPDATE usuarios SET senha = ?, trocar_senha = 1, falhas = 0, bloqueado_ate = 0,
       totp = NULL, totp_pendente = NULL, totp_passo = -1, recuperacao = '[]'
       ${tornarAdmin ? ", perfil = 'admin', ativo = 1" : ''} WHERE id = ?`,
  ).run(await gerarHash(senha), u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario = ?').run(u.id);
  db.prepare('DELETE FROM aparelhos WHERE usuario = ?').run(u.id);
  return senha;
}
