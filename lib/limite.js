// Limite de tentativas por endereço IP (em memória). Complementa o bloqueio por usuário:
// um robô testando muitos logins diferentes a partir do mesmo IP é barrado aqui.
export function criarLimite({ maximo, janelaMs, agora = () => Date.now() }) {
  const tentativas = new Map(); // ip -> [instantes das falhas]

  const recentes = (ip) => {
    const limite = agora() - janelaMs;
    const lista = (tentativas.get(ip) ?? []).filter((t) => t > limite);
    if (lista.length) tentativas.set(ip, lista);
    else tentativas.delete(ip);
    return lista;
  };

  return {
    // Minutos até liberar, ou 0 se pode tentar.
    bloqueado(ip) {
      const lista = recentes(ip);
      if (lista.length < maximo) return 0;
      return Math.max(1, Math.ceil((lista[0] + janelaMs - agora()) / 60_000));
    },
    falhou(ip) {
      tentativas.set(ip, [...recentes(ip), agora()]);
      // Não deixa o mapa crescer sem fim se houver um ataque com muitos IPs.
      if (tentativas.size > 50_000) tentativas.delete(tentativas.keys().next().value);
    },
    limpar(ip) {
      tentativas.delete(ip);
    },
  };
}
