// Tela de login: entrar (com o código de verificação, se houver), trocar a senha provisória
// e ativar a verificação em duas etapas. O primeiro administrador é criado no servidor.
const $ = (id) => document.getElementById(id);

async function api(url, corpo) {
  let res;
  try {
    res = await fetch(url, {
      method: corpo ? 'POST' : 'GET',
      headers: corpo ? { 'content-type': 'application/json' } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new Error('Não consegui falar com o Argos. Confira sua conexão.');
  }
  const dados = await res.json().catch(() => ({ error: 'Resposta inválida do Argos.' }));
  if (!res.ok) throw new Error(dados.error);
  return dados;
}

function mostrar(form) {
  for (const f of document.querySelectorAll('form')) f.hidden = f !== form;
  form.querySelector('input:not([type=checkbox])')?.focus();
}

// Trava o botão enquanto envia e mostra o erro dentro do próprio formulário.
function aoEnviar(form, acao) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = form.querySelector('.erro-entrar');
    const botao = form.querySelector('button[type=submit]');
    if (erro) erro.hidden = true;
    botao.disabled = true;
    try {
      await acao(Object.fromEntries(new FormData(form)));
    } catch (err) {
      if (!erro) throw err;
      erro.textContent = err.message;
      erro.hidden = false;
    } finally {
      botao.disabled = false;
    }
  });
}

const conferirRepetida = (a, b) => {
  if (a !== b) throw new Error('As duas senhas não são iguais.');
};

async function prepararDoisFatores(usuario) {
  $('motivo2fa').textContent = usuario.configurar2fa
    ? 'Administradores precisam de um código do celular, além da senha, para entrar. Configure agora.'
    : 'Além da senha, o Argos vai pedir um código que muda a cada 30 segundos no seu celular.';
  const { segredo, qr } = await api('/api/sessao/2fa/iniciar', {});
  $('qr2fa').src = qr;
  $('segredo2fa').textContent = segredo.replace(/(.{4})/g, '$1 ').trim();
  $('form2fa').reset();
  mostrar($('form2fa'));
}

async function seguir() {
  const { usuario } = await api('/api/sessao');
  if (!usuario) return mostrar($('formEntrar'));
  if (usuario.trocarSenha) {
    $('nomeTrocar').textContent = usuario.nome;
    return mostrar($('formTrocar'));
  }
  if (usuario.configurar2fa || (location.hash === '#2fa' && !usuario.doisFatores)) return prepararDoisFatores(usuario);
  location.replace('/');
}

aoEnviar($('formEntrar'), async ({ login, senha, codigo }) => {
  const r = await api('/api/sessao/entrar', { login, senha, codigo });
  if (r.etapa === 'codigo') {
    $('campoCodigo').hidden = false;
    $('campoCodigo').querySelector('input').required = true;
    $('campoCodigo').querySelector('input').focus();
    return;
  }
  await seguir();
});
aoEnviar($('formTrocar'), async ({ atual, nova, repetir }) => {
  conferirRepetida(nova, repetir);
  await api('/api/sessao/senha', { atual, nova });
  await seguir();
});
aoEnviar($('form2fa'), async ({ codigo }) => {
  const { codigosRecuperacao } = await api('/api/sessao/2fa/ativar', { codigo });
  $('listaRecuperacao').replaceChildren(
    ...codigosRecuperacao.map((c) => Object.assign(document.createElement('li'), { textContent: c })),
  );
  $('copiarRecuperacao').onclick = async () => {
    await navigator.clipboard?.writeText(codigosRecuperacao.join('\n'));
    $('copiarRecuperacao').textContent = 'Copiados';
  };
  history.replaceState(null, '', '/entrar');
  mostrar($('formRecuperacao'));
});
aoEnviar($('formRecuperacao'), async () => {
  await seguir();
});
for (const b of document.querySelectorAll('[data-sair]')) {
  b.onclick = async () => {
    await api('/api/sessao/sair', {});
    history.replaceState(null, '', '/entrar');
    await seguir();
  };
}

seguir().catch((e) => {
  mostrar($('formEntrar'));
  const erro = $('formEntrar').querySelector('.erro-entrar');
  erro.textContent = e.message;
  erro.hidden = false;
});
