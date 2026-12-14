#!/usr/bin/env bash
# WebP Studio — setup & deploy otomatis di VPS (Ubuntu/Debian).
# Pemakaian (di VPS, dari folder webui):
#   bash deploy.sh            # setup pertama / update
#   bash deploy.sh --reset    # buat ulang .env
set -euo pipefail
cd "$(dirname "$0")"

say()  { printf '\n\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\n\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31m[x]\033[0m %s\n' "$*"; exit 1; }

SUDO=""
[ "$(id -u)" -ne 0 ] && SUDO="sudo"

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  say "Docker belum terpasang, memasang..."
  curl -fsSL https://get.docker.com | $SUDO sh
  [ -n "$SUDO" ] && $SUDO usermod -aG docker "$USER" || true
fi
DOCKER="docker"
docker info >/dev/null 2>&1 || DOCKER="$SUDO docker"
$DOCKER compose version >/dev/null 2>&1 || die "Plugin 'docker compose' tidak ditemukan."

# 2. .env
if [ "${1:-}" = "--reset" ] || [ ! -f .env ]; then
  say "Konfigurasi (.env)"
  read -rp "Domain (kosongkan jika belum punya, akses via IP): " DOMAIN
  read -rp "Username login [tim]: " AUTH_USER
  AUTH_USER=${AUTH_USER:-tim}
  AUTH_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)
  NPROC=$(nproc 2>/dev/null || echo 2)
  {
    echo "# Dibuat oleh deploy.sh — JANGAN commit / share file ini."
    echo "DOMAIN=${DOMAIN}"
    echo "AUTH_USER=${AUTH_USER}"
    echo "AUTH_PASS=${AUTH_PASS}"
    echo "ALLOWED_HOSTS=${DOMAIN}"
    echo "MAX_UPLOAD_MB=50"
    echo "MAX_PROCS=${NPROC}"
    echo "JOB_TTL_MIN=60"
    echo "TIMEOUT_SEC=300"
  } > .env
  chmod 600 .env
  SHOW_PASS=1
fi
set -a; . ./.env; set +a

# 3. Pilih mode
if [ -n "${DOMAIN:-}" ]; then
  COMPOSE="docker-compose.yml"
  URL="https://${DOMAIN}"
  PORTS="80 443"
else
  COMPOSE="docker-compose.nodomain.yml"
  IP=$(curl -fsS4 --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')
  URL="http://${IP}:${PUBLIC_PORT:-80}"
  PORTS="${PUBLIC_PORT:-80}"
  warn "Tanpa domain = tanpa HTTPS. Password terkirim tanpa enkripsi; pakai sementara saja."
fi

# 4. Firewall (jika ufw ada)
if command -v ufw >/dev/null 2>&1; then
  $SUDO ufw allow OpenSSH >/dev/null || true
  for p in $PORTS; do $SUDO ufw allow "$p"/tcp >/dev/null || true; done
  $SUDO ufw --force enable >/dev/null || true
fi

# 5. Build & jalankan
say "Build & jalankan ($COMPOSE) — build pertama ±2–4 menit"
$DOCKER compose -f "$COMPOSE" up -d --build --remove-orphans

# 6. Cek kesehatan
say "Menunggu container sehat..."
for i in $(seq 1 30); do
  st=$($DOCKER inspect -f '{{.State.Health.Status}}' "$($DOCKER compose -f "$COMPOSE" ps -q webp)" 2>/dev/null || echo starting)
  [ "$st" = "healthy" ] && break
  sleep 2
done
[ "$st" = "healthy" ] || { $DOCKER compose -f "$COMPOSE" logs --tail 40 webp; die "Container belum sehat (status: $st)."; }

say "Selesai! Buka: $URL"
echo "    Login   : ${AUTH_USER}"
if [ "${SHOW_PASS:-}" = "1" ]; then
  echo "    Password: ${AUTH_PASS}"
  warn "Simpan password ini di tempat aman & bagikan lewat kanal privat saja. Tersimpan juga di .env"
else
  echo "    Password: lihat file .env"
fi
echo
echo "Perintah harian:"
echo "  $DOCKER compose -f $COMPOSE logs -f webp     # log"
echo "  git pull && bash deploy.sh                   # update"
