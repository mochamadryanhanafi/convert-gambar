# WebP Studio

Web lokal untuk engine **libwebp 1.6.0** di folder `../bin` (`cwebp`, `gif2webp`, `dwebp`).
Tanpa dependensi, jalan di **Bun** atau **Node.js**.

## Menjalankan
- Klik dua kali `start.bat` (otomatis pakai Bun, kalau tidak ada pakai Node), atau
- `bun server.js` / `node server.js`

Browser terbuka di `http://localhost:8787`. Kalau port terpakai, server mencoba port berikutnya.
Hentikan dengan **Ctrl+C**.

## Fitur
- **Mode**: Gambar → WebP (cwebp / gif2webp) dan WebP → PNG/BMP/TIFF/PAM/PPM/PGM/YUV (dwebp)
- **Sumber**: upload (drag & drop file/folder, paste) atau **folder lokal** (pindai rekursif, output ke folder lain, struktur dipertahankan)
- **Format input**: JPG, PNG, GIF (animasi), TIFF, BMP, ICO, WebP, PNM, **HEIC/HEIF (foto iPhone)**, AVIF/JXR
  - HEIC di VPS/Docker: otomatis lewat libheif. Di Windows: perlu "HEIF Image Extensions" + "HEVC Video Extensions" (Microsoft Store), atau pasang libheif (`heif-dec`) di PATH / set `HEIF_DEC`
- **Semua opsi** cwebp/gif2webp/dwebp + profil cepat + pratinjau perintah
- Proses paralel, hentikan/ulangi, statistik penghematan, perbandingan sebelum/sesudah, ZIP, salin ke folder

## Variabel lingkungan
| Variabel | Fungsi |
|---|---|
| `PORT` | Port awal (default 8787) |
| `LIBWEBP_BIN` | Lokasi folder bin libwebp |
| `NO_OPEN=1` | Jangan buka browser otomatis |

## Keamanan
- Server hanya mendengar di `127.0.0.1`, jadi tidak bisa diakses dari jaringan.
- Hasil upload disimpan sementara di `%TEMP%\libwebp-webui` dan dihapus saat server berhenti atau dijalankan ulang.
- Metadata EXIF **tidak** disalin secara default karena bisa berisi lokasi GPS. Biarkan begitu untuk foto yang akan dipublikasikan.
