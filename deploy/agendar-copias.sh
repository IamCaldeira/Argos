#!/bin/sh
# Agenda o backup diário dentro do contêiner do restic e mantém o contêiner vivo.
set -eu
mkdir -p /etc/crontabs
echo "${COPIAS_HORARIO:-0 3 * * *} /bin/sh /scripts/copias.sh >> /proc/1/fd/1 2>&1" > /etc/crontabs/root
echo "Backup agendado: ${COPIAS_HORARIO:-0 3 * * *} (America/Sao_Paulo) para ${RESTIC_REPOSITORY}"
exec crond -f -l 8
