import './abertura.js';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App } from '@capacitor/app';
import { classificar, validarCadastro, juntar, apurar, indexar, normalizar, ESTADOS } from '../../comum/regras.js';
import { ler, gravar } from './armazenamento.js';
import { criarLeitor } from './leitor.js';

const $ = (id) => document.getElementById(id);
const el = (tag, texto = '', classe = '') =>
  Object.assign(document.createElement(tag), { textContent: texto, className: classe });
const icone = (nome) => {
  const i = document.createElement('i');
  i.className = `fa-solid fa-${nome}`;
  i.setAttribute('aria-hidden', 'true');
  return i;
};
const FALHA_APOS_MS = 8000; // sem leitura até o card vermelho
const MESMA_PLACA_MS = 2500; // a mesma placa parada na câmera não conta de novo
const PAUSA_ENTRE_PLACAS_MS = 2000; // depois de uma leitura, espera antes de aceitar outra placa
const LIMITE_LISTA = 100;

const S = {
  pacote: null,
  registros: {},
  versao: 0,
  indice: null,
  ap: null,
  apVersao: -1,
  config: {
    aparelho: `tel-${Math.random().toString(36).slice(2, 8)}`,
    dupla: '',
    faixaDe: '',
    faixaAte: '',
    url: '',
    token: '', // token só deste aparelho, recebido ao entrar com usuário e senha
    usuario: null, // { nome, login } de quem entrou neste celular
    sala: '',
  },
  enviadoTs: 0,
  fotosEnviadas: [],
  unidade: null,
  aba: 'pendentes',
  capturando: false,
  fotoNova: null,
};
const leitor = criarLeitor();

// ---------- Persistência ----------

async function carregar() {
  S.config = { ...S.config, ...(await ler('config', {})) };
  S.pacote = await ler('pacote');
  S.registros = await ler('registros', {});
  S.enviadoTs = await ler('enviadoTs', 0);
  S.fotosEnviadas = await ler('fotosEnviadas', []);
  if (S.pacote) S.indice = indexar(S.pacote.bens);
  await gravar('config', S.config);
}
const salvarConfig = () => gravar('config', S.config);
const salvarRegistros = () => gravar('registros', S.registros);

function apuracao() {
  if (!S.pacote) return null;
  if (S.apVersao !== S.versao) {
    S.ap = apurar(S.pacote.bens, S.registros);
    S.apVersao = S.versao;
  }
  return S.ap;
}

// Dentro de uma unidade, apurar a prefeitura inteira a cada placa lida deixa o celular lento
// (dezenas de milhares de bens). Basta apurar os bens da unidade e os que foram lidos ou
// substituídos nela: o resultado da unidade é o mesmo.
let porUnidade = null;
function apuracaoDaUnidade() {
  if (!S.pacote || !S.unidade) return null;
  const chave = `${S.versao}|${S.unidade}`;
  if (S.apUnidadeChave === chave) return S.apUnidade;
  if (porUnidade?.bens !== S.pacote.bens) {
    porUnidade = { bens: S.pacote.bens, mapa: new Map(), placas: new Map() };
    const juntarEm = (mapa, chave, b) => mapa.set(chave, [...(mapa.get(chave) ?? []), b]);
    for (const b of S.pacote.bens) {
      juntarEm(porUnidade.mapa, b.localizacao.codigo, b);
      if (normalizar(b.placa)) juntarEm(porUnidade.placas, normalizar(b.placa), b);
    }
  }
  const bens = new Set(porUnidade.mapa.get(S.unidade) ?? []);
  for (const r of Object.values(S.registros)) {
    if (r.unidade !== S.unidade || r.removido) continue;
    if (r.tipo === 'leitura') {
      for (const b of porUnidade.placas.get(normalizar(r.placa)) ?? []) bens.add(b);
    }
    if (r.tipo === 'cadastro' && r.codigoAntigo) {
      const antigo = S.indice.porCodigo.get(r.codigoAntigo);
      if (antigo) bens.add(antigo);
    }
  }
  S.apUnidade = apurar([...bens], S.registros);
  S.apUnidadeChave = chave;
  return S.apUnidade;
}
const placaOuSem = (placa) => placa || 'sem placa';

// Confirmação no visual do aplicativo (no lugar do confirm() do Android). Resolve true se a pessoa confirmar.
function confirmar({
  titulo,
  texto = '',
  placa,
  detalhe = '',
  cor = '',
  rotulo,
  simbolo = 'trash-can',
  perigo = true,
}) {
  const dlg = $('dlgConfirmar');
  $('confirmarIcone').className = `confirmar-icone${perigo ? '' : ' aviso'}`;
  $('confirmarIcone').replaceChildren(icone(simbolo));
  $('confirmarTitulo').textContent = titulo;
  $('confirmarTexto').textContent = texto;
  $('confirmarTexto').hidden = !texto;
  $('confirmarPlaca').hidden = !placa;
  $('confirmarPlaca').className = `confirmar-placa ${cor}`;
  $('confirmarNumero').textContent = placa ?? '';
  $('confirmarDetalhe').textContent = detalhe;
  $('confirmarSim').className = perigo ? 'perigo' : 'primario';
  $('confirmarSim').replaceChildren(icone(perigo ? simbolo : 'check'), ` ${rotulo}`);
  dlg.returnValue = '';
  return new Promise((resolver) => {
    dlg.addEventListener('close', () => resolver(dlg.returnValue === 'sim'), { once: true });
    dlg.showModal();
    $('confirmarNao').focus();
  });
}

function guardar(registro) {
  const anterior = S.registros[registro.id];
  registro.ts = Math.max(Date.now(), (anterior?.ts ?? 0) + 1);
  S.registros = { ...S.registros, [registro.id]: registro };
  S.versao++;
  salvarRegistros();
  renderizar();
  return registro;
}

const meus = () => Object.values(S.registros).filter((r) => r.aparelho === S.config.aparelho);
const naoEnviados = () => meus().filter((r) => r.ts > S.enviadoTs).length;

// ---------- Comunicação com o Argos ----------

const comTempo = (promessa, ms = 15000) =>
  Promise.race([
    promessa,
    new Promise((_, falha) => setTimeout(() => falha(new Error('O Argos não respondeu. Confira a internet.')), ms)),
  ]);

// Endereço de produção embutido no build (ARGOS_URL); o usuário pode trocar ao entrar.
const URL_PADRAO = typeof __ARGOS_URL__ === 'string' ? __ARGOS_URL__ : '';

// Só HTTPS. HTTP só para testes locais (o Android também bloqueia HTTP: network_security_config.xml).
function normalizarUrl(texto) {
  let t = String(texto ?? '').trim();
  if (!t) throw new Error('Informe o endereço do Argos.');
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  let url;
  try {
    url = new URL(t);
  } catch {
    throw new Error('Endereço inválido.');
  }
  const interno = ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname); // testes no emulador
  if (url.protocol !== 'https:' && !interno) throw new Error('Use o endereço com https://');
  return url.origin;
}

async function requisitar(base, caminho, opcoes = {}, tempo = 15000, token = '') {
  let res;
  try {
    res = await comTempo(
      fetch(base + caminho, {
        ...opcoes,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      }),
      tempo,
    );
  } catch (erro) {
    throw new Error(
      erro.message.includes('respondeu') ? erro.message : 'Não consegui falar com o Argos. Confira a internet.',
    );
  }
  const corpo = await res.json().catch(() => ({}));
  if (!res.ok) {
    const erro = new Error(corpo.error ?? 'Erro no Argos.');
    erro.status = res.status;
    throw erro;
  }
  return corpo;
}

async function pedir(caminho, opcoes = {}, tempo = 15000) {
  if (!S.config.url || !S.config.token) throw new Error('Entre com seu usuário antes (toque em Sincronizar).');
  try {
    return await requisitar(S.config.url, `/api/celular${caminho}`, opcoes, tempo, S.config.token);
  } catch (erro) {
    // Token vencido, revogado pelo administrador ou senha trocada: entra de novo. Nada do celular se perde.
    if (erro.status === 401) {
      S.config.token = '';
      await salvarConfig();
      throw new Error('Entre de novo com seu usuário e senha. O que está no celular continua guardado.');
    }
    throw erro;
  }
}

async function fotosPendentes() {
  const fotos = {};
  for (const r of meus()) {
    if (r.tipo !== 'cadastro' || !r.temFoto || r.removido || S.fotosEnviadas.includes(r.id)) continue;
    const dados = await ler(`foto:${r.id}`);
    if (dados) fotos[r.id] = dados.split(',')[1];
  }
  return fotos;
}

async function enviar() {
  if (!S.pacote) throw new Error('Não há vistoria baixada neste celular.');
  const inicio = Date.now();
  const fotos = await fotosPendentes();
  carregando('Enviando ao Argos…');
  const resposta = await pedir(
    '/enviar',
    { method: 'POST', body: JSON.stringify({ inventario: S.pacote.inventario.id, registros: S.registros, fotos }) },
    120000,
  );
  S.registros = juntar(S.registros, resposta.registros);
  S.versao++;
  S.enviadoTs = inicio;
  S.fotosEnviadas = [...new Set([...S.fotosEnviadas, ...Object.keys(fotos)])];
  await Promise.all([salvarRegistros(), gravar('enviadoTs', S.enviadoTs), gravar('fotosEnviadas', S.fotosEnviadas)]);
}

// Troca a base, sem nunca apagar o que ainda não foi enviado.
async function receberPacote(pacote) {
  const mesmo = S.pacote?.inventario.id === pacote.inventario.id;
  S.registros = mesmo ? juntar(pacote.registros, S.registros) : pacote.registros;
  if (!mesmo) {
    S.enviadoTs = Date.now();
    S.fotosEnviadas = [];
    S.unidade = null;
  }
  S.pacote = {
    bens: pacote.bens,
    classificacoes: pacote.classificacoes,
    inventario: pacote.inventario,
    geradoEm: pacote.geradoEm,
  };
  S.indice = indexar(S.pacote.bens);
  S.versao++;
  await Promise.all([
    gravar('pacote', S.pacote),
    salvarRegistros(),
    gravar('enviadoTs', S.enviadoTs),
    gravar('fotosEnviadas', S.fotosEnviadas),
  ]);
}

async function sincronizar() {
  if (S.pacote && naoEnviados() > 0) {
    try {
      await enviar();
    } catch (erro) {
      throw new Error(
        `Não consegui enviar o que está no celular, então não baixei a nova base para não perder dados. ${erro.message}`,
      );
    }
  }
  // A base da prefeitura inteira passa de 10 MB: no Wi-Fi do prédio pode levar mais de um minuto.
  carregando('Baixando a base de bens do Argos…');
  const pacote = await pedir('/sincronizar', {}, 180000);
  carregando('Guardando a base no celular…');
  await receberPacote(pacote);
}

function carregando(texto) {
  $('carregando').hidden = !texto;
  $('carregandoTexto').textContent = texto ?? '';
}

async function comAviso(tarefa, ok) {
  $('erroInicio').textContent = '';
  const botoes = [$('btnSincronizar'), $('btnEnviar')];
  botoes.forEach((b) => {
    b.disabled = true;
  });
  try {
    await tarefa();
    if (ok) mensagem(ok);
  } catch (erro) {
    $('erroInicio').textContent = erro.message;
  } finally {
    carregando(null);
    botoes.forEach((b) => {
      b.disabled = false;
    });
    renderizar();
  }
}
const mensagem = (texto) => {
  $('erroInicio').textContent = '';
  $('erroInicio').dataset.ok = texto;
  mostrarAviso(texto);
};
function mostrarAviso(texto) {
  const aviso = $('aviso') ?? Object.assign(el('div', '', 'cartao'), { id: 'aviso' });
  aviso.textContent = texto;
  $('estado').after(aviso);
  clearTimeout(mostrarAviso.t);
  mostrarAviso.t = setTimeout(() => aviso.remove(), 6000);
}

// ---------- Menu lateral ----------
// Um módulo novo é uma linha aqui. Sem "abrir", aparece como "em breve".
const MODULOS = [
  { titulo: 'Vistoria patrimonial', icone: 'clipboard-check', atual: true },
  {
    titulo: 'Bens imóveis',
    icone: 'map-location-dot',
    breve: 'Vistoria de terrenos e prédios, que hoje chegam na base sem placa.',
  },
  {
    titulo: 'Relatórios no celular',
    icone: 'file-pdf',
    breve: 'Resumo da unidade para conferir com o responsável antes de sair.',
  },
];

function itemGaveta(titulo, nomeIcone, acao, { atual, selo, alerta, desligado } = {}) {
  const b = el('button', '', `gaveta-item${atual ? ' atual' : ''}${desligado ? ' desligado' : ''}`);
  b.type = 'button';
  b.append(icone(nomeIcone), el('span', titulo));
  if (selo) b.append(el('small', selo, alerta ? 'alerta' : ''));
  b.onclick = async () => {
    await fecharGaveta();
    acao();
  };
  return b;
}

function abrirGaveta() {
  const pendentes = naoEnviados();
  $('gavetaInventario').textContent = S.pacote ? S.pacote.inventario.nome : 'Nenhuma vistoria baixada';
  $('gavetaDupla').textContent = S.config.dupla
    ? `Dupla: ${S.config.dupla}`
    : 'Informe os nomes da dupla na tela inicial';
  $('gavetaUsuario').textContent = S.config.token
    ? `Conectado como ${S.config.usuario?.nome ?? ''}`
    : 'Não conectado ao Argos';
  const voltarAoInicio = () => (S.unidade ? sairDaUnidade() : null);
  $('gavetaLista').replaceChildren(
    el('p', 'MÓDULOS', 'gaveta-grupo'),
    ...MODULOS.map((m) =>
      itemGaveta(
        m.titulo,
        m.icone,
        m.breve
          ? () => {
              $('moduloTitulo').textContent = m.titulo;
              $('moduloTexto').textContent = `Em breve: ${m.breve}`;
              $('dlgModulo').showModal();
            }
          : voltarAoInicio,
        { atual: m.atual, selo: m.breve ? 'em breve' : '', desligado: Boolean(m.breve) },
      ),
    ),
    el('p', 'SINCRONIZAÇÃO', 'gaveta-grupo'),
    itemGaveta('Sincronizar', 'rotate', async () => {
      await voltarAoInicio();
      $('btnSincronizar').click();
    }),
    itemGaveta(
      'Enviar ao Argos',
      'paper-plane',
      async () => {
        await voltarAoInicio();
        $('btnEnviar').click();
      },
      { selo: pendentes ? String(pendentes) : '', alerta: true },
    ),
    itemGaveta('Sem internet: usar arquivo', 'file-export', async () => {
      await voltarAoInicio();
      $('semWifi').open = true;
      $('semWifi').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }),
    el('p', 'CONTA', 'gaveta-grupo'),
    itemGaveta(S.config.token ? 'Trocar o usuário' : 'Entrar no Argos', 'right-to-bracket', async () => {
      await voltarAoInicio();
      abrirEntrar();
    }),
    ...(S.config.token ? [itemGaveta('Sair deste celular', 'right-from-bracket', sairDoCelular)] : []),
  );
  $('gaveta').classList.remove('saindo');
  $('gaveta').hidden = false;
}
function fecharGaveta() {
  if ($('gaveta').hidden) return Promise.resolve();
  $('gaveta').classList.add('saindo');
  return new Promise((ok) =>
    setTimeout(() => {
      $('gaveta').hidden = true;
      ok();
    }, 180),
  );
}
$('btnMenu').onclick = abrirGaveta;
$('fundoGaveta').onclick = fecharGaveta;
// Esc fecha o menu (teclado e navegador).
document.addEventListener('keydown', (e) => e.key === 'Escape' && fecharGaveta());

// ---------- Início ----------

function renderizarInicio() {
  const estado = $('estado');
  estado.replaceChildren();
  const fmt = (n) => n.toLocaleString('pt-BR');
  const ap = apuracao();
  $('barraInventario').textContent = S.pacote ? S.pacote.inventario.nome : 'Argos · Cem olhos, sem perdas';
  if (!S.pacote) {
    const aviso = el('div', '', 'aviso');
    aviso.append(
      icone('circle-info'),
      el(
        'p',
        S.config.token
          ? 'Nenhuma vistoria neste celular. Toque em Sincronizar para baixar a base.'
          : 'Nenhuma vistoria neste celular. Toque em Sincronizar e entre com seu usuário.',
      ),
    );
    estado.append(aviso);
  } else {
    const us = [...ap.unidades.values()];
    const resumo = el('div', '', 'resumo');
    resumo.append(
      el('strong', S.pacote.inventario.nome),
      el('span', `Base baixada em ${new Date(S.pacote.geradoEm).toLocaleString('pt-BR')}`, 'suave'),
    );
    const ind = el('div', '', 'indicadores');
    for (const [n, rotulo] of [
      [S.pacote.bens.length, 'bens'],
      [us.filter((u) => u.situacao !== 'nao-iniciada').length, 'unidades iniciadas'],
      [meus().filter((r) => r.tipo === 'leitura' && !r.removido).length, 'placas lidas aqui'],
    ]) {
      const d = el('div');
      d.append(el('strong', fmt(n)), el('span', rotulo));
      ind.append(d);
    }
    estado.append(resumo, ind);
  }
  const pendentes = naoEnviados();
  $('pendentesEnvio').textContent = pendentes ? `${pendentes} não enviados` : 'tudo enviado';
  $('btnEnviar').classList.toggle('primario', pendentes > 0);

  const lista = $('unidades');
  $('contaUnidades').textContent = ap ? `${fmt(ap.unidades.size)} unidades` : '';
  if (!ap) return lista.replaceChildren(el('li', 'Sincronize para ver as unidades.', 'vazio'));
  const termo = $('buscaUnidade').value.trim().toLowerCase();
  const rotulo = {
    'nao-iniciada': 'Não iniciada',
    andamento: 'Em andamento',
    aguardando: 'Aguardando',
    concluida: 'Concluída',
  };
  lista.replaceChildren(
    ...[...ap.unidades.values()]
      .filter((u) => `${u.codigo} ${u.nome}`.toLowerCase().includes(termo))
      .map((u) => {
        const li = el('li', '', 'unidade');
        li.dataset.sit = u.situacao;
        const texto = el('div');
        const feitos = u.conferidos.length + u.substituidos.length;
        const barra = el('div', '', 'mini-barra');
        barra.append(el('i'));
        barra.firstChild.style.width = `${u.total ? Math.round((feitos / u.total) * 100) : 0}%`;
        texto.append(
          el('strong', `${u.codigo} ${u.nome}`),
          el('span', `${rotulo[u.situacao]} · ${feitos} de ${u.total} conferidos`),
        );
        if (u.situacao !== 'nao-iniciada') texto.append(barra);
        li.append(texto, icone('chevron-right'));
        li.onclick = () => entrarNaUnidade(u.codigo);
        return li;
      }),
  );
}

const sincronizarAgora = () => comAviso(sincronizar, 'Base sincronizada. Escolha a unidade para começar.');
const enviarAgora = () => comAviso(enviar, 'Tudo enviado ao Argos.');
$('btnSincronizar').onclick = () => (S.config.token ? sincronizarAgora() : abrirEntrar('', sincronizarAgora));
$('btnEnviar').onclick = () => (S.config.token ? enviarAgora() : abrirEntrar('', enviarAgora));
$('dupla').onchange = () => {
  S.config.dupla = $('dupla').value.trim();
  salvarConfig();
};
for (const [id, campo] of [
  ['faixaDe', 'faixaDe'],
  ['faixaAte', 'faixaAte'],
]) {
  $(id).onchange = () => {
    S.config[campo] = $(id).value.trim();
    salvarConfig();
  };
}
$('buscaUnidade').oninput = renderizarInicio;

$('btnManual').onclick = () => abrirEntrar();

// ---------- Entrar no Argos (usuário e senha de cada pessoa) ----------
let depoisDeEntrar = null;
function nomeDoAparelho() {
  const modelo = navigator.userAgent
    .match(/Android [\d.]+; ([^;)]+)/)?.[1]
    ?.replace(/ Build.*/, '')
    .trim();
  return `${modelo || 'Celular'} (${S.config.aparelho})`;
}
function abrirEntrar(motivo = '', depois = null) {
  depoisDeEntrar = depois ?? depoisDeEntrar;
  $('entrarMotivo').textContent = motivo || 'Use o seu usuário. Cada pessoa da dupla tem o próprio login.';
  $('urlArgos').value = S.config.url || URL_PADRAO;
  $('loginArgos').value = S.config.usuario?.login ?? '';
  for (const id of ['senhaArgos', 'codigoArgos', 'novaSenha', 'novaSenha2']) $(id).value = '';
  $('campoCodigo').hidden = true;
  $('campoNovaSenha').hidden = true;
  $('codigoArgos').required = $('novaSenha').required = $('novaSenha2').required = false;
  $('erroEntrar').textContent = '';
  if (!$('dlgEntrar').open) $('dlgEntrar').showModal();
  ($('urlArgos').value ? $('loginArgos') : $('urlArgos')).focus();
}
$('formEntrar').onsubmit = async (evento) => {
  evento.preventDefault();
  $('erroEntrar').textContent = '';
  $('btnEntrar').disabled = true;
  try {
    const url = normalizarUrl($('urlArgos').value);
    const corpo = { login: $('loginArgos').value.trim(), senha: $('senhaArgos').value, aparelho: nomeDoAparelho() };
    if (!$('campoCodigo').hidden) corpo.codigo = $('codigoArgos').value.trim();
    if (!$('campoNovaSenha').hidden) {
      if ($('novaSenha').value !== $('novaSenha2').value) throw new Error('As duas senhas não são iguais.');
      corpo.novaSenha = $('novaSenha').value;
    }
    const r = await requisitar(url, '/api/celular/entrar', { method: 'POST', body: JSON.stringify(corpo) });
    if (r.etapa === 'codigo') {
      $('campoCodigo').hidden = false;
      $('codigoArgos').required = true;
      $('codigoArgos').focus();
      return;
    }
    if (r.etapa === 'trocarSenha') {
      $('campoNovaSenha').hidden = false;
      $('novaSenha').required = $('novaSenha2').required = true;
      $('novaSenha').focus();
      return;
    }
    S.config.url = url;
    S.config.token = r.token;
    S.config.usuario = r.usuario;
    await salvarConfig();
    $('dlgEntrar').close();
    const depois = depoisDeEntrar;
    depoisDeEntrar = null;
    renderizar();
    if (depois) depois();
  } catch (erro) {
    $('erroEntrar').textContent = erro.message;
  } finally {
    $('btnEntrar').disabled = false;
  }
};
$('lerEndereco').onclick = () => {
  $('dlgEntrar').close();
  iniciarQr();
};

async function sairDoCelular() {
  const pendentes = naoEnviados();
  const aviso = pendentes
    ? `Há ${pendentes} registro(s) não enviados. Eles continuam guardados no celular, mas só vão para o Argos depois de entrar de novo. Sair mesmo assim?`
    : 'Sair do Argos neste celular? Para sincronizar de novo, será preciso entrar com usuário e senha.';
  const sair = await confirmar({
    titulo: 'Sair do Argos neste celular?',
    texto: aviso.replace(/ Sair mesmo assim?$/, '').replace(/^Sair do Argos neste celular? /, ''),
    rotulo: 'Sair',
    simbolo: 'right-from-bracket',
  });
  if (!sair) return;
  try {
    await pedir('/sair', { method: 'POST', body: '{}' });
  } catch {
    // Sem internet: o token some daqui de qualquer jeito; o administrador pode desconectá-lo pelo site.
  }
  S.config.token = '';
  S.config.usuario = null;
  await salvarConfig();
  renderizar();
}

$('arquivoBase').onchange = (evento) => {
  const arquivo = evento.target.files[0];
  evento.target.value = '';
  if (!arquivo) return;
  comAviso(async () => {
    let pacote;
    try {
      pacote = JSON.parse(await arquivo.text());
    } catch {
      throw new Error('Esse arquivo não é uma base do Argos.');
    }
    if (!pacote?.bens || !pacote?.inventario) throw new Error('Esse arquivo não é uma base do Argos.');
    await receberPacote(pacote);
  }, 'Base carregada do arquivo.');
};

$('btnArquivo').onclick = () =>
  comAviso(async () => {
    if (!S.pacote) throw new Error('Não há vistoria neste celular.');
    const fotos = {};
    for (const r of meus())
      if (r.tipo === 'cadastro' && r.temFoto && !r.removido) {
        const f = await ler(`foto:${r.id}`);
        if (f) fotos[r.id] = f.split(',')[1];
      }
    const texto = JSON.stringify({ inventario: S.pacote.inventario.id, registros: S.registros, fotos });
    const nome = `argos-${S.config.aparelho}-${new Date().toISOString().slice(0, 10)}.json`;
    if (Capacitor.isNativePlatform()) {
      const { uri } = await Filesystem.writeFile({
        path: nome,
        data: texto,
        directory: Directory.Cache,
        encoding: 'utf8',
      });
      await Share.share({ title: nome, url: uri, dialogTitle: 'Salvar arquivo do Argos' });
    } else {
      const link = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(new Blob([texto], { type: 'application/json' })),
        download: nome,
      });
      link.click();
    }
  }, null);

// ---------- Ler o QR code com o endereço do Argos ----------

async function iniciarQr() {
  $('erroInicio').textContent = '';
  $('telaQr').hidden = false;
  document.documentElement.classList.add('lendo-qr');
  try {
    await leitor.iniciar({
      modo: 'qr',
      video: $('videoQr'),
      aoLer: async (texto) => {
        let dados;
        try {
          dados = JSON.parse(texto);
        } catch {
          return;
        }
        if (!dados?.u) return;
        await fecharQr();
        try {
          S.config.url = normalizarUrl(dados.u);
        } catch (erro) {
          $('erroInicio').textContent = erro.message;
          return;
        }
        await salvarConfig();
        abrirEntrar('Endereço lido. Agora entre com seu usuário.');
      },
      aoErro: (erro) => console.error(erro),
    });
  } catch (erro) {
    await fecharQr();
    $('erroInicio').textContent =
      erro.name === 'NotAllowedError' ? 'Permita o uso da câmera para ler o QR code.' : erro.message;
  }
}
async function fecharQr() {
  await leitor.parar();
  $('telaQr').hidden = true;
  document.documentElement.classList.remove('lendo-qr');
}
$('cancelaQr').onclick = fecharQr;
$('cancelaQr2').onclick = fecharQr;

// ---------- Vistoria ----------

let audio;
let ultimoCodigo = '';
let ultimoVisto = 0;
let ultimaLeitura = 0;
let ultimaAceita = 0;
let avisouFalha = false;
let cartaoTimer;

async function entrarNaUnidade(codigo) {
  if (!S.config.dupla) {
    $('erroInicio').textContent = 'Informe os nomes da dupla antes de começar.';
    $('dupla').focus();
    return;
  }
  S.unidade = codigo;
  S.aba = 'pendentes';
  audio ??= new AudioContext();
  $('telaInicio').hidden = true;
  $('telaVistoria').hidden = false;
  $('sala').value = S.config.sala;
  $('card').hidden = true;
  renderizar();
  await ligarCamera();
}

async function sairDaUnidade() {
  await leitor.parar();
  S.unidade = null;
  S.capturando = false;
  $('telaVistoria').hidden = true;
  $('telaInicio').hidden = false;
  renderizar();
}

async function ligarCamera() {
  $('btnCamera').hidden = true;
  try {
    const { lanterna } = await leitor.iniciar({
      modo: 'placa',
      video: $('video'),
      mira: document.querySelector('#janela .mira'),
      aoLer: aoLerPlaca,
      aoErro: (erro) => console.error(erro),
    });
    $('btnLanterna').hidden = !lanterna;
    ultimaLeitura = Date.now();
    avisouFalha = false;
    navigator.wakeLock?.request('screen').catch(() => {});
  } catch (erro) {
    $('btnCamera').hidden = false;
    mostrarCartao(
      'vermelho',
      'Não foi possível abrir a câmera',
      '',
      erro.name === 'NotAllowedError' ? 'Permita o uso da câmera nas configurações do aparelho.' : erro.message,
    );
  }
}
$('btnCamera').onclick = ligarCamera;
$('btnLanterna').onclick = () => leitor.lanterna();

// Toque na imagem da câmera: foca naquele ponto e mostra um anel onde tocou.
$('janela').addEventListener('click', (e) => {
  if (!leitor.ativo || e.target.closest('button')) return;
  const janela = $('janela');
  const r = janela.getBoundingClientRect();
  const anel = document.createElement('span');
  anel.className = 'anel-foco';
  anel.style.left = `${e.clientX - r.left}px`;
  anel.style.top = `${e.clientY - r.top}px`;
  janela.querySelector('.anel-foco')?.remove();
  janela.append(anel);
  anel.addEventListener('animationend', () => anel.remove());
  leitor.focar(e.clientX, e.clientY).catch((erro) => console.warn('Foco:', erro.message ?? erro));
});
$('btnVoltar').onclick = sairDaUnidade;

function mostrarCartao(cor, titulo, codigo, detalhe, { acao, estados } = {}) {
  clearTimeout(cartaoTimer);
  $('card').className = `card ${cor}`;
  $('card').hidden = false;
  $('cardTitulo').textContent = titulo;
  $('cardCodigo').textContent = codigo;
  $('cardDetalhe').textContent = detalhe;
  $('cardAcao').hidden = !acao;
  $('cardAcao').textContent = acao?.rotulo ?? '';
  $('cardAcao').onclick = acao?.executar ?? null;
  $('cardEstados').replaceChildren(...(estados ?? []));
  if (cor !== 'vermelho')
    cartaoTimer = setTimeout(
      () => {
        $('card').hidden = true;
      },
      estados ? 10000 : 7000,
    );
}

function sinal(cor) {
  navigator.vibrate?.({ verde: 80, azul: [80, 60, 80] }[cor] ?? [120, 80, 120]);
  if (!audio) return;
  const osc = audio.createOscillator();
  const ganho = audio.createGain();
  osc.frequency.value = { verde: 1200, azul: 900, amarelo: 600, vermelho: 250 }[cor];
  ganho.gain.value = 0.15;
  osc.connect(ganho).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + ({ verde: 0.1, azul: 0.2 }[cor] ?? 0.35));
}

function aoLerPlaca(texto) {
  if (!S.pacote || (!S.unidade && !S.capturando)) return;
  if (document.querySelector('dialog[open]')) return;
  const agora = Date.now();
  if (!S.capturando && agora - ultimaAceita < PAUSA_ENTRE_PLACAS_MS) {
    // Pausa entre placas: ignora outras placas, mas a mesma continua "vista" para não contar de novo.
    if (texto === ultimoCodigo) ultimoVisto = ultimaLeitura = agora;
    return;
  }
  const igual = texto === ultimoCodigo && agora - ultimoVisto < MESMA_PLACA_MS;
  ultimoCodigo = texto;
  ultimoVisto = ultimaLeitura = agora;
  avisouFalha = false;
  if (S.capturando) {
    S.capturando = false;
    $('captura').hidden = true;
    $('dlgItem').querySelector('[name=placa]').value = texto;
    sinal('verde');
    $('dlgItem').showModal();
  } else if (!igual) {
    ultimaAceita = agora;
    conferir(texto, false);
  }
}

function conferir(placa, manual) {
  const resultado = classificar(S.indice, S.registros, S.unidade, placa);
  const chave = normalizar(placa);
  const jaLido = Object.values(S.registros).some(
    (r) => r.tipo === 'leitura' && !r.removido && r.unidade === S.unidade && normalizar(r.placa) === chave,
  );
  const registravel = !['cadastrado', 'antiga'].includes(resultado.situacao);
  if (registravel && !jaLido) guardarLeitura(resultado.placa, { manual });

  const acao =
    resultado.situacao === 'sem-cadastro'
      ? { rotulo: 'Cadastrar este item', executar: () => abrirItem(resultado.placa) }
      : null;
  const comEstado = resultado.bem && ['conferido', 'outra-unidade', 'reencontrado'].includes(resultado.situacao);
  const titulo = jaLido && registravel ? `${resultado.titulo} (já lido)` : resultado.titulo;
  mostrarCartao(resultado.cor, titulo, resultado.placa, resultado.detalhe, {
    acao,
    estados: comEstado ? chipsDeEstado(resultado) : null,
  });
  sinal(resultado.cor);
}

function idLeitura(placa) {
  return `L|${S.config.aparelho}|${S.unidade}|${normalizar(placa)}`;
}

function guardarLeitura(placa, extra = {}) {
  const id = idLeitura(placa);
  const base = S.registros[id] ?? {
    id,
    tipo: 'leitura',
    placa,
    unidade: S.unidade,
    aparelho: S.config.aparelho,
    dupla: S.config.dupla,
    sala: S.config.sala,
    manual: false,
  };
  return guardar({ ...base, removido: false, ...extra });
}

function chipsDeEstado(resultado) {
  const atual = () => S.registros[idLeitura(resultado.placa)]?.estado || resultado.bem.estadoConservacao;
  return ESTADOS.map((estado) => {
    const chip = el('button', estado.toLowerCase(), atual() === estado ? 'marcado' : '');
    chip.type = 'button';
    chip.onclick = () => {
      guardarLeitura(resultado.placa, { estado: estado === resultado.bem.estadoConservacao ? '' : estado });
      chip.parentElement
        .querySelectorAll('button')
        .forEach((b, i) => b.classList.toggle('marcado', ESTADOS[i] === atual()));
    };
    return chip;
  });
}

setInterval(() => {
  const ocupado = !S.unidade || S.capturando || avisouFalha || !leitor.ativo || document.querySelector('dialog[open]');
  if (ocupado || Date.now() - ultimaLeitura < FALHA_APOS_MS) return;
  avisouFalha = true;
  mostrarCartao('vermelho', 'Não foi possível ler', '— sem número —', 'Aproxime, ilumine ou digite o número.', {
    acao: { rotulo: 'Digitar número', executar: abrirDigitar },
  });
  sinal('vermelho');
}, 1000);

function abrirDigitar() {
  if (!S.pacote || !S.unidade) return;
  $('numeroDigitado').value = '';
  $('dlgDigitar').showModal();
}
$('btnDigitar').onclick = abrirDigitar;
$('formDigitar').onsubmit = () => {
  const codigo = $('numeroDigitado').value.trim();
  if (codigo) conferir(codigo, true);
  ultimaLeitura = Date.now();
  avisouFalha = false;
};
$('sala').onchange = () => {
  S.config.sala = $('sala').value.trim();
  salvarConfig();
};

$('btnConcluir').onclick = () => $('dlgConcluir').showModal();
$('dlgConcluir').onclose = () => {
  const situacao = $('dlgConcluir').returnValue;
  if (!['concluida', 'parte', 'andamento'].includes(situacao)) return;
  guardar({
    id: `U|${S.config.aparelho}|${S.unidade}`,
    tipo: 'unidade',
    unidade: S.unidade,
    situacao,
    aparelho: S.config.aparelho,
    dupla: S.config.dupla,
  });
  if (situacao !== 'andamento')
    mostrarCartao(
      'verde',
      situacao === 'concluida' ? 'Unidade concluída' : 'Sua parte foi concluída',
      '',
      'Envie ao Argos quando tiver internet.',
    );
};

// ---------- Item novo e substituição ----------

const form = $('formItem');
const campo = (nome) => form.elements[nome];

function substituiveis() {
  const termo = $('buscaAntigo').value.trim().toLowerCase();
  const todos = $('antigoTodos').checked;
  const trocados = new Set(
    Object.values(S.registros)
      .filter((r) => r.tipo === 'cadastro' && !r.removido)
      .map((r) => r.codigoAntigo),
  );
  if (todos && termo.length < 2) return { lista: [], dica: 'Digite 2 ou mais letras para buscar na prefeitura toda.' };
  const lista = S.pacote.bens
    .filter(
      (b) =>
        !b.baixado &&
        !trocados.has(b.codigo) &&
        (todos || b.localizacao.codigo === S.unidade) &&
        `${b.placa} ${b.codigo} ${b.descricao}`.toLowerCase().includes(termo),
    )
    .slice(0, 80);
  return { lista, dica: lista.length ? 'Escolha o bem…' : 'Nenhum bem encontrado' };
}

function renderizarAntigos() {
  const { lista, dica } = substituiveis();
  campo('codigoAntigo').replaceChildren(
    new Option(dica, ''),
    ...lista.map(
      (b) =>
        new Option(
          `${placaOuSem(b.placa)} · ${b.descricao}${b.localizacao.codigo === S.unidade ? '' : ` (${b.localizacao.codigo})`}`,
          b.codigo,
        ),
    ),
  );
}

function abrirItem(placa = '') {
  if (!S.pacote || !S.unidade) return;
  form.reset();
  S.fotoNova = null;
  $('previaFoto').hidden = true;
  $('foto').closest('label').classList.remove('faltando');
  $('camposAntigo').hidden = true;
  $('erroItem').textContent = '';
  campo('placa').value = placa;
  campo('estado').replaceChildren(
    new Option('Não informado', ''),
    ...ESTADOS.map((e) => new Option(e.toLowerCase(), e)),
  );
  $('listaClassificacao').replaceChildren(
    ...S.pacote.classificacoes.map((c) =>
      Object.assign(document.createElement('option'), { value: `${c.codigo} ${c.nome}` }),
    ),
  );
  renderizarAntigos();
  $('card').hidden = true;
  $('dlgItem').showModal();
}
$('btnNovo').onclick = () => abrirItem();
$('buscaAntigo').oninput = renderizarAntigos;
$('antigoTodos').onchange = renderizarAntigos;
form.onchange = (evento) => {
  if (evento.target.name === 'tipo') $('camposAntigo').hidden = evento.target.value !== 'substituido';
  if (evento.target.name === 'codigoAntigo' && !campo('descricao').value) {
    campo('descricao').value = S.indice.porCodigo.get(evento.target.value)?.descricao ?? '';
  }
};

// Reduz a foto para não pesar no celular nem na rede.
$('foto').onchange = async (evento) => {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  const imagem = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1024 / Math.max(imagem.width, imagem.height));
  const tela = Object.assign(document.createElement('canvas'), {
    width: Math.round(imagem.width * escala),
    height: Math.round(imagem.height * escala),
  });
  tela.getContext('2d').drawImage(imagem, 0, 0, tela.width, tela.height);
  S.fotoNova = tela.toDataURL('image/jpeg', 0.7);
  $('previaFoto').src = S.fotoNova;
  $('previaFoto').hidden = false;
  $('foto').closest('label').classList.remove('faltando');
  if ($('erroItem').textContent.startsWith('Tire uma foto')) $('erroItem').textContent = '';
};

$('lerPlaca').onclick = async () => {
  $('dlgItem').close();
  if (!leitor.ativo) await ligarCamera();
  if (!leitor.ativo) return $('dlgItem').showModal();
  S.capturando = true;
  ultimaLeitura = Date.now();
  $('card').hidden = true;
  $('captura').hidden = false;
};
$('cancelaCaptura').onclick = () => {
  S.capturando = false;
  $('captura').hidden = true;
  $('dlgItem').showModal();
};

form.onsubmit = async (evento) => {
  evento.preventDefault();
  const dados = Object.fromEntries(new FormData(form));
  const numerica = /^\d+$/.test(dados.placa.trim());
  const { faixaDe: de, faixaAte: ate } = S.config;
  if (
    numerica &&
    de &&
    ate &&
    (Number(dados.placa) < Number(de) || Number(dados.placa) > Number(ate)) &&
    !(await confirmar({
      titulo: 'Placa fora do intervalo',
      texto: `Esta placa não está entre as que você levou (${de} a ${ate}). Usar mesmo assim?`,
      placa: dados.placa,
      rotulo: 'Usar esta placa',
      simbolo: 'triangle-exclamation',
      perigo: false,
    }))
  )
    return;
  if (!S.fotoNova) {
    $('erroItem').textContent = 'Tire uma foto do item antes de salvar.';
    $('foto').closest('label').classList.add('faltando');
    return;
  }
  let registro;
  try {
    registro = validarCadastro(
      S.indice,
      S.registros,
      {
        ...dados,
        unidade: S.unidade,
        sala: S.config.sala,
        dupla: S.config.dupla,
        temFoto: Boolean(S.fotoNova),
      },
      S.config.aparelho,
    );
  } catch (erro) {
    $('erroItem').textContent = erro.message;
    return;
  }
  if (S.fotoNova) await gravar(`foto:${registro.id}`, S.fotoNova);
  $('dlgItem').close();
  guardar(registro);
  ultimoCodigo = registro.placa;
  ultimoVisto = ultimaLeitura = Date.now();
  mostrarCartao('azul', 'Item cadastrado', registro.placa, registro.descricao);
  sinal('azul');
};

for (const botao of document.querySelectorAll('[data-fechar]')) botao.onclick = () => botao.closest('dialog').close();

// ---------- Listas da unidade ----------

function itensDaAba() {
  const ap = apuracaoDaUnidade();
  const unidade = ap.unidades.get(S.unidade);
  if (S.aba === 'pendentes')
    return [...unidade.pendentes, ...unidade.naoEncontrados].map(({ bem }) => ({
      placa: placaOuSem(bem.placa),
      texto: bem.placa ? bem.descricao : `${bem.descricao} · código ${bem.codigo} (use Cadastrar item › Substituição)`,
    }));
  if (S.aba === 'cadastrados') {
    return Object.values(S.registros)
      .filter((r) => r.tipo === 'cadastro' && !r.removido && r.unidade === S.unidade)
      .sort((a, b) => b.ts - a.ts)
      .map((r) => ({
        placa: r.placa,
        texto: r.codigoAntigo
          ? `${r.descricao} (substitui ${placaOuSem(S.indice.porCodigo.get(r.codigoAntigo)?.placa)})`
          : r.descricao,
        cor: 'azul',
        excluir: () => guardar({ ...r, removido: true }),
      }));
  }
  return Object.values(S.registros)
    .filter((r) => r.tipo === 'leitura' && !r.removido && r.unidade === S.unidade)
    .sort((a, b) => b.ts - a.ts)
    .map((r) => {
      const c = classificar(S.indice, S.registros, S.unidade, r.placa);
      return {
        placa: r.placa,
        texto: `${c.detalhe}${r.manual ? ' (digitada)' : ''}`,
        cor: c.cor,
        excluir: () => guardar({ ...r, removido: true }),
      };
    });
}

function renderizarVistoria() {
  const ap = apuracaoDaUnidade();
  const unidade = ap?.unidades.get(S.unidade);
  if (!unidade) return;
  const feitos = unidade.conferidos.length + unidade.substituidos.length;
  $('nomeUnidade').textContent = `${unidade.codigo} ${unidade.nome}`;
  $('progresso').textContent = `${feitos} de ${unidade.total} conferidos`;
  $('barraUnidade').style.width = `${unidade.total ? Math.round((feitos / unidade.total) * 100) : 0}%`;
  for (const botao of $('abas').children) botao.classList.toggle('ativa', botao.dataset.aba === S.aba);
  const termo = $('busca').value.trim().toLowerCase();
  const itens = itensDaAba().filter((i) => `${i.placa} ${i.texto}`.toLowerCase().includes(termo));
  const nos = itens.slice(0, LIMITE_LISTA).map((item) => {
    const li = el('li', '', item.cor ?? '');
    const texto = el('div');
    texto.append(el('strong', item.placa), el('span', item.texto));
    li.append(texto);
    if (item.excluir) {
      const botao = el('button', 'Excluir');
      botao.type = 'button';
      botao.onclick = async () => {
        const sim = await confirmar({
          titulo: 'Excluir esta placa?',
          texto:
            S.aba === 'cadastrados'
              ? 'O cadastro deste item é desfeito.'
              : 'Ela sai da vistoria desta unidade. Se for lida de novo, volta a contar.',
          placa: item.placa,
          detalhe: item.texto,
          cor: item.cor,
          rotulo: 'Excluir',
        });
        if (sim) item.excluir();
      };
      li.append(botao);
    }
    return li;
  });
  if (!itens.length) nos.push(el('li', 'Nada aqui.', 'vazio'));
  if (itens.length > LIMITE_LISTA) nos.push(el('li', `Mais ${itens.length - LIMITE_LISTA}. Use a busca.`, 'vazio'));
  $('lista').replaceChildren(...nos);
}
$('abas').onclick = (evento) => {
  const aba = evento.target.closest('[data-aba]')?.dataset.aba;
  if (aba) {
    S.aba = aba;
    renderizar();
  }
};
$('busca').oninput = renderizar;

function renderizar() {
  if (S.unidade) renderizarVistoria();
  else renderizarInicio();
}

// ---------- Início do aplicativo ----------

await carregar();
$('dupla').value = S.config.dupla;
$('faixaDe').value = S.config.faixaDe;
$('faixaAte').value = S.config.faixaAte;
renderizar();
if (window.__argosTeste) window.__argos = { S, conferir, leitor, confirmar };

// ---------- Botão voltar do Android ----------
// Volta um passo dentro do aplicativo: fecha a janela aberta, o menu, a leitura ou a unidade.
// Só na tela inicial o aplicativo vai para segundo plano.
App.addListener('backButton', async () => {
  const janelas = [...document.querySelectorAll('dialog[open]')];
  const janela = janelas.at(-1);
  if (janela) {
    const cancelar = new Event('cancel', { cancelable: true });
    if (janela.dispatchEvent(cancelar)) janela.close();
    return;
  }
  if (!$('gaveta').hidden) return fecharGaveta();
  if (!$('captura').hidden) return $('cancelaCaptura').onclick();
  if (!$('telaQr').hidden) return fecharQr();
  if (!$('telaVistoria').hidden) return sairDaUnidade();
  App.minimizeApp();
}).catch(() => {}); // no navegador não há botão voltar
