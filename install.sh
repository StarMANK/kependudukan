#!/usr/bin/env bash
# install.sh / update.sh — build & run the Kependudukan container.
# Same script for first install and later updates:
#   ./install.sh   (or ./update.sh)
#
# Flags:
#   --clean          drop the data volume first (DESTRUCTIVE: db + backups
#                    gone, re-seeds from the repo's data/ on next start)
#   --password PASS  set the admin password explicitly (skips the prompt)
#
# On first install the script asks for the admin password (Enter = default
# "desa") and stores it in .env so future runs stay quiet.
set -euo pipefail

cd "$(dirname "$0")"

# --- preflight -----------------------------------------------------------
command -v docker >/dev/null 2>&1 || {
  echo "docker tidak ditemukan — install Docker dulu (https://docs.docker.com/get-docker/)." >&2
  exit 1
}
docker compose version >/dev/null 2>&1 || docker-compose version >/dev/null 2>&1 || {
  echo "docker compose tidak tersedia." >&2
  exit 1
}

COMPOSE="docker compose"
docker compose version >/dev/null 2>&1 || COMPOSE="docker-compose"

# --- flags ---------------------------------------------------------------
CLEAN=0
PASSWORD_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --clean) CLEAN=1; shift ;;
    --password) PASSWORD_ARG="${2:-}"; shift 2 ;;
    --password=*) PASSWORD_ARG="${1#--password=}"; shift ;;
    *) echo "Flag tidak dikenal: $1 (pakai --clean atau --password PASS)" >&2; exit 1 ;;
  esac
done

# --- admin password ------------------------------------------------------
# The password is only used on the FIRST start (when the users table is
# empty). We ask once, store it in .env, and reuse it afterwards.
if [ -n "$PASSWORD_ARG" ]; then
  ADMIN_PASSWORD="$PASSWORD_ARG"
elif [ -f .env ] && grep -q '^ADMIN_PASSWORD=' .env; then
  ADMIN_PASSWORD="$(grep '^ADMIN_PASSWORD=' .env | cut -d= -f2-)"
  echo ">> memakai ADMIN_PASSWORD dari .env"
else
  echo -n ">> Password admin (Enter = 'desa'): "
  # Read from the terminal even when the script itself is piped.
  if [ -e /dev/tty ]; then
    read -r REPLY < /dev/tty || REPLY=""
  else
    read -r REPLY || REPLY=""
  fi
  ADMIN_PASSWORD="${REPLY:-desa}"
  printf 'ADMIN_PASSWORD=%s\n' "$ADMIN_PASSWORD" > .env
  echo ">> disimpan ke .env (jalan lagi tidak akan ditanya lagi)"
fi
export ADMIN_PASSWORD

if [ "$CLEAN" = 1 ]; then
  echo ">> --clean: menghapus volume kependudukan-data (db + backup ikut hilang)"
  $COMPOSE down -v
fi

# --- buildx DNS workaround ----------------------------------------------
# The default buildkit driver can't resolve deb.debian.org during
# `apt-get` (needed for native better-sqlite3). If a host-networked
# docker-container builder already exists, use it; create one on first run.
if ! docker buildx inspect hostnet >/dev/null 2>&1; then
  echo ">> membuat buildx builder 'hostnet' (workaround DNS buildkit)"
  docker buildx create --name hostnet --driver docker-container --driver-opt network=host >/dev/null
fi
docker buildx use hostnet >/dev/null

# --- build & start -------------------------------------------------------
echo ">> build image + start container"
$COMPOSE up -d --build

# --- wait for readiness ---------------------------------------------------
echo -n ">> menunggu container siap"
for _ in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:8000/login 2>/dev/null || echo 000)
  if [ "$code" = "200" ]; then
    echo " OK (HTTP 200)"
    echo ""
    echo "Selesai. Buka http://localhost:8000 — login: admin / ${ADMIN_PASSWORD}"
    echo "Cek log:  $COMPOSE logs web --tail 20"
    exit 0
  fi
  echo -n "."
  sleep 2
done

echo ""
echo "Container belum merespons dalam 60 detik. Cek: $COMPOSE logs web" >&2
exit 1