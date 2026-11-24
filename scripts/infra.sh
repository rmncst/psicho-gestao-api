#!/usr/bin/env bash
# Runs Postgres and Redis as standalone Docker containers (no docker compose needed).
#
# Health/readiness is decided purely by talking to the TCP ports (Postgres SSLRequest
# handshake, Redis PING). Docker is only invoked when something has to be created,
# started or stopped — if the ports already answer, `up` does nothing.
#
# Usage: scripts/infra.sh up|down|status|logs <pg|redis>|psql|redis-cli|reset
set -euo pipefail

HOST="${INFRA_HOST:-127.0.0.1}"

PG_CONTAINER="${PG_CONTAINER:-psicho-postgres}"
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"
PG_PORT="${PG_PORT:-5432}"
PG_USER="${PG_USER:-psicho}"
PG_PASSWORD="${PG_PASSWORD:-psicho}"
PG_DB="${PG_DB:-psichogestao}"
PG_VOLUME="${PG_VOLUME:-psicho-pgdata}"

REDIS_CONTAINER="${REDIS_CONTAINER:-psicho-redis}"
REDIS_IMAGE="${REDIS_IMAGE:-redis:7-alpine}"
REDIS_PORT="${REDIS_PORT:-6379}"
REDIS_VOLUME="${REDIS_VOLUME:-psicho-redisdata}"

WAIT_SECONDS="${WAIT_SECONDS:-30}"

# ---------- TCP probes (no docker involved) ----------

# Postgres: send an SSLRequest; a live server replies with a single byte 'S' or 'N'.
# (A bare "port is open" check is not enough: Docker's port proxy accepts connections
# before the server inside the container is listening.)
pg_ready() {
  timeout 3 bash -c '
    exec 3<>"/dev/tcp/$0/$1" || exit 1
    printf "\x00\x00\x00\x08\x04\xd2\x16\x2f" >&3
    IFS= read -r -n1 -t2 resp <&3 || exit 1
    [ "$resp" = "N" ] || [ "$resp" = "S" ]
  ' "$HOST" "$PG_PORT" 2>/dev/null
}

# Redis: inline PING, expect +PONG.
redis_ready() {
  timeout 3 bash -c '
    exec 3<>"/dev/tcp/$0/$1" || exit 1
    printf "PING\r\n" >&3
    IFS= read -r -t2 resp <&3 || exit 1
    [ "${resp%$'"'"'\r'"'"'}" = "+PONG" ]
  ' "$HOST" "$REDIS_PORT" 2>/dev/null
}

wait_for() {
  local label="$1" probe="$2"
  printf "Waiting for %s" "$label"
  for _ in $(seq 1 "$WAIT_SECONDS"); do
    if "$probe"; then echo " ready"; return 0; fi
    printf "."; sleep 1
  done
  echo " timeout" >&2; return 1
}

# ---------- docker (only when we must act on containers) ----------

ensure_docker() {
  if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    echo "Docker is needed for this action but isn't reachable from this shell." >&2
    echo "Start Docker Desktop (enable WSL integration) or the docker service." >&2
    exit 1
  fi
}

start_or_create() {
  local name="$1"; shift
  ensure_docker
  if docker container inspect "$name" >/dev/null 2>&1; then
    docker start "$name" >/dev/null && echo "$name: started"
  else
    docker run -d --name "$name" --restart unless-stopped "$@" >/dev/null && echo "$name: created"
  fi
}

# ---------- commands ----------

up() {
  if pg_ready; then
    echo "postgres: already answering on $HOST:$PG_PORT"
  else
    start_or_create "$PG_CONTAINER" \
      -e POSTGRES_USER="$PG_USER" -e POSTGRES_PASSWORD="$PG_PASSWORD" -e POSTGRES_DB="$PG_DB" \
      -p "$PG_PORT:5432" -v "$PG_VOLUME:/var/lib/postgresql/data" \
      "$PG_IMAGE"
  fi

  if redis_ready; then
    echo "redis: already answering on $HOST:$REDIS_PORT"
  else
    start_or_create "$REDIS_CONTAINER" \
      -p "$REDIS_PORT:6379" -v "$REDIS_VOLUME:/data" \
      "$REDIS_IMAGE" redis-server --appendonly yes
  fi

  wait_for "Postgres ($HOST:$PG_PORT)" pg_ready
  wait_for "Redis ($HOST:$REDIS_PORT)" redis_ready
  echo
  echo "DATABASE_URL=postgresql://$PG_USER:$PG_PASSWORD@localhost:$PG_PORT/$PG_DB?schema=public"
  echo "REDIS_URL=redis://localhost:$REDIS_PORT"
}

status() {
  local rc=0
  if pg_ready;    then echo "postgres  $HOST:$PG_PORT     up";   else echo "postgres  $HOST:$PG_PORT     down"; rc=1; fi
  if redis_ready; then echo "redis     $HOST:$REDIS_PORT     up"; else echo "redis     $HOST:$REDIS_PORT     down"; rc=1; fi
  return $rc
}

down() {
  ensure_docker
  for c in "$PG_CONTAINER" "$REDIS_CONTAINER"; do
    if docker stop "$c" >/dev/null 2>&1; then echo "$c: stopped"; else echo "$c: not running"; fi
  done
}

reset() {
  ensure_docker
  docker rm -f "$PG_CONTAINER" "$REDIS_CONTAINER" >/dev/null 2>&1 || true
  docker volume rm "$PG_VOLUME" "$REDIS_VOLUME" >/dev/null 2>&1 || true
  echo "Containers and volumes removed (all local data wiped)."
}

# Shells prefer host clients over TCP; fall back to docker exec only if not installed.
pg_shell() {
  if command -v psql >/dev/null 2>&1; then
    PGPASSWORD="$PG_PASSWORD" exec psql -h "$HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB"
  fi
  ensure_docker; exec docker exec -it "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB"
}

redis_shell() {
  if command -v redis-cli >/dev/null 2>&1; then
    exec redis-cli -h "$HOST" -p "$REDIS_PORT"
  fi
  ensure_docker; exec docker exec -it "$REDIS_CONTAINER" redis-cli
}

case "${1:-}" in
  up)        up ;;
  down)      down ;;
  reset)     reset ;;
  status)    status ;;
  psql)      pg_shell ;;
  redis-cli) redis_shell ;;
  logs)
    ensure_docker
    case "${2:-pg}" in
      pg|postgres) docker logs -f "$PG_CONTAINER" ;;
      redis)       docker logs -f "$REDIS_CONTAINER" ;;
      *) echo "logs target must be pg or redis" >&2; exit 1 ;;
    esac ;;
  *) echo "Usage: $0 up|down|status|logs <pg|redis>|psql|redis-cli|reset" >&2; exit 1 ;;
esac
