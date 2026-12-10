#!/usr/bin/env bash
# Builds and releases a git ref on this server (no Docker).
#
#   deploy/deploy.sh [ref]        # ref = branch, tag or commit SHA (default: main)
#   deploy/deploy.sh rollback     # points `current` back to the previous release
#
# Run as root (e.g. via `aws ssm send-command` or `sudo`). Build steps run as $APP_USER.
# Layout: $APP_DIR/releases/<timestamp>-<sha>, $APP_DIR/current → active release,
#         $APP_DIR/shared/.env (from render-env.sh), $APP_DIR/shared/deploy.conf (REPO_URL).
#
# Note: migrations run before the switch and are NOT undone by a rollback — keep them
# backwards compatible with the previous release (expand → deploy → contract).
set -euo pipefail

APP_USER="${APP_USER:-psicho}"
APP_DIR="${APP_DIR:-/opt/psichogestao}"
SERVICE=psichogestao-api
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/v1/health}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"

[ "$(id -u)" -eq 0 ] || { echo "Rode como root (sudo)." >&2; exit 1; }
cd "$APP_DIR"

as_app() { sudo -u "$APP_USER" -H env COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true "$@"; }
log() { printf '\n==> %s\n' "$*"; }

healthy() {
  for _ in $(seq 1 30); do
    curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

activate() {
  ln -sfn "$1" "$APP_DIR/current.tmp"
  mv -T "$APP_DIR/current.tmp" "$APP_DIR/current"   # atomic switch
  systemctl restart "$SERVICE"
}

current_release() { readlink -e "$APP_DIR/current" 2>/dev/null || true; }

# Release dirs are named <timestamp>-<sha>, so name order = deploy order.
releases() { find "$APP_DIR/releases" -mindepth 1 -maxdepth 1 -type d ! -name '.*' | sort; }

# The release deployed right before the active one.
previous_release() {
  local cur
  cur="$(current_release)"
  releases | awk -v cur="$cur" '$0 == cur { print prev; exit } { prev = $0 }'
}

if [ "${1:-}" = "rollback" ]; then
  prev="$(previous_release)"
  [ -n "$prev" ] || { echo "Nenhuma release anterior." >&2; exit 1; }
  log "Rollback para $(basename "$prev")"
  activate "$prev"
  healthy || { echo "Rollback subiu mas o health check falhou: journalctl -u $SERVICE" >&2; exit 1; }
  echo "OK"
  exit 0
fi

REF="${1:-main}"
[ -f shared/.env ] || { echo "shared/.env não existe — rode deploy/render-env.sh antes." >&2; exit 1; }
# shellcheck source=/dev/null
. shared/deploy.conf
: "${REPO_URL:?REPO_URL ausente em shared/deploy.conf}"

STAGE="$APP_DIR/releases/.incoming-$$"
trap 'rm -rf "$STAGE"' EXIT

log "Baixando $REF"
as_app git init -q "$STAGE"
as_app git -C "$STAGE" remote add origin "$REPO_URL"
as_app git -C "$STAGE" fetch -q --depth 1 origin "$REF"
as_app git -C "$STAGE" checkout -q FETCH_HEAD
SHA="$(git -C "$STAGE" rev-parse --short HEAD)"
REL="$APP_DIR/releases/$(date +%Y%m%d-%H%M%S)-$SHA"
mv "$STAGE" "$REL"
trap 'echo "Deploy falhou; release incompleta em $REL" >&2' ERR
trap - EXIT
cd "$REL"
rm -rf .git
ln -s "$APP_DIR/shared/.env" .env   # prisma.config.ts and ConfigModule read ./.env

log "Instalando dependências"
as_app pnpm install --frozen-lockfile   # postinstall → prisma generate

log "Build"
as_app pnpm build

log "Migrations"
as_app pnpm db:deploy

log "Removendo devDependencies"
as_app pnpm prune --prod --ignore-scripts

log "Ativando $(basename "$REL")"
prev="$(current_release)"
activate "$REL"

if ! healthy; then
  echo "Health check falhou. Últimos logs:" >&2
  journalctl -u "$SERVICE" -n 50 --no-pager >&2 || true
  if [ -n "$prev" ]; then
    echo "Voltando para $(basename "$prev")" >&2
    activate "$prev"
  fi
  exit 1
fi

log "Limpando releases antigas (mantém $KEEP_RELEASES)"
releases | { grep -vxF "$REL" || true; } | head -n -"$((KEEP_RELEASES - 1))" | xargs -r rm -rf

echo "Deploy de $SHA concluído."
