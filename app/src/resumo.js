// Resumo do dia da dupla: o que este celular registrou desde a meia-noite.
import { classificar } from '../../comum/regras.js';

export const inicioDoDia = (agora = new Date()) =>
  new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();

// Quando o registro foi feito (a leitura guarda lidoEm; o ts muda se o estado for informado depois).
const quando = (r) => r.lidoEm ?? r.ts;

export function resumoDoDia(registros, { indice, aparelho, desde = inicioDoDia(), locais = new Map() }) {
  const doDia = Object.values(registros).filter((r) => r.aparelho === aparelho && !r.removido && quando(r) >= desde);
  const leituras = doDia.filter((r) => r.tipo === 'leitura');
  const cadastros = doDia.filter((r) => r.tipo === 'cadastro');
  const conta = { conferidos: 0, outraUnidade: 0, semCadastro: 0, outros: 0 };
  const unidades = new Map();
  const daUnidade = (codigo) => {
    if (!unidades.has(codigo))
      unidades.set(codigo, { codigo, nome: locais.get(codigo)?.nome ?? '', leituras: 0, cadastros: 0, situacao: '' });
    return unidades.get(codigo);
  };
  for (const r of leituras) {
    const { situacao } = classificar(indice, registros, r.unidade, r.placa);
    if (situacao === 'conferido' || situacao === 'reencontrado') conta.conferidos++;
    else if (situacao === 'outra-unidade') conta.outraUnidade++;
    else if (situacao === 'sem-cadastro') conta.semCadastro++;
    else conta.outros++;
    daUnidade(r.unidade).leituras++;
  }
  for (const r of cadastros) daUnidade(r.unidade).cadastros++;
  for (const r of doDia.filter((x) => x.tipo === 'unidade')) daUnidade(r.unidade).situacao = r.situacao;
  const primeiro = Math.min(...doDia.map(quando));
  const ultimo = Math.max(...doDia.map(quando));
  return {
    leituras: leituras.length,
    ...conta,
    novos: cadastros.filter((r) => !r.codigoAntigo).length,
    substituidas: cadastros.filter((r) => r.codigoAntigo).length,
    estados: leituras.filter((r) => r.estado).length,
    fotos: doDia.filter((r) => r.temFoto).length,
    digitadas: leituras.filter((r) => r.manual).length,
    concluidas: doDia.filter((r) => r.tipo === 'unidade' && ['concluida', 'parte'].includes(r.situacao)).length,
    unidades: [...unidades.values()].sort((a, b) => b.leituras + b.cadastros - (a.leituras + a.cadastros)),
    inicio: doDia.length ? primeiro : null,
    fim: doDia.length ? ultimo : null,
  };
}
