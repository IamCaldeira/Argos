// Regras da vistoria, usadas pelo computador e pelo aplicativo do celular.

// "000123" e "123" são a mesma placa.
export function normalizar(placa) {
  const texto = String(placa ?? '')
    .trim()
    .toUpperCase();
  return /^\d+$/.test(texto) ? texto.replace(/^0+(?=\d)/, '') : texto;
}

export const semAcentos = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

// O sistema patrimonial grafa "Nao Emcontrados" em uma das localizações.
export const ehNaoEncontrados = (nome) => /nao\s+e[mn]contrad/.test(semAcentos(nome));

export const ESTADOS = ['NOVO', 'EXCELENTE', 'BOM', 'REGULAR', 'PESSIMO'];

export function indexar(bens) {
  return {
    bens,
    porCodigo: new Map(bens.map((b) => [b.codigo, b])),
    // Bem sem placa (imóvel, equipamento ainda não plaquetado) só se acha pelo código.
    porPlaca: new Map(bens.filter((b) => normalizar(b.placa)).map((b) => [normalizar(b.placa), b])),
    locais: new Map(bens.map((b) => [b.localizacao.codigo, b.localizacao])),
  };
}

const ativos = (registros, tipo) =>
  Object.values(registros)
    .filter((r) => r.tipo === tipo && !r.removido)
    .sort((a, b) => a.ts - b.ts);

export function classificar(indice, registros, unidade, placa) {
  const chave = normalizar(placa);
  const bem = chave ? indice.porPlaca.get(chave) : undefined;
  const saida = (situacao, cor, titulo, detalhe) => ({
    situacao,
    cor,
    titulo,
    detalhe,
    placa: String(placa).trim(),
    bem,
  });
  const cadastros = ativos(registros, 'cadastro');

  const cadastrado = cadastros.find((c) => normalizar(c.placa) === chave);
  if (cadastrado) return saida('cadastrado', 'azul', 'Cadastrado nesta vistoria', cadastrado.descricao);
  if (!bem) return saida('sem-cadastro', 'azul', 'Placa sem cadastro', 'Não consta na base da prefeitura');

  const troca = cadastros.find((c) => c.codigoAntigo === bem.codigo);
  if (troca) return saida('antiga', 'amarelo', 'Placa antiga já substituída', `Nova placa: ${troca.placa}`);
  if (bem.baixado) return saida('baixado', 'amarelo', 'Bem baixado no sistema', bem.descricao);

  const { codigo, nome } = bem.localizacao;
  if (ehNaoEncontrados(nome)) return saida('reencontrado', 'verde', 'Reencontrado!', bem.descricao);
  if (codigo === unidade) return saida('conferido', 'verde', 'Confere', bem.descricao);
  return saida('outra-unidade', 'amarelo', 'Pertence a outra unidade', `${bem.descricao} · ${codigo} ${nome}`);
}

export function validarCadastro(indice, registros, dados, aparelho, ts = Date.now()) {
  const texto = (v) => String(v ?? '').trim();
  const placa = texto(dados.placa);
  const descricao = texto(dados.descricao);
  const chave = normalizar(placa);
  const tipo = dados.tipo === 'substituido' ? 'substituido' : 'novo';
  const cadastros = ativos(registros, 'cadastro');

  if (!placa) throw new Error('Informe o número da placa.');
  if (!descricao) throw new Error('A descrição é obrigatória.');
  if (indice.porPlaca.has(chave)) throw new Error(`A placa ${placa} já consta na base.`);
  if (cadastros.some((c) => normalizar(c.placa) === chave)) throw new Error(`A placa ${placa} já foi cadastrada.`);

  let codigoAntigo = '';
  if (tipo === 'substituido') {
    const antigo = indice.porCodigo.get(texto(dados.codigoAntigo));
    if (!antigo) throw new Error('Escolha o bem antigo que terá a placa substituída.');
    if (cadastros.some((c) => c.codigoAntigo === antigo.codigo)) throw new Error('Esse bem já foi substituído.');
    codigoAntigo = antigo.codigo;
  }

  return {
    id: `C|${aparelho}|${chave}`,
    tipo: 'cadastro',
    modo: tipo,
    aparelho,
    ts,
    placa,
    descricao,
    codigoAntigo,
    unidade: texto(dados.unidade),
    estado: texto(dados.estado),
    classificacao: texto(dados.classificacao),
    nf: texto(dados.nf),
    fornecedor: texto(dados.fornecedor),
    observacoes: texto(dados.observacoes),
    sala: texto(dados.sala),
    dupla: texto(dados.dupla),
    temFoto: Boolean(dados.temFoto),
  };
}

// Para cada registro vale a versão mais recente, venha de onde vier.
export function juntar(a = {}, b = {}) {
  const saida = { ...a };
  for (const [id, registro] of Object.entries(b)) {
    if (!saida[id] || registro.ts >= saida[id].ts) saida[id] = registro;
  }
  return saida;
}

function situacaoDaUnidade(codigo, registros) {
  const daUnidade = Object.values(registros).filter((r) => r.unidade === codigo && !r.removido);
  const computador = daUnidade.find((r) => r.tipo === 'unidade' && r.aparelho === 'pc');
  if (computador) return computador.situacao;
  const aparelhos = new Set(daUnidade.map((r) => r.aparelho));
  if (!aparelhos.size) return 'nao-iniciada';
  const marcas = daUnidade.filter((r) => r.tipo === 'unidade');
  if (aparelhos.size === 1 && marcas[0]?.situacao === 'concluida') return 'concluida';
  // Com mais de uma dupla, quem conclui é o computador.
  const todas = marcas.length === aparelhos.size && marcas.every((m) => m.situacao !== 'andamento');
  return todas ? 'aguardando' : 'andamento';
}

const aviso = (texto, oQueFazer) => ({ aviso: texto, oQueFazer });

export function apurar(bens, registros) {
  const indice = indexar(bens);
  const conflitos = [];
  const roteiro = {
    transferencias: [],
    cadastros: [],
    substituicoes: [],
    estados: [],
    naoEncontrados: [],
    reencontrados: [],
    semCadastro: [],
  };
  const situacoes = {};

  const unidades = new Map();
  for (const local of indice.locais.values()) {
    if (ehNaoEncontrados(local.nome)) continue;
    unidades.set(local.codigo, {
      ...local,
      situacao: situacaoDaUnidade(local.codigo, registros),
      total: 0,
      conferidos: [],
      pendentes: [],
      naoEncontrados: [],
      saiu: [],
      vieram: [],
      novos: [],
      substituidos: [],
    });
  }
  const destinoNaoEncontrado = (local) => {
    const setor = (codigo) => codigo.split('.').slice(0, 2).join('.');
    return (
      [...indice.locais.values()].find((l) => ehNaoEncontrados(l.nome) && setor(l.codigo) === setor(local.codigo)) ??
      null
    );
  };
  const localDe = (codigo) => indice.locais.get(codigo) ?? { codigo, reduzido: '', nome: codigo };

  // Cadastros: o primeiro vale; os repetidos viram conflito.
  const placasNovas = new Map();
  const trocas = new Map();
  for (const c of ativos(registros, 'cadastro')) {
    const chave = normalizar(c.placa);
    if (placasNovas.has(chave)) {
      conflitos.push(
        aviso(
          `A placa nova ${c.placa} foi usada em dois cadastros.`,
          'Vale o primeiro cadastro. Confira a etiqueta no bem e exclua no celular o cadastro repetido.',
        ),
      );
      continue;
    }
    if (c.codigoAntigo && trocas.has(c.codigoAntigo)) {
      conflitos.push(
        aviso(
          `O bem de código ${c.codigoAntigo} foi substituído duas vezes (placas ${trocas.get(c.codigoAntigo).placa} e ${c.placa}).`,
          'Vale a primeira substituição. Veja qual placa está colada no bem e exclua a outra no celular de quem a cadastrou.',
        ),
      );
      continue;
    }
    placasNovas.set(chave, c);
    if (c.codigoAntigo) trocas.set(c.codigoAntigo, c);
    if (indice.porPlaca.has(chave))
      conflitos.push(
        aviso(
          `A placa ${c.placa} cadastrada na vistoria já existe na base.`,
          'Confira o número na etiqueta. Se estiver certo, o bem já tem cadastro: exclua o cadastro novo no celular e apenas leia a placa.',
        ),
      );
  }

  // A mesma placa em mais de um bem: a leitura vale para todos, mas alguém precisa corrigir o cadastro.
  const donos = new Map();
  for (const b of bens) {
    const chave = normalizar(b.placa);
    if (chave && !b.baixado) donos.set(chave, [...(donos.get(chave) ?? []), b.codigo]);
  }
  for (const [chave, codigos] of donos) {
    if (codigos.length > 1)
      conflitos.push(
        aviso(
          `A placa ${chave} está em mais de um bem na base (códigos ${codigos.join(', ')}).`,
          'Corrija no sistema de patrimônio (outra placa para um dos bens), gere de novo o relatório e envie em Base de bens. Até lá, a leitura vale para todos esses bens.',
        ),
      );
  }

  const leituras = new Map();
  for (const l of ativos(registros, 'leitura')) {
    const chave = normalizar(l.placa);
    if (!leituras.has(chave)) leituras.set(chave, []);
    leituras.get(chave).push(l);
  }

  const transferir = (bem, para) => {
    roteiro.transferencias.push({ bem, de: bem.localizacao, para: localDe(para) });
    unidades.get(bem.localizacao.codigo)?.saiu.push({ bem, para: localDe(para) });
    unidades.get(para)?.vieram.push({ bem, de: bem.localizacao });
  };

  for (const bem of bens) {
    const lidas = (normalizar(bem.placa) && leituras.get(normalizar(bem.placa))) || [];
    const troca = trocas.get(bem.codigo);
    if (bem.baixado) {
      if (lidas.length)
        conflitos.push(
          aviso(
            `A placa ${bem.placa} está baixada no sistema, mas foi encontrada.`,
            'Confira o bem no local. Se ele continua em uso, peça a reversão da baixa no sistema de patrimônio.',
          ),
        );
      continue;
    }
    const origem = bem.localizacao.codigo;
    const sumido = ehNaoEncontrados(bem.localizacao.nome);
    const unidade = unidades.get(origem);
    if (unidade) unidade.total++;

    const lida = lidas.at(-1);
    const achadoEm = troca?.unidade ?? lida?.unidade;
    if (new Set(lidas.map((l) => l.unidade)).size > 1) {
      conflitos.push(
        aviso(
          `A placa ${bem.placa} foi lida em mais de uma unidade.`,
          'Vale a última leitura. Se o bem está em outra unidade, leia a placa de novo lá.',
        ),
      );
    }

    const estado = troca?.estado || lidas.findLast((l) => l.estado)?.estado;
    if (estado && estado !== bem.estadoConservacao)
      roteiro.estados.push({ bem, antigo: bem.estadoConservacao, novo: estado });

    let situacao;
    if (troca) {
      situacao = 'substituido';
      roteiro.substituicoes.push({ bem, cadastro: troca, unidade: localDe(achadoEm) });
      unidades.get(achadoEm)?.substituidos.push({ bem, cadastro: troca });
      if (sumido) roteiro.reencontrados.push({ bem, para: localDe(achadoEm) });
      else if (achadoEm !== origem) transferir(bem, achadoEm);
    } else if (lida) {
      if (sumido) {
        situacao = 'reencontrado';
        roteiro.reencontrados.push({ bem, para: localDe(achadoEm) });
        unidades.get(achadoEm)?.vieram.push({ bem, de: bem.localizacao });
      } else if (achadoEm === origem) {
        situacao = 'conferido';
        unidade.conferidos.push({ bem, leitura: lida });
      } else {
        situacao = 'outra-unidade';
        transferir(bem, achadoEm);
      }
    } else if (sumido) {
      situacao = 'continua-sumido';
    } else if (unidade.situacao === 'concluida') {
      situacao = 'nao-encontrado';
      unidade.naoEncontrados.push({ bem });
      roteiro.naoEncontrados.push({ bem, destino: destinoNaoEncontrado(bem.localizacao) });
    } else {
      situacao = 'pendente';
      unidade.pendentes.push({ bem });
    }
    situacoes[bem.codigo] = { situacao, unidade: achadoEm ?? origem, origem };
  }

  for (const c of placasNovas.values()) {
    if (c.modo !== 'novo') continue;
    roteiro.cadastros.push({ ...c, local: localDe(c.unidade) });
    unidades.get(c.unidade)?.novos.push({ cadastro: c });
  }
  for (const [chave, lidas] of leituras) {
    if (indice.porPlaca.has(chave) || placasNovas.has(chave)) continue;
    const l = lidas.at(-1);
    roteiro.semCadastro.push({ placa: l.placa, unidade: localDe(l.unidade) });
  }

  return { unidades, roteiro, conflitos, situacoes };
}

const ACHADO = new Set(['conferido', 'outra-unidade', 'reencontrado', 'substituido']);
const SUMIDO = new Set(['nao-encontrado', 'continua-sumido']);

export function comparar(anterior, atual) {
  const saida = { recuperados: [], sumiram: [], mudaram: [] };
  for (const [codigo, agora] of Object.entries(atual)) {
    const antes = anterior[codigo];
    if (!antes) continue;
    if (SUMIDO.has(antes.situacao) && ACHADO.has(agora.situacao)) saida.recuperados.push(codigo);
    else if (ACHADO.has(antes.situacao) && SUMIDO.has(agora.situacao)) saida.sumiram.push(codigo);
    else if (ACHADO.has(antes.situacao) && ACHADO.has(agora.situacao) && antes.unidade !== agora.unidade)
      saida.mudaram.push(codigo);
  }
  return saida;
}
