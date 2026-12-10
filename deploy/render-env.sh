#!/usr/bin/env bash
# Builds /opt/psichogestao/shared/.env from SSM Parameter Store.
#
# Every parameter under $SSM_PREFIX becomes one variable named after the last path
# segment, e.g. /psichogestao/prod/JWT_ACCESS_SECRET → JWT_ACCESS_SECRET=...
# Store secrets as SecureString. The EC2 instance role needs ssm:GetParametersByPath
# on that path (and kms:Decrypt on the key, if not the default aws/ssm key).
#
# Usage (as root): deploy/render-env.sh [ssm-prefix]
set -euo pipefail

SSM_PREFIX="${1:-${SSM_PREFIX:-/psichogestao/prod}}"
APP_DIR="${APP_DIR:-/opt/psichogestao}"
ENV_FILE="$APP_DIR/shared/.env"
APP_USER="${APP_USER:-psicho}"

command -v aws >/dev/null || { echo "aws cli não encontrado" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq não encontrado" >&2; exit 1; }

tmp="$(mktemp "$APP_DIR/shared/.env.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
chmod 600 "$tmp"

{
  echo "# Gerado por render-env.sh a partir de $SSM_PREFIX em $(date -u +%FT%TZ). Não edite à mão."
  aws ssm get-parameters-by-path \
    --path "$SSM_PREFIX" --recursive --with-decryption \
    --query 'Parameters[].[Name,Value]' --output json |
    # Double-quoted values work for both systemd EnvironmentFile and dotenv.
    jq -r '.[] | (.[0] | split("/") | last) + "=\"" + (.[1] | gsub("\\\\"; "\\\\") | gsub("\""; "\\\"")) + "\""'
} >"$tmp"

count="$(grep -c '^[A-Z_][A-Z0-9_]*=' "$tmp" || true)"
if [ "$count" -eq 0 ]; then
  echo "Nenhum parâmetro encontrado em $SSM_PREFIX — .env não alterado." >&2
  exit 1
fi

chown "$APP_USER:$APP_USER" "$tmp"
mv "$tmp" "$ENV_FILE"
trap - EXIT
echo "$ENV_FILE atualizado com $count variáveis."
