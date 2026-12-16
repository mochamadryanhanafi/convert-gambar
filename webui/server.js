// WebP Studio — antarmuka web lokal untuk engine libwebp di folder ../bin
// Tanpa dependensi. Jalankan: `bun server.js` atau `node server.js`
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCHEMAS, GROUPS, ENCODE_EXT, DECODE_EXT, DWEBP_FORMATS, buildArgs, OptError } from './lib/schema.js';
import { writeZip } from './lib/zip.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BIN = path.resolve(process.env.LIBWEBP_BIN || path.join(ROOT, 'bin'));
const PUBLIC = path.join(__dirname, 'public');
const WORK = path.join(os.tmpdir(), 'libwebp-webui');
const TMP = path.join(WORK, 'tmp');
const JOBS_DIR = path.join(WORK, 'jobs');
const env = process.env;
const HOST = env.HOST || '127.0.0.1';
const BASE_PORT = Number(env.PORT) || 8787;
const IS_WIN = process.platform === 'win32';
const RUNTIME = typeof globalThis.Bun !== 'undefined' ? `Bun ${globalThis.Bun.version}` : `Node ${process.version}`;
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
// Mode server (deploy): aktif otomatis jika HOST bukan loopback, atau SERVER_MODE=1.
// Fitur yang menyentuh filesystem/desktop server (folder lokal, dialog folder, explorer) dimatikan.
const SERVER_MODE = env.SERVER_MODE === '1' || !LOOPBACK;
const AUTH_USER = env.AUTH_USER || '';
const AUTH_PASS = env.AUTH_PASS || '';
const ALLOWED_HOSTS = (env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAX_UPLOAD = (Number(env.MAX_UPLOAD_MB) || (SERVER_MODE ? 50 : 1024)) * 1024 * 1024;
const MAX_PROCS = Math.max(1, Number(env.MAX_PROCS) || os.cpus().length);
const JOB_TTL_MS = (Number(env.JOB_TTL_MIN) || (SERVER_MODE ? 60 : 24 * 60)) * 60 * 1000;
const TIMEOUT_MS = (Number(env.TIMEOUT_SEC) || (SERVER_MODE ? 300 : 900)) * 1000;
const FEATURES = { folder: !SERVER_MODE, desktop: !SERVER_MODE && IS_WIN, wic: IS_WIN };

const exe = (name) => path.join(BIN, name + (IS_WIN ? '.exe' : ''));
// Di luar Windows, cwebp tidak punya WIC: BMP/ICO/HEIC/AVIF/JXR/DDS tidak bisa dibaca.
const WIC_ONLY = ['.bmp', '.dib', '.ico', '.heic', '.heif', '.avif', '.jxr', '.wdp', '.hdp', '.dds'];
// HEIC/HEIF: didekode dulu ke PNG dengan libheif (heif-dec / heif-convert) bila tersedia.
// Windows tanpa libheif memakai WIC, yang butuh "HEIF Image Extensions" + "HEVC Video Extensions".
const HEIF_EXTS = ['.heic', '.heif'];
function findInPath(names) {
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const n of names) {
      const f = path.join(dir, n + (IS_WIN ? '.exe' : ''));
      try { if (fs.statSync(f).isFile()) return f; } catch {}
    }
  }
  return '';
}
const HEIF_DEC = env.HEIF_DEC || findInPath(['heif-dec', 'heif-convert']);
FEATURES.heic = Boolean(HEIF_DEC) || IS_WIN;
const ENC_EXT = ENCODE_EXT.filter((e) => FEATURES.wic || !WIC_ONLY.includes(e) || (HEIF_DEC && HEIF_EXTS.includes(e)));

// Batasi jumlah proses engine yang berjalan bersamaan (melindungi CPU/RAM server).
let active = 0;
const waiting = [];
async function withSlot(fn) {
  if (active >= MAX_PROCS) await new Promise((r) => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.png': 'image/png', '.gif': 'image/gif',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.jpe': 'image/jpeg', '.jfif': 'image/jpeg', '.bmp': 'image/bmp',
  '.avif': 'image/avif', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.json': 'application/json',
};

// ---------- state ----------
const jobs = new Map();   // jobId -> { dir, outputs: Map(relLower -> { rel, abs }) }
const tokens = new Map(); // token -> { abs, name }
const scans = new Map();  // scanId -> { root, outDir, files: [{ rel, abs, size }], used: Set }
let PORT = BASE_PORT;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- utils ----------
const extOf = (n) => path.extname(n).toLowerCase();
const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);
const newToken = (abs, name) => {
  const t = crypto.randomBytes(12).toString('base64url');
  tokens.set(t, { abs, name });
  return t;
};

function sanitizeSegment(s) {
  return String(s).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();
}
function sanitizeRel(rel) {
  const parts = String(rel || '').split(/[\\/]+/).map(sanitizeSegment).filter((p) => p && p !== '.' && p !== '..');
  return parts.join('/');
}

function run(tool, args) {
  return withSlot(() => new Promise((resolve) => {
    const t0 = Date.now();
    execFile(exe(tool), args, { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, cwd: BIN },
      (err, stdout, stderr) => {
        resolve({
          ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          killed: !!err?.killed, out: `${stdout || ''}${stderr || ''}`.trim(), ms: Date.now() - t0,
          spawnError: err && typeof err.code === 'string' ? err.message : null,
        });
      });
  }));
}

// Dekode HEIC/HEIF -> PNG (lossless) di folder sementara sendiri.
async function decodeHeif(input) {
  const dir = path.join(TMP, `heif-${crypto.randomUUID()}`);
  await fsp.mkdir(dir, { recursive: true });
  const out = path.join(dir, 'img.png');
  const r = await withSlot(() => new Promise((resolve) => {
    execFile(HEIF_DEC, [input, out], { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout || ''}${stderr || ''}`.trim(), killed: !!err?.killed }));
  }));
  // File berisi beberapa gambar ditulis sebagai img-1.png, img-2.png, ...: pakai gambar pertama.
  const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.png')).sort();
  const png = files.includes('img.png') ? 'img.png' : files[0];
  return { ok: r.ok && Boolean(png), png: png ? path.join(dir, png) : null, dir, out: r.out, killed: r.killed };
}

async function webpHeader(abs) {
  const fh = await fsp.open(abs, 'r');
  try {
    const b = Buffer.alloc(32);
    const { bytesRead } = await fh.read(b, 0, 32, 0);
    if (bytesRead < 30 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
    const c = b.toString('ascii', 12, 16);
    if (c === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), animated: !!(b[20] & 2), alpha: !!(b[20] & 16) };
    if (c === 'VP8L') { const bits = b.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, alpha: !!((bits >>> 28) & 1), lossless: true }; }
    if (c === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    return null;
  } finally { await fh.close(); }
}

async function moveFile(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try { await fsp.rename(src, dest); }
  catch { await fsp.copyFile(src, dest); await fsp.unlink(src).catch(() => {}); }
}

const exists = (p) => fsp.access(p).then(() => true, () => false);

function quote(a) { return /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a; }

function errorSummary(out) {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const errs = lines.filter((l) => /error|fail|not supported|unsupported|cannot|could not|invalid/i.test(l));
  return (errs.length ? errs : lines.slice(-3)).slice(0, 4).join(' · ') || 'Konversi gagal';
}

// ---------- opsi ----------
function normalizeApp(app = {}) {
  return {
    nameMode: app.nameMode === 'append' ? 'append' : 'replace',
    suffix: sanitizeSegment(String(app.suffix || '')).replace(/[\\/]/g, '').slice(0, 40),
    gifMode: app.gifMode === 'static' && FEATURES.wic ? 'static' : 'anim',
    keepStructure: app.keepStructure !== false,
    skipExisting: !!app.skipExisting,
    maxKB: Number.isFinite(+app.maxKB) && +app.maxKB >= 1 && +app.maxKB <= 1048576 ? +app.maxKB : 0,
    fitMode: ['near', 'strict', 'lossy', 'quality'].includes(app.fitMode) ? app.fitMode : 'near',
    minWidth: Number.isInteger(+app.minWidth) && +app.minWidth > 0 ? Math.min(+app.minWidth, 16383) : 0,
  };
}

function parseOpts(raw) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Opsi tidak ada');
  const mode = raw.mode === 'decode' ? 'decode' : 'encode';
  const args = {};
  try {
    for (const tool of Object.keys(SCHEMAS)) args[tool] = buildArgs(tool, raw[tool] || {});
  } catch (e) {
    if (e instanceof OptError) throw new HttpError(400, e.message);
    throw e;
  }
  return { mode, args, app: normalizeApp(raw.app), dwebpFormat: raw.dwebp?.format || '' };
}

function plan(ext, opts) {
  if (opts.mode === 'decode') {
    if (!DECODE_EXT.includes(ext)) return { error: 'Mode decode hanya menerima file .webp' };
    return { tool: 'dwebp', outExt: DWEBP_FORMATS[opts.dwebpFormat] || 'png' };
  }
  if (!ENC_EXT.includes(ext)) return { error: `Format ${ext || '(tanpa ekstensi)'} tidak didukung` };
  if (ext === '.gif' && opts.app.gifMode === 'anim') return { tool: 'gif2webp', outExt: 'webp' };
  return { tool: 'cwebp', outExt: 'webp' };
}

function outRelFor(rel, outExt, app) {
  const dir = path.posix.dirname(rel);
  const base = path.posix.basename(rel);
  const stem = base.slice(0, base.length - path.posix.extname(base).length);
  const name = `${app.nameMode === 'append' ? base : stem}${app.suffix}.${outExt}`;
  return dir === '.' ? name : `${dir}/${name}`;
}

function uniqueRel(rel, isTaken) {
  if (!isTaken(rel)) return rel;
  const ext = path.posix.extname(rel);
  const stem = rel.slice(0, rel.length - ext.length);
  for (let i = 2; i < 100000; i++) {
    const r = `${stem} (${i})${ext}`;
    if (!isTaken(r)) return r;
  }
  throw new HttpError(500, 'Gagal membuat nama file unik');
}

function stripArgs(args, flags0, flags1) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (flags0.includes(args[i])) continue;
    if (flags1.includes(args[i])) { i++; continue; }
    out.push(args[i]);
  }
  return out;
}

/**
 * Cari hasil ≤ maxKB secara bertahap, dari kualitas terbaik:
 *  1. lossless murni
 *  2. near-lossless 60 → 30          (mode near & lossy)
 *  3a. lossy dengan target ukuran     (mode lossy, dimensi tetap)
 *  3b. resize bertahap (lossless / near-lossless 60)   (mode near & strict)
 * Mode "quality": kualitas (-q dll.) dari opsi dikunci, cari dimensi TERBESAR yang muat.
 * Yang dipakai = percobaan pertama yang muat; jika tidak ada, hasil terkecil.
 */
async function fitToSize(runOnce, app) {
  const limit = app.maxKB * 1024;
  const t0 = Date.now();
  const attempts = [];
  let best = null;
  const quality = app.fitMode === 'quality';
  // Mode quality: di antara yang muat, ambil yang terbesar (= dimensi terbesar). Lainnya: terkecil.
  const better = (a, b) => {
    if (!quality) return a.size < b.size;
    const fa = a.size <= limit, fb = b.size <= limit;
    if (fa !== fb) return fa;
    return fa ? a.size > b.size : a.size < b.size;
  };
  const attempt = async (label, extra) => {
    const a = await runOnce(extra);
    a.label = label;
    attempts.push({ label, ok: a.ok, size: a.size });
    if (!a.ok) return a;
    if (!best || better(a, best)) {
      if (best) fsp.unlink(best.tmpOut).catch(() => {});
      best = a;
    } else fsp.unlink(a.tmpOut).catch(() => {});
    return a;
  };
  const fits = (a) => a.ok && a.size <= limit;
  const done = (ok) => ({ final: best, fit: { limitKB: app.maxKB, fits: ok, label: best.label, attempts, ms: Date.now() - t0 } });

  if (quality) {
    const first = await attempt('Kualitas tetap, dimensi asli', []);
    if (!first.ok) return { final: first, fit: null };
    if (fits(first)) return done(true);
    const W0 = first.width || (await webpHeader(first.tmpOut).catch(() => null))?.width;
    if (!W0) return done(false);
    const minW = Math.max(16, Math.min(app.minWidth || 16, W0));
    // Ukuran lossy ≈ sebanding luas → estimasi lebar, lalu bisection ke lebar terbesar yang muat.
    let lo = null;            // lebar terbesar yang muat
    let hi = W0;              // lebar terkecil yang belum muat
    let w = Math.max(minW, Math.floor(W0 * Math.sqrt(limit / first.size) * 0.97));
    for (let i = 0; i < 8; i++) {
      const a = await attempt(`Kualitas tetap + resize lebar ${w}px`, ['-resize', String(w), '0', '-resize_mode', 'down_only']);
      if (!a.ok) break;
      if (fits(a)) lo = w;
      else hi = w;
      if (lo == null) {
        if (w <= minW) break;
        w = Math.max(minW, Math.min(Math.floor(w * Math.sqrt(limit / a.size) * 0.97), Math.floor(w * 0.95)));
        continue;
      }
      if (hi - lo <= Math.max(8, Math.floor(lo * 0.02))) break; // sudah cukup dekat (±2%)
      w = Math.floor((lo + hi) / 2);
    }
    return done(fits(best));
  }

  // Lossless effort default (q75 m4): ukuran ≈ m6/q100, tapi ±10× lebih cepat.
  const LL = ['-lossless', '-q', '75', '-m', '4'];
  // 1. Estimasi kilat (±1 detik untuk foto 2 MP): lossless effort minimum.
  const probe = await attempt('Lossless murni (cepat)', ['-lossless', '-q', '0', '-m', '0']);
  if (!probe.ok) return { final: probe, fit: null };
  const W0 = probe.width || (await webpHeader(probe.tmpOut).catch(() => null))?.width;
  // 2. Lossless penuh hanya jika estimasi cukup dekat dengan batas (effort default ±15% lebih kecil).
  let full = fits(probe) ? null : probe.size * 0.86;
  if (probe.size <= limit * 1.3) {
    const a = await attempt('Lossless murni', LL);
    if (a.ok) full = a.size;
    if (fits(best)) return done(true);
  } else if (fits(best)) return done(true);

  // 3. Near-lossless di dimensi asli, jika masih masuk akal (hemat maks ±50%).
  let nl60 = null;
  if (app.fitMode !== 'strict' && full <= limit * 2) {
    for (const lvl of [60, 30]) {
      const a = await attempt(`Near-lossless ${lvl}`, [...LL, '-near_lossless', String(lvl)]);
      if (lvl === 60 && a.ok) nl60 = a.size;
      if (fits(a)) return done(true);
    }
  }

  // 4. Siapkan langkah resize sesuai mode
  let base, label, curSize;
  if (app.fitMode === 'lossy') {
    base = ['-m', '6', '-pass', '6', '-size', String(Math.floor(limit * 0.97))];
    label = 'Lossy';
    const a = await attempt(`Lossy, target ${app.maxKB} KB`, base);
    if (!a.ok || fits(a)) return done(fits(best));
    curSize = a.size; // kualitas minimum pun belum muat → dimensi harus diperkecil
  } else if (app.fitMode === 'strict') {
    base = LL; label = 'Lossless'; curSize = full;
  } else {
    base = [...LL, '-near_lossless', '60']; label = 'Near-lossless 60'; curSize = nl60 ?? full * 0.8;
  }

  // 5. Resize bertahap
  if (!W0) return done(false);
  const minW = Math.max(16, Math.min(app.minWidth || 16, W0));
  let curW = W0;
  for (let i = 0; i < 8 && curW > minW; i++) {
    // Lossy di kualitas minimum tidak menyusut proporsional luas → turunkan 25% per langkah.
    let w = Math.floor(curW * (app.fitMode === 'lossy' ? 0.75 : Math.sqrt(limit / curSize) * 0.93));
    if (w >= curW) w = Math.floor(curW * 0.85);
    w = Math.max(w, minW);
    const a = await attempt(`${label} + resize lebar ${w}px`,
      [...base, '-resize', String(w), '0', '-resize_mode', 'down_only']);
    if (!a.ok || fits(a)) break;
    curW = w;
    curSize = a.size;
  }
  return done(fits(best));
}

/** Jalankan satu konversi. Output sementara di TMP. */
async function convertCore(srcAbs, srcName, opts) {
  const ext = extOf(srcName);
  const p = plan(ext, opts);
  if (p.error) return { status: 'skipped', error: p.error };

  if (p.tool === 'dwebp') {
    const h = await webpHeader(srcAbs).catch(() => null);
    if (h?.animated) return { status: 'error', error: 'WebP animasi tidak didukung dwebp (gunakan anim_dump.exe)', tool: 'dwebp' };
  }

  let input = srcAbs;
  let tmpIn = null;
  if (!isAscii(srcAbs)) { // aman untuk nama file Unicode
    tmpIn = path.join(TMP, `in-${crypto.randomUUID()}${ext}`);
    await fsp.copyFile(srcAbs, tmpIn);
    input = tmpIn;
  }

  let heifDir = null;
  if (p.tool === 'cwebp' && HEIF_DEC && HEIF_EXTS.includes(ext)) {
    const d = await decodeHeif(input);
    heifDir = d.dir;
    if (!d.ok) {
      if (tmpIn) fsp.unlink(tmpIn).catch(() => {});
      fsp.rm(heifDir, { recursive: true, force: true }).catch(() => {});
      const error = d.killed ? 'Waktu proses habis' : `Gagal membaca HEIC: ${errorSummary(d.out) || 'file rusak / tidak didukung'}`;
      return { status: 'error', error, tool: 'heif-dec', log: d.out.slice(-6000) };
    }
    input = d.png;
  }

  const fitMode = p.tool === 'cwebp' && opts.app.maxKB > 0;
  // Pada mode batas ukuran, opsi lossless/target bawaan diatur ulang oleh strategi.
  const baseArgs = fitMode
    ? stripArgs(opts.args.cwebp, ['-lossless'], ['-z', '-near_lossless', '-size', '-psnr'])
    : opts.args[p.tool];

  const runOnce = async (extra = []) => {
    const tmpOut = path.join(TMP, `out-${crypto.randomUUID()}.${p.outExt}`);
    const toolArgs = [...baseArgs, ...extra];
    const argv = p.tool === 'dwebp' ? [input, ...toolArgs, '-o', tmpOut] : [...toolArgs, input, '-o', tmpOut];
    const r = await run(p.tool, argv);
    const ok = r.ok && (await exists(tmpOut));
    if (!ok) fsp.unlink(tmpOut).catch(() => {});
    const dm = /Dimensions?:\s*(\d+)\s*x\s*(\d+)/i.exec(r.out);
    return { r, ok, tmpOut, toolArgs, size: ok ? (await fsp.stat(tmpOut)).size : null, width: dm ? +dm[1] : null };
  };

  let a;
  let fit = null;
  try {
    if (fitMode) ({ final: a, fit } = await fitToSize(runOnce, opts.app));
    else a = await runOnce();
  } finally {
    if (tmpIn) fsp.unlink(tmpIn).catch(() => {});
    if (heifDir) fsp.rm(heifDir, { recursive: true, force: true }).catch(() => {});
  }
  const { r, tmpOut, toolArgs } = a;

  const shownArgs = p.tool === 'dwebp' ? [srcName, ...toolArgs] : [...toolArgs, srcName];
  const cmd = `${p.tool} ${shownArgs.map(quote).join(' ')} -o ${quote(`output.${p.outExt}`)}`;
  let log = (r.spawnError || r.out).slice(-6000);
  if (fit) log = `Strategi batas ${fit.limitKB} KB:\n${fit.attempts.map((t, i) => `  ${i + 1}. ${t.label} → ${t.ok ? `${(t.size / 1024).toFixed(1)} KB` : 'gagal'}`).join('\n')}\n\n${log}`;

  if (!a.ok) {
    let error = r.killed ? 'Waktu proses habis' : r.spawnError ? `Tidak bisa menjalankan ${p.tool}: ${r.spawnError}` : errorSummary(r.out);
    if (IS_WIN && !HEIF_DEC && HEIF_EXTS.includes(ext) && !r.killed) {
      error = 'HEIC tidak terbaca: pasang "HEVC Video Extensions" (dan "HEIF Image Extensions") dari Microsoft Store, lalu jalankan ulang';
    }
    return { status: 'error', error, tool: p.tool, cmd, log, ms: r.ms };
  }

  const res = { status: 'done', tool: p.tool, cmd, log, ms: fit ? fit.ms : r.ms, tmpOut, outExt: p.outExt };
  if (fit) {
    res.fit = fit;
    res.note = fit.fits ? `✓ ${fit.label}` : `Tidak muat ${fit.limitKB} KB — dipakai hasil terkecil (${fit.label})`;
  }
  const dm = /Dimensions?:\s*(\d+)\s*x\s*(\d+)/i.exec(r.out);
  if (dm) { res.width = +dm[1]; res.height = +dm[2]; }
  const ps = /PSNR\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(r.out);
  if (ps) res.psnr = +ps[4];
  if (p.outExt === 'webp') {
    const h = await webpHeader(tmpOut).catch(() => null);
    if (h) Object.assign(res, { width: h.width, height: h.height, animated: !!h.animated });
  }
  return res;
}

function publicResult(r, extra) {
  const { tmpOut, ...rest } = r;
  return { ...rest, ...extra };
}

// ---------- jobs (mode upload) ----------
function getJob(id) {
  if (!/^[a-f0-9-]{8,64}$/.test(id || '')) throw new HttpError(400, 'Job tidak valid');
  let j = jobs.get(id);
  if (!j) { j = { dir: path.join(JOBS_DIR, id), outputs: new Map() }; jobs.set(id, j); }
  j.touched = Date.now();
  return j;
}

async function clearJob(id) {
  const j = jobs.get(id);
  if (!j) return;
  for (const [t, v] of tokens) if (v.abs.startsWith(j.dir + path.sep)) tokens.delete(t);
  jobs.delete(id);
  await fsp.rm(j.dir, { recursive: true, force: true });
}

function saveBody(req, dest) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const ws = fs.createWriteStream(dest);
    req.on('data', (c) => {
      n += c.length;
      if (n > MAX_UPLOAD) { req.unpipe(ws); ws.destroy(); req.destroy(); reject(new HttpError(413, `File terlalu besar (maks ${MAX_UPLOAD / 1048576} MB)`)); }
    });
    req.on('error', reject);
    ws.on('error', reject);
    ws.on('finish', () => resolve(n));
    req.pipe(ws);
  });
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 2 * 1024 * 1024) throw new HttpError(413, 'Body terlalu besar');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new HttpError(400, 'JSON tidak valid'); }
}

function decodeHeader(v) {
  try { return decodeURIComponent(String(v || '')); } catch { throw new HttpError(400, 'Header tidak valid'); }
}

// ---------- folder ----------
async function walkDir(root, { recursive, exclude, exts, limit = 50000 }) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const abs = path.join(root, rel);
    let entries;
    try { entries = await fsp.readdir(abs, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const a = path.join(root, r);
      if (e.isDirectory()) {
        if (!recursive) continue;
        if (exclude && (a === exclude || a.startsWith(exclude + path.sep))) continue;
        stack.push(r);
      } else if (e.isFile() && exts.includes(extOf(e.name))) {
        const st = await fsp.stat(a).catch(() => null);
        if (st) out.push({ rel: r, abs: a, size: st.size });
        if (out.length >= limit) throw new HttpError(400, `Terlalu banyak file (> ${limit})`);
      }
    }
  }
  out.sort((x, y) => x.rel.localeCompare(y.rel, 'id', { numeric: true }));
  return out;
}

async function requireDir(p, label) {
  if (!p || typeof p !== 'string' || !path.isAbsolute(p)) throw new HttpError(400, `${label}: masukkan path lengkap, contoh C:\\Foto`);
  const st = await fsp.stat(p).catch(() => null);
  if (!st?.isDirectory()) throw new HttpError(400, `${label}: folder tidak ditemukan`);
  return path.resolve(p);
}

function pickFolder(initial, description) {
  if (!IS_WIN) return Promise.reject(new HttpError(501, 'Dialog folder hanya tersedia di Windows'));
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$d.Description = $env:WEBPUI_DESC; $d.ShowNewFolderButton = $true',
    'if ($env:WEBPUI_INIT) { $d.SelectedPath = $env:WEBPUI_INIT }',
    'if ($d.ShowDialog($o) -eq [System.Windows.Forms.DialogResult]::OK) { $d.SelectedPath }',
  ].join('; ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', ps],
      { windowsHide: true, timeout: 10 * 60 * 1000, env: { ...process.env, WEBPUI_INIT: initial || '', WEBPUI_DESC: description || 'Pilih folder' } },
      (err, stdout) => resolve(err ? null : String(stdout).trim() || null));
  });
}

function openInExplorer(dir) {
  const cmd = IS_WIN ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [dir], { detached: true, stdio: 'ignore' }).unref();
}

// ---------- info ----------
let INFO = null;
async function info() {
  if (INFO) return INFO;
  const versions = {};
  for (const t of ['cwebp', 'dwebp', 'gif2webp']) {
    const r = await run(t, ['-version']);
    versions[t] = r.ok ? r.out.split(/\r?\n/)[0].trim() : null;
  }
  INFO = {
    versions, bin: BIN, runtime: RUNTIME, platform: process.platform, cpus: os.cpus().length,
    encodeExt: ENC_EXT, decodeExt: DECODE_EXT, schemas: SCHEMAS, groups: GROUPS,
    features: FEATURES, serverMode: SERVER_MODE, maxUploadMB: MAX_UPLOAD / 1048576, jobTtlMin: JOB_TTL_MS / 60000,
  };
  return INFO;
}

// ---------- routes ----------
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(data);
}

async function sendFile(res, abs, name, download) {
  const st = await fsp.stat(abs).catch(() => null);
  if (!st?.isFile()) throw new HttpError(404, 'File tidak ditemukan');
  const enc = encodeURIComponent(name);
  res.writeHead(200, {
    'content-type': MIME[extOf(abs)] || 'application/octet-stream',
    'content-length': st.size,
    'cache-control': 'no-store',
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${enc}`,
  });
  fs.createReadStream(abs).pipe(res);
}

// Origin publik untuk meta Open Graph (WhatsApp/Telegram butuh URL gambar absolut)
function publicOrigin(req) {
  const host = String(req.headers.host || '').toLowerCase().replace(/[^a-z0-9.:\-\[\]]/g, '');
  const fwd = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwd === 'https' || fwd === 'http' ? fwd : (env.PUBLIC_PROTO || 'http');
  return env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, '') : `${proto}://${host}`;
}

async function serveStatic(res, pathname, req) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const abs = path.resolve(PUBLIC, rel);
  if (!abs.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Forbidden');
  const st = await fsp.stat(abs).catch(() => null);
  if (!st?.isFile()) throw new HttpError(404, 'Tidak ditemukan');
  if (rel === 'index.html') {
    const html = (await fsp.readFile(abs, 'utf8')).replaceAll('%ORIGIN%', publicOrigin(req));
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  const cache = rel === 'og-image.jpg' ? 'public, max-age=86400' : 'no-cache';
  res.writeHead(200, { 'content-type': MIME[extOf(abs)] || 'application/octet-stream', 'cache-control': cache, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(abs).pipe(res);
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function checkAuth(header) {
  const m = /^Basic\s+(.+)$/i.exec(header || '');
  if (!m) return false;
  const decoded = Buffer.from(m[1], 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 0) return false;
  // Bandingkan keduanya (tanpa short-circuit) agar waktu respons tidak membocorkan info
  const okUser = safeEqual(decoded.slice(0, i), AUTH_USER);
  const okPass = safeEqual(decoded.slice(i + 1), AUTH_PASS);
  return okUser && okPass;
}

// Hapus hasil upload yang sudah lama tidak disentuh (penting di server agar disk tidak penuh)
async function sweepJobs() {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - (j.touched || 0) > JOB_TTL_MS) await clearJob(id).catch(() => {});
  if (scans.size > 50) for (const id of [...scans.keys()].slice(0, scans.size - 50)) scans.delete(id);
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${HOST}`);
  const p = url.pathname;

  // Health check untuk Docker / load balancer (tanpa login)
  if (p === '/healthz') return send(res, 200, 'ok');

  // Lindungi dari DNS rebinding (mode lokal) / batasi domain (mode server)
  const host = String(req.headers.host || '').toLowerCase();
  if (!SERVER_MODE && host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) throw new HttpError(403, 'Host tidak diizinkan');
  if (SERVER_MODE && ALLOWED_HOSTS.length && !ALLOWED_HOSTS.includes(host.replace(/:\d+$/, ''))) throw new HttpError(403, 'Host tidak diizinkan');

  // Login (HTTP Basic) bila AUTH_USER/AUTH_PASS diisi
  if (AUTH_USER && !checkAuth(req.headers.authorization)) {
    res.writeHead(401, { 'www-authenticate': 'Basic realm="WebP Studio", charset="UTF-8"', 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Login diperlukan');
  }

  // Header khusus: memaksa preflight CORS sehingga situs lain tidak bisa memicu request (CSRF)
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-webp-ui'] !== '1') throw new HttpError(403, 'Request tidak diizinkan');

  if (!p.startsWith('/api/')) return serveStatic(res, p, req);

  // Fitur yang menyentuh filesystem/desktop server hanya untuk mode lokal
  const folderApi = ['/api/scan', '/api/convert-path', '/api/reset-scan'].includes(p) || p.startsWith('/api/src/');
  const desktopApi = ['/api/pick-folder', '/api/open', '/api/export'].includes(p);
  if ((folderApi && !FEATURES.folder) || (desktopApi && !FEATURES.desktop)) throw new HttpError(404, 'Fitur ini hanya tersedia di mode lokal');

  if (req.method === 'GET' && p === '/api/info') return send(res, 200, await info());

  if (req.method === 'GET' && p.startsWith('/api/file/')) {
    const f = tokens.get(p.slice('/api/file/'.length));
    if (!f) throw new HttpError(404, 'File tidak ditemukan');
    return sendFile(res, f.abs, f.name, url.searchParams.has('dl'));
  }

  if (req.method === 'GET' && p.startsWith('/api/src/')) {
    const [scanId, idx] = p.slice('/api/src/'.length).split('/');
    const f = scans.get(scanId)?.files[Number(idx)];
    if (!f) throw new HttpError(404, 'File tidak ditemukan');
    return sendFile(res, f.abs, path.basename(f.abs), false);
  }

  if (req.method === 'GET' && p === '/api/zip') {
    const j = jobs.get(url.searchParams.get('job') || '');
    if (!j || !j.outputs.size) throw new HttpError(404, 'Belum ada hasil untuk diunduh');
    const entries = [...j.outputs.values()].map((o) => ({ name: o.rel, abs: o.abs }));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="webp-hasil-${stamp}.zip"`, 'cache-control': 'no-store' });
    return writeZip(res, entries);
  }

  if (req.method !== 'POST') throw new HttpError(404, 'Tidak ditemukan');

  if (p === '/api/args') {
    const body = await readJson(req);
    const opts = parseOpts(body.opts);
    return send(res, 200, {
      cwebp: `cwebp ${[...opts.args.cwebp, 'input.jpg', '-o', 'output.webp'].join(' ')}`,
      gif2webp: `gif2webp ${[...opts.args.gif2webp, 'input.gif', '-o', 'output.webp'].join(' ')}`,
      dwebp: `dwebp ${['input.webp', ...opts.args.dwebp, '-o', `output.${DWEBP_FORMATS[opts.dwebpFormat] || 'png'}`].join(' ')}`,
    });
  }

  if (p === '/api/convert') {
    const job = getJob(url.searchParams.get('job'));
    const name = sanitizeSegment(path.basename(decodeHeader(req.headers['x-name']).replace(/\\/g, '/'))) || 'gambar';
    const rel = sanitizeRel(decodeHeader(req.headers['x-rel'])) || name;
    let rawOpts;
    try { rawOpts = JSON.parse(decodeHeader(req.headers['x-opts'])); } catch { throw new HttpError(400, 'Opsi tidak valid'); }
    const opts = parseOpts(rawOpts);
    const ext = extOf(name);
    const p0 = plan(ext, opts);
    if (p0.error) { req.resume(); return send(res, 200, { status: 'skipped', error: p0.error }); }

    if (Number(req.headers['content-length']) > MAX_UPLOAD) {
      req.resume();
      throw new HttpError(413, `File terlalu besar (maks ${MAX_UPLOAD / 1048576} MB)`);
    }
    await fsp.mkdir(TMP, { recursive: true });
    const tmpIn = path.join(TMP, `up-${crypto.randomUUID()}${ext}`);
    let inSize;
    try { inSize = await saveBody(req, tmpIn); }
    catch (e) { fsp.unlink(tmpIn).catch(() => {}); throw e; }

    try {
      const r = await convertCore(tmpIn, name, opts);
      if (r.status !== 'done') return send(res, 200, publicResult(r, { inSize }));
      const outRel = uniqueRel(outRelFor(rel, r.outExt, opts.app), (x) => job.outputs.has(x.toLowerCase()));
      const abs = path.join(job.dir, ...outRel.split('/'));
      await moveFile(r.tmpOut, abs);
      job.outputs.set(outRel.toLowerCase(), { rel: outRel, abs });
      const outSize = (await fsp.stat(abs)).size;
      return send(res, 200, publicResult(r, { inSize, outSize, outRel, url: `/api/file/${newToken(abs, path.posix.basename(outRel))}` }));
    } finally {
      fsp.unlink(tmpIn).catch(() => {});
    }
  }

  if (p === '/api/scan') {
    const body = await readJson(req);
    const root = await requireDir(body.dir, 'Folder sumber');
    const mode = body.mode === 'decode' ? 'decode' : 'encode';
    let outDir = String(body.outDir || '').trim();
    outDir = outDir ? path.resolve(outDir) : `${root.replace(/[\\/]+$/, '')}-${mode === 'decode' ? 'decoded' : 'webp'}`;
    if (!path.isAbsolute(outDir)) throw new HttpError(400, 'Folder output: masukkan path lengkap');
    if (outDir === root) throw new HttpError(400, 'Folder output tidak boleh sama dengan folder sumber');
    const files = await walkDir(root, { recursive: body.recursive !== false, exclude: outDir, exts: mode === 'decode' ? DECODE_EXT : ENC_EXT });
    const scanId = crypto.randomBytes(8).toString('hex');
    scans.set(scanId, { root, outDir, files, used: new Set(), byIndex: new Map() });
    return send(res, 200, { scanId, root, outDir, files: files.map((f, i) => ({ index: i, rel: f.rel, size: f.size })) });
  }

  if (p === '/api/convert-path') {
    const body = await readJson(req);
    const scan = scans.get(body.scanId);
    const f = scan?.files[Number(body.index)];
    if (!f) throw new HttpError(404, 'File tidak ditemukan — pindai ulang folder');
    const opts = parseOpts(body.opts);
    const p0 = plan(extOf(f.abs), opts);
    if (p0.error) return send(res, 200, { status: 'skipped', error: p0.error, inSize: f.size });

    const srcRel = opts.app.keepStructure ? f.rel : path.posix.basename(f.rel);
    let outRel = outRelFor(srcRel, p0.outExt, opts.app);
    const absOf = (r) => path.join(scan.outDir, ...r.split('/'));
    const st = await fsp.stat(f.abs).catch(() => null);
    if (!st) throw new HttpError(404, 'File sumber hilang');

    if (opts.app.skipExisting && !scan.used.has(outRel.toLowerCase()) && (await exists(absOf(outRel)))) {
      const abs = absOf(outRel);
      const outSize = (await fsp.stat(abs)).size;
      return send(res, 200, { status: 'skipped', error: 'Sudah ada di folder output', inSize: st.size, outSize, outRel, outPath: abs,
        url: `/api/file/${newToken(abs, path.basename(abs))}` });
    }
    // File yang sama diproses ulang → pakai lagi nama output sebelumnya
    const idx = Number(body.index);
    const prev = scan.byIndex.get(idx);
    if (prev) scan.used.delete(prev);
    // Hindari bentrok dalam satu batch (mis. foto.jpg & foto.png → foto.webp)
    outRel = uniqueRel(outRel, (x) => scan.used.has(x.toLowerCase()));
    scan.used.add(outRel.toLowerCase());
    scan.byIndex.set(idx, outRel.toLowerCase());

    const r = await convertCore(f.abs, path.basename(f.abs), opts);
    if (r.status !== 'done') { scan.used.delete(outRel.toLowerCase()); scan.byIndex.delete(idx); return send(res, 200, publicResult(r, { inSize: st.size })); }
    const abs = absOf(outRel);
    await moveFile(r.tmpOut, abs);
    const outSize = (await fsp.stat(abs)).size;
    return send(res, 200, publicResult(r, { inSize: st.size, outSize, outRel, outPath: abs, url: `/api/file/${newToken(abs, path.basename(abs))}` }));
  }

  if (p === '/api/reset-scan') {
    const body = await readJson(req);
    const s = scans.get(body.scanId);
    if (s) { s.used.clear(); s.byIndex.clear(); }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/clear') {
    const body = await readJson(req);
    if (body.job) await clearJob(String(body.job));
    if (body.scanId) scans.delete(String(body.scanId));
    return send(res, 200, { ok: true });
  }

  if (p === '/api/pick-folder') {
    const body = await readJson(req);
    const dir = await pickFolder(typeof body.initial === 'string' ? body.initial : '', typeof body.title === 'string' ? body.title.slice(0, 120) : '');
    return send(res, 200, { dir });
  }

  if (p === '/api/open') {
    const body = await readJson(req);
    let dir;
    if (body.job) { dir = getJob(String(body.job)).dir; await fsp.mkdir(dir, { recursive: true }); }
    else dir = await requireDir(body.dir, 'Folder');
    openInExplorer(dir);
    return send(res, 200, { ok: true, dir });
  }

  if (p === '/api/export') {
    const body = await readJson(req);
    const j = jobs.get(String(body.job || ''));
    if (!j || !j.outputs.size) throw new HttpError(404, 'Belum ada hasil');
    const dest = await requireDir(body.dir, 'Folder tujuan');
    let count = 0;
    for (const o of j.outputs.values()) {
      const rel = uniqueRel(o.rel, (x) => fs.existsSync(path.join(dest, ...x.split('/'))));
      const target = path.join(dest, ...rel.split('/'));
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(o.abs, target);
      count++;
    }
    return send(res, 200, { ok: true, count, dir: dest });
  }

  throw new HttpError(404, 'Tidak ditemukan');
}

// ---------- start ----------
async function main() {
  if (!fs.existsSync(exe('cwebp'))) {
    console.error(`\n[!] cwebp tidak ditemukan di: ${BIN}\n    Set LIBWEBP_BIN ke folder bin libwebp.\n`);
    process.exit(1);
  }
  if (Boolean(AUTH_USER) !== Boolean(AUTH_PASS)) {
    console.error('\n[!] AUTH_USER dan AUTH_PASS harus diisi keduanya.\n');
    process.exit(1);
  }
  if (SERVER_MODE && !AUTH_USER && env.ALLOW_NO_AUTH !== '1') {
    console.error('\n[!] Mode server tanpa login ditolak demi keamanan.\n'
      + '    Isi AUTH_USER & AUTH_PASS, atau set ALLOW_NO_AUTH=1 jika sudah dilindungi\n'
      + '    lapisan lain (mis. Cloudflare Access / VPN).\n');
    process.exit(1);
  }
  if (AUTH_PASS && AUTH_PASS.length < 12) console.warn('  [peringatan] AUTH_PASS sebaiknya minimal 12 karakter.');
  await fsp.rm(WORK, { recursive: true, force: true }).catch(() => {});
  await fsp.mkdir(TMP, { recursive: true });
  await fsp.mkdir(JOBS_DIR, { recursive: true });

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: e.message || 'Terjadi kesalahan' });
      else res.destroy();
    });
  });

  server.requestTimeout = TIMEOUT_MS + 60_000;
  // Mode lokal: cari port kosong. Mode server: port harus tepat (dipakai reverse proxy).
  const tries = SERVER_MODE ? 1 : 20;
  for (let i = 0; i < tries; i++) {
    PORT = BASE_PORT + i;
    const ok = await new Promise((resolve) => {
      server.once('error', () => resolve(false));
      server.listen(PORT, HOST, () => resolve(true));
    });
    if (ok) break;
    if (i === tries - 1) { console.error(`Port ${PORT} tidak bisa dipakai.`); process.exit(1); }
  }

  const url = `http://${LOOPBACK ? 'localhost' : HOST}:${PORT}`;
  const inf = await info();
  console.log('\n  WebP Studio — libwebp ' + (inf.versions.cwebp || '?'));
  console.log(`  Runtime : ${RUNTIME}`);
  console.log(`  Engine  : ${BIN}`);
  console.log(`  Mode    : ${SERVER_MODE ? `server (login: ${AUTH_USER ? 'aktif' : 'NONAKTIF'}, maks upload ${MAX_UPLOAD / 1048576} MB, ${MAX_PROCS} proses)` : 'lokal'}`);
  console.log(`  Buka    : ${url}\n  (Ctrl+C untuk berhenti)\n`);
  if (IS_WIN && !SERVER_MODE && !env.NO_OPEN) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  setInterval(sweepJobs, 5 * 60 * 1000).unref();

  const shutdown = () => { fs.rmSync(WORK, { recursive: true, force: true }); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
