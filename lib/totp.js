// Verificação em duas etapas: códigos de 6 dígitos que mudam a cada 30 s (RFC 6238),
// compatíveis com Google Authenticator, Microsoft Authenticator, FreeOTP, Aegis etc.
import { createHmac, randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSO = 30;

export function base32(buffer) {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

export function deBase32(texto) {
  const limpo = String(texto)
    .replace(/[\s=-]/g, '')
    .toUpperCase();
  let bits = 0;
  let valor = 0;
  const saida = [];
  for (const c of limpo) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('Segredo inválido.');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      saida.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(saida);
}

export const novoSegredo = () => base32(randomBytes(20));

export function codigoNoPasso(segredo, passo) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const hmac = createHmac('sha1', deBase32(segredo)).update(contador).digest();
  const deslocamento = hmac[hmac.length - 1] & 15;
  const numero = (hmac.readUInt32BE(deslocamento) & 0x7fffffff) % 1_000_000;
  return String(numero).padStart(6, '0');
}

export const passoAtual = (agora = Date.now()) => Math.floor(agora / 1000 / PASSO);

// Aceita o código do passo atual e de um passo antes ou depois (relógio do celular adiantado ou atrasado).
// Devolve o passo usado, para impedir que o mesmo código seja usado duas vezes; ou null.
export function conferirCodigo(segredo, codigo, { agora = Date.now(), ultimoPasso = -1 } = {}) {
  const c = String(codigo ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const atual = passoAtual(agora);
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (passo > ultimoPasso && codigoNoPasso(segredo, passo) === c) return passo;
  }
  return null;
}

export const uriDoAutenticador = (segredo, login, emissor = 'Argos') =>
  `otpauth://totp/${encodeURIComponent(`${emissor}:${login}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=${PASSO}`;

// Códigos de recuperação: 8 códigos "xxxx-xxxx" de uso único, guardados só como hash.
export function novosCodigosRecuperacao() {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => {
    const b = randomBytes(8);
    const s = [...b].map((x) => letras[x % letras.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
export const hashRecuperacao = (codigo) =>
  createHash('sha256').update(String(codigo).trim().toLowerCase().replace(/\s/g, '')).digest('hex');

// Os segredos ficam cifrados no banco com a chave mestra (ARGOS_CHAVE_MESTRA), fora do banco.
export function cifrar(texto, chave) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  const dados = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), dados.toString('base64')].join(':');
}
export function decifrar(guardado, chave) {
  const [versao, iv, tag, dados] = String(guardado).split(':');
  if (versao !== 'v1') throw new Error('Formato de segredo desconhecido.');
  const d = createDecipheriv('aes-256-gcm', chave, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(dados, 'base64')), d.final()]).toString('utf8');
}
