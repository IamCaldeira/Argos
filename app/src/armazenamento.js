// Guarda tudo no IndexedDB do aplicativo: a base é grande demais para o localStorage.
let aberto;
const abrir = () =>
  (aberto ??= new Promise((ok, falha) => {
    const pedido = indexedDB.open('argos', 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore('kv');
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(pedido.error);
  }));

const operar = async (modo, fn) => {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction('kv', modo);
    const r = fn(t.objectStore('kv'));
    t.oncomplete = () => ok(r?.result);
    t.onerror = () => falha(t.error);
  });
};

export const ler = async (chave, padrao = null) => (await operar('readonly', (s) => s.get(chave))) ?? padrao;
export const gravar = (chave, valor) => operar('readwrite', (s) => s.put(valor, chave));
export const apagar = (chave) => operar('readwrite', (s) => s.delete(chave));
