// Servidor do computador (tela e relatórios, só em localhost) e do celular (sincronização, com chave).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { abrirBase } from './db.js';
import { lerRelatorio, planejar, aplicar } from './base.js';
import { createPending } from './pendencias.js';
import { paginaDePlacas } from './placas.js';
import { roteiroXlsx, roteiroPdf, unidadePdf } from './relatorios.js';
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
};
const ESTATICOS_PC = {
  '/': 'public/pc.html',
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

function enviar(res, status, tipo, corpo, extra = {}) {
  res.writeHead(status, { 'content-type': TIPOS[tipo] ?? tipo, 'cache-control': 'no-store', ...extra });
  res.end(corpo);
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

export function criarServidor({ dataDir, urlsCelular }) {
  mkdirSync(dataDir, { recursive: true });
  const db = abrirBase(dataDir);
  const pendencias = createPending(dataDir);
  const caminhoChave = join(dataDir, 'chave.txt');
  if (!existsSync(caminhoChave)) writeFileSync(caminhoChave, randomBytes(9).toString('base64url'));
  const chave = readFileSync(caminhoChave, 'utf8').trim();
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
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ''))
      throw new Erro(403, 'Acesso só por localhost.');
    const get = req.method === 'GET';
    const post = req.method === 'POST';

    if (get && ESTATICOS_PC[caminho])
      return enviar(res, 200, extname(ESTATICOS_PC[caminho]), await readFile(join(raiz, ESTATICOS_PC[caminho])));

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
      });
    }
    if (get && caminho === '/api/pendencias') return json(res, await pendencias.list());
    const dispensa = post && caminho.match(/^\/api\/pendencias\/([a-z-]+)$/);
    if (dispensa) {
      await lerJson(req);
      if (!pendencias.canDismiss(dispensa[1])) throw new Erro(400, 'Essa pendência não pode ser dispensada pela tela.');
      await pendencias.resolve(dispensa[1]);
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
      const nome = decodeURIComponent(req.headers['x-arquivo'] ?? '') || 'relatório.pdf';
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
      return json(res, db.criarInventario(String(nome).trim()), 201);
    }
    const encerrar = post && caminho.match(/^\/api\/inventarios\/([0-9a-f]+)\/encerrar$/);
    if (encerrar) {
      const inv = inventarioOuErro(encerrar[1]);
      if (inv.encerrado) throw new Erro(400, 'Esse inventário já foi encerrado.');
      const ap = apuracao(inv.id);
      db.encerrar(inv.id, { situacoes: ap.situacoes, unidades: unidadesVisiveis(ap) });
      return json(res, { ok: true });
    }
    if (post && caminho === '/api/unidades') {
      const { inventario, unidade, situacao } = await lerJson(req);
      const inv = inventarioOuErro(inventario);
      if (inv.encerrado) throw new Erro(400, 'O inventário está encerrado.');
      if (!['andamento', 'concluida', 'nao-iniciada'].includes(situacao)) throw new Erro(400, 'Situação inválida.');
      const id = `U|pc|${unidade}`;
      db.gravarRegistros(inv.id, { [id]: { id, tipo: 'unidade', unidade, situacao, aparelho: 'pc', ts: Date.now() } });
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

    const rel =
      get &&
      caminho.match(
        /^\/api\/inventarios\/([0-9a-f]+)\/(roteiro\.xlsx|roteiro\.pdf|unidade\/([\d.]+)\.pdf|fotos\/(.+))$/,
      );
    if (rel) {
      const inv = inventarioOuErro(rel[1]);
      const ap = apuracao(inv.id);
      const baixar = (nome) => ({ 'content-disposition': `attachment; filename="${nome}"` });
      if (rel[2] === 'roteiro.xlsx')
        return enviar(res, 200, '.xlsx', await roteiroXlsx(ap), baixar(`roteiro-${inv.nome}.xlsx`));
      if (rel[2] === 'roteiro.pdf')
        return enviar(res, 200, '.pdf', await roteiroPdf(ap, inv.nome), baixar(`roteiro-${inv.nome}.pdf`));
      if (rel[3]) {
        if (!ap.unidades.has(rel[3])) throw new Erro(404, 'Unidade não encontrada.');
        return enviar(
          res,
          200,
          '.pdf',
          await unidadePdf(ap, rel[3], inv.nome, db.registros(inv.id)),
          baixar(`unidade-${rel[3]}.pdf`),
        );
      }
      const foto = join(dataDir, 'fotos', inv.id, arquivoDaFoto(decodeURIComponent(rel[4])));
      if (!existsSync(foto)) throw new Erro(404, 'Foto não encontrada.');
      return enviar(res, 200, '.jpg', await readFile(foto));
    }

    if (get && caminho === '/api/pareamento') {
      const links = await Promise.all(
        urlsCelular().map(async (url) => ({
          url,
          qr: await QRCode.toDataURL(JSON.stringify({ u: url, k: chave }), { width: 300, margin: 2 }),
        })),
      );
      return json(res, { chave, links });
    }
    if (get && caminho === '/api/arquivo-sincronia') {
      return json(res, pacote(), 200, { 'content-disposition': 'attachment; filename="argos-sincronia.json"' });
    }
    if (post && caminho === '/api/importar-arquivo') {
      await receber(await lerJson(req));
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

  const chaveBuffer = Buffer.from(chave);
  async function celular(req, res, caminho) {
    const enviada = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (enviada.length !== chaveBuffer.length || !timingSafeEqual(enviada, chaveBuffer))
      throw new Erro(401, 'Chave inválida. Leia o QR code novamente.');
    if (req.method === 'GET' && caminho === '/api/sincronizar') return json(res, pacote());
    if (req.method === 'POST' && caminho === '/api/enviar')
      return json(res, { registros: await receber(await lerJson(req)) });
    throw new Erro(404, 'Não encontrado.');
  }

  const rota = (funcao, cors) => async (req, res) => {
    try {
      if (cors) {
        res.setHeader('access-control-allow-origin', '*');
        res.setHeader('access-control-allow-headers', 'authorization, content-type');
        if (req.method === 'OPTIONS') return void res.writeHead(204).end();
      }
      const url = new URL(req.url, 'http://x');
      await funcao(req, res, url.pathname, url.searchParams);
    } catch (erro) {
      if (!erro.status) console.error(erro);
      json(res, { error: erro.status ? erro.message : 'Erro no servidor.' }, erro.status ?? 500);
    }
  };

  return { pc: rota(pc, false), celular: rota(celular, true), chave, fechar: () => db.fechar() };
}
