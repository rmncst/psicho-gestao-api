#!/usr/bin/env bash
# One-time (idempotent) setup of an Ubuntu 24.04 EC2 instance to run the API without Docker:
# Node 22 + pnpm (corepack), Nginx + Certbot, AWS CLI, swap, unattended upgrades,
# the `psicho` system user, /opt/psichogestao layout, the systemd unit and the Nginx site.
#
# Usage (as root, from a checkout of this repo):
#   API_DOMAIN=api.seudominio.com.br REPO_URL=git@github.com:<org>/<repo>.git deploy/provision.sh
#
# The database is Amazon RDS (PostgreSQL 16); nothing database-related is installed here.
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Rode como root (sudo)." >&2; exit 1; }
: "${API_DOMAIN:?defina API_DOMAIN, ex.: api.seudominio.com.br}"
: "${REPO_URL:?defina REPO_URL, ex.: git@github.com:org/repo.git}"

APP_USER=psicho
APP_DIR=/opt/psichogestao
NODE_MAJOR=22
SWAP_SIZE="${SWAP_SIZE:-2G}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd /   # commands below run as $APP_USER, who cannot read the checkout dir (e.g. /root)

log() { printf '\n==> %s\n' "$*"; }

# The unit and the Nginx site are installed from files next to this script, so it must
# run from the repo's deploy/ dir — not as a lone copy (e.g. ~/provision.sh).
for f in "$HERE/psichogestao-api.service" "$HERE/nginx/psichogestao-api.conf"; do
  [ -f "$f" ] || {
    echo "Arquivo não encontrado: $f" >&2
    echo "Rode o script de dentro de um clone do repositório: <clone>/deploy/provision.sh" >&2
    exit 1
  }
done

# pnpm version: the one pinned in package.json when available, else PNPM_SPEC / default.
PNPM_SPEC="${PNPM_SPEC:-}"
if [ -z "$PNPM_SPEC" ] && [ -f "$HERE/../package.json" ]; then
  PNPM_SPEC="$(sed -n 's/.*"packageManager": *"\([^"]*\)".*/\1/p' "$HERE/../package.json")"
fi
PNPM_SPEC="${PNPM_SPEC:-pnpm@10.21.0}"

log "Pacotes do sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y ca-certificates curl gnupg git jq unzip build-essential \
  nginx certbot python3-certbot-nginx unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

log "Swap ($SWAP_SIZE) — o build do Nest/pnpm passa de 2 GB de RAM"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l "$SWAP_SIZE" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

log "Node.js $NODE_MAJOR"
if ! node -v 2>/dev/null | grep -q "^v$NODE_MAJOR\."; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
corepack enable

log "AWS CLI v2"
if ! command -v aws >/dev/null; then
  arch="$(uname -m)"   # x86_64 | aarch64
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-${arch}.zip" -o "$tmp/awscliv2.zip"
  unzip -q "$tmp/awscliv2.zip" -d "$tmp"
  "$tmp/aws/install"
  rm -rf "$tmp"
fi

log "Usuário $APP_USER e diretórios"
id "$APP_USER" >/dev/null 2>&1 ||
  useradd --system --create-home --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$APP_DIR" "$APP_DIR/releases" "$APP_DIR/shared"
install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$APP_DIR/.ssh"

# Config read by deploy.sh.
cat >"$APP_DIR/shared/deploy.conf" <<EOF
REPO_URL=$REPO_URL
EOF
chown "$APP_USER:$APP_USER" "$APP_DIR/shared/deploy.conf"

# Deploy key (read-only) so the server can clone the repo.
if [ ! -f "$APP_DIR/.ssh/id_ed25519" ]; then
  sudo -u "$APP_USER" ssh-keygen -t ed25519 -N '' -C "psichogestao-deploy@$(hostname)" -f "$APP_DIR/.ssh/id_ed25519" >/dev/null
fi
sudo -u "$APP_USER" bash -c "ssh-keyscan -t ed25519 github.com >>'$APP_DIR/.ssh/known_hosts' 2>/dev/null; sort -u -o '$APP_DIR/.ssh/known_hosts' '$APP_DIR/.ssh/known_hosts'"

# Pre-fetch pnpm so deploys don't prompt for the download.
log "pnpm ($PNPM_SPEC)"
sudo -u "$APP_USER" -H env COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack prepare "$PNPM_SPEC" --activate

log "Serviço systemd"
install -m 644 "$HERE/psichogestao-api.service" /etc/systemd/system/psichogestao-api.service
systemctl daemon-reload
systemctl enable psichogestao-api   # started by the first deploy

log "Nginx"
sed "s/__API_DOMAIN__/$API_DOMAIN/g" "$HERE/nginx/psichogestao-api.conf" \
  >/etc/nginx/sites-available/psichogestao-api
ln -sfn /etc/nginx/sites-available/psichogestao-api /etc/nginx/sites-enabled/psichogestao-api
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

log "Pronto. Próximos passos:"
cat <<EOF
  1. Adicione esta deploy key (somente leitura) ao repositório no GitHub:
     $(cat "$APP_DIR/.ssh/id_ed25519.pub")
  2. Cadastre os parâmetros em SSM (/psichogestao/prod/*) e rode: deploy/render-env.sh
  3. Aponte o DNS de $API_DOMAIN para o Elastic IP e rode:
     certbot --nginx -d $API_DOMAIN --redirect -m <seu-email> --agree-tos -n
  4. Primeiro deploy: deploy/deploy.sh main
EOF
