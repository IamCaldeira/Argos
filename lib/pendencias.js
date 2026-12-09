// O que ficou para verificar depois. Aparece em destaque na tela do computador.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const PENDING = [
  {
    id: 'relatorio-completo',
    dismissable: false,
    title: 'Enviar o relatório completo (geral)',
    detail: 'Até lá, transferências e baixas de bens antigos podem estar desatualizadas.',
  },
  {
    id: 'wifi',
    dismissable: true,
    title: 'Confirmar o Wi-Fi no Departamento',
    detail: 'O celular precisa alcançar o computador pela rede para sincronizar.',
  },
  {
    id: 'placas-reais',
    dismissable: true,
    title: 'Testar a leitura de placas reais com o celular',
    detail: 'Conferir foco, iluminação e velocidade de leitura.',
  },
];

export function createPending(dataDir) {
  const path = join(dataDir, 'pendencias-resolvidas.json');
  const resolved = async () => {
    try {
      return JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  };

  return {
    async list() {
      const done = await resolved();
      return PENDING.filter((p) => !done.includes(p.id));
    },
    canDismiss: (id) => PENDING.some((p) => p.id === id && p.dismissable),
    async resolve(id) {
      await mkdir(dataDir, { recursive: true });
      await writeFile(path, JSON.stringify([...new Set([...(await resolved()), id])]));
    },
  };
}
