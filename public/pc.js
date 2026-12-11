const $ = (id) => document.getElementById(id);
const icone = (nome) => {
  const i = document.createElement('i');
  i.className = `fa-solid fa-${nome}`;
  i.setAttribute('aria-hidden', 'true');
  return i;
};
const el = (tag, text = '', className = '') =>
  Object.assign(document.createElement(tag), { textContent: text, className });
const option = (value, text) => new Option(text, value);
const fmt = (n) => Number(n).toLocaleString('pt-BR');
const SITUATIONS = {
  'nao-iniciada': ['Não iniciada', ''],
  andamento: ['Em andamento', 'azul'],
  aguardando: ['Aguardando conclusão', 'amarelo'],
  concluida: ['Concluída', 'verde'],
};
let panel = null;
let previewToken = null;

// ---- Quem está usando ----
// Sem sessão (ou com senha provisória), volta para a tela de login. O servidor confere tudo de novo
// a cada pedido; aqui só se esconde o que o perfil não pode usar.
const NIVEL = { vistoriador: 0, consulta: 1, operador: 2, admin: 3 };
const sessao = await fetch('/api/sessao')
  .then((r) => r.json())
  .catch(() => ({}));
if (!sessao.usuario || sessao.usuario.trocarSenha || sessao.usuario.configurar2fa) {
  location.replace('/entrar');
  await new Promise(() => {}); // para aqui até a página trocar
}
const eu = sessao.usuario;
const PERFIS = sessao.perfis;
const pode = (minimo) => NIVEL[eu.perfil] >= NIVEL[minimo];

// ---- Menu lateral: um módulo novo é uma linha aqui e uma <section data-pagina> no pc.html ----
const MENU = [
  { grupo: 'VISTORIA PATRIMONIAL' },
  { id: 'inicio', icone: 'gauge-high', rotulo: 'Painel' },
  { id: 'base', icone: 'database', rotulo: 'Base de bens', perfil: 'operador' },
  { id: 'inventario', icone: 'qrcode', rotulo: 'Inventário e celular', perfil: 'operador' },
  { id: 'unidades', icone: 'building', rotulo: 'Unidades', selo: () => panel?.conflitos.length || 0 },
  { id: 'relatorios', icone: 'file-pdf', rotulo: 'Relatórios' },
  {
    id: 'lancamentos',
    icone: 'list-check',
    rotulo: 'Lançamentos',
    selo: () => (panel?.lancamentos ? panel.lancamentos.total - panel.lancamentos.lancados : 0),
    seloTitulo: (n) => `${n} item(ns) ainda não lançado(s) no sistema patrimonial`,
    seloTom: 'neutro',
  },
  { id: 'comparar', icone: 'code-compare', rotulo: 'Comparar inventários' },
  { id: 'arquivo', icone: 'file-import', rotulo: 'Arquivo do celular', perfil: 'operador' },
  { grupo: 'ADMINISTRAÇÃO', perfil: 'admin' },
  { id: 'usuarios', icone: 'users-gear', rotulo: 'Usuários', perfil: 'admin' },
  { grupo: 'PRÓXIMOS MÓDULOS' },
  {
    id: 'imoveis',
    icone: 'map-location-dot',
    rotulo: 'Bens imóveis',
    emBreve: 'Vistoria de terrenos e prédios, que hoje chegam na base sem placa.',
  },
].filter((m) => !m.perfil || pode(m.perfil));

// O menu é montado uma vez só. Recriar os links a cada atualização (a cada 5 s) fazia
// cliques se perderem quando a troca caía entre apertar e soltar o botão do mouse.
const itensMenu = new Map();
function montarMenu() {
  $('menu').replaceChildren(
    ...MENU.map((m) => {
      if (m.grupo) return el('p', m.grupo, 'grupo-menu');
      const a = el('a', '', `item-menu${m.emBreve ? ' desligado' : ''}`);
      a.href = m.id === 'inicio' ? '#/' : `#/${m.id}`;
      a.title = m.emBreve ? `${m.rotulo} (em breve)` : m.rotulo;
      a.append(icone(m.icone), el('span', m.rotulo));
      const selo = el('small', '', m.emBreve ? 'selo breve' : 'selo alerta');
      if (m.emBreve) selo.append(icone('clock'));
      else selo.hidden = true;
      a.append(selo);
      // Sem "return": um onclick que devolve false cancela o link (era o que travava o menu no computador).
      a.addEventListener('click', () => {
        if (mobile()) fecharMenu(true);
      });
      itensMenu.set(m.id, { a, selo, m });
      return a;
    }),
  );
}

function renderMenu(atual) {
  for (const [id, { a, selo, m }] of itensMenu) {
    if (id === atual) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (!m.selo) continue;
    const n = m.selo();
    selo.hidden = !n;
    selo.textContent = n ? String(n) : '';
    selo.title = n ? (m.seloTitulo?.(n) ?? `${n} aviso(s) para conferir`) : '';
    selo.classList.toggle('alerta', m.seloTom !== 'neutro');
  }
}

function paginaAtual() {
  const id = location.hash.replace(/^#\/?/, '').split('?')[0] || 'inicio';
  return MENU.some((m) => m.id === id) ? id : 'inicio';
}

function navegar() {
  const id = paginaAtual();
  const modulo = MENU.find((m) => m.id === id);
  const pagina = modulo.emBreve ? 'em-breve' : id;
  for (const s of document.querySelectorAll('[data-pagina]')) s.hidden = s.dataset.pagina !== pagina;
  if (modulo.emBreve) {
    $('emBreveTitulo').textContent = modulo.rotulo;
    $('emBreveTexto').textContent = modulo.emBreve;
  }
  document.title = `${modulo.rotulo} · Argos`;
  renderMenu(id);
  if (id === 'usuarios') carregarUsuarios().catch((e) => avisar(e.message, 'erro'));
  if (id === 'lancamentos') carregarLancamentos().catch((e) => avisar(e.message, 'erro'));
  window.scrollTo(0, 0);
}
// Sair da página de lançamentos com marcações não salvas pede confirmação.
let paginaVisivel = paginaAtual();
window.addEventListener('hashchange', () => {
  const destino = paginaAtual();
  if (paginaVisivel === 'lancamentos' && destino !== 'lancamentos' && LANC.alteracoes.size) {
    if (!confirm('Há marcações de lançamento não salvas. Sair sem salvar?')) {
      history.replaceState(null, '', '#/lancamentos');
      return;
    }
    LANC.alteracoes.clear();
    renderBarraSalvar();
  }
  paginaVisivel = destino;
  navegar();
});
window.addEventListener('beforeunload', (evento) => {
  if (LANC.alteracoes.size) evento.preventDefault();
});

// Menu aberto no computador por padrão; no celular, fechado. A escolha fica guardada.
const mobile = () => window.innerWidth < 1024;
montarMenu();
function fecharMenu(fechado) {
  document.body.classList.toggle('menu-fechado', fechado);
  $('alternarMenu').setAttribute('aria-expanded', String(!fechado));
  $('fundoMenu').hidden = fechado || !mobile();
  if (!mobile()) localStorage.setItem('argos-menu-fechado', fechado ? '1' : '');
}
$('alternarMenu').onclick = () => fecharMenu(!document.body.classList.contains('menu-fechado'));
$('fundoMenu').onclick = () => fecharMenu(true);
fecharMenu(mobile() || Boolean(localStorage.getItem('argos-menu-fechado')));

// ---- Avisos rápidos ----
function avisar(texto, tom = '') {
  const a = el('div', '', 'aviso');
  if (tom) a.dataset.tom = tom;
  a.append(icone(tom === 'erro' ? 'circle-exclamation' : 'circle-check'), el('span', texto));
  $('avisos').append(a);
  setTimeout(() => a.remove(), 4500);
}

async function api(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    // "Failed to fetch": o arquivo não pôde ser lido ou o Argos foi fechado no meio do envio.
    throw new Error('Não consegui ler o arquivo ou falar com o Argos. Confira se a janela do Argos está aberta.');
  }
  if (res.status === 401) {
    // A sessão venceu (inatividade, troca de senha ou o administrador mexeu no usuário).
    location.replace('/entrar');
    await new Promise(() => {});
  }
  const body = await res.json().catch(() => ({ error: 'Resposta inválida do Argos.' }));
  if (!res.ok) throw new Error(body.error);
  return body;
}
const post = (url, body) =>
  api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const total = (label, value, { icon = 'hashtag', tom } = {}) => {
  const box = el('div', '', 'kpi');
  if (tom) box.dataset.tom = tom;
  box.append(icone(icon), el('strong', typeof value === 'number' ? fmt(value) : value), el('span', label));
  return box;
};

// ---- Pendências ----
function renderPending(list) {
  $('pending').hidden = !list.length;
  $('pendingList').replaceChildren(
    ...list.map((p) => {
      const li = el('li');
      const text = el('div');
      text.append(el('strong', p.title), el('span', p.detail));
      li.append(text);
      if (p.dismissable && pode('operador')) {
        const button = el('button', 'Marcar como resolvido');
        button.type = 'button';
        button.onclick = async () => renderPending(await post(`/api/pendencias/${p.id}`));
        li.append(button);
      }
      return li;
    }),
  );
}

// ---- Painel ----
function renderInicio() {
  const us = panel.unidades;
  const soma = (k) => us.reduce((s, u) => s + u[k], 0);
  const aberto = panel.inventarioAberto;
  const concluidas = us.filter((u) => u.situacao === 'concluida').length;
  $('kpis').replaceChildren(
    total('bens ativos na base', panel.base.total, { icon: 'boxes-stacked' }),
    total('unidades concluídas', aberto ? `${fmt(concluidas)} / ${fmt(us.length)}` : '—', {
      icon: 'building-circle-check',
      tom: 'verde',
    }),
    total('bens conferidos', aberto ? soma('conferidos') + soma('substituidos') : '—', {
      icon: 'circle-check',
      tom: 'verde',
    }),
    total('pendentes', aberto ? soma('pendentes') : '—', { icon: 'hourglass-half', tom: 'amarelo' }),
    total('não encontrados', aberto ? soma('naoEncontrados') : '—', { icon: 'circle-question', tom: 'vermelho' }),
    total('avisos para conferir', aberto ? panel.conflitos.length : '—', {
      icon: 'triangle-exclamation',
      tom: 'laranja',
    }),
  );
  $('resumoInicio').textContent = aberto
    ? `Inventário aberto: ${aberto.nome}.`
    : 'Visão geral da base de bens e do inventário em andamento.';

  // Andamento geral e as unidades que estão sendo vistoriadas agora.
  const box = $('andamento');
  if (!aberto) {
    $('andamentoDetalhe').textContent = 'Nenhum inventário aberto.';
    box.replaceChildren(el('p', 'Crie um inventário para acompanhar a vistoria das unidades.', 'muted'));
  } else {
    const bens = soma('total');
    const feitos = soma('conferidos') + soma('substituidos');
    const pct = bens ? Math.round((feitos / bens) * 100) : 0;
    $('andamentoDetalhe').textContent = `${fmt(feitos)} de ${fmt(bens)} bens conferidos`;
    const grande = el('div', '', 'percentual');
    grande.append(el('strong', `${pct}%`), el('span', `${fmt(concluidas)} de ${fmt(us.length)} unidades concluídas`));
    const barra = el('div', '', 'barra');
    barra.append(el('span'));
    barra.firstChild.style.width = `${pct}%`;
    const ativas = us
      .filter((u) => u.situacao === 'andamento' || u.situacao === 'aguardando')
      .sort((a, b) => b.conferidos - a.conferidos)
      .slice(0, 8);
    const lista = el('ul', '', 'secretarias');
    for (const u of ativas) {
      const li = el('li');
      const topo = el('div');
      const feitosU = u.conferidos + u.substituidos;
      topo.append(el('strong', `${u.codigo} ${u.nome}`), el('span', `${fmt(feitosU)}/${fmt(u.total)}`));
      const b = el('div', '', 'barra');
      b.append(el('span'));
      b.firstChild.style.width = `${u.total ? Math.round((feitosU / u.total) * 100) : 0}%`;
      li.append(topo, b);
      lista.append(li);
    }
    box.replaceChildren(
      grande,
      barra,
      ...(ativas.length
        ? [el('h3', 'Em vistoria agora', 'muted'), lista]
        : [el('p', 'Nenhuma unidade em andamento no momento.', 'muted')]),
    );
    box.querySelector('h3')?.style.setProperty('margin-top', '1.25rem');
  }

  const passo = (feito, atual, titulo, detalhe, link) => {
    const li = el('li', '', feito ? 'feito' : atual ? 'atual' : '');
    const m = el('span', '', 'marcador');
    m.append(feito ? icone('check') : document.createTextNode(String($('passos').children.length + 1)));
    const t = el('strong');
    const a = el('a', titulo);
    a.href = link;
    t.append(a);
    li.append(m, t, el('span', detalhe));
    $('passos').append(li);
  };
  $('passos').replaceChildren();
  const temBase = panel.base.total > 0;
  passo(
    temBase,
    !temBase,
    'Enviar a base de bens',
    temBase ? `${fmt(panel.base.total)} bens na base` : 'PDF do sistema patrimonial',
    '#/base',
  );
  passo(
    Boolean(aberto),
    temBase && !aberto,
    'Criar o inventário',
    aberto ? aberto.nome : 'e conectar os celulares',
    '#/inventario',
  );
  const tudo = aberto && us.length && concluidas === us.length;
  passo(
    tudo,
    Boolean(aberto) && !tudo,
    'Vistoriar as unidades',
    aberto ? `${fmt(concluidas)} de ${fmt(us.length)} concluídas` : 'as duplas leem as placas',
    '#/unidades',
  );
  passo(false, tudo, 'Lançar no sistema', 'roteiro em Excel ou PDF', '#/relatorios');
}

// ---- Base de bens ----
function renderBase(base) {
  $('baseTotals').replaceChildren(
    total('bens ativos', base.total, { icon: 'boxes-stacked' }),
    total('baixados', base.baixados, { icon: 'box-archive', tom: 'vermelho' }),
    total('envios de relatório', base.envios.length, { icon: 'file-arrow-up' }),
  );
  const last = base.envios[0];
  $('lastUpload').textContent = last
    ? `Último envio: ${last.tipo}, em ${new Date(last.data).toLocaleString('pt-BR')}.`
    : 'Nenhum relatório enviado ainda.';
  $('envios').replaceChildren(
    ...(base.envios.length
      ? base.envios.map((e) => {
          const tr = el('tr');
          const tipo = el('td');
          tipo.append(el('span', e.tipo === 'completo' ? 'Completo' : 'Mensal', 'badge'));
          tipo.firstChild.dataset.tom = e.tipo === 'completo' ? 'azul' : '';
          tr.append(
            el('td', new Date(e.data).toLocaleString('pt-BR')),
            tipo,
            ...[e.total, e.novos, e.atualizados, e.baixas].map((v) => el('td', fmt(v), `num${v ? '' : ' zero'}`)),
          );
          return tr;
        })
      : [Object.assign(el('tr'), { innerHTML: '<td colspan="6" class="muted">Nenhum envio ainda.</td>' })]),
  );
}

// Arrastar o arquivo: o input cobre a caixa, então só marcamos a caixa enquanto arrasta.
for (const zona of document.querySelectorAll('.soltar')) {
  const input = zona.querySelector('input');
  input.addEventListener('dragenter', () => zona.classList.add('arrastando'));
  for (const ev of ['dragleave', 'drop']) input.addEventListener(ev, () => zona.classList.remove('arrastando'));
}

let acompanhamento;
// rotulo: "Arquivo 2 de 15 · SAÚDE.pdf", mostrado junto da página que está sendo lida.
function acompanharLeitura(rotulo) {
  const inicio = Date.now();
  const status = $('uploadStatus');
  $('uploadProgress').hidden = false;
  $('uploadBar').style.width = '0';
  status.textContent = `${rotulo} · enviando…`;
  clearInterval(acompanhamento);
  acompanhamento = setInterval(async () => {
    const { pagina, total: paginas } = await api('/api/base/progresso').catch(() => ({}));
    if (!paginas) return;
    const pct = Math.round((pagina / paginas) * 100);
    $('uploadBar').style.width = `${pct}%`;
    const passou = (Date.now() - inicio) / 1000;
    const falta = pagina > 20 ? Math.max(0, Math.round((passou / pagina) * (paginas - pagina))) : null;
    status.textContent =
      `${rotulo} · página ${fmt(pagina)} de ${fmt(paginas)} (${pct}%)` +
      (falta === null
        ? ''
        : falta < 3
          ? ' · quase pronto'
          : ` · cerca de ${falta >= 60 ? `${Math.ceil(falta / 60)} min` : `${falta} s`} restantes`);
  }, 700);
}
function pararAcompanhamento() {
  clearInterval(acompanhamento);
  $('uploadProgress').hidden = true;
}

// Vários PDFs: lidos um por vez (o servidor lê um de cada vez) e somados no mesmo lote.
// Um arquivo com problema não impede os outros; a prévia mostra o que entrou e o que falhou.
$('pdf').onchange = async (event) => {
  const files = [...event.target.files];
  $('uploadError').textContent = '';
  $('preview').hidden = true;
  previewToken = null;
  if (!files.length) return;
  $('nomePdf').textContent = files.length === 1 ? files[0].name : `${files.length} arquivos selecionados`;
  $('soltarPdf').classList.add('ocupado');
  $('uploadType').disabled = true;
  const tipo = $('uploadType').value;
  const falhas = [];
  let ultima = null;
  try {
    for (const [i, file] of files.entries()) {
      acompanharLeitura(files.length > 1 ? `Arquivo ${i + 1} de ${files.length} · ${file.name}` : file.name);
      try {
        ultima = await api(`/api/base/previa?tipo=${tipo}${previewToken ? `&lote=${previewToken}` : ''}`, {
          method: 'POST',
          headers: { 'content-type': 'application/pdf', 'x-arquivo': encodeURIComponent(file.name) },
          body: file,
        });
        previewToken = ultima.token;
      } catch (error) {
        falhas.push({ nome: file.name, erro: error.message });
        // A prévia do lote expirou: não adianta continuar mandando para ele.
        if (/expirou/.test(error.message)) break;
      }
    }
  } finally {
    pararAcompanhamento();
    $('soltarPdf').classList.remove('ocupado');
    $('uploadType').disabled = false;
  }
  if (ultima) renderPreview(ultima, falhas);
  else {
    $('uploadError').textContent = falhas.map((f) => `${f.nome}: ${f.erro}`).join(' · ');
    limparPdf();
  }
};
function limparPdf() {
  $('pdf').value = '';
  $('nomePdf').textContent = 'Arraste os PDFs para cá';
}

function renderPreview({ plano: plan, tipo: type, arquivos, repetidos }, falhas) {
  const box = $('preview');
  const grade = el('div', '', 'kpis');
  grade.append(
    total('novos', plan.novos, { icon: 'circle-plus', tom: 'verde' }),
    total('atualizados', plan.atualizados, { icon: 'pen' }),
    total('sem mudança', plan.iguais, { icon: 'equals' }),
    total('reativados', plan.reativados, { icon: 'rotate-left' }),
    total('baixas', plan.baixas, { icon: 'box-archive', tom: plan.baixas ? 'vermelho' : '' }),
  );
  const titulo =
    arquivos.length > 1
      ? `Prévia do envio ${type}: ${arquivos.length} arquivos, ${fmt(plan.total)} bens`
      : `Prévia do envio ${type} · ${arquivos[0].nome}: ${fmt(plan.total)} bens no relatório`;
  box.replaceChildren(el('h3', titulo), grade);

  // Lista dos arquivos: os que entraram e os que falharam.
  if (arquivos.length > 1 || falhas.length) {
    const lista = el('ul', '', 'arquivos');
    for (const a of arquivos) {
      const li = el('li', '', 'ok');
      li.append(icone('file-circle-check'), el('span', a.nome), el('small', `${fmt(a.total)} bens`));
      lista.append(li);
    }
    for (const f of falhas) {
      const li = el('li', '', 'falhou');
      li.append(icone('file-circle-xmark'), el('span', f.nome), el('small', f.erro));
      lista.append(li);
    }
    box.append(lista);
  }
  if (falhas.length)
    box.append(
      el(
        'p',
        `${falhas.length} arquivo(s) não entraram. Confirme para gravar os outros e envie esses de novo depois.`,
        'erro',
      ),
    );
  if (repetidos.length)
    box.append(
      el(
        'p',
        `${fmt(repetidos.length)} bem(ns) aparecem em mais de um arquivo e contam uma vez só (vale o último arquivo).`,
        'muted',
      ),
    );
  if (plan.baixas) {
    const warn = el('div', '', 'notice');
    warn.append(el('strong', `${fmt(plan.baixas)} bens ausentes do relatório serão marcados como baixados.`));
    const list = el('ul');
    for (const b of plan.exemploBaixas) list.append(el('li', `${b.placa || 'sem placa'} · ${b.descricao}`));
    warn.append(list);
    if (plan.baixas > plan.exemploBaixas.length)
      warn.append(el('span', `…e mais ${fmt(plan.baixas - plan.exemploBaixas.length)}.`));
    box.append(warn);
  }
  if (plan.placasRepetidas.length)
    box.append(
      el(
        'p',
        `Atenção: placas repetidas na base: ${plan.placasRepetidas.slice(0, 10).join(', ')}. A leitura vale para todos os bens com a mesma placa; corrija o cadastro no sistema patrimonial.`,
        'erro',
      ),
    );
  const confirm = el('button', '', 'primario');
  confirm.append(
    icone('check'),
    arquivos.length > 1 ? `Confirmar envio dos ${arquivos.length} arquivos` : 'Confirmar envio',
  );
  confirm.type = 'button';
  confirm.onclick = async () => {
    confirm.disabled = true;
    try {
      const r = await post('/api/base/aplicar', { token: previewToken });
      box.hidden = true;
      limparPdf();
      avisar(`Base atualizada: ${fmt(r.novos)} novos, ${fmt(r.atualizados)} atualizados, ${fmt(r.baixas)} baixas.`);
      await refresh();
    } catch (error) {
      $('uploadError').textContent = error.message;
      confirm.disabled = false;
    }
  };
  const cancel = el('button', 'Cancelar');
  cancel.type = 'button';
  cancel.onclick = () => {
    box.hidden = true;
    limparPdf();
  };
  const row = el('div', '', 'linha');
  row.append(confirm, cancel);
  box.append(row);
  box.hidden = false;
}

// ---- Inventário ----
$('createInventory').onclick = async () => {
  $('inventoryError').textContent = '';
  try {
    await post('/api/inventarios', { nome: $('inventoryName').value });
    $('inventoryName').value = '';
    avisar('Inventário criado. Conecte os celulares pelo QR code.');
    await refresh();
  } catch (error) {
    $('inventoryError').textContent = error.message;
  }
};
$('closeInventory').onclick = async () => {
  if (!confirm('Encerrar o inventário? Ele fica guardado para comparação e não recebe mais leituras.')) return;
  await post(`/api/inventarios/${panel.inventarioAberto.id}/encerrar`);
  avisar('Inventário encerrado.');
  await refresh();
};

let pairing = null;
function renderPairing() {
  $('qr').src = pairing.qr;
  $('enderecoArgos').textContent = pairing.url;
}

// ---- Unidades ----
function renderUnits() {
  const text = $('unitFilter').value.trim().toLowerCase();
  const rows = panel.unidades.filter(
    (u) =>
      `${u.codigo} ${u.nome}`.toLowerCase().includes(text) &&
      (!$('onlyStarted').checked || u.situacao !== 'nao-iniciada'),
  );
  $('contagemUnidades').textContent = `${fmt(rows.length)} de ${fmt(panel.unidades.length)} unidades`;
  const id = panel.inventarioAberto.id;
  $('units').replaceChildren(
    ...rows.map((u) => {
      const tr = el('tr');
      tr.dataset.situacao = u.situacao;
      const actions = el('td', '', 'actions');
      const reabrir = u.situacao === 'concluida';
      const toggle = el('button', '');
      toggle.type = 'button';
      toggle.append(icone(reabrir ? 'rotate-left' : 'circle-check'));
      toggle.title = toggle.ariaLabel = `${reabrir ? 'Reabrir' : 'Concluir'} a unidade ${u.codigo}`;
      toggle.onclick = async () => {
        await post('/api/unidades', {
          inventario: id,
          unidade: u.codigo,
          situacao: u.situacao === 'concluida' ? 'andamento' : 'concluida',
        });
        await refresh();
      };
      const pdf = el('a', '', 'botao');
      pdf.append(icone('file-pdf'));
      pdf.title = pdf.ariaLabel = `Relatório da unidade ${u.codigo} em PDF`;
      pdf.href = `/api/inventarios/${id}/unidade/${u.codigo}.pdf`;
      if (pode('operador')) actions.append(toggle);
      actions.append(pdf);
      const name = el('td');
      name.append(el('span', u.codigo, 'codigo'), document.createTextNode(u.nome));
      const status = el('td');
      const [rotulo, tom] = SITUATIONS[u.situacao];
      const badge = el('span', rotulo, 'badge');
      if (tom) badge.dataset.tom = tom;
      status.append(badge);
      tr.append(
        name,
        status,
        ...[u.total, u.conferidos, u.pendentes, u.naoEncontrados, u.vieram, u.novos, u.substituidos].map((v) =>
          el('td', fmt(v), `num${v ? '' : ' zero'}`),
        ),
        actions,
      );
      return tr;
    }),
  );
}
$('unitFilter').oninput = renderUnits;
$('onlyStarted').onchange = renderUnits;

// ---- Atualização ----
async function refresh() {
  panel = await api('/api/painel');
  renderPending(panel.pendencias);
  renderBase(panel.base);
  renderInicio();
  renderMenu(paginaAtual());

  const open = panel.inventarioAberto;
  $('chipInventario').hidden = !open;
  $('chipInventario').textContent = open ? open.nome : '';
  $('noInventory').hidden = Boolean(open);
  $('withInventory').hidden = !open;
  $('unitsPanel').hidden = $('reportsPanel').hidden = !open;
  $('semInventarioUnidades').hidden = $('semInventarioRelatorios').hidden = Boolean(open);
  if (open) {
    $('inventoryTitle').textContent = open.nome;
    if (pode('operador') && !pairing) {
      pairing = await api('/api/pareamento');
      renderPairing();
    }
    renderUnits();
    const c = $('conflicts');
    c.hidden = !panel.conflitos.length;
    const titulo = el('strong');
    titulo.append(icone('triangle-exclamation'), ` Avisos para conferir (${panel.conflitos.length})`);
    c.replaceChildren(
      titulo,
      ...panel.conflitos.map((a) => {
        const p = el('p', '', 'item-aviso');
        p.append(el('span', a.aviso), el('small', a.oQueFazer, 'o-que-fazer'));
        return p;
      }),
    );
    const r = panel.roteiro;
    $('routeTotals').replaceChildren(
      total('transferências', r.transferencias, { icon: 'right-left' }),
      total('cadastros novos', r.cadastros, { icon: 'circle-plus', tom: 'verde' }),
      total('substituições', r.substituicoes, { icon: 'tag' }),
      total('estado alterado', r.estados, { icon: 'pen' }),
      total('não encontrados', r.naoEncontrados, { icon: 'circle-question', tom: 'vermelho' }),
      total('reencontrados', r.reencontrados, { icon: 'magnifying-glass', tom: 'verde' }),
      total('a verificar', r.semCadastro + panel.conflitos.length, { icon: 'triangle-exclamation', tom: 'laranja' }),
    );
    $('routeXlsx').href = `/api/inventarios/${open.id}/roteiro.xlsx`;
    $('relatorioPdf').href = `/api/inventarios/${open.id}/relatorio.pdf`;
    $('routePdf').href = `/api/inventarios/${open.id}/roteiro.pdf`;
  }
  const inventories = panel.inventarios;
  // Na primeira vez, "Anterior" já vem no inventário anterior ao mais recente; depois, mantém a escolha.
  const primeiraVez = !$('cmpA').options.length;
  for (const select of [$('cmpA'), $('cmpB')]) {
    const keep = select.value;
    select.replaceChildren(...inventories.map((i) => option(i.id, `${i.nome}${i.encerrado ? '' : ' (aberto)'}`)));
    if (inventories.some((i) => i.id === keep)) select.value = keep;
  }
  if (primeiraVez && inventories[1]) $('cmpA').value = inventories[1].id;
}

$('compare').onclick = async () => {
  const out = $('comparison');
  if (!$('cmpA').value || $('cmpA').value === $('cmpB').value)
    return void out.replaceChildren(el('p', 'Escolha dois inventários diferentes.', 'erro'));
  const diff = await api(`/api/comparar?a=${$('cmpA').value}&b=${$('cmpB').value}`);
  const group = (title, list, icon) => {
    const box = el('section', '', 'card');
    const cab = el('div', '', 'card-titulo');
    const h = el('h2');
    h.append(icone(icon), ` ${title} (${fmt(list.length)})`);
    cab.append(h);
    box.append(cab);
    const ul = el('ul');
    for (const b of list.slice(0, 50)) ul.append(el('li', `${b.placa || 'sem placa'} · ${b.descricao}`));
    if (list.length) box.append(ul);
    if (list.length > 50) box.append(el('p', `…e mais ${fmt(list.length - 50)}.`, 'muted'));
    if (!list.length) box.append(el('p', 'Nenhum.', 'muted card-corpo'));
    return box;
  };
  out.replaceChildren(
    group('Recuperados (estavam sumidos)', diff.detalhe.recuperados, 'circle-check'),
    group('Sumiram (estavam achados)', diff.detalhe.sumiram, 'circle-question'),
    group('Mudaram de unidade', diff.detalhe.mudaram, 'right-left'),
  );
};

$('phoneFile').onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    await post('/api/importar-arquivo', JSON.parse(await file.text()));
    $('phoneFileResult').textContent = `Arquivo ${file.name} recebido.`;
    avisar('Arquivo do celular recebido.');
    await refresh();
  } catch (error) {
    $('phoneFileResult').textContent = `Não foi possível receber: ${error.message}`;
    avisar('Não foi possível receber o arquivo.', 'erro');
  }
  event.target.value = '';
};

// ---- Usuário no topo ----
const iniciais = (nome) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join('')
    .toUpperCase();
$('avatarUsuario').textContent = iniciais(eu.nome);
$('nomeUsuario').textContent = eu.nome;
$('perfilUsuario').textContent = PERFIS[eu.perfil];
for (const e of document.querySelectorAll('[data-exige]')) e.hidden = !pode(e.dataset.exige);
$('ativar2fa').hidden = eu.doisFatores;
function abrirMenuUsuario(abrir) {
  $('menuUsuario').hidden = !abrir;
  $('botaoUsuario').setAttribute('aria-expanded', String(abrir));
  if (abrir) $('menuUsuario').querySelector('button').focus();
}
$('botaoUsuario').onclick = (e) => {
  e.stopPropagation();
  abrirMenuUsuario($('menuUsuario').hidden);
};
document.addEventListener('click', (e) => {
  if (!$('menuUsuario').hidden && !$('menuUsuario').contains(e.target)) abrirMenuUsuario(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('menuUsuario').hidden) {
    abrirMenuUsuario(false);
    $('botaoUsuario').focus();
  }
});
$('sair').onclick = async () => {
  await post('/api/sessao/sair').catch(() => {});
  location.replace('/entrar');
};

// Diálogos: "Cancelar" fecha; o erro aparece dentro do próprio diálogo.
for (const b of document.querySelectorAll('dialog [data-fechar]')) b.onclick = () => b.closest('dialog').close();
function aoSalvar(form, acao) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = form.querySelector('.erro');
    const botao = form.querySelector('button[type=submit]');
    erro.textContent = '';
    botao.disabled = true;
    try {
      await acao(Object.fromEntries(new FormData(form)), form);
    } catch (err) {
      erro.textContent = err.message;
    } finally {
      botao.disabled = false;
    }
  });
}

$('abrirTrocarSenha').onclick = () => {
  abrirMenuUsuario(false);
  $('formTrocarSenha').reset();
  $('formTrocarSenha').querySelector('.erro').textContent = '';
  $('dlgTrocarSenha').showModal();
};
aoSalvar($('formTrocarSenha'), async ({ atual, nova, repetir }) => {
  if (nova !== repetir) throw new Error('As duas senhas não são iguais.');
  await post('/api/sessao/senha', { atual, nova });
  $('dlgTrocarSenha').close();
  avisar('Senha trocada. As outras sessões foram encerradas.');
});

// ---- Usuários (administrador) ----
const quando = (ms) =>
  ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';
const ACOES = {
  login: 'Entrou',
  logout: 'Saiu',
  'login.falhou': 'Senha errada',
  'login.bloqueou': 'Bloqueado por tentativas',
  'login.bloqueado': 'Tentou entrar bloqueado',
  'usuario.criado': 'Criou usuário',
  'usuario.alterado': 'Alterou usuário',
  'senha.trocada': 'Trocou a senha',
  'senha.redefinida': 'Gerou senha provisória',
  'base.atualizada': 'Atualizou a base de bens',
  'inventario.criado': 'Criou inventário',
  'inventario.encerrado': 'Encerrou inventário',
  'unidade.situacao': 'Mudou situação de unidade',
  'pendencia.resolvida': 'Resolveu pendência',
  'celular.arquivo': 'Recebeu arquivo do celular',
  'celular.enviou': 'Celular enviou dados',
  'celular.conectado': 'Entrou no aplicativo',
  'celular.saiu': 'Saiu do aplicativo',
  'celular.revogado': 'Desconectou um celular',
  '2fa.ativada': 'Ativou a verificação em duas etapas',
  '2fa.recuperacao': 'Entrou com código de recuperação',
};
let usuarioEditado = null;

function mostrarProvisoria(u, senha) {
  $('provisoriaPara').textContent = `Usuário ${u.login} (${u.nome})`;
  $('provisoria').textContent = senha;
  $('dlgProvisoria').showModal();
}
$('copiarProvisoria').onclick = async () => {
  await navigator.clipboard?.writeText($('provisoria').textContent);
  avisar('Senha copiada.');
};

async function carregarUsuarios() {
  if (!pode('admin')) return;
  const [lista, registro, aparelhos] = await Promise.all([
    api('/api/usuarios'),
    api('/api/auditoria'),
    api('/api/aparelhos'),
  ]);
  $('listaAparelhos').replaceChildren(
    ...(aparelhos.length
      ? aparelhos.map((a) => {
          const li = el('li');
          const texto = el('div');
          texto.append(el('strong', `${a.pessoa} · ${a.nome}`), el('span', `usado em ${quando(a.usado)}`));
          const sair = el('button', '', 'perigo');
          sair.type = 'button';
          sair.append(icone('link-slash'));
          sair.title = sair.ariaLabel = `Desconectar ${a.nome} de ${a.pessoa}`;
          sair.onclick = async () => {
            if (
              !confirm(
                `Desconectar o celular "${a.nome}" de ${a.pessoa}? Para usar de novo, será preciso entrar com a senha.`,
              )
            )
              return;
            try {
              await post(`/api/aparelhos/${a.id}/revogar`);
              avisar('Celular desconectado.');
              await carregarUsuarios();
            } catch (err) {
              avisar(err.message, 'erro');
            }
          };
          li.append(texto, sair);
          return li;
        })
      : [el('li', 'Nenhum celular conectado.', 'muted')]),
  );
  $('listaUsuarios').replaceChildren(
    ...lista.map((u) => {
      const tr = el('tr');
      if (!u.ativo) tr.classList.add('inativo');
      const situacao = el('span', u.ativo ? (u.bloqueado ? 'Bloqueado' : 'Ativo') : 'Desativado', 'badge');
      situacao.dataset.tom = !u.ativo ? '' : u.bloqueado ? 'vermelho' : 'verde';
      const sit = el('td');
      sit.append(situacao);
      if (u.trocarSenha) sit.append(el('small', ' senha provisória', 'muted'));
      if (u.doisFatores) sit.append(el('small', ' · 2 etapas', 'muted'));
      const nome = el('td', u.nome);
      if (u.id === eu.id) nome.append(el('small', ' (você)', 'muted'));
      const acoes = el('td', '', 'actions');
      const editar = el('button');
      editar.type = 'button';
      editar.append(icone('pen'));
      editar.title = editar.ariaLabel = `Editar ${u.login}`;
      editar.onclick = () => abrirUsuario(u);
      const redefinir = el('button');
      redefinir.type = 'button';
      redefinir.append(icone('key'));
      redefinir.title = redefinir.ariaLabel = `Gerar senha provisória para ${u.login}`;
      redefinir.onclick = async () => {
        if (
          !confirm(
            `Gerar uma senha provisória para ${u.nome}? A senha atual e a verificação em duas etapas deixam de valer, e os celulares dele são desconectados.`,
          )
        )
          return;
        try {
          const { senhaProvisoria } = await post(`/api/usuarios/${u.id}/redefinir`);
          mostrarProvisoria(u, senhaProvisoria);
          await carregarUsuarios();
        } catch (err) {
          avisar(err.message, 'erro');
        }
      };
      acoes.append(editar, redefinir);
      tr.append(
        nome,
        el('td', u.login, 'codigo'),
        el('td', PERFIS[u.perfil]),
        sit,
        el('td', quando(u.ultimoAcesso)),
        acoes,
      );
      return tr;
    }),
  );
  $('auditoria').replaceChildren(
    ...registro.map((r) => {
      const tr = el('tr');
      tr.append(
        el('td', quando(r.data)),
        el('td', r.login ?? '—'),
        el('td', ACOES[r.acao] ?? r.acao),
        el('td', [r.detalhe, r.ip && `IP ${r.ip}`].filter(Boolean).join(' · ')),
      );
      return tr;
    }),
  );
}

function abrirUsuario(u = null) {
  usuarioEditado = u;
  const form = $('formUsuario');
  form.reset();
  form.querySelector('.erro').textContent = '';
  $('dlgUsuarioTitulo').textContent = u ? `Editar ${u.login}` : 'Novo usuário';
  form.login.disabled = Boolean(u);
  $('linhaAtivo').hidden = !u;
  if (u) {
    form.nome.value = u.nome;
    form.login.value = u.login;
    form.perfil.value = u.perfil;
    form.ativo.checked = u.ativo;
  }
  $('dlgUsuario').showModal();
}
$('novoUsuario').onclick = () => abrirUsuario();
aoSalvar($('formUsuario'), async ({ nome, login, perfil }, form) => {
  if (usuarioEditado) {
    await post(`/api/usuarios/${usuarioEditado.id}`, { nome, perfil, ativo: form.ativo.checked });
    $('dlgUsuario').close();
    avisar('Usuário atualizado.');
  } else {
    const { usuario, senhaProvisoria } = await post('/api/usuarios', { nome, login, perfil });
    $('dlgUsuario').close();
    mostrarProvisoria(usuario, senhaProvisoria);
  }
  await carregarUsuarios();
});

// ---- Lançamentos no sistema patrimonial ----
// alteracoes: chave do item -> true (marcar como lançado) ou false (desmarcar). Só vai ao servidor no Salvar.
const LANC = {
  dados: null,
  inventario: null,
  aba: null,
  ver: 'pendentes',
  alteracoes: new Map(),
  ultimoIndice: null,
  visiveis: [],
};
const podeLancar = pode('operador');

async function carregarLancamentos(id) {
  panel ??= await api('/api/painel');
  const inventarios = panel.inventarios;
  $('semLancamentos').hidden = inventarios.length > 0;
  $('painelLancamentos').hidden = !inventarios.length;
  if (!inventarios.length) return;
  const escolhido = id ?? LANC.inventario ?? panel.inventarioAberto?.id ?? inventarios[0].id;
  $('lancInventario').replaceChildren(
    ...inventarios.map((i) => option(i.id, `${i.nome}${i.encerrado ? ' (encerrado)' : ' (aberto)'}`)),
  );
  $('lancInventario').value = escolhido;
  LANC.dados = await api(`/api/inventarios/${escolhido}/lancamentos`);
  if (LANC.inventario !== escolhido) LANC.aba = null;
  LANC.inventario = escolhido;
  LANC.aba ??=
    LANC.dados.tipos.find((t) => LANC.dados.itens.some((i) => i.tipo === t.id && !i.lancado))?.id ??
    LANC.dados.tipos[0].id;
  renderLancamentos();
}

const estaMarcado = (item) =>
  LANC.alteracoes.has(item.chave) ? LANC.alteracoes.get(item.chave) : Boolean(item.lancado);

function renderLancamentos() {
  const { dados } = LANC;
  if (!dados) return;
  const feitos = dados.itens.filter(estaMarcado).length;
  const pct = dados.total ? Math.round((feitos / dados.total) * 100) : 0;
  $('lancPct').textContent = !dados.total ? '—' : feitos && pct === 0 ? '<1%' : `${pct}%`;
  $('lancResumo').textContent = dados.total
    ? `${fmt(feitos)} de ${fmt(dados.total)} itens lançados no sistema patrimonial${LANC.alteracoes.size ? ' (contando o que ainda não foi salvo)' : ''}`
    : 'Este inventário não tem nada a lançar.';
  $('lancBarra').style.width = `${pct}%`;
  $('lancDescricao').hidden = false;

  $('lancAbas').replaceChildren(
    ...dados.tipos.map((t) => {
      const doTipo = dados.itens.filter((i) => i.tipo === t.id);
      const faltam = doTipo.filter((i) => !estaMarcado(i)).length;
      const b = el('button', '', 'aba-lanc');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(t.id === LANC.aba));
      const contagem = el('small', doTipo.length ? (faltam ? fmt(faltam) : '') : '0', faltam ? 'faltam' : 'pronto');
      if (doTipo.length && !faltam) contagem.append(icone('check'));
      contagem.title = doTipo.length ? `${faltam} de ${doTipo.length} ainda não lançados` : 'Nada a lançar';
      b.append(el('span', t.nome), contagem);
      b.onclick = () => {
        LANC.aba = t.id;
        LANC.ultimoIndice = null;
        renderLancamentos();
      };
      return b;
    }),
  );

  const tipo = dados.tipos.find((t) => t.id === LANC.aba);
  $('lancAcao').replaceChildren(el('strong', 'No sistema patrimonial: '), document.createTextNode(tipo.acao));
  for (const b of document.querySelectorAll('.segmentado [data-ver]'))
    b.setAttribute('aria-pressed', String(b.dataset.ver === LANC.ver));

  const termo = $('lancBusca').value.trim().toLowerCase();
  const doTipo = dados.itens.filter((i) => i.tipo === LANC.aba);
  LANC.visiveis = doTipo.filter((i) => {
    if (LANC.ver === 'pendentes' && i.lancado && !LANC.alteracoes.has(i.chave)) return false;
    if (LANC.ver === 'lancados' && !estaMarcado(i)) return false;
    return !termo || [i.placa, i.codigo, i.descricao, i.de, i.para, i.detalhe].join(' ').toLowerCase().includes(termo);
  });
  $('lancContagem').textContent = `${fmt(LANC.visiveis.length)} de ${fmt(doTipo.length)}`;

  const linhas = LANC.visiveis.map((item, indice) => {
    const marcado = estaMarcado(item);
    const alterado = LANC.alteracoes.has(item.chave);
    const tr = el('tr', '', `${marcado ? 'marcada' : ''}${alterado ? ' alterada' : ''}`);
    const caixa = document.createElement('input');
    caixa.type = 'checkbox';
    caixa.checked = marcado;
    caixa.disabled = !podeLancar;
    caixa.setAttribute('aria-label', `Lançado: placa ${item.placa || 'sem placa'}, ${item.descricao}`);
    const marcar = (evento) => {
      if (!podeLancar) return;
      const novo = !estaMarcado(item);
      const de = evento.shiftKey && LANC.ultimoIndice !== null ? Math.min(LANC.ultimoIndice, indice) : indice;
      const ate = evento.shiftKey && LANC.ultimoIndice !== null ? Math.max(LANC.ultimoIndice, indice) : indice;
      for (const outro of LANC.visiveis.slice(de, ate + 1)) alterar(outro, novo);
      LANC.ultimoIndice = indice;
      renderLancamentos();
    };
    caixa.addEventListener('click', (evento) => {
      evento.preventDefault();
      marcar(evento);
    });
    if (podeLancar)
      tr.addEventListener('click', (evento) => {
        if (evento.target !== caixa && !evento.target.closest('a')) marcar(evento);
      });
    const descricao = el('td', '', 'col-descricao');
    descricao.append(el('span', item.descricao));
    if (item.detalhe) descricao.append(el('small', item.detalhe));
    let situacao;
    if (alterado) situacao = el('span', marcado ? 'Será marcado ao salvar' : 'Será desmarcado ao salvar', 'badge');
    else if (item.lancado)
      situacao = el('span', `${new Date(item.lancado.em).toLocaleDateString('pt-BR')} · ${item.lancado.quem}`, 'muted');
    else situacao = el('span', 'Pendente', 'muted');
    if (alterado) situacao.dataset.tom = marcado ? 'verde' : 'amarelo';
    const celula = (conteudo, classe = '') => {
      const td = el('td', '', classe);
      td.append(conteudo);
      return td;
    };
    const tdCaixa = el('td', '', 'col-marcar');
    tdCaixa.append(caixa);
    tr.append(
      tdCaixa,
      el('td', item.placa || '—', 'col-placa'),
      el('td', item.codigo || '—', 'muted'),
      descricao,
      el('td', item.de || '—'),
      el('td', item.para || '—'),
      celula(situacao),
    );
    return tr;
  });
  if (!linhas.length) {
    const tr = el('tr');
    const td = el(
      'td',
      doTipo.length
        ? LANC.ver === 'pendentes'
          ? 'Tudo deste tipo já foi lançado.'
          : 'Nada encontrado com esse filtro.'
        : 'Nada a lançar deste tipo.',
      'vazio-tabela',
    );
    td.colSpan = 7;
    tr.append(td);
    linhas.push(tr);
  }
  $('lancItens').replaceChildren(...linhas);

  const todos = $('lancTodos');
  const marcados = LANC.visiveis.filter(estaMarcado).length;
  todos.disabled = !podeLancar || !LANC.visiveis.length;
  todos.checked = LANC.visiveis.length > 0 && marcados === LANC.visiveis.length;
  todos.indeterminate = marcados > 0 && marcados < LANC.visiveis.length;
  $('lancDica').hidden = !podeLancar;
  renderBarraSalvar();
}

function alterar(item, marcado) {
  if (marcado === Boolean(item.lancado)) LANC.alteracoes.delete(item.chave);
  else LANC.alteracoes.set(item.chave, marcado);
}

function renderBarraSalvar() {
  const n = LANC.alteracoes.size;
  $('barraSalvar').hidden = !n || !podeLancar;
  $('lancAlteracoes').textContent = n === 1 ? '1 alteração não salva' : `${fmt(n)} alterações não salvas`;
}

$('lancTodos').onclick = (evento) => {
  evento.preventDefault();
  const marcar = LANC.visiveis.some((i) => !estaMarcado(i));
  for (const item of LANC.visiveis) alterar(item, marcar);
  renderLancamentos();
};
$('lancBusca').oninput = () => {
  LANC.ultimoIndice = null;
  renderLancamentos();
};
for (const b of document.querySelectorAll('.segmentado [data-ver]'))
  b.onclick = () => {
    LANC.ver = b.dataset.ver;
    LANC.ultimoIndice = null;
    renderLancamentos();
  };
$('lancInventario').onchange = () => {
  const novo = $('lancInventario').value;
  if (LANC.alteracoes.size && !confirm('Há marcações não salvas neste inventário. Trocar sem salvar?')) {
    $('lancInventario').value = LANC.inventario;
    return;
  }
  LANC.alteracoes.clear();
  carregarLancamentos(novo).catch((e) => avisar(e.message, 'erro'));
};
$('lancDescartar').onclick = () => {
  LANC.alteracoes.clear();
  renderLancamentos();
};
$('lancSalvar').onclick = async () => {
  const marcar = [...LANC.alteracoes].filter(([, v]) => v).map(([c]) => c);
  const desmarcar = [...LANC.alteracoes].filter(([, v]) => !v).map(([c]) => c);
  const botao = $('lancSalvar');
  botao.disabled = true;
  try {
    LANC.dados = await post(`/api/inventarios/${LANC.inventario}/lancamentos`, { marcar, desmarcar });
    LANC.alteracoes.clear();
    renderLancamentos();
    avisar(
      [
        marcar.length && `${fmt(marcar.length)} marcado(s) como lançado`,
        desmarcar.length && `${fmt(desmarcar.length)} desmarcado(s)`,
      ]
        .filter(Boolean)
        .join(' · ') + '. Salvo.',
      'ok',
    );
    refresh().catch(() => {});
  } catch (erro) {
    avisar(erro.message, 'erro');
  } finally {
    botao.disabled = false;
  }
};
if (!podeLancar)
  $('lancDescricao').textContent =
    'O que já foi lançado no sistema patrimonial, com quem lançou e quando. Só o operador do patrimônio pode marcar.';

navegar();
await refresh();
setInterval(() => refresh().catch(() => {}), 5000);
