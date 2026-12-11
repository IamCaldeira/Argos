// Servidor do Argos: site (sessão por cookie) e API do aplicativo (/api/celular, token por aparelho),
// num endereço só. Em produção fica atrás do Caddy, que cuida do HTTPS.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { abrirBase } from './db.js';
import { lerRelatorio, planejar, aplicar } from './base.js';
import { createPending } from './pendencias.js';
import { paginaDePlacas } from './placas.js';
import { criarContas, podeAo, senhaProvisoria, PERFIS, SESSAO_MAXIMA_MS } from './usuarios.js';
import { criarLimite } from './limite.js';
import { roteiroXlsx, roteiroPdf, unidadePdf, inventarioPdf } from './relatorios.js';
import { TIPOS as TIPOS_DE_LANCAMENTO, itensDeLancamento } from './lancamentos.js';
import { apurar, comparar, juntar, ehNaoEncontrados } from '../comum/regras.js';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.apk': 'application/vnd.android.package-archive',
};
// Arquivos que qualquer um no computador pode abrir (não têm dados). A tela principal ('/') exige login.
const ESTATICOS_PC = {
  '/entrar': 'public/entrar.html',
  '/entrar.js': 'public/entrar.js',
  '/placas-pagina.js': 'public/placas-pagina.js',
  '/pc.js': 'public/pc.js',
  '/style.css': 'public/style.css',
  '/logo.svg': 'marca/argos.svg',
  '/icone.svg': 'marca/argos-simbolo.svg',
  '/brasao.png': 'marca/brasao-caldeira.png',
  '/fa/css/fontawesome.min.css': 'node_modules/@fortawesome/fontawesome-free/css/fontawesome.min.css',
  '/fa/css/solid.min.css': 'node_modules/@fortawesome/fontawesome-free/css/solid.min.css',
  '/fa/webfonts/fa-solid-900.woff2': 'node_modules/@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2',
  '/regras.js': 'comum/regras.js',
  '/fontes/Inter-Regular.ttf': 'public/fontes/Inter-Regular.ttf',
  '/fontes/Inter-SemiBold.ttf': 'public/fontes/Inter-SemiBold.ttf',
  '/fontes/Inter-ExtraBold.ttf': 'public/fontes/Inter-ExtraBold.ttf',
};

class Erro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const SEGURANCA = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};
const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function enviar(res, status, tipo, corpo, extra = {}) {
  const html = tipo === '.html';
  res.writeHead(status, {
    'content-type': TIPOS[tipo] ?? tipo,
    'cache-control': 'no-store',
    ...SEGURANCA,
    ...(html ? { 'content-security-policy': CSP } : {}),
    ...extra,
  });
  res.end(corpo);
}

// Em produção o cookie usa o prefixo __Host-: o navegador só o aceita com Secure, sem Domain e com Path=/.
function cookies(producao) {
  const nome = producao ? '__Host-argos' : 'argos_sessao';
  const atributos = `HttpOnly; SameSite=Strict; Path=/${producao ? '; Secure' : ''}`;
  return {
    ler(req) {
      for (const parte of (req.headers.cookie ?? '').split(';')) {
        const [n, ...valor] = parte.trim().split('=');
        if (n === nome) return valor.join('=');
      }
      return null;
    },
    criar: (token) => `${nome}=${token}; ${atributos}; Max-Age=${SESSAO_MAXIMA_MS / 1000}`,
    apagado: `${nome}=; ${atributos}; Max-Age=0`,
  };
}

// Nome de arquivo para download que funciona com acentos e não quebra o cabeçalho.
const baixar = (nome) => {
  const ascii = nome.normalize('NFD').replace(/[^\w .-]/g, '') || 'arquivo';
  return { 'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}` };
};

// O que cada perfil pode fazer. Consulta só lê; operador cuida da base e do inventário;
// administrador também cuida dos usuários e dos celulares conectados.
function nivelExigido(metodo, caminho) {
  if (/^\/api\/(usuarios|auditoria|aparelhos)(\/|$)/.test(caminho)) return 'admin';
  if (metodo !== 'GET') return 'operador';
  if (['/api/pareamento', '/api/arquivo-sincronia', '/placas'].includes(caminho)) return 'operador';
  return 'consulta';
}

// Bloqueia pedidos que alteram dados vindos de outro site aberto no navegador (CSRF).
function mesmaOrigem(req, protocolo) {
  const origem = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) return false;
  return !origem || origem === `${protocolo}://${req.headers.host}`;
}
const json = (res, dados, status = 200, extra) => enviar(res, status, '.json', JSON.stringify(dados), extra);

async function corpo(req, limite) {
  const partes = [];
  let tamanho = 0;
  for await (const parte of req) {
    tamanho += parte.length;
    if (tamanho > limite) throw new Erro(413, 'Arquivo grande demais.');
    partes.push(parte);
  }
  return Buffer.concat(partes);
}
async function lerJson(req, limite = 200_000_000) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Erro(415, 'Envie em JSON.');
  try {
    return JSON.parse((await corpo(req, limite)).toString('utf8'));
  } catch (erro) {
    throw erro.status ? erro : new Erro(400, 'Dados inválidos.');
  }
}

// Só campos e tipos esperados vindos do celular.
function limparRegistros(entrada) {
  if (!entrada || typeof entrada !== 'object') throw new Erro(400, 'Dados inválidos.');
  const saida = {};
  for (const r of Object.values(entrada)) {
    const ok =
      r && typeof r.id === 'string' && ['leitura', 'cadastro', 'unidade'].includes(r.tipo) && Number.isFinite(r.ts);
    if (!ok) throw new Erro(400, 'Dados inválidos.');
    saida[r.id] = r;
  }
  return saida;
}

const arquivoDaFoto = (id) => `${createHash('sha1').update(id).digest('hex')}.jpg`;

export function criarServidor({
  dataDir,
  chaveMestra,
  producao = false,
  dominios = [],
  urlPublica = 'http://localhost:3000',
  atrasDeProxy = false,
}) {
  mkdirSync(dataDir, { recursive: true });
  const db = abrirBase(dataDir);
  const pendencias = createPending(dataDir);
  const contas = criarContas(db.conexao, { chaveMestra });
  const cookie = cookies(producao);
  const protocolo = producao ? 'https' : 'http';
  // 20 logins errados a partir do mesmo IP em 15 minutos bloqueiam esse IP por um tempo.
  const limiteIp = criarLimite({ maximo: 20, janelaMs: 15 * 60_000 });

  // Só os domínios configurados (em desenvolvimento, localhost). Barra DNS rebinding e Host falsificado.
  const hostPermitido = (host) => {
    const nome = String(host ?? '')
      .toLowerCase()
      .replace(/:\d+$/, '');
    return producao ? dominios.includes(nome) : ['localhost', '127.0.0.1'].includes(nome);
  };
  // IP de quem pediu. Atrás do Caddy, o último X-Forwarded-For é o que o próprio Caddy viu.
  const ipDe = (req) => {
    if (atrasDeProxy) {
      const lista = String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      if (lista.length) return lista.at(-1);
    }
    return req.socket.remoteAddress ?? '';
  };
  // Tentativa de login: respeita o limite por IP e conta as falhas.
  async function tentarEntrar(req, dados, canal) {
    const ip = ipDe(req);
    const espera = limiteIp.bloqueado(ip);
    if (espera) throw new Erro(429, `Muitas tentativas a partir desta rede. Tente de novo em ${espera} minuto(s).`);
    try {
      return await contas.entrar(dados, { canal, ip });
    } catch (erro) {
      if (erro.status === 401 || erro.status === 429) limiteIp.falhou(ip);
      throw erro;
    }
  }
  const previas = new Map();
  let leitura = null; // { pagina, total } do relatório que está sendo lido agora

  const unidadesVisiveis = (ap) =>
    [...ap.unidades.values()]
      .map((u) => ({
        codigo: u.codigo,
        reduzido: u.reduzido,
        nome: u.nome,
        situacao: u.situacao,
        total: u.total,
        conferidos: u.conferidos.length,
        pendentes: u.pendentes.length,
        naoEncontrados: u.naoEncontrados.length,
        vieram: u.vieram.length,
        saiu: u.saiu.length,
        novos: u.novos.length,
        substituidos: u.substituidos.length,
      }))
      .sort((a, b) => a.codigo.localeCompare(b.codigo));

  const inventarioOuErro = (id) =>
    db.inventario(id) ??
    (() => {
      throw new Erro(404, 'Inventário não encontrado.');
    })();
  const apuracao = (id) => apurar(db.bens(), db.registros(id));
  function resumoLancamentos(id, ap) {
    const feitos = db.lancamentos(id);
    const itens = itensDeLancamento(ap.roteiro);
    return { total: itens.length, lancados: itens.filter((i) => feitos.has(i.chave)).length };
  }
  // Fotos dos registros de uma unidade que chegaram do celular (id do registro → JPEG).
  async function fotosDaUnidade(inventario, unidade, registros) {
    const fotos = new Map();
    for (const r of Object.values(registros)) {
      if (r.unidade !== unidade || r.removido || !r.temFoto) continue;
      const arquivo = join(dataDir, 'fotos', inventario, arquivoDaFoto(r.id));
      if (existsSync(arquivo)) fotos.set(r.id, await readFile(arquivo));
    }
    return fotos;
  }
  const situacoesDe = (id) => (db.inventario(id)?.encerrado ? db.fotoFinal(id).situacoes : apuracao(id).situacoes);

  async function receber(corpoJson) {
    const registros = limparRegistros(corpoJson?.registros);
    const inv = db.inventario(String(corpoJson.inventario ?? ''));
    if (!inv) throw new Erro(404, 'Inventário não encontrado.');
    db.gravarRegistros(inv.id, registros);
    const fotos = corpoJson.fotos && typeof corpoJson.fotos === 'object' ? corpoJson.fotos : {};
    if (Object.keys(fotos).length) await mkdir(join(dataDir, 'fotos', inv.id), { recursive: true });
    for (const [id, base64] of Object.entries(fotos)) {
      if (typeof base64 === 'string' && registros[id])
        await writeFile(join(dataDir, 'fotos', inv.id, arquivoDaFoto(id)), Buffer.from(base64, 'base64'));
    }
    return db.registros(inv.id);
  }

  async function pc(req, res, caminho, consulta) {
    const get = req.method === 'GET';
    const post = req.method === 'POST';
    if (!get && !mesmaOrigem(req, protocolo)) throw new Erro(403, 'Pedido de outra origem recusado.');
    const ip = ipDe(req);

    if (get && ESTATICOS_PC[caminho])
      return enviar(res, 200, extname(ESTATICOS_PC[caminho]), await readFile(join(raiz, ESTATICOS_PC[caminho])));

    // ---- Sessão ----
    // O primeiro administrador é criado no servidor (npm run criar-admin), nunca por esta tela.
    const token = cookie.ler(req);
    const usuario = contas.sessao(token);
    if (get && caminho === '/api/sessao') return json(res, { usuario, perfis: PERFIS });
    if (post && caminho === '/api/sessao/entrar') {
      const { login, senha, codigo } = await lerJson(req, 10_000);
      contas.limparVencidos();
      const r = await tentarEntrar(req, { login, senha, codigo }, 'site');
      if (r.etapa) return json(res, { etapa: r.etapa });
      return json(res, { usuario: r.usuario }, 200, { 'set-cookie': cookie.criar(r.token) });
    }
    if (post && caminho === '/api/sessao/sair') {
      contas.sair(token, usuario, ip);
      return json(res, { ok: true }, 200, { 'set-cookie': cookie.apagado });
    }

    if (!usuario) {
      if (get && caminho === '/') return enviar(res, 302, '.html', '', { location: '/entrar' });
      throw new Erro(401, 'Entre com seu usuário e senha.');
    }
    if (post && caminho === '/api/sessao/senha') {
      const { atual, nova } = await lerJson(req, 10_000);
      await contas.trocarSenha(usuario, atual, nova, ip);
      return json(res, { ok: true });
    }
    if (usuario.trocarSenha) {
      if (get && caminho === '/') return enviar(res, 302, '.html', '', { location: '/entrar' });
      throw new Erro(403, 'Troque a senha provisória antes de continuar.');
    }
    // Verificação em duas etapas: obrigatória para administradores, opcional para os outros.
    if (post && caminho === '/api/sessao/2fa/iniciar') {
      await lerJson(req, 1000);
      const { segredo, uri } = contas.iniciar2fa(usuario);
      return json(res, { segredo, qr: await QRCode.toDataURL(uri, { width: 240, margin: 2 }) });
    }
    if (post && caminho === '/api/sessao/2fa/ativar') {
      const { codigo } = await lerJson(req, 1000);
      return json(res, { codigosRecuperacao: contas.ativar2fa(usuario, codigo, ip) });
    }
    if (usuario.configurar2fa) {
      if (get && caminho === '/') return enviar(res, 302, '.html', '', { location: '/entrar' });
      throw new Erro(403, 'Ative a verificação em duas etapas antes de continuar.');
    }
    if (!podeAo(usuario.perfil, nivelExigido(req.method, caminho)))
      throw new Erro(403, 'Seu perfil não permite esta ação. Fale com o administrador.');
    const registrar = (acao, detalhe) => contas.registrar(usuario, acao, detalhe, ip);

    if (get && caminho === '/') return enviar(res, 200, '.html', await readFile(join(raiz, 'public/pc.html')));

    // ---- Usuários (só administrador) ----
    if (get && caminho === '/api/usuarios') return json(res, contas.listar());
    if (post && caminho === '/api/usuarios') {
      const { login, nome, perfil } = await lerJson(req, 10_000);
      const senha = senhaProvisoria();
      const novo = await contas.criar({ login, nome, perfil, senha, trocarSenha: true }, usuario);
      return json(res, { usuario: novo, senhaProvisoria: senha }, 201);
    }
    const contaAlvo = post && caminho.match(/^\/api\/usuarios\/(\d+)(\/redefinir)?$/);
    if (contaAlvo && contaAlvo[2])
      return json(res, { senhaProvisoria: await contas.redefinir(contaAlvo[1], usuario, ip) });
    if (contaAlvo) return json(res, contas.alterar(contaAlvo[1], await lerJson(req, 10_000), usuario));
    if (get && caminho === '/api/auditoria') return json(res, contas.auditoria(consulta.get('limite')));
    if (get && caminho === '/api/aparelhos') return json(res, contas.aparelhos());
    const revogar = post && caminho.match(/^\/api\/aparelhos\/(\d+)\/revogar$/);
    if (revogar) {
      await lerJson(req, 1000);
      contas.revogarAparelho(revogar[1], usuario, ip);
      return json(res, { ok: true });
    }

    if (get && caminho === '/placas')
      return enviar(res, 200, '.html', paginaDePlacas(db.bens(), consulta.get('unidade')));

    if (get && caminho === '/api/painel') {
      const aberto = db.inventarioAberto();
      const bens = db.bens();
      const envios = db.envios();
      const ap = aberto ? apuracao(aberto.id) : null;
      return json(res, {
        pendencias: await pendencias.list(),
        base: { total: bens.filter((b) => !b.baixado).length, baixados: bens.filter((b) => b.baixado).length, envios },
        inventarios: db.inventarios(),
        inventarioAberto: aberto,
        unidades: ap ? unidadesVisiveis(ap) : [],
        conflitos: ap?.conflitos ?? [],
        roteiro: ap ? Object.fromEntries(Object.entries(ap.roteiro).map(([k, v]) => [k, v.length])) : null,
        lancamentos: ap ? resumoLancamentos(aberto.id, ap) : null,
      });
    }
    if (get && caminho === '/api/pendencias') return json(res, await pendencias.list());
    const dispensa = post && caminho.match(/^\/api\/pendencias\/([a-z-]+)$/);
    if (dispensa) {
      await lerJson(req);
      if (!pendencias.canDismiss(dispensa[1])) throw new Erro(400, 'Essa pendência não pode ser dispensada pela tela.');
      await pendencias.resolve(dispensa[1]);
      registrar('pendencia.resolvida', dispensa[1]);
      return json(res, await pendencias.list());
    }

    if (post && caminho === '/api/base/previa') {
      const tipo = consulta.get('tipo') === 'completo' ? 'completo' : 'mensal';
      if (leitura) throw new Erro(409, 'Já há um relatório sendo lido. Aguarde terminar.');
      // Vários PDFs de uma vez: cada um entra no mesmo lote e a prévia é refeita com todos juntos,
      // para o envio completo dar baixa considerando as secretarias de todos os arquivos.
      const loteId = consulta.get('lote');
      const lote = loteId ? previas.get(loteId) : null;
      if (loteId && (!lote || lote.ate < Date.now() || lote.tipo !== tipo))
        throw new Erro(400, 'A prévia expirou. Envie os PDFs de novo.');
      let nome;
      try {
        nome = decodeURIComponent(req.headers['x-arquivo'] ?? '').slice(0, 200) || 'relatório.pdf';
      } catch {
        nome = 'relatório.pdf';
      }
      let itens;
      leitura = { pagina: 0, total: 0 };
      try {
        ({ itens } = await lerRelatorio(await corpo(req, 500_000_000), (pagina, total) => {
          leitura = { pagina, total };
        }));
      } catch (erro) {
        throw erro.status ? erro : new Erro(400, erro.message);
      } finally {
        leitura = null;
      }
      // O mesmo bem em dois arquivos conta uma vez (vale o do último arquivo).
      const porCodigo = new Map((lote?.itens ?? []).map((i) => [i.codigo, i]));
      const repetidos = [
        ...new Set([...(lote?.repetidos ?? []), ...itens.filter((i) => porCodigo.has(i.codigo)).map((i) => i.codigo)]),
      ];
      for (const item of itens) porCodigo.set(item.codigo, item);
      const todos = [...porCodigo.values()];
      const arquivos = [...(lote?.arquivos ?? []), { nome, total: itens.length }];

      const { salvar, baixas, ...plano } = planejar(db.bens(), todos, tipo);
      const token = loteId || randomBytes(8).toString('hex');
      previas.set(token, { itens: todos, tipo, arquivos, repetidos, ate: Date.now() + 15 * 60_000 });
      return json(res, {
        token,
        tipo,
        arquivos,
        repetidos,
        plano: {
          ...plano,
          baixas: baixas.length,
          exemploBaixas: baixas.slice(0, 20).map((b) => ({ codigo: b.codigo, placa: b.placa, descricao: b.descricao })),
        },
      });
    }
    if (get && caminho === '/api/base/progresso') return json(res, leitura ?? { pagina: 0, total: 0, parado: true });
    if (post && caminho === '/api/base/aplicar') {
      const { token } = await lerJson(req);
      const previa = previas.get(token);
      previas.delete(token);
      if (!previa || previa.ate < Date.now()) throw new Erro(400, 'A prévia expirou. Envie o PDF de novo.');
      const { salvar, baixas, ...plano } = aplicar(db, previa.itens, previa.tipo);
      if (previa.tipo === 'completo') await pendencias.resolve('relatorio-completo');
      registrar(
        'base.atualizada',
        `${previa.tipo}: ${previa.arquivos.map((a) => a.nome).join(', ')} · ${plano.novos} novos, ${plano.atualizados} atualizados, ${baixas.length} baixas`,
      );
      return json(res, { ...plano, baixas: baixas.length });
    }
    if (get && caminho === '/api/base/locais') {
      const mapa = new Map();
      for (const b of db.bens().filter((x) => !x.baixado))
        mapa.set(b.localizacao.codigo, { ...b.localizacao, total: (mapa.get(b.localizacao.codigo)?.total ?? 0) + 1 });
      return json(
        res,
        [...mapa.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
      );
    }

    if (post && caminho === '/api/inventarios') {
      const { nome } = await lerJson(req);
      if (!String(nome ?? '').trim()) throw new Erro(400, 'Informe o nome do inventário.');
      if (db.inventarioAberto()) throw new Erro(400, 'Já existe um inventário aberto. Encerre-o antes de criar outro.');
      if (!db.bens().length) throw new Erro(400, 'Envie o relatório de bens antes de criar o inventário.');
      const novo = db.criarInventario(String(nome).trim().slice(0, 120));
      registrar('inventario.criado', novo.nome);
      return json(res, novo, 201);
    }
    const encerrar = post && caminho.match(/^\/api\/inventarios\/([0-9a-f]+)\/encerrar$/);
    if (encerrar) {
      const inv = inventarioOuErro(encerrar[1]);
      if (inv.encerrado) throw new Erro(400, 'Esse inventário já foi encerrado.');
      const ap = apuracao(inv.id);
      db.encerrar(inv.id, { situacoes: ap.situacoes, unidades: unidadesVisiveis(ap) });
      registrar('inventario.encerrado', inv.nome);
      return json(res, { ok: true });
    }
    if (post && caminho === '/api/unidades') {
      const { inventario, unidade, situacao } = await lerJson(req);
      const inv = inventarioOuErro(inventario);
      if (inv.encerrado) throw new Erro(400, 'O inventário está encerrado.');
      if (!['andamento', 'concluida', 'nao-iniciada'].includes(situacao)) throw new Erro(400, 'Situação inválida.');
      if (typeof unidade !== 'string' || !unidade) throw new Erro(400, 'Unidade inválida.');
      const id = `U|pc|${unidade}`;
      db.gravarRegistros(inv.id, {
        [id]: { id, tipo: 'unidade', unidade, situacao, aparelho: 'pc', usuario: usuario.login, ts: Date.now() },
      });
      registrar('unidade.situacao', `${unidade}: ${situacao}`);
      return json(res, { ok: true });
    }
    if (get && caminho === '/api/comparar') {
      const a = situacoesDe(inventarioOuErro(consulta.get('a')).id);
      const b = situacoesDe(inventarioOuErro(consulta.get('b')).id);
      const porCodigo = new Map(db.bens().map((x) => [x.codigo, x]));
      const dados = comparar(a, b);
      const rotular = (codigos) =>
        codigos.map((c) => ({ codigo: c, placa: porCodigo.get(c)?.placa, descricao: porCodigo.get(c)?.descricao }));
      return json(res, {
        recuperados: dados.recuperados,
        sumiram: dados.sumiram,
        mudaram: dados.mudaram,
        detalhe: {
          recuperados: rotular(dados.recuperados),
          sumiram: rotular(dados.sumiram),
          mudaram: rotular(dados.mudaram),
        },
      });
    }

    const lanc = caminho.match(/^\/api\/inventarios\/([0-9a-f]+)\/lancamentos$/);
    if (lanc && (get || post)) {
      const inv = inventarioOuErro(lanc[1]);
      if (post) {
        const corpo = await lerJson(req);
        const lista = (v) =>
          Array.isArray(v) ? [...new Set(v.filter((c) => typeof c === 'string' && c.length <= 200))] : [];
        const marcar = lista(corpo?.marcar);
        const desmarcar = lista(corpo?.desmarcar);
        if (marcar.length + desmarcar.length > 50_000) throw new Erro(413, 'Alterações demais de uma vez.');
        const existentes = new Set(itensDeLancamento(apuracao(inv.id).roteiro).map((i) => i.chave));
        const invalidos = marcar.filter((c) => !existentes.has(c));
        if (invalidos.length)
          throw new Erro(409, 'O roteiro mudou desde que a página foi aberta. Recarregue e marque de novo.');
        db.gravarLancamentos(inv.id, { marcar, desmarcar }, usuario.nome);
        if (marcar.length || desmarcar.length)
          registrar(
            'lancamento.salvo',
            `${inv.nome}: ${marcar.length} marcado(s) como lançado, ${desmarcar.length} desmarcado(s)`,
          );
      }
      const feitos = db.lancamentos(inv.id);
      const itens = itensDeLancamento(apuracao(inv.id).roteiro).map((i) => ({
        ...i,
        lancado: feitos.get(i.chave) ?? null,
      }));
      return json(res, {
        inventario: { id: inv.id, nome: inv.nome, encerrado: inv.encerrado },
        tipos: TIPOS_DE_LANCAMENTO,
        itens,
        total: itens.length,
        lancados: itens.filter((i) => i.lancado).length,
      });
    }

    const rel =
      get &&
      caminho.match(
        /^\/api\/inventarios\/([0-9a-f]+)\/(relatorio\.pdf|roteiro\.xlsx|roteiro\.pdf|unidade\/([\d.]+)\.pdf|fotos\/(.+))$/,
      );
    if (rel) {
      const inv = inventarioOuErro(rel[1]);
      const ap = apuracao(inv.id);
      if (rel[2] === 'relatorio.pdf') {
        const pdf = await inventarioPdf({
          apuracao: ap,
          inventario: inv,
          registros: db.registros(inv.id),
          eventos: contas.eventos(inv.criado - 60_000, inv.encerrado ?? Date.now()),
          lancamentos: db.lancamentos(inv.id),
        });
        return enviar(res, 200, '.pdf', pdf, baixar(`relatorio-${inv.nome}.pdf`));
      }
      if (rel[2] === 'roteiro.xlsx')
        return enviar(
          res,
          200,
          '.xlsx',
          await roteiroXlsx(ap, db.lancamentos(inv.id)),
          baixar(`roteiro-${inv.nome}.xlsx`),
        );
      if (rel[2] === 'roteiro.pdf')
        return enviar(
          res,
          200,
          '.pdf',
          await roteiroPdf(ap, inv.nome, db.lancamentos(inv.id)),
          baixar(`roteiro-${inv.nome}.pdf`),
        );
      if (rel[3]) {
        if (!ap.unidades.has(rel[3])) throw new Erro(404, 'Unidade não encontrada.');
        const registros = db.registros(inv.id);
        return enviar(
          res,
          200,
          '.pdf',
          await unidadePdf(ap, rel[3], inv.nome, registros, await fotosDaUnidade(inv.id, rel[3], registros)),
          baixar(`unidade-${rel[3]}.pdf`),
        );
      }
      let idFoto;
      try {
        idFoto = decodeURIComponent(rel[4]);
      } catch {
        throw new Erro(404, 'Foto não encontrada.');
      }
      const foto = join(dataDir, 'fotos', inv.id, arquivoDaFoto(idFoto));
      if (!existsSync(foto)) throw new Erro(404, 'Foto não encontrada.');
      return enviar(res, 200, '.jpg', await readFile(foto));
    }

    // O QR code só leva o endereço do Argos; quem entra no aplicativo usa o próprio login.
    if (get && caminho === '/api/pareamento') {
      const qr = await QRCode.toDataURL(JSON.stringify({ u: urlPublica }), { width: 300, margin: 2 });
      return json(res, { url: urlPublica, qr });
    }
    if (get && caminho === '/api/arquivo-sincronia') {
      return json(res, pacote(), 200, baixar('argos-sincronia.json'));
    }
    if (post && caminho === '/api/importar-arquivo') {
      const corpoArquivo = await lerJson(req);
      await receber(corpoArquivo);
      registrar('celular.arquivo', `${Object.keys(corpoArquivo.registros ?? {}).length} registros`);
      return json(res, { ok: true });
    }
    throw new Erro(404, 'Não encontrado.');
  }

  function pacote() {
    const aberto = db.inventarioAberto();
    if (!aberto) throw new Erro(409, 'Nenhum inventário aberto no computador.');
    const bens = db.bens().map((b) => ({
      codigo: b.codigo,
      placa: b.placa,
      descricao: b.descricao,
      localizacao: b.localizacao,
      estadoConservacao: b.estadoConservacao,
      classificacao: b.classificacao,
      baixado: b.baixado,
      responsavel: b.responsavel,
    }));
    const classificacoes = [...new Map(bens.map((b) => [b.classificacao.codigo, b.classificacao])).values()];
    return {
      geradoEm: Date.now(),
      inventario: { id: aberto.id, nome: aberto.nome },
      bens,
      classificacoes,
      registros: db.registros(aberto.id),
      naoEncontrados: bens.filter((b) => ehNaoEncontrados(b.localizacao.nome)).length,
    };
  }

  // ---- Versão do aplicativo publicada: dados/app/Argos.apk + dados/app/versao.json (npm run apk) ----
  const pastaDoApp = join(dataDir, 'app');
  async function versaoDoApp() {
    try {
      const v = JSON.parse(await readFile(join(pastaDoApp, 'versao.json'), 'utf8'));
      if (!Number.isInteger(v.codigo) || !existsSync(join(pastaDoApp, 'Argos.apk'))) return null;
      return { versao: String(v.versao), codigo: v.codigo, tamanho: v.tamanho ?? null, url: '/app/Argos.apk' };
    } catch {
      return null;
    }
  }

  // ---- Aplicativo do celular: login com usuário e senha, depois um token só deste aparelho ----
  async function celular(req, res, caminho) {
    const ip = ipDe(req);
    // Antes do login: o celular confere se há versão nova mesmo sem usuário (nada sigiloso aqui).
    if (req.method === 'GET' && caminho === '/api/celular/versao') return json(res, (await versaoDoApp()) ?? {});
    if (req.method === 'POST' && caminho === '/api/celular/entrar') {
      const { login, senha, codigo, novaSenha, aparelho } = await lerJson(req, 10_000);
      contas.limparVencidos();
      const r = await tentarEntrar(req, { login, senha, codigo, novaSenha, aparelho }, 'celular');
      if (r.etapa) return json(res, { etapa: r.etapa });
      return json(res, { token: r.token, usuario: { nome: r.usuario.nome, login: r.usuario.login } });
    }
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    const acesso = contas.aparelho(token);
    if (!acesso) throw new Erro(401, 'Entre de novo com seu usuário e senha.');
    const { usuario } = acesso;
    if (req.method === 'POST' && caminho === '/api/celular/sair') {
      contas.sairDoAparelho(token, usuario, ip);
      return json(res, { ok: true });
    }
    if (req.method === 'GET' && caminho === '/api/celular/sincronizar') return json(res, pacote());
    if (req.method === 'POST' && caminho === '/api/celular/enviar') {
      const recebido = await lerJson(req);
      const registros = await receber(recebido);
      const n = Object.keys(recebido.registros ?? {}).length;
      if (n) contas.registrar(usuario, 'celular.enviou', `${n} registros · ${acesso.aparelho.nome}`, ip);
      return json(res, { registros });
    }
    throw new Erro(404, 'Não encontrado.');
  }

  // Um endereço só para o site e o aplicativo.
  async function tratar(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      const caminho = url.pathname;
      if (caminho === '/saude') return json(res, { ok: true });
      if (producao) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
      if (!hostPermitido(req.headers.host)) throw new Erro(403, 'Endereço não autorizado.');
      if (caminho.startsWith('/api/celular/')) {
        // O aplicativo roda em outra origem (WebView) e se identifica por token, sem cookie: CORS liberado só aqui.
        res.setHeader('access-control-allow-origin', '*');
        res.setHeader('access-control-allow-headers', 'authorization, content-type');
        res.setHeader('access-control-allow-methods', 'GET, POST');
        if (req.method === 'OPTIONS') return void res.writeHead(204).end();
        return await celular(req, res, caminho);
      }
      // Download do aplicativo (o mesmo APK que qualquer pessoa da equipe instala).
      if (req.method === 'GET' && caminho === '/app/Argos.apk') {
        const v = await versaoDoApp();
        if (!v) throw new Erro(404, 'Nenhuma versão do aplicativo publicada neste servidor.');
        return enviar(res, 200, '.apk', await readFile(join(pastaDoApp, 'Argos.apk')), {
          'content-disposition': `attachment; filename="Argos-${v.versao.replace(/[^\w.-]/g, '')}.apk"`,
        });
      }
      // Aplicativo antigo, da época da chave única no QR code.
      if (caminho === '/api/sincronizar' || caminho === '/api/enviar') {
        res.setHeader('access-control-allow-origin', '*');
        throw new Erro(410, 'Atualize o aplicativo Argos: agora cada pessoa entra com o próprio usuário.');
      }
      return await pc(req, res, caminho, url.searchParams);
    } catch (erro) {
      if (!erro.status) console.error(erro);
      if (res.headersSent) return void res.end();
      json(res, { error: erro.status ? erro.message : 'Erro no servidor.' }, erro.status ?? 500);
    }
  }

  return {
    tratar,
    contas,
    copiaParaBackup: (destino) => db.copiaPara(destino),
    fechar: () => db.fechar(),
  };
}
