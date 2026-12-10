#!/bin/sh
# Testa de verdade a restauração: baixa a cópia mais recente do backup externo para um volume
# temporário e confere se o banco abre, está íntegro e tem dados. Rode uma vez por mês.
#   sh deploy/testar-restauracao.sh
set -eu
cd "$(dirname "$0")/.."
VOLUME="argos_teste_restauracao_$(date +%s)"
trap 'docker volume rm -f "$VOLUME" > /dev/null' EXIT

echo "1/2 Restaurando a cópia mais recente..."
docker compose run --rm --no-deps --entrypoint restic -v "$VOLUME:/restaurado" copias \
  restore latest --tag argos --target /restaurado

echo "2/2 Conferindo o banco restaurado..."
docker compose run --rm --no-deps --entrypoint node -v "$VOLUME:/restaurado:ro" argos \
  scripts/verificar-copia.mjs /restaurado/dados

echo "Restauração testada com sucesso."
