// Servidor do computador (tela e relatórios, só em localhost) e do celular (sincronização, com chave).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import bwipjs from 'bwip-js';
import { abrirBase } from './db.js';
import { lerRelatorio, planejar, aplicar } from './base.js';
import { createPending } from './pendencias.js';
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
  '.jpg': 'image/jpeg',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const ESTATICOS_PC = {
  '/': 'public/pc.html',
  '/pc.js': 'public/pc.js',
  '/style.css': 'public/style.css',
  '/logo.svg': 'marca/argos.svg',
  '/icone.svg': 'marca/argos-simbolo.svg',
  '/fa/css/fontawesome.min.css': 'node_modules/@fortawesome/fontawesome-free/css/fontawesome.min.css',
  '/fa/css/solid.min.css': 'node_modules/@fortawesome/fontawesome-free/css/solid.min.css',
  '/fa/webfonts/fa-solid-900.woff2': 'node_modules/@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2',
  '/regras.js': 'comum/regras.js',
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

const escapar = (t) =>
  String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function codigoDeBarras(texto) {
  return bwipjs.toSVG({
    bcid: 'code128',
    text: String(texto),
    height: 12,
    includetext: true,
    paddingwidth: 8,
    paddingheight: 3,
    backgroundcolor: 'FFFFFF',
  });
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

  // Códigos de barras dos bens de uma unidade, para testar a câmera com papel ou tela.
  function paginaDePlacas(unidade) {
    const bens = db.bens().filter((b) => !b.baixado);
    const alvo = unidade ?? bens[0]?.localizacao.codigo;
    const cartao = (placa, legenda) =>
      `<figure>${codigoDeBarras(placa)}<figcaption>${escapar(legenda)}</figcaption></figure>`;
    const doLocal = bens.filter((b) => b.localizacao.codigo === alvo).slice(0, 24);
    const outro = bens.find((b) => b.localizacao.codigo !== alvo);
    const cartoes = [
      ...doLocal.map((b) => cartao(b.placa, `${b.descricao} (${b.localizacao.codigo})`)),
      ...(outro ? [cartao(outro.placa, `De outra unidade: ${outro.descricao} (${outro.localizacao.codigo})`)] : []),
      cartao('777777', 'Placa sem cadastro'),
      ...['900001', '900002', '900003'].map((p) => cartao(p, 'Placa nova em branco (para cadastrar ou substituir)')),
    ];
    return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Placas de teste</title>
<style>body{font-family:system-ui;margin:16px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:28px 16px}
figure{margin:0;text-align:center;border:1px dashed #999;padding:10px;break-inside:avoid}svg{width:100%;max-width:230px;height:auto}figcaption{font-size:12px}</style>
<body><h1>Argos · placas de teste (${escapar(alvo ?? 'sem base')})</h1>
<p>Para testar a câmera: imprima esta página ou aponte o celular para a tela. Use <code>?unidade=01.03.002</code> na barra de endereço para trocar a unidade.</p>
<div class="g">${cartoes.join('')}</div></body></html>`;
  }

  async function pc(req, res, caminho, consulta) {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ''))
      throw new Erro(403, 'Acesso só por localhost.');
    const get = req.method === 'GET';
    const post = req.method === 'POST';

    if (get && ESTATICOS_PC[caminho])
      return enviar(res, 200, extname(ESTATICOS_PC[caminho]), await readFile(join(raiz, ESTATICOS_PC[caminho])));

    if (get && caminho === '/placas') return enviar(res, 200, '.html', paginaDePlacas(consulta.get('unidade')));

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
      let itens;
      try {
        ({ itens } = await lerRelatorio(await corpo(req, 500_000_000)));
      } catch (erro) {
        throw erro.status ? erro : new Erro(400, erro.message);
      }
      const { salvar, baixas, ...plano } = planejar(db.bens(), itens, tipo);
      const token = randomBytes(8).toString('hex');
      previas.set(token, { itens, tipo, ate: Date.now() + 15 * 60_000 });
      return json(res, {
        token,
        tipo,
        plano: {
          ...plano,
          baixas: baixas.length,
          exemploBaixas: baixas.slice(0, 20).map((b) => ({ codigo: b.codigo, placa: b.placa, descricao: b.descricao })),
        },
      });
    }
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
