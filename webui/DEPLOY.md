# Deploy WebP Studio

## Ringkasan
- **Rekomendasi: VPS + Docker.** Paling sederhana, biaya tetap, semua fitur jalan, dan engine-nya libwebp 1.6.0 asli.
- **Cloudflare Workers saja: tidak bisa** menjalankan engine ini. Worker tidak bisa menjalankan program biner seperti `cwebp`, jatah CPU-nya 10 ms (paket gratis) sampai 5 menit (berbayar), dan RAM-nya 128 MB.
- **Workers + Cloudflare Containers: bisa**, dengan **Dockerfile yang sama**. Pilih ini kalau ingin semuanya di Cloudflare tanpa mengurus server.

| Opsi | Bisa? | Kelebihan | Kekurangan |
|---|---|---|---|
| **VPS + Docker** ⭐ | ✅ | Biaya tetap, kontrol penuh, gampang di-debug | Perlu update OS/keamanan sesekali |
| Worker + Containers | ✅ | Tanpa server, mati sendiri saat tidak dipakai | Konfigurasi Cloudflare tambahan, biaya per pemakaian, start awal lambat |
| Worker saja | ❌ | — | Tidak bisa menjalankan `cwebp` |
| Statis di browser (WASM) | ✅ (perlu dibuat ulang) | Gratis, foto tidak di-upload ke server | Tidak memakai binary ini, lambat di HP |

## Dua mode aplikasi
| | Mode lokal (`start.bat`) | Mode server (Docker/VPS) |
|---|---|---|
| Aktif jika | `HOST` = 127.0.0.1 (default) | `HOST` bukan loopback, atau `SERVER_MODE=1` |
| Login | Tidak perlu | **Wajib** (`AUTH_USER`/`AUTH_PASS`), server menolak jalan tanpa login |
| Folder lokal, Telusuri, Buka folder | ✅ | ❌ dimatikan (berbahaya di server) |
| Format input | + BMP/ICO/HEIC/AVIF (lewat Windows WIC) | JPG, PNG, GIF, TIFF, WebP, PNM, **HEIC/HEIF** (lewat libheif) |
| Batas upload | 1 GB | 50 MB (`MAX_UPLOAD_MB`) |
| Hasil dihapus otomatis | 24 jam | 60 menit (`JOB_TTL_MIN`) |

## Deploy cepat dengan `deploy.sh` (disarankan)

```bash
# di VPS
git clone <URL-REPO> webp-studio      # atau upload folder repo via scp
cd webp-studio/webui
bash deploy.sh
```
Script akan: memasang Docker (jika belum), menanyakan domain & username, membuat password acak di `.env` (chmod 600), membuka firewall, build, lalu cek `/healthz`.
- **Ada domain** → `docker-compose.yml` (Caddy + HTTPS otomatis). Pastikan A record sudah mengarah ke IP VPS.
- **Tanpa domain** → `docker-compose.nodomain.yml`, akses `http://IP-VPS` (tanpa HTTPS, untuk uji coba saja). Port bisa diganti dengan `PUBLIC_PORT=8080` di `.env`.

Update: `git pull && bash deploy.sh` · Buat ulang konfigurasi: `bash deploy.sh --reset`

## Deploy dengan Cloudflare Tunnel (tanpa buka port)
Cocok jika domain sudah di Cloudflare. VPS **tidak perlu membuka port 80/443**, IP VPS tersembunyi, dan HTTPS diurus Cloudflare. Caddy tidak dipakai.

1. **Dashboard Cloudflare:** Zero Trust → Networks → Tunnels → pilih tunnel → **Public Hostname** → tambah:
   - Hostname: mis. `webp.domainanda.com`
   - Service: **HTTP** → `webp:8790` (sesuai `APP_PORT` di `.env`)
2. **Di VPS:** `bash deploy.sh` → jawab **y** untuk "Pakai Cloudflare Tunnel?", isi hostname, lalu tempel token. Token tidak tampil saat diketik dan disimpan di `.env` (chmod 600).
   Manual: isi `TUNNEL_TOKEN`, `AUTH_USER`, `AUTH_PASS`, `ALLOWED_HOSTS` di `.env`, lalu
   ```bash
   docker compose -f docker-compose.tunnel.yml up -d --build
   docker compose -f docker-compose.tunnel.yml logs -f cloudflared   # cek "Registered tunnel connection"
   ```
3. Buka `https://webp.domainanda.com` dan login.

Catatan:
- **Token tunnel = rahasia.** Siapa pun yang memegangnya bisa menumpangi tunnel itu. Jangan taruh di repo, chat grup, atau screenshot. Jika bocor: dashboard → tunnel → **Refresh token**.
- Batas Cloudflare tetap berlaku: upload maks 100 MB (paket gratis) dan respons maks **100 detik**.
- Opsional: tambahkan **Cloudflare Access** (login email tim) di depan hostname untuk lapisan keamanan kedua.

## Deploy manual ke VPS (±15 menit)

**Spesifikasi minimum:** 2 vCPU, 2 GB RAM, Ubuntu 22.04/24.04, dan domain/subdomain, misalnya `webp.domainanda.com`.

1. **DNS:** buat A record `webp` → IP VPS.
2. **Install Docker** di VPS:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
   ```
3. **Upload folder `webui`** ke VPS (dari komputer ini):
   ```bash
   scp -r webui user@IP-VPS:~/webp-studio
   ```
4. **Isi konfigurasi:**
   ```bash
   cd ~/webp-studio
   cp .env.example .env
   nano .env        # isi DOMAIN, AUTH_USER, AUTH_PASS, ALLOWED_HOSTS
   ```
   Buat password acak dengan `openssl rand -base64 24`.
5. **Jalankan:**
   ```bash
   docker compose up -d --build
   ```
   Build pertama ±2–4 menit karena libwebp dikompilasi dari source. HTTPS aktif otomatis lewat Caddy.
6. Buka `https://webp.domainanda.com` dan login.

**Perintah harian**
```bash
docker compose logs -f webp        # lihat log
docker compose up -d --build       # update setelah file diubah
docker compose restart webp        # restart
```

**Catatan Cloudflare proxy (awan oranye):** boleh dipakai di depan VPS. Batas upload paket gratis 100 MB, dan batas waktu respons **100 detik**. Konversi biasa butuh beberapa detik, tapi foto sangat besar dengan "Batas ukuran" mode lossy bisa mendekati batas itu.

## Opsi Cloudflare Containers
Dockerfile ini sudah memenuhi syarat Cloudflare Containers: Linux amd64, port 8080, dan `/healthz` untuk cek kesehatan. API konfigurasinya masih sering berubah, jadi file konfigurasi Worker (`wrangler`) belum disertakan. Siapkan saat opsi ini dipilih, mengikuti dokumentasi terbaru: https://developers.cloudflare.com/containers/

## Checklist keamanan
- [ ] `AUTH_PASS` acak, minimal 12 karakter, dan hanya dibagikan ke tim lewat kanal privat (bukan grup terbuka).
- [ ] File `.env` tidak di-commit atau di-screenshot.
- [ ] `ALLOWED_HOSTS` diisi domain Anda.
- [ ] Metadata EXIF tetap **tidak disalin** (default), karena bisa berisi lokasi GPS foto.
- [ ] Jangan unggah dokumen berisi data pribadi donatur atau penerima manfaat. Alat ini khusus gambar.
- [ ] Update VPS rutin: `sudo apt update && sudo apt upgrade`.

## Variabel lingkungan
| Variabel | Default | Fungsi |
|---|---|---|
| `HOST` | `127.0.0.1` (Docker: `0.0.0.0`) | Alamat listen |
| `PORT` | `8787` (lokal) | Port saat dijalankan tanpa Docker |
| `APP_PORT` | `8790` | Port aplikasi di dalam Docker (tunnel: `webp:APP_PORT`) |
| `SERVER_MODE` | otomatis | Paksa mode server (`1`) |
| `AUTH_USER` / `AUTH_PASS` | — | Login web (Basic Auth) |
| `ALLOW_NO_AUTH` | — | `1` = izinkan tanpa login (hanya jika sudah ada Cloudflare Access/VPN) |
| `ALLOWED_HOSTS` | — | Daftar domain yang diterima, pisahkan dengan koma |
| `MAX_UPLOAD_MB` | 1024 / 50 | Maks ukuran per file |
| `MAX_PROCS` | jumlah CPU | Proses engine bersamaan |
| `JOB_TTL_MIN` | 1440 / 60 | Umur hasil upload sebelum dihapus |
| `TIMEOUT_SEC` | 900 / 300 | Batas waktu per konversi |
| `LIBWEBP_BIN` | `../bin` | Lokasi binary libwebp |
