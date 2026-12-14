// Skema opsi untuk cwebp, gif2webp, dan dwebp (libwebp 1.6.0).
// Skema ini dipakai server (validasi + susun argumen) dan dikirim ke UI (render form).
// Urutan entri = urutan argumen. -preset harus paling depan.

export const ENCODE_EXT = [
  '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.gif', '.webp', '.bmp', '.dib', '.ico',
  '.tif', '.tiff', '.pnm', '.ppm', '.pgm', '.pam', '.heic', '.heif', '.avif', '.jxr', '.wdp', '.hdp', '.dds',
];
export const DECODE_EXT = ['.webp'];

const dim = (label, min = 0) => ({ label, min, max: 16383 });

export const CWEBP = [
  { key: 'preset', flag: '-preset', type: 'select', group: 'dasar', label: 'Preset',
    help: 'Diterapkan paling awal; opsi lain di bawah tetap menimpa nilainya.',
    options: [
      { value: '', label: '— tanpa preset —' },
      { value: 'default', label: 'default' }, { value: 'photo', label: 'photo (foto)' },
      { value: 'picture', label: 'picture (foto indoor/potret)' }, { value: 'drawing', label: 'drawing (gambar garis)' },
      { value: 'icon', label: 'icon (ikon kecil)' }, { value: 'text', label: 'text (teks/screenshot)' },
    ] },
  { key: 'q', flag: '-q', type: 'float', group: 'dasar', label: 'Kualitas', min: 0, max: 100, step: 1, def: 75, slider: true,
    help: '0 = file kecil, 100 = kualitas tinggi. Pada lossless: usaha kompresi.' },
  { key: 'm', flag: '-m', type: 'int', group: 'dasar', label: 'Metode kompresi', min: 0, max: 6, def: 4, slider: true,
    help: '0 = cepat, 6 = paling lambat tapi paling efisien.' },
  { key: 'hint', flag: '-hint', type: 'select', group: 'dasar', label: 'Petunjuk jenis gambar',
    options: [{ value: '', label: '— otomatis —' }, { value: 'photo', label: 'photo' }, { value: 'picture', label: 'picture' }, { value: 'graph', label: 'graph' }] },
  { key: 'sharp_yuv', flag: '-sharp_yuv', type: 'bool', group: 'dasar', label: 'Sharp YUV',
    help: 'Konversi RGB→YUV lebih tajam (lebih lambat). Bagus untuk tepi warna.' },
  { key: 'jpeg_like', flag: '-jpeg_like', type: 'bool', group: 'dasar', label: 'Mirip ukuran JPEG (eksperimental)' },

  { key: 'lossless', flag: '-lossless', type: 'bool', group: 'lossless', label: 'Lossless', help: 'Tanpa kehilangan kualitas sama sekali.' },
  { key: 'z', flag: '-z', type: 'int', group: 'lossless', label: 'Level preset lossless (-z)', min: 0, max: 9, slider: true,
    help: 'Mengaktifkan lossless + menimpa -q/-m. 0 = cepat, 9 = paling lambat.' },
  { key: 'near_lossless', flag: '-near_lossless', type: 'int', group: 'lossless', label: 'Near-lossless', min: 0, max: 100, def: 100, slider: true,
    help: '100 = mati. Makin kecil, makin banyak preprocessing (file lebih kecil).' },
  { key: 'exact', flag: '-exact', type: 'bool', group: 'lossless', label: 'Pertahankan RGB di area transparan' },
  { key: 'alpha_q', flag: '-alpha_q', type: 'int', group: 'lossless', label: 'Kualitas transparansi', min: 0, max: 100, def: 100, slider: true },
  { key: 'alpha_method', flag: '-alpha_method', type: 'select', group: 'lossless', label: 'Metode kompresi alpha',
    options: [{ value: '', label: '— default (1) —' }, { value: '0', label: '0 — tanpa kompresi' }, { value: '1', label: '1 — lossless' }] },
  { key: 'alpha_filter', flag: '-alpha_filter', type: 'select', group: 'lossless', label: 'Filter alpha',
    options: [{ value: '', label: '— default (fast) —' }, { value: 'none', label: 'none' }, { value: 'fast', label: 'fast' }, { value: 'best', label: 'best' }] },
  { key: 'noalpha', flag: '-noalpha', type: 'bool', group: 'lossless', label: 'Buang transparansi' },
  { key: 'blend_alpha', flag: '-blend_alpha', type: 'hex', group: 'lossless', label: 'Campur transparansi dengan warna latar',
    help: 'Contoh 0xffffff untuk latar putih.' },

  { key: 'crop', flag: '-crop', type: 'tuple', group: 'dimensi', label: 'Potong (crop)',
    fields: [dim('x'), dim('y'), dim('lebar', 1), dim('tinggi', 1)], help: 'Dilakukan sebelum resize.' },
  { key: 'resize', flag: '-resize', type: 'tuple', group: 'dimensi', label: 'Ubah ukuran (resize)',
    fields: [dim('lebar'), dim('tinggi')], help: 'Isi 0 pada salah satu sisi untuk menjaga rasio. Contoh: 1600 × 0.' },
  { key: 'resize_mode', flag: '-resize_mode', type: 'select', group: 'dimensi', label: 'Mode resize',
    options: [{ value: '', label: '— always (default) —' }, { value: 'down_only', label: 'down_only — hanya perkecil' },
      { value: 'up_only', label: 'up_only — hanya perbesar' }, { value: 'always', label: 'always' }] },

  { key: 'size', flag: '-size', type: 'int', group: 'target', label: 'Target ukuran file (KB)', min: 1, max: 1048576, scale: 1024,
    help: 'Encoder mencari kualitas agar mendekati ukuran ini. Lebih lambat.' },
  { key: 'psnr', flag: '-psnr', type: 'float', group: 'target', label: 'Target PSNR (dB)', min: 1, max: 99, step: 0.5, help: 'Umumnya ±42.' },
  { key: 'pass', flag: '-pass', type: 'int', group: 'target', label: 'Jumlah pass analisis', min: 1, max: 10, slider: true },
  { key: 'qrange', flag: '-qrange', type: 'tuple', group: 'target', label: 'Rentang kualitas yang diizinkan',
    fields: [{ label: 'min', min: 0, max: 100 }, { label: 'maks', min: 0, max: 100 }] },

  { key: 'segments', flag: '-segments', type: 'int', group: 'lanjut', label: 'Jumlah segmen', min: 1, max: 4, def: 4, slider: true },
  { key: 'sns', flag: '-sns', type: 'int', group: 'lanjut', label: 'Spatial noise shaping', min: 0, max: 100, def: 50, slider: true },
  { key: 'f', flag: '-f', type: 'int', group: 'lanjut', label: 'Kekuatan filter', min: 0, max: 100, def: 60, slider: true },
  { key: 'sharpness', flag: '-sharpness', type: 'int', group: 'lanjut', label: 'Ketajaman filter', min: 0, max: 7, def: 0, slider: true,
    help: '0 = paling tajam, 7 = paling halus.' },
  { key: 'filter_type', type: 'select', group: 'lanjut', label: 'Jenis filter',
    options: [{ value: '', label: '— default —' }, { value: 'strong', label: 'strong', args: ['-strong'] }, { value: 'nostrong', label: 'simple (nostrong)', args: ['-nostrong'] }] },
  { key: 'af', flag: '-af', type: 'bool', group: 'lanjut', label: 'Auto-filter (eksperimental)', help: 'Atur kekuatan filter otomatis.' },
  { key: 'partition_limit', flag: '-partition_limit', type: 'int', group: 'lanjut', label: 'Batas partisi', min: 0, max: 100, slider: true },
  { key: 'pre', flag: '-pre', type: 'int', group: 'lanjut', label: 'Filter pre-processing (eksperimental)', min: 0, max: 7 },

  { key: 'metadata', flag: '-metadata', type: 'multi', group: 'meta', label: 'Salin metadata', choices: ['all', 'exif', 'icc', 'xmp'],
    help: 'Kosong = tidak ada (default). EXIF bisa memuat lokasi GPS; jangan disalin untuk foto publik.' },
  { key: 'mt', flag: '-mt', type: 'bool', group: 'meta', label: 'Multi-threading' },
  { key: 'low_memory', flag: '-low_memory', type: 'bool', group: 'meta', label: 'Hemat memori (lebih lambat)' },
  { key: 'noasm', flag: '-noasm', type: 'bool', group: 'meta', label: 'Matikan optimasi assembly' },

  { key: 'print_psnr', flag: '-print_psnr', type: 'bool', group: 'debug', label: 'Cetak PSNR' },
  { key: 'print_ssim', flag: '-print_ssim', type: 'bool', group: 'debug', label: 'Cetak SSIM' },
  { key: 'print_lsim', flag: '-print_lsim', type: 'bool', group: 'debug', label: 'Cetak LSIM' },
  { key: 'v', flag: '-v', type: 'bool', group: 'debug', label: 'Verbose (waktu proses)' },
];

export const GIF2WEBP = [
  { key: 'lossy', flag: '-lossy', type: 'bool', group: 'dasar', label: 'Lossy', help: 'Default GIF dikodekan lossless.' },
  { key: 'mixed', flag: '-mixed', type: 'bool', group: 'dasar', label: 'Campuran (lossy/lossless per frame)' },
  { key: 'q', flag: '-q', type: 'float', group: 'dasar', label: 'Kualitas', min: 0, max: 100, step: 1, def: 75, slider: true },
  { key: 'm', flag: '-m', type: 'int', group: 'dasar', label: 'Metode kompresi', min: 0, max: 6, def: 4, slider: true },
  { key: 'min_size', flag: '-min_size', type: 'bool', group: 'dasar', label: 'Perkecil ukuran semaksimal mungkin' },
  { key: 'near_lossless', flag: '-near_lossless', type: 'int', group: 'dasar', label: 'Near-lossless', min: 0, max: 100, def: 100, slider: true },
  { key: 'sharp_yuv', flag: '-sharp_yuv', type: 'bool', group: 'dasar', label: 'Sharp YUV (lossy saja)' },
  { key: 'f', flag: '-f', type: 'int', group: 'dasar', label: 'Kekuatan filter', min: 0, max: 100, slider: true },
  { key: 'kmin', flag: '-kmin', type: 'int', group: 'kf', label: 'Jarak keyframe minimum', min: 0, max: 100000 },
  { key: 'kmax', flag: '-kmax', type: 'int', group: 'kf', label: 'Jarak keyframe maksimum', min: 0, max: 100000 },
  { key: 'loop_compatibility', flag: '-loop_compatibility', type: 'bool', group: 'kf', label: 'Kompatibilitas loop Chrome lama' },
  { key: 'metadata', flag: '-metadata', type: 'multi', group: 'meta', label: 'Salin metadata', choices: ['none', 'all', 'icc', 'xmp'],
    help: 'Kosong = default (xmp).' },
  { key: 'mt', flag: '-mt', type: 'bool', group: 'meta', label: 'Multi-threading' },
  { key: 'v', flag: '-v', type: 'bool', group: 'meta', label: 'Verbose' },
];

export const DWEBP_FORMATS = { '': 'png', pam: 'pam', ppm: 'ppm', bmp: 'bmp', tiff: 'tiff', pgm: 'pgm', yuv: 'yuv' };

export const DWEBP = [
  { key: 'format', type: 'select', group: 'format', label: 'Format output',
    options: [
      { value: '', label: 'PNG (default)' }, { value: 'bmp', label: 'BMP', args: ['-bmp'] }, { value: 'tiff', label: 'TIFF', args: ['-tiff'] },
      { value: 'pam', label: 'PAM (RGBA mentah)', args: ['-pam'] }, { value: 'ppm', label: 'PPM (RGB mentah)', args: ['-ppm'] },
      { value: 'pgm', label: 'PGM (YUV grayscale)', args: ['-pgm'] }, { value: 'yuv', label: 'YUV (mentah)', args: ['-yuv'] },
    ] },
  { key: 'alpha', flag: '-alpha', type: 'bool', group: 'format', label: 'Simpan plane alpha saja' },
  { key: 'nofancy', flag: '-nofancy', type: 'bool', group: 'kualitas', label: 'Tanpa fancy upscaler YUV420' },
  { key: 'nofilter', flag: '-nofilter', type: 'bool', group: 'kualitas', label: 'Matikan in-loop filter' },
  { key: 'nodither', flag: '-nodither', type: 'bool', group: 'kualitas', label: 'Matikan dithering' },
  { key: 'dither', flag: '-dither', type: 'int', group: 'kualitas', label: 'Kekuatan dithering', min: 0, max: 100, slider: true },
  { key: 'alpha_dither', flag: '-alpha_dither', type: 'bool', group: 'kualitas', label: 'Dithering plane alpha' },
  { key: 'crop', flag: '-crop', type: 'tuple', group: 'dimensi', label: 'Potong (crop)', fields: [dim('x'), dim('y'), dim('lebar', 1), dim('tinggi', 1)] },
  { key: 'resize', flag: '-resize', type: 'tuple', group: 'dimensi', label: 'Ubah ukuran', fields: [dim('lebar'), dim('tinggi')],
    help: 'Isi 0 pada salah satu sisi untuk menjaga rasio.' },
  { key: 'flip', flag: '-flip', type: 'bool', group: 'dimensi', label: 'Balik vertikal' },
  { key: 'mt', flag: '-mt', type: 'bool', group: 'perf', label: 'Multi-threading' },
  { key: 'noasm', flag: '-noasm', type: 'bool', group: 'perf', label: 'Matikan optimasi assembly' },
  { key: 'v', flag: '-v', type: 'bool', group: 'perf', label: 'Verbose' },
];

export const GROUPS = {
  cwebp: [['dasar', 'Dasar'], ['lossless', 'Lossless & transparansi'], ['dimensi', 'Ukuran & potong'],
    ['target', 'Target ukuran / kualitas'], ['lanjut', 'Tuning lanjutan'], ['meta', 'Metadata & performa'], ['debug', 'Diagnostik']],
  gif2webp: [['dasar', 'Kompresi'], ['kf', 'Keyframe & loop'], ['meta', 'Metadata & performa']],
  dwebp: [['format', 'Format output'], ['kualitas', 'Kualitas decode'], ['dimensi', 'Ukuran & orientasi'], ['perf', 'Performa']],
};

export const SCHEMAS = { cwebp: CWEBP, gif2webp: GIF2WEBP, dwebp: DWEBP };

class OptError extends Error {}

function num(o, v, label = o.label) {
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) throw new OptError(`${label}: harus berupa angka`);
  if (o.type === 'int' || o.type === 'tuple' || !o.type) {
    if (!Number.isInteger(n)) throw new OptError(`${label}: harus bilangan bulat`);
  }
  if (o.min != null && n < o.min) throw new OptError(`${label}: minimal ${o.min}`);
  if (o.max != null && n > o.max) throw new OptError(`${label}: maksimal ${o.max}`);
  return n;
}

const empty = (v) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && v.every((x) => x === '' || x == null));

/** Susun argumen CLI dari nilai opsi. Melempar OptError bila ada nilai tidak valid. */
export function buildArgs(tool, values = {}) {
  const schema = SCHEMAS[tool];
  if (!schema) throw new OptError(`Tool tidak dikenal: ${tool}`);
  if (values && typeof values !== 'object') throw new OptError('Format opsi tidak valid');
  const known = new Set(schema.map((o) => o.key));
  for (const k of Object.keys(values || {})) if (!known.has(k)) throw new OptError(`Opsi tidak dikenal: ${k}`);

  const args = [];
  for (const o of schema) {
    const v = values?.[o.key];
    if (empty(v)) continue;
    switch (o.type) {
      case 'bool':
        if (v !== true) throw new OptError(`${o.label}: nilai tidak valid`);
        args.push(o.flag);
        break;
      case 'int':
      case 'float': {
        const n = num(o, v);
        args.push(o.flag, String(o.scale ? Math.round(n * o.scale) : n));
        break;
      }
      case 'select': {
        const opt = o.options.find((x) => x.value === String(v));
        if (!opt) throw new OptError(`${o.label}: pilihan tidak valid`);
        if (opt.args) args.push(...opt.args);
        else if (opt.value !== '') args.push(o.flag, opt.value);
        break;
      }
      case 'multi': {
        if (!Array.isArray(v)) throw new OptError(`${o.label}: format tidak valid`);
        for (const x of v) if (!o.choices.includes(x)) throw new OptError(`${o.label}: "${x}" tidak valid`);
        if (v.includes('none') && v.length > 1) throw new OptError(`${o.label}: "none" tidak bisa digabung`);
        args.push(o.flag, [...new Set(v)].join(','));
        break;
      }
      case 'tuple': {
        if (!Array.isArray(v) || v.length !== o.fields.length) throw new OptError(`${o.label}: format tidak valid`);
        if (v.some((x) => x === '' || x == null)) throw new OptError(`${o.label}: lengkapi semua kolom (${o.fields.map((f) => f.label).join(', ')})`);
        const ns = v.map((x, i) => num({ ...o.fields[i], type: 'tuple' }, x, `${o.label} (${o.fields[i].label})`));
        if (o.key === 'resize' && ns.every((n) => n === 0)) throw new OptError(`${o.label}: lebar dan tinggi tidak boleh sama-sama 0`);
        if (o.key === 'qrange' && ns[0] > ns[1]) throw new OptError(`${o.label}: min tidak boleh lebih dari maks`);
        args.push(o.flag, ...ns.map(String));
        break;
      }
      case 'hex': {
        const m = /^(?:0x|#)?([0-9a-fA-F]{6})$/.exec(String(v).trim());
        if (!m) throw new OptError(`${o.label}: format warna harus 0xRRGGBB`);
        args.push(o.flag, '0x' + m[1].toLowerCase());
        break;
      }
      default:
        throw new OptError(`Tipe opsi tidak dikenal: ${o.type}`);
    }
  }
  return args;
}

export { OptError };
