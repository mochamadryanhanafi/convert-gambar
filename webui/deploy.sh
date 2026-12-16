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
  TUNNEL_TOKEN=""
  read -rp "Pakai Cloudflare Tunnel? [y/N]: " USE_TUNNEL
  if [[ "${USE_TUNNEL,,}" == y* ]]; then
    read -rp "Hostname publik tunnel (mis. webp.domain.com): " DOMAIN
    read -rsp "Token tunnel (tidak tampil saat diketik): " TUNNEL_TOKEN; echo
    [ -n "$TUNNEL_TOKEN" ] || die "Token tunnel kosong."
  else
    read -rp "Domain (kosongkan jika belum punya, akses via IP): " DOMAIN
  fi
  # Tanpa login (akses langsung). Untuk mengaktifkan login nanti: isi AUTH_USER &
  # AUTH_PASS di .env, hapus ALLOW_NO_AUTH, lalu jalankan ulang deploy.sh.
  NPROC=$(nproc 2>/dev/null || echo 2)
  {
    echo "# Dibuat oleh deploy.sh — JANGAN commit / share file ini."
    echo "DOMAIN=${DOMAIN}"
    echo "AUTH_USER="
    echo "AUTH_PASS="
    echo "ALLOW_NO_AUTH=1"
    echo "ALLOWED_HOSTS=${DOMAIN}"
    echo "TUNNEL_TOKEN=${TUNNEL_TOKEN}"
    echo "APP_PORT=8790"
    echo "MAX_UPLOAD_MB=50"
    echo "MAX_PROCS=${NPROC}"
    echo "JOB_TTL_MIN=60"
    echo "TIMEOUT_SEC=300"
  } > .env
  chmod 600 .env
fi
set -a; . ./.env; set +a

# 3. Pilih mode
if [ -n "${TUNNEL_TOKEN:-}" ]; then
  COMPOSE="docker-compose.tunnel.yml"
  URL="https://${DOMAIN}"
  PORTS=""   # tunnel keluar dari VPS: tidak perlu buka port 80/443
  [ -n "${DOMAIN:-}" ] || warn "ALLOWED_HOSTS kosong: isi DOMAIN/ALLOWED_HOSTS di .env dengan hostname tunnel."
  echo "    Pastikan di dashboard Cloudflare > Tunnels > Public Hostname: Service = HTTP  webp:${APP_PORT:-8790}"
elif [ -n "${DOMAIN:-}" ]; then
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
if [ -n "${AUTH_USER:-}" ]; then
  echo "    Login   : ${AUTH_USER} (password di file .env)"
else
  echo "    Login   : tidak ada (akses langsung)"
fi
echo
echo "Perintah harian:"
echo "  $DOCKER compose -f $COMPOSE logs -f webp     # log"
echo "  git pull && bash deploy.sh                   # update"
