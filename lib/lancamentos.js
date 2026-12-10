// Itens do roteiro que precisam ser lançados no sistema patrimonial, cada um com uma chave estável.
// A chave inclui o que seria lançado (o destino de uma transferência, o estado novo...): se a vistoria
// mudar depois, o item vira outro e volta a aparecer como pendente, em vez de ficar marcado por engano.
import { normalizar } from '../comum/regras.js';

const onde = (l) => (l ? `${l.reduzido ? `${l.reduzido} · ` : ''}${l.codigo} ${l.nome}` : '');

export const CHAVE = {
  transferencias: (t) => `T|${t.bem.codigo}|${t.para.codigo}`,
  cadastros: (c) => `C|${normalizar(c.placa)}`,
  substituicoes: (s) => `S|${s.bem.codigo}|${normalizar(s.cadastro.placa)}`,
  estados: (e) => `E|${e.bem.codigo}|${e.novo}`,
  naoEncontrados: (n) => `N|${n.bem.codigo}`,
  reencontrados: (r) => `R|${r.bem.codigo}|${r.para.codigo}`,
};

export const TIPOS = [
  { id: 'transferencias', nome: 'Transferências', acao: 'Transferir o bem de unidade' },
  { id: 'cadastros', nome: 'Cadastros novos', acao: 'Cadastrar o bem novo' },
  { id: 'substituicoes', nome: 'Substituições', acao: 'Trocar a placa do bem' },
  { id: 'estados', nome: 'Estado de conservação', acao: 'Alterar o estado de conservação' },
  { id: 'naoEncontrados', nome: 'Não encontrados', acao: 'Mover para "Não encontrados"' },
  { id: 'reencontrados', nome: 'Reencontrados', acao: 'Devolver o bem a uma unidade' },
];

// Uma linha por item, já no formato que a tela mostra.
export function itensDeLancamento(roteiro) {
  const linha = (tipo, x) => {
    const base = { tipo, chave: CHAVE[tipo](x) };
    switch (tipo) {
      case 'transferencias':
        return {
          ...base,
          codigo: x.bem.codigo,
          placa: x.bem.placa,
          descricao: x.bem.descricao,
          de: onde(x.de),
          para: onde(x.para),
        };
      case 'cadastros':
        return {
          ...base,
          codigo: '',
          placa: x.placa,
          descricao: x.descricao,
          para: onde(x.local),
          detalhe: [x.classificacao, x.estado && `Estado ${x.estado}`, x.nf && `NF ${x.nf}`, x.fornecedor]
            .filter(Boolean)
            .join(' · '),
        };
      case 'substituicoes':
        return {
          ...base,
          codigo: x.bem.codigo,
          placa: x.bem.placa,
          descricao: x.cadastro.descricao || x.bem.descricao,
          de: `Placa ${x.bem.placa || '(sem placa)'}`,
          para: `Placa ${x.cadastro.placa}`,
          detalhe: onde(x.unidade),
        };
      case 'estados':
        return {
          ...base,
          codigo: x.bem.codigo,
          placa: x.bem.placa,
          descricao: x.bem.descricao,
          de: x.antigo || '—',
          para: x.novo,
        };
      case 'naoEncontrados':
        return {
          ...base,
          codigo: x.bem.codigo,
          placa: x.bem.placa,
          descricao: x.bem.descricao,
          de: onde(x.bem.localizacao),
          para: x.destino ? onde(x.destino) : 'Local de não encontrados da secretaria',
        };
      case 'reencontrados':
        return {
          ...base,
          codigo: x.bem.codigo,
          placa: x.bem.placa,
          descricao: x.bem.descricao,
          de: onde(x.bem.localizacao),
          para: onde(x.para),
        };
      default:
        return base;
    }
  };
  return TIPOS.flatMap(({ id }) => (roteiro[id] ?? []).map((x) => linha(id, x)));
}

export const quandoLancado = (l) => (l ? `${new Date(l.em).toLocaleDateString('pt-BR')} · ${l.quem}` : '');
