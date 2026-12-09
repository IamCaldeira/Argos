const $ = (id) => document.getElementById(id);
const icone = (nome) => {
  const i = document.createElement('i');
  i.className = `fa-solid fa-${nome}`;
  i.setAttribute('aria-hidden', 'true');
  i.style.marginRight = '0.4em';
  return i;
};
const el = (tag, text = '', className = '') =>
  Object.assign(document.createElement(tag), { textContent: text, className });
const option = (value, text) => new Option(text, value);
const fmt = (n) => Number(n).toLocaleString('pt-BR');
const SITUATIONS = {
  'nao-iniciada': 'Não iniciada',
  andamento: 'Em andamento',
  aguardando: 'Aguardando o computador',
  concluida: 'Concluída',
};
let panel = null;
let previewToken = null;

async function api(url, options) {
  const res = await fetch(url, options);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}
const post = (url, body) =>
  api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const total = (label, value, status) => {
  const box = el('div', '', 'total');
  if (status) box.dataset.status = status;
  box.append(el('strong', fmt(value)), el('span', label));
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
      if (p.dismissable) {
        const button = el('button', 'Marcar como resolvido');
        button.type = 'button';
        button.onclick = async () => renderPending(await post(`/api/pendencias/${p.id}`));
        li.append(button);
      }
      return li;
    }),
  );
}

// ---- Base de bens ----
function renderBase(base) {
  $('baseTotals').replaceChildren(total('bens ativos', base.total), total('baixados', base.baixados));
  const last = base.envios[0];
  $('lastUpload').textContent = last
    ? `Último envio: ${last.tipo}, em ${new Date(last.data).toLocaleString('pt-BR')} (${fmt(last.novos)} novos, ${fmt(last.atualizados)} atualizados, ${fmt(last.baixas)} baixas).`
    : 'Nenhum relatório enviado ainda.';
}

$('pdf').onchange = async (event) => {
  const file = event.target.files[0];
  $('uploadError').textContent = '';
  $('preview').hidden = true;
  if (!file) return;
  $('uploadError').textContent = 'Lendo o relatório…';
  try {
    const { token, plano, tipo } = await api(`/api/base/previa?tipo=${$('uploadType').value}`, {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: file,
    });
    previewToken = token;
    $('uploadError').textContent = '';
    renderPreview(plano, tipo);
  } catch (error) {
    $('uploadError').textContent = error.message;
  }
};

function renderPreview(plan, type) {
  const box = $('preview');
  box.replaceChildren(
    el('h3', `Prévia do envio ${type}: ${fmt(plan.total)} bens no relatório`),
    el('div', '', 'totals'),
  );
  box.lastChild.append(
    total('novos', plan.novos),
    total('atualizados', plan.atualizados),
    total('sem mudança', plan.iguais),
    total('reativados', plan.reativados),
    total('baixas', plan.baixas, plan.baixas ? 'Não encontrado' : ''),
  );
  if (plan.baixas) {
    const warn = el('div', '', 'notice');
    warn.append(el('strong', `${fmt(plan.baixas)} bens ausentes do relatório serão marcados como baixados.`));
    const list = el('ul');
    for (const b of plan.exemploBaixas) list.append(el('li', `${b.placa} · ${b.descricao}`));
    warn.append(list);
    if (plan.baixas > plan.exemploBaixas.length)
      warn.append(el('span', `…e mais ${fmt(plan.baixas - plan.exemploBaixas.length)}.`));
    box.append(warn);
  }
  if (plan.placasRepetidas.length)
    box.append(el('p', `Atenção: placas repetidas na base: ${plan.placasRepetidas.slice(0, 10).join(', ')}.`, 'error'));
  const confirm = el('button', 'Confirmar envio', 'primary');
  confirm.type = 'button';
  confirm.onclick = async () => {
    try {
      await post('/api/base/aplicar', { token: previewToken });
      box.hidden = true;
      $('pdf').value = '';
      await refresh();
    } catch (error) {
      $('uploadError').textContent = error.message;
    }
  };
  const cancel = el('button', 'Cancelar');
  cancel.type = 'button';
  cancel.onclick = () => {
    box.hidden = true;
    $('pdf').value = '';
  };
  const row = el('div', '', 'row');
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
    await refresh();
  } catch (error) {
    $('inventoryError').textContent = error.message;
  }
};
$('closeInventory').onclick = async () => {
  if (!confirm('Encerrar o inventário? Ele fica guardado para comparação e não recebe mais leituras.')) return;
  await post(`/api/inventarios/${panel.inventarioAberto.id}/encerrar`);
  await refresh();
};

let pairing = null;
function renderPairing() {
  const link = pairing.links.find((l) => l.url === $('address').value) ?? pairing.links[0];
  $('qr').hidden = !link;
  if (link) $('qr').src = link.qr;
}
$('address').onchange = renderPairing;

// ---- Unidades ----
function renderUnits() {
  const text = $('unitFilter').value.trim().toLowerCase();
  const rows = panel.unidades.filter(
    (u) =>
      `${u.codigo} ${u.nome}`.toLowerCase().includes(text) &&
      (!$('onlyStarted').checked || u.situacao !== 'nao-iniciada'),
  );
  const id = panel.inventarioAberto.id;
  $('units').replaceChildren(
    ...rows.map((u) => {
      const tr = el('tr');
      tr.dataset.situacao = u.situacao;
      const actions = el('td', '', 'actions');
      const reabrir = u.situacao === 'concluida';
      const toggle = el('button', '');
      toggle.type = 'button';
      toggle.append(icone(reabrir ? 'rotate-left' : 'circle-check'), reabrir ? 'Reabrir' : 'Concluir');
      toggle.onclick = async () => {
        await post('/api/unidades', {
          inventario: id,
          unidade: u.codigo,
          situacao: u.situacao === 'concluida' ? 'andamento' : 'concluida',
        });
        await refresh();
      };
      const pdf = el('a', '', 'button');
      pdf.append(icone('file-pdf'), 'PDF');
      pdf.href = `/api/inventarios/${id}/unidade/${u.codigo}.pdf`;
      actions.append(toggle, pdf);
      const name = el('td');
      name.append(el('strong', u.codigo), document.createTextNode(` ${u.nome}`));
      const status = el('td');
      status.append(el('span', SITUATIONS[u.situacao], 'badge'));
      tr.append(
        name,
        status,
        ...[u.total, u.conferidos, u.pendentes, u.naoEncontrados, u.vieram, u.novos, u.substituidos].map((v) =>
          el('td', fmt(v)),
        ),
        actions,
      );
      return tr;
    }),
  );
}
$('unitFilter').oninput = renderUnits;
$('onlyStarted').onchange = renderUnits;

// ---- Painel ----
async function refresh() {
  panel = await api('/api/painel');
  renderPending(panel.pendencias);
  renderBase(panel.base);

  const open = panel.inventarioAberto;
  $('noInventory').hidden = Boolean(open);
  $('withInventory').hidden = !open;
  $('unitsPanel').hidden = $('reportsPanel').hidden = !open;
  if (open) {
    $('inventoryTitle').textContent = open.nome;
    const selected = $('address').value;
    pairing = await api('/api/pareamento');
    $('address').replaceChildren(...pairing.links.map((l) => option(l.url, new URL(l.url).hostname)));
    if (pairing.links.some((l) => l.url === selected)) $('address').value = selected;
    $('addressLabel').hidden = pairing.links.length < 2;
    renderPairing();
    renderUnits();
    const c = $('conflicts');
    c.hidden = !panel.conflitos.length;
    c.replaceChildren(el('strong', 'Conflitos para decidir'), ...panel.conflitos.map((t) => el('p', t)));
    const r = panel.roteiro;
    $('routeTotals').replaceChildren(
      total('transferências', r.transferencias),
      total('cadastros novos', r.cadastros),
      total('substituições', r.substituicoes),
      total('estado alterado', r.estados),
      total('não encontrados', r.naoEncontrados),
      total('reencontrados', r.reencontrados),
      total('a verificar', r.semCadastro + panel.conflitos.length),
    );
    $('routeXlsx').href = `/api/inventarios/${open.id}/roteiro.xlsx`;
    $('routePdf').href = `/api/inventarios/${open.id}/roteiro.pdf`;
  }
  const inventories = panel.inventarios;
  for (const select of [$('cmpA'), $('cmpB')]) {
    const keep = select.value;
    select.replaceChildren(...inventories.map((i) => option(i.id, `${i.nome}${i.encerrado ? '' : ' (aberto)'}`)));
    if (inventories.some((i) => i.id === keep)) select.value = keep;
  }
  if (!$('cmpA').value && inventories[1]) $('cmpA').value = inventories[1].id;
}

$('compare').onclick = async () => {
  const out = $('comparison');
  if (!$('cmpA').value || $('cmpA').value === $('cmpB').value)
    return void out.replaceChildren(el('p', 'Escolha dois inventários diferentes.', 'error'));
  const diff = await api(`/api/comparar?a=${$('cmpA').value}&b=${$('cmpB').value}`);
  const group = (title, list) => {
    const box = el('div');
    box.append(el('h3', `${title} (${list.length})`));
    const ul = el('ul');
    for (const b of list.slice(0, 50)) ul.append(el('li', `${b.placa} · ${b.descricao}`));
    box.append(ul);
    if (list.length > 50) box.append(el('p', `…e mais ${list.length - 50}.`, 'muted'));
    return box;
  };
  out.replaceChildren(
    group('Recuperados (estavam sumidos)', diff.detalhe.recuperados),
    group('Sumiram (estavam achados)', diff.detalhe.sumiram),
    group('Mudaram de unidade', diff.detalhe.mudaram),
  );
};

$('phoneFile').onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    await post('/api/importar-arquivo', JSON.parse(await file.text()));
    $('phoneFileResult').textContent = 'Arquivo recebido.';
    await refresh();
  } catch (error) {
    $('phoneFileResult').textContent = `Não foi possível receber: ${error.message}`;
  }
  event.target.value = '';
};

await refresh();
setInterval(() => refresh().catch(() => {}), 5000);
