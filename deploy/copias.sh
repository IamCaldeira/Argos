#!/bin/sh
# Backup do Argos para fora do servidor, cifrado pelo restic (AES-256) antes de sair da máquina.
#
# Leva a pasta de dados inteira (fotos, envios, cópia consistente do banco), MENOS o arquivo vivo
# do banco, que pode estar no meio de uma gravação. O Argos grava a cada 15 min uma cópia consistente
# em /dados/copia-para-backup/argos.db, e é essa que vai para o backup.
#
# Guarda 7 diárias, 5 semanais e 12 mensais. Aos domingos, confere 10% dos dados guardados.
set -eu

avisar() {
  [ -n "${COPIAS_AVISO_URL:-}" ] && wget -q -T 10 -O /dev/null "${COPIAS_AVISO_URL}$1" || true
}
trap 'echo "[copias] FALHOU"; avisar /fail' EXIT

echo "[copias] início $(date '+%Y-%m-%d %H:%M')"
avisar /start

# Cria o repositório na primeira vez.
restic cat config > /dev/null 2>&1 || restic init

restic backup /dados \
  --tag argos \
  --exclude /dados/argos.db \
  --exclude '/dados/argos.db-*' \
  --exclude /dados/chave-mestra.txt

restic forget --tag argos --keep-daily 7 --keep-weekly 5 --keep-monthly 12 --prune

if [ "$(date +%u)" = "7" ]; then
  restic check --read-data-subset=10%
fi

trap - EXIT
echo "[copias] concluído $(date '+%Y-%m-%d %H:%M')"
avisar ""
