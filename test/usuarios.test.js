import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { criarServidor } from '../lib/servidor.js';
import { gerarHash, conferirHash, validarSenha, senhaProvisoria } from '../lib/usuarios.js';
import { codigoNoPasso, passoAtual, conferirCodigo, base32, cifrar, decifrar } from '../lib/totp.js';
import { criarLimite } from '../lib/limite.js';
import { lerConfig, ErroConfig } from '../lib/config.js';

const dir = mkdtempSync(join(tmpdir(), 'argos-usu-'));
let app, srv, base;

// Um "navegador" por pessoa: guarda o cookie da sessão.
function navegador(url = () => base) {
  let cookie = '';
  const pedir = async (caminho, corpo, extra = {}) => {
    const res = await fetch(`${url()}${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      redirect: 'manual',
      headers: {
        ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
        ...(cookie ? { cookie } : {}),
        ...extra,
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const dados = await res.json().catch(() => null);
    return { status: res.status, dados, res };
  };
  return {
    pedir,
    get cookie() {
      return cookie;
    },
  };
}
// O aplicativo do celular: só token, sem cookie.
const celular = (token) => (caminho, corpo) =>
  fetch(`${base}/api/celular${caminho}`, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const entrarNoCelular = async (dados) => {
  const res = await fetch(`${base}/api/celular/entrar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(dados),
  });
  return { status: res.status, dados: await res.json() };
};
const codigo = (segredo, desvio = 0) => codigoNoPasso(segredo, passoAtual() + desvio);

let admin;
let segredoAdmin;
before(async () => {
  app = criarServidor({ dataDir: dir, chaveMestra: randomBytes(32) });
  srv = createServer(app.tratar);
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}`;
  admin = navegador();
});
after(() => {
  srv.close();
  app.fechar();
  rmSync(dir, { recursive: true, force: true });
});

test('senha: scrypt com sal, regras mínimas e senha provisória válida', async () => {
  const h1 = await gerarHash('abcdef12345');
  const h2 = await gerarHash('abcdef12345');
  assert.notEqual(h1, h2, 'cada hash tem sal próprio');
  assert.ok(await conferirHash('abcdef12345', h1));
  assert.ok(!(await conferirHash('abcdef12346', h1)));
  assert.throws(() => validarSenha('curta1'), /10 caracteres/);
  assert.throws(() => validarSenha('somenteletrasaqui'), /letras e números/);
  assert.throws(() => validarSenha('maria.silva123', 'maria.silva'), /login/);
  for (let i = 0; i < 50; i++) assert.doesNotThrow(() => validarSenha(senhaProvisoria()));
});

test('TOTP confere com o vetor oficial da RFC 6238 e recusa código repetido', () => {
  const segredo = base32(Buffer.from('12345678901234567890'));
  assert.equal(codigoNoPasso(segredo, 1), '287082'); // T = 59 s
  assert.equal(codigoNoPasso(segredo, Math.floor(1111111109 / 30)), '081804');
  const agora = 59_000;
  const passo = conferirCodigo(segredo, '287082', { agora });
  assert.equal(passo, 1);
  assert.equal(
    conferirCodigo(segredo, '287082', { agora, ultimoPasso: passo }),
    null,
    'o mesmo código não vale 2 vezes',
  );
  assert.equal(conferirCodigo(segredo, '123456', { agora }), null);
  const chave = randomBytes(32);
  const cifrado = cifrar(segredo, chave);
  assert.ok(!cifrado.includes(segredo), 'o segredo não fica legível no banco');
  assert.equal(decifrar(cifrado, chave), segredo);
  assert.throws(() => decifrar(cifrado, randomBytes(32)), 'outra chave não abre');
});

test('configuração de produção exige domínio, chave mestra e HTTPS', () => {
  const chave = randomBytes(32).toString('base64');
  assert.throws(() => lerConfig({ ARGOS_PRODUCAO: '1', ARGOS_DOMINIO: 'a.gov.br' }, dir), ErroConfig);
  assert.throws(() => lerConfig({ ARGOS_PRODUCAO: '1', ARGOS_CHAVE_MESTRA: chave }, dir), ErroConfig);
  assert.throws(() => lerConfig({ ARGOS_PRODUCAO: '1', ARGOS_DOMINIO: 'a.gov.br', ARGOS_CHAVE_MESTRA: 'curta' }, dir));
  assert.throws(() =>
    lerConfig(
      {
        ARGOS_PRODUCAO: '1',
        ARGOS_DOMINIO: 'a.gov.br',
        ARGOS_CHAVE_MESTRA: chave,
        ARGOS_URL_PUBLICA: 'http://a.gov.br',
      },
      dir,
    ),
  );
  const c = lerConfig(
    { ARGOS_PRODUCAO: '1', ARGOS_DOMINIO: 'Argos.Gov.BR, outro.gov.br', ARGOS_CHAVE_MESTRA: chave },
    dir,
  );
  assert.deepEqual(c.dominios, ['argos.gov.br', 'outro.gov.br']);
  assert.equal(c.urlPublica, 'https://argos.gov.br');
});

test('sem login: a API recusa e a tela manda para o login; não existe primeiro acesso pela web', async () => {
  const anonimo = navegador();
  assert.equal((await anonimo.pedir('/api/painel')).status, 401);
  const tela = await anonimo.pedir('/');
  assert.equal(tela.status, 302);
  assert.equal(tela.res.headers.get('location'), '/entrar');
  assert.equal((await anonimo.pedir('/entrar')).res.status, 200, 'a tela de login é pública');
  const criar = await anonimo.pedir('/api/sessao/primeiro-acesso', { nome: 'X', login: 'xyz', senha: 'Intruso12345' });
  assert.equal(criar.status, 401, 'administrador só se cria no servidor');
});

test('administrador: senha provisória, depois verificação em duas etapas obrigatória', async () => {
  const provisoria = senhaProvisoria();
  await app.contas.criar({ login: 'ana.adm', nome: 'Ana Administradora', perfil: 'admin', senha: provisoria });

  assert.equal((await admin.pedir('/api/sessao/entrar', { login: 'ana.adm', senha: provisoria })).status, 200);
  assert.equal((await admin.pedir('/api/painel')).status, 403, 'precisa trocar a provisória primeiro');
  await admin.pedir('/api/sessao/senha', { atual: provisoria, nova: 'Patrimonio2027' });
  assert.equal((await admin.pedir('/api/sessao')).dados.usuario.configurar2fa, true);
  assert.equal((await admin.pedir('/api/painel')).status, 403, 'admin sem duas etapas não usa o sistema');
  assert.equal((await admin.pedir('/')).status, 302);

  const inicio = await admin.pedir('/api/sessao/2fa/iniciar', {});
  segredoAdmin = inicio.dados.segredo;
  assert.match(inicio.dados.qr, /^data:image\/png/);
  assert.equal((await admin.pedir('/api/sessao/2fa/ativar', { codigo: '000000' })).status, 400);
  const ativado = await admin.pedir('/api/sessao/2fa/ativar', { codigo: codigo(segredoAdmin, -1) });
  assert.equal(ativado.status, 200);
  assert.equal(ativado.dados.codigosRecuperacao.length, 8);
  assert.equal((await admin.pedir('/api/painel')).status, 200, 'a sessão atual continua valendo');

  // Login novo: a senha certa sozinha não basta.
  const outro = navegador();
  const semCodigo = await outro.pedir('/api/sessao/entrar', { login: 'ana.adm', senha: 'Patrimonio2027' });
  assert.deepEqual(semCodigo.dados, { etapa: 'codigo' });
  assert.equal(outro.cookie, '', 'sem código não há sessão');
  const errado = await outro.pedir('/api/sessao/entrar', {
    login: 'ana.adm',
    senha: 'Patrimonio2027',
    codigo: '111111',
  });
  assert.equal(errado.status, 401);
  const certo = await outro.pedir('/api/sessao/entrar', {
    login: 'ana.adm',
    senha: 'Patrimonio2027',
    codigo: codigo(segredoAdmin),
  });
  assert.equal(certo.status, 200);
  assert.equal((await outro.pedir('/api/painel')).status, 200);

  // Código de recuperação: vale uma vez.
  const rec = ativado.dados.codigosRecuperacao[0];
  const terceiro = navegador();
  const comRec = await terceiro.pedir('/api/sessao/entrar', { login: 'ana.adm', senha: 'Patrimonio2027', codigo: rec });
  assert.equal(comRec.status, 200);
  const repetido = await navegador().pedir('/api/sessao/entrar', {
    login: 'ana.adm',
    senha: 'Patrimonio2027',
    codigo: rec,
  });
  assert.equal(repetido.status, 401, 'código de recuperação não vale duas vezes');
});

test('cabeçalhos de segurança e bloqueio de pedidos vindos de outro site (CSRF)', async () => {
  const tela = await admin.pedir('/');
  assert.match(tela.res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(tela.res.headers.get('x-frame-options'), 'DENY');
  assert.equal(tela.res.headers.get('x-content-type-options'), 'nosniff');
  const deFora = await admin.pedir('/api/inventarios', { nome: 'x' }, { origin: 'http://malicioso.com' });
  assert.equal(deFora.status, 403);
  const crossSite = await admin.pedir('/api/inventarios', { nome: 'x' }, { 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.equal((await admin.pedir('/api/usuarios', undefined, { 'sec-fetch-site': 'same-origin' })).status, 200);
});

let senhaBruno;
test('perfis: consulta só lê no site; vistoriador só usa o aplicativo', async () => {
  const novo = await admin.pedir('/api/usuarios', { nome: 'Bruno Consulta', login: 'bruno', perfil: 'consulta' });
  assert.equal(novo.status, 201);
  const bruno = navegador();
  await bruno.pedir('/api/sessao/entrar', { login: 'bruno', senha: novo.dados.senhaProvisoria });
  await bruno.pedir('/api/sessao/senha', { atual: novo.dados.senhaProvisoria, nova: 'NovaSenha2027' });
  senhaBruno = 'NovaSenha2027';
  assert.equal((await bruno.pedir('/api/painel')).status, 200);
  assert.equal((await bruno.pedir('/api/inventarios', { nome: 'X' })).status, 403);
  assert.equal((await bruno.pedir('/api/pareamento')).status, 403);
  assert.equal((await bruno.pedir('/api/usuarios')).status, 403);
  assert.equal((await entrarNoCelular({ login: 'bruno', senha: senhaBruno })).status, 403, 'consulta não usa o app');

  const v = await admin.pedir('/api/usuarios', { nome: 'Vera Vistoriadora', login: 'vera', perfil: 'vistoriador' });
  const site = await navegador().pedir('/api/sessao/entrar', { login: 'vera', senha: v.dados.senhaProvisoria });
  assert.equal(site.status, 403);
  assert.match(site.dados.error, /aplicativo/);
});

test('celular: senha provisória trocada no app, token próprio, sair e desconectar pelo administrador', async () => {
  const v = await admin.pedir('/api/usuarios', { nome: 'Caio Vistoriador', login: 'caio', perfil: 'vistoriador' });
  const prov = v.dados.senhaProvisoria;
  assert.deepEqual((await entrarNoCelular({ login: 'caio', senha: prov })).dados, { etapa: 'trocarSenha' });
  assert.equal((await entrarNoCelular({ login: 'caio', senha: prov, novaSenha: 'curta' })).status, 400);
  const ok = await entrarNoCelular({ login: 'caio', senha: prov, novaSenha: 'Vistoria2027', aparelho: 'Moto G' });
  assert.equal(ok.status, 200);
  const tokenA = ok.dados.token;
  assert.equal(ok.dados.usuario.login, 'caio');
  assert.equal((await celular(tokenA)('/sincronizar')).status, 409, 'token vale (só falta inventário aberto)');

  const outro = await entrarNoCelular({ login: 'caio', senha: 'Vistoria2027', aparelho: 'Samsung A15' });
  const tokenB = outro.dados.token;
  assert.notEqual(tokenA, tokenB, 'cada aparelho tem o próprio token');

  const lista = (await admin.pedir('/api/aparelhos')).dados.filter((a) => a.login === 'caio');
  assert.deepEqual(lista.map((a) => a.nome).sort(), ['Moto G', 'Samsung A15']);
  const moto = lista.find((a) => a.nome === 'Moto G');
  assert.equal((await admin.pedir(`/api/aparelhos/${moto.id}/revogar`, {})).status, 200);
  assert.equal((await celular(tokenA)('/sincronizar')).status, 401, 'o celular desconectado para na hora');
  assert.equal((await celular(tokenB)('/sincronizar')).status, 409, 'o outro celular continua');

  assert.equal((await celular(tokenB)('/sair', {})).status, 200);
  assert.equal((await celular(tokenB)('/sincronizar')).status, 401);
});

test('administrador no celular também precisa do código de verificação', async () => {
  const semCodigo = await entrarNoCelular({ login: 'ana.adm', senha: 'Patrimonio2027' });
  assert.deepEqual(semCodigo.dados, { etapa: 'codigo' });
  const comCodigo = await entrarNoCelular({
    login: 'ana.adm',
    senha: 'Patrimonio2027',
    codigo: codigo(segredoAdmin, 1),
  });
  assert.equal(comCodigo.status, 200);
});

test('5 erros bloqueiam o usuário; login inexistente dá a mesma resposta; provisória desbloqueia', async () => {
  const x = navegador();
  const inexistente = await x.pedir('/api/sessao/entrar', { login: 'ninguem', senha: 'Qualquer12345' });
  const errada = await x.pedir('/api/sessao/entrar', { login: 'bruno', senha: 'Errada123456' });
  assert.equal(inexistente.status, 401);
  assert.equal(inexistente.dados.error, errada.dados.error, 'não revela se o login existe');
  for (let i = 0; i < 4; i++) await x.pedir('/api/sessao/entrar', { login: 'bruno', senha: 'Errada123456' });
  assert.equal((await x.pedir('/api/sessao/entrar', { login: 'bruno', senha: senhaBruno })).status, 429);
  const lista = (await admin.pedir('/api/usuarios')).dados;
  const id = lista.find((u) => u.login === 'bruno').id;
  assert.equal(lista.find((u) => u.login === 'bruno').bloqueado, true);
  const { senhaProvisoria: nova } = (await admin.pedir(`/api/usuarios/${id}/redefinir`, {})).dados;
  assert.equal((await x.pedir('/api/sessao/entrar', { login: 'bruno', senha: nova })).status, 200);
});

test('limite por IP: muitos logins errados a partir do mesmo endereço são barrados', async () => {
  let agora = 0;
  const limite = criarLimite({ maximo: 3, janelaMs: 60_000, agora: () => agora });
  for (let i = 0; i < 3; i++) limite.falhou('1.2.3.4');
  assert.ok(limite.bloqueado('1.2.3.4') > 0);
  assert.equal(limite.bloqueado('5.6.7.8'), 0, 'outro IP não é afetado');
  agora = 61_000;
  assert.equal(limite.bloqueado('1.2.3.4'), 0, 'libera depois da janela');

  // No servidor: 20 falhas do mesmo IP com logins variados barram até a senha certa.
  const robo = navegador();
  for (let i = 0; i < 20; i++) await robo.pedir('/api/sessao/entrar', { login: `robo${i}`, senha: 'Tentativa1234' });
  const r = await robo.pedir('/api/sessao/entrar', { login: 'ana.adm', senha: 'Patrimonio2027' });
  assert.equal(r.status, 429);
  assert.match(r.dados.error, /desta rede/);
});

test('desativar ou mudar o perfil derruba sessões e celulares; sempre sobra um administrador', async () => {
  const lista = (await admin.pedir('/api/usuarios')).dados;
  const caio = lista.find((u) => u.login === 'caio');
  const adminId = lista.find((u) => u.login === 'ana.adm').id;
  // O IP de teste foi barrado no teste anterior: o celular entra direto pelo módulo de contas.
  const { token } = await app.contas.entrar(
    { login: 'caio', senha: 'Vistoria2027', aparelho: 'X' },
    { canal: 'celular' },
  );
  assert.equal((await celular(token)('/sincronizar')).status, 409);
  assert.equal((await admin.pedir(`/api/usuarios/${caio.id}`, { ativo: false })).status, 200);
  assert.equal((await celular(token)('/sincronizar')).status, 401);
  assert.equal((await admin.pedir(`/api/usuarios/${adminId}`, { perfil: 'operador' })).status, 400);
  assert.equal((await admin.pedir(`/api/usuarios/${adminId}`, { ativo: false })).status, 400);
  assert.equal((await admin.pedir(`/api/usuarios/${caio.id}`, { perfil: 'chefe' })).status, 400);
});

test('registro de ações guarda quem fez o quê e de qual IP, sem senhas nem códigos', async () => {
  const registro = (await admin.pedir('/api/auditoria')).dados;
  const acoes = new Set(registro.map((r) => r.acao));
  for (const a of [
    'login',
    'login.falhou',
    'login.bloqueou',
    'usuario.criado',
    'usuario.alterado',
    'senha.trocada',
    'senha.redefinida',
    '2fa.ativada',
    '2fa.recuperacao',
    'celular.conectado',
    'celular.revogado',
    'celular.saiu',
  ])
    assert.ok(acoes.has(a), `registrou ${a}`);
  assert.ok(
    registro.some((r) => r.ip === '127.0.0.1'),
    'guarda o IP',
  );
  const texto = JSON.stringify(registro);
  for (const s of ['Patrimonio2027', 'NovaSenha2027', 'Vistoria2027', segredoAdmin])
    assert.ok(!texto.includes(s), 'nenhuma senha ou segredo no registro');
});

test('produção: só o domínio configurado, cookie __Host- Secure, HSTS e IP real atrás do proxy', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'argos-prod-'));
  const prod = criarServidor({
    dataDir: pasta,
    chaveMestra: randomBytes(32),
    producao: true,
    dominios: ['argos.exemplo.gov.br'],
    urlPublica: 'https://argos.exemplo.gov.br',
    atrasDeProxy: true,
  });
  const s = createServer(prod.tratar);
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const porta = s.address().port;
  const pedir = (caminho, { host = 'argos.exemplo.gov.br', metodo = 'GET', corpo, headers = {} } = {}) =>
    new Promise((ok) => {
      const req = request(
        { host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: { host, ...headers } },
        (r) => {
          let texto = '';
          r.on('data', (c) => (texto += c));
          r.on('end', () => ok({ status: r.statusCode, headers: r.headers, texto }));
        },
      );
      if (corpo) req.end(JSON.stringify(corpo));
      else req.end();
    });
  try {
    assert.equal((await pedir('/entrar', { host: 'localhost' })).status, 403, 'localhost não vale em produção');
    assert.equal((await pedir('/entrar', { host: 'evil.com' })).status, 403);
    const ok = await pedir('/entrar');
    assert.equal(ok.status, 200);
    assert.match(ok.headers['strict-transport-security'], /max-age=31536000/);
    assert.equal(
      (await pedir('/saude', { host: 'qualquer' })).status,
      200,
      'o healthcheck do Docker não depende do Host',
    );

    await prod.contas.criar({
      login: 'joaquim',
      nome: 'Operador',
      perfil: 'operador',
      senha: 'Operador2027',
      trocarSenha: false,
    });
    const json = { 'content-type': 'application/json' };
    const entrou = await pedir('/api/sessao/entrar', {
      metodo: 'POST',
      corpo: { login: 'joaquim', senha: 'Operador2027' },
      headers: { ...json, origin: 'https://argos.exemplo.gov.br', 'x-forwarded-for': '203.0.113.9' },
    });
    assert.equal(entrou.status, 200);
    const cookie = entrou.headers['set-cookie'][0];
    assert.match(cookie, /^__Host-argos=/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const origemHttp = await pedir('/api/sessao/entrar', {
      metodo: 'POST',
      corpo: { login: 'joaquim', senha: 'Operador2027' },
      headers: { ...json, origin: 'http://argos.exemplo.gov.br' },
    });
    assert.equal(origemHttp.status, 403, 'em produção a origem precisa ser https');
    const reg = prod.contas.auditoria();
    assert.equal(reg.find((r) => r.acao === 'login').ip, '203.0.113.9', 'IP do cliente vindo do Caddy');
  } finally {
    s.close();
    prod.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});
