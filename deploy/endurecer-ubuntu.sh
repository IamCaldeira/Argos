#!/bin/sh
# Endurece um Ubuntu Server 22.04/24.04 para hospedar o Argos. Rode como root (sudo), uma vez:
#   sudo sh deploy/endurecer-ubuntu.sh
#
# O que faz:
#   1. Atualizações de segurança automáticas (com reinício às 4h30, se o pacote pedir).
#   2. Firewall: entra só SSH (22) e o site (80/443). Todo o resto fechado.
#   3. SSH só por chave: sem senha e sem login direto como root (só se sua chave já estiver instalada).
#   4. fail2ban: bloqueia IPs que erram o SSH repetidamente.
# Observação: o Docker publica só as portas 80 e 443 (Caddy); o Argos não fica exposto.
set -eu

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode com sudo." >&2
  exit 1
fi
USUARIO="${SUDO_USER:-}"

echo "== 1. Atualizações automáticas =="
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q unattended-upgrades ufw fail2ban
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
cat > /etc/apt/apt.conf.d/52argos-reinicio <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF

echo "== 2. Firewall =="
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "== 3. SSH só por chave =="
CHAVES="/home/${USUARIO}/.ssh/authorized_keys"
if [ -n "$USUARIO" ] && [ -s "$CHAVES" ]; then
  cat > /etc/ssh/sshd_config.d/99-argos.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
MaxAuthTries 3
X11Forwarding no
EOF
  sshd -t
  systemctl reload ssh 2> /dev/null || systemctl reload sshd
  echo "SSH agora só aceita chave. Teste um novo login ANTES de fechar esta sessão."
else
  echo "AVISO: não achei chave SSH em $CHAVES. Senha do SSH continua ligada."
  echo "Instale sua chave (ssh-copy-id) e rode este script de novo."
fi

echo "== 4. fail2ban =="
systemctl enable --now fail2ban

echo
echo "Pronto. Confira: ufw status verbose | fail2ban-client status sshd"
