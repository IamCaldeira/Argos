// Do texto lido na placa (OCR) aos números de placa prováveis.
// O OCR devolve linhas como "PATRIMÔNIO", "PMC 012.345" ou "0I2345"; daqui saem os candidatos,
// primeiro os que existem na base, depois os mais longos.
import { normalizar } from '../../comum/regras.js';

// Letras que o OCR confunde com algarismos, trocadas só em trechos que são quase todos números.
const PARECE_NUMERO = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', Z: '2', S: '5', B: '8', G: '6', T: '7' };

function corrigir(trecho) {
  const letras = trecho.replace(/\d/g, '').length;
  if (letras === 0 || letras > Math.max(1, trecho.length / 4)) return trecho;
  return [...trecho].map((c) => PARECE_NUMERO[c] ?? c).join('');
}

// linhas: textos do OCR. existe(placa normalizada): true se a placa está na base.
export function candidatosDePlaca(linhas, existe = () => false) {
  const vistos = new Map();
  const juntar = (texto) => {
    const placa = normalizar(texto);
    if (placa.length < 3 || placa.length > 20 || !/\d/.test(placa) || vistos.has(placa)) return;
    vistos.set(placa, { placa, naBase: Boolean(existe(placa)) });
  };
  for (const linha of linhas) {
    const maiusculas = String(linha ?? '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    // Separadores no meio do número ("012.345", "01 23 45") somem.
    const colado = maiusculas.replace(/(?<=[\dOQDILZSBGT|])[\s.\-/]+(?=[\dOQDILZSBGT|])/g, '');
    for (const trecho of colado.match(/[A-Z0-9|]+/g) ?? []) {
      const corrigido = corrigir(trecho);
      juntar(corrigido);
      // Prefixo grudado ("PMC012345"): também o número sozinho.
      for (const numero of corrigido.match(/\d{3,}/g) ?? []) juntar(numero);
    }
  }
  return [...vistos.values()].sort(
    (a, b) =>
      Number(b.naBase) - Number(a.naBase) ||
      Number(/^\d+$/.test(b.placa)) - Number(/^\d+$/.test(a.placa)) ||
      b.placa.length - a.placa.length,
  );
}
