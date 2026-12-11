// PIN de bloqueio do aplicativo. Guarda só o resumo (PBKDF2 com sal), nunca o PIN.
const VOLTAS = 150_000;
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (texto) => Uint8Array.from(texto.match(/../g), (h) => parseInt(h, 16));

export const PIN_VALIDO = /^\d{4,8}$/;

async function derivar(pin, sal) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: VOLTAS }, chave, 256));
}

export async function criarPin(pin) {
  if (!PIN_VALIDO.test(pin)) throw new Error('O PIN deve ter de 4 a 8 números.');
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { sal: hex(sal), resumo: await derivar(pin, sal) };
}

export async function conferirPin(pin, guardado) {
  if (!guardado || !PIN_VALIDO.test(pin)) return false;
  const resumo = await derivar(pin, bytes(guardado.sal));
  let diferenca = resumo.length ^ guardado.resumo.length;
  for (let i = 0; i < resumo.length; i++) diferenca |= resumo.charCodeAt(i) ^ (guardado.resumo.charCodeAt(i) || 0);
  return diferenca === 0;
}

// Depois de errar várias vezes, espera cada vez mais (30 s, 1 min, 2 min… até 15 min).
export function esperaAposErros(erros) {
  if (erros < 5) return 0;
  return Math.min(15 * 60_000, 30_000 * 2 ** (erros - 5));
}
