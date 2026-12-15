#!/usr/bin/env bash
# install.sh / update.sh — install requirements, build & run the Kependudukan container.
# Same script for first install and later updates:
#   ./install.sh   (or ./update.sh)
#
# It installs whatever the webapp needs but is still missing (on Debian/Ubuntu:
# docker engine + CLI, the compose plugin, buildx, curl), then builds the
# image and starts the container.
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

# SUDO for the privileged steps below (empty when already root).
SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

# --- requirements ---------------------------------------------------------
# Install what the webapp needs but is still missing: docker engine + CLI,
# the compose plugin, buildx (the build workaround below needs it), and curl
# (the readiness check at the end). On Debian/Ubuntu: docker.io + docker-cli
# + docker-compose + docker-buildx. Anything already present is left alone,
# so re-runs are cheap.
if ! command -v docker >/dev/null 2>&1 \
  || ! command -v curl >/dev/null 2>&1 \
  || ! docker compose version >/dev/null 2>&1 \
  || ! docker buildx version >/dev/null 2>&1; then
  echo ">> requirements belum lengkap — install docker + curl + compose dulu"
  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -qq
    # docker.io = daemon; docker-cli = client; docker-compose = the v2
    # plugin (`docker compose` works through it); docker-buildx = the
    # buildx plugin used by the DNS workaround below.
    $SUDO apt-get install -y docker.io docker-cli docker-compose docker-buildx curl
    # Start the daemon: a fresh install leaves it stopped until a restart.
    # WSL's systemd may not auto-start docker.socket's companion service.
    if command -v systemctl >/dev/null 2>&1; then
      $SUDO systemctl enable --now docker >/dev/null 2>&1 || true
    fi
  else
    echo "gagal: tidak ada apt-get — install Docker + curl manual:" >&2
    echo "  https://docs.docker.com/get-docker/" >&2
    exit 1
  fi
fi

# --- preflight -----------------------------------------------------------
command -v docker >/dev/null 2>&1 || {
  echo "docker tidak ditemukan — install Docker dulu (https://docs.docker.com/get-docker/)." >&2
  exit 1
}
# The daemon must be up: a fresh apt install leaves it stopped until a
# restart (or `systemctl start docker`), and every later command fails.
if ! docker info >/dev/null 2>&1; then
  echo ">> docker daemon belum jalan — coba start"
  if command -v systemctl >/dev/null 2>&1; then
    $SUDO systemctl start docker >/dev/null 2>&1 || \
      $SUDO service docker start >/dev/null 2>&1 || true
  fi
  docker info >/dev/null 2>&1 || {
    echo "docker daemon tidak merespons — cek: sudo systemctl status docker" >&2
    exit 1
  }
fi
# `docker compose` (plugin) first; fall back to the standalone binary.
if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif docker-compose version >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  echo "docker compose tidak tersedia." >&2
  exit 1
fi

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