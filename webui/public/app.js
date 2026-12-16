// WebP Studio — UI
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const extOf = (n) => { const m = /\.[^./\\]+$/.exec(n || ''); return m ? m[0].toLowerCase() : ''; };
const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const fmtBytes = (n) => n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${nf.format(n / 1024)} KB` : `${nf.format(n / 1048576)} MB`;
const fmtMs = (ms) => ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${nf.format(ms / 1000)} d`;
const BROWSER_EXT = ['.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.gif', '.webp', '.bmp', '.ico', '.avif', '.svg'];
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
}));

async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-webp-ui': '1' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3500);
}

// ---------- profil ----------
const PROFILES = [
  { id: 'default', mode: 'encode', label: 'Default libwebp', values: {} },
  { id: 'web', mode: 'encode', label: 'Web — foto (disarankan)',
    values: { cwebp: { preset: 'photo', q: 80, m: 6, sharp_yuv: true, resize: [1920, 0], resize_mode: 'down_only', mt: true },
      gif2webp: { lossy: true, q: 75, m: 6, mt: true } } },
  { id: 'small', mode: 'encode', label: 'Ukuran kecil',
    values: { cwebp: { preset: 'photo', q: 65, m: 6, af: true, resize: [1280, 0], resize_mode: 'down_only', mt: true },
      gif2webp: { lossy: true, q: 60, m: 6, min_size: true, mt: true } } },
  { id: 'target', mode: 'encode', label: 'Target ±150 KB',
    values: { cwebp: { m: 6, size: 150, pass: 6, resize: [1920, 0], resize_mode: 'down_only', mt: true } } },
  { id: 'thumb', mode: 'encode', label: 'Thumbnail 400px',
    values: { cwebp: { q: 70, m: 6, resize: [400, 0], resize_mode: 'down_only', mt: true } } },
  { id: 'hq', mode: 'encode', label: 'Kualitas tinggi',
    values: { cwebp: { q: 92, m: 6, sharp_yuv: true, metadata: ['icc'], mt: true }, gif2webp: { mixed: true, q: 90, m: 6, mt: true } } },
  { id: 'lossless', mode: 'encode', label: 'Lossless', values: { cwebp: { z: 6, mt: true }, gif2webp: { m: 6, mt: true } } },
  { id: 'hq100', mode: 'encode', label: 'Jernih ≤ 100 KB',
    values: { cwebp: { preset: 'photo', q: 90, m: 6, sharp_yuv: true, mt: true }, gif2webp: { lossy: true, q: 85, m: 6, mt: true } },
    app: { maxKB: 100, fitMode: 'quality' } },
  { id: 'hq200', mode: 'encode', label: 'Jernih ≤ 200 KB',
    values: { cwebp: { preset: 'photo', q: 90, m: 6, sharp_yuv: true, mt: true }, gif2webp: { lossy: true, q: 85, m: 6, mt: true } },
    app: { maxKB: 200, fitMode: 'quality' } },
  { id: 'lossless100', mode: 'encode', label: 'Lossless ≤ 100 KB',
    values: { cwebp: { mt: true }, gif2webp: { m: 6, min_size: true, mt: true } }, app: { maxKB: 100, fitMode: 'near' } },
  { id: 'lossless100strict', mode: 'encode', label: 'Lossless murni ≤ 100 KB',
    values: { cwebp: { mt: true }, gif2webp: { m: 6, min_size: true, mt: true } }, app: { maxKB: 100, fitMode: 'strict' } },
  { id: 'graphic', mode: 'encode', label: 'Logo / grafis transparan',
    values: { cwebp: { lossless: true, near_lossless: 60, q: 100, m: 6, mt: true } } },
  { id: 'png', mode: 'decode', label: 'PNG', values: { dwebp: { mt: true } } },
  { id: 'png-clean', mode: 'decode', label: 'PNG tanpa dithering', values: { dwebp: { nodither: true, mt: true } } },
  { id: 'bmp', mode: 'decode', label: 'BMP', values: { dwebp: { format: 'bmp', mt: true } } },
  { id: 'tiff', mode: 'decode', label: 'TIFF', values: { dwebp: { format: 'tiff', mt: true } } },
];

// ---------- state ----------
const STORE = 'webp-studio.v1';
const S = Object.assign({
  mode: 'encode', source: 'upload', tool: 'cwebp', profile: 'web',
  values: { cwebp: {}, gif2webp: {}, dwebp: {} },
  app: { nameMode: 'replace', suffix: '', gifMode: 'anim', concurrency: 0, keepStructure: true, skipExisting: false, recursive: true },
  dirIn: '', dirOut: '', view: 'slider',
}, (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })());
S.values = Object.assign({ cwebp: {}, gif2webp: {}, dwebp: {} }, S.values);

let INFO = null;
let items = [];
let seq = 0;
let jobId = uuid();
let scan = null; // { id, root, outDir }
let running = false;
let stopFlag = false;
let optsError = null;

const save = () => {
  const { values, app, mode, source, tool, profile, dirIn, dirOut, view } = S;
  localStorage.setItem(STORE, JSON.stringify({ values, app, mode, source, tool, profile, dirIn, dirOut, view }));
};
const currentOpts = () => ({ mode: S.mode, cwebp: S.values.cwebp, gif2webp: S.values.gif2webp, dwebp: S.values.dwebp, app: S.app });

// ---------- opsi engine ----------
const isEmpty = (v) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && v.every((x) => x === '' || x == null));

function setVal(tool, key, v) {
  if (isEmpty(v)) delete S.values[tool][key];
  else S.values[tool][key] = v;
  S.profile = null;
  renderProfiles();
  onOptsChanged();
}

function field(tool, o) {
  const v = S.values[tool][o.key];
  const el = document.createElement('div');
  el.className = `field ${o.type} ${isEmpty(v) ? 'unset' : 'set'}`;
  const id = `f-${tool}-${o.key}`;
  const flag = o.flag ? `<code>${esc(o.flag)}</code>` : '';
  const help = o.help ? `<div class="help">${esc(o.help)}</div>` : '';
  const mark = () => { const cur = S.values[tool][o.key]; el.classList.toggle('set', !isEmpty(cur)); el.classList.toggle('unset', isEmpty(cur)); updateBadges(); };

  if (o.type === 'bool') {
    el.innerHTML = `<div class="top-line"><label class="name"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${esc(o.label)}</label>${flag}</div>${help}`;
    $('input', el).addEventListener('change', (e) => { setVal(tool, o.key, e.target.checked); mark(); });
    return el;
  }

  if (o.type === 'int' || o.type === 'float') {
    const step = o.step || (o.type === 'int' ? 1 : 'any');
    const ph = o.def != null ? o.def : '';
    el.innerHTML = `<div class="top-line"><label class="name" for="${id}">${esc(o.label)}</label>${flag}</div>
      <div class="ctl">${o.slider ? `<input type="range" min="${o.min}" max="${o.max}" step="${step}" value="${v ?? ph ?? o.min}">` : ''}
        <input type="number" id="${id}" min="${o.min ?? ''}" max="${o.max ?? ''}" step="${step}" placeholder="${esc(ph === '' ? 'default' : ph)}" value="${v ?? ''}" class="${o.slider ? '' : 'grow'}">
        <button class="link reset" title="Kembalikan ke default">↺</button></div>${help}`;
    const num = $('input[type=number]', el);
    const rng = $('input[type=range]', el);
    if (!o.slider) num.style.width = '100%';
    const commit = (raw) => { setVal(tool, o.key, raw === '' ? '' : Number(raw)); mark(); };
    num.addEventListener('input', () => { if (rng && num.value !== '') rng.value = num.value; commit(num.value); });
    rng?.addEventListener('input', () => { num.value = rng.value; commit(rng.value); });
    $('.reset', el).addEventListener('click', () => { num.value = ''; if (rng) rng.value = ph !== '' ? ph : o.min; commit(''); });
    return el;
  }

  if (o.type === 'select') {
    el.innerHTML = `<div class="top-line"><label class="name" for="${id}">${esc(o.label)}</label>${flag}</div>
      <div class="ctl"><select id="${id}">${o.options.map((x) => `<option value="${esc(x.value)}" ${String(v ?? '') === x.value ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>${help}`;
    $('select', el).addEventListener('change', (e) => { setVal(tool, o.key, e.target.value); mark(); });
    return el;
  }

  if (o.type === 'multi') {
    const cur = Array.isArray(v) ? v : [];
    el.innerHTML = `<div class="top-line"><span class="name">${esc(o.label)}</span>${flag}</div>
      <div class="multi">${o.choices.map((c) => `<label><input type="checkbox" value="${c}" ${cur.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div>${help}`;
    $$('input', el).forEach((cb) => cb.addEventListener('change', () => {
      setVal(tool, o.key, $$('input:checked', el).map((x) => x.value)); mark();
    }));
    return el;
  }

  if (o.type === 'tuple') {
    const cur = Array.isArray(v) ? v : o.fields.map(() => '');
    el.innerHTML = `<div class="top-line"><span class="name">${esc(o.label)}</span>${flag}</div>
      <div class="ctl"><div class="tuple grow" style="--n:${o.fields.length}">${o.fields.map((f, i) =>
        `<input type="number" min="${f.min}" max="${f.max}" step="1" placeholder="${esc(f.label)}" title="${esc(f.label)}" value="${cur[i] ?? ''}">`).join('')}</div>
      <button class="link reset" title="Kosongkan">↺</button></div>${help}`;
    const ins = $$('.tuple input', el);
    const commit = () => { setVal(tool, o.key, ins.map((x) => (x.value === '' ? '' : Number(x.value)))); mark(); };
    ins.forEach((x) => x.addEventListener('input', commit));
    $('.reset', el).addEventListener('click', () => { ins.forEach((x) => (x.value = '')); commit(); });
    return el;
  }

  if (o.type === 'hex') {
    const hex = v ? '#' + String(v).replace(/^(0x|#)/, '') : '#ffffff';
    el.innerHTML = `<div class="top-line"><label class="name" for="${id}">${esc(o.label)}</label>${flag}</div>
      <div class="ctl"><input type="color" value="${esc(hex)}"><input id="${id}" class="grow" placeholder="0xRRGGBB" value="${esc(v ?? '')}">
      <button class="link reset" title="Kosongkan">↺</button></div>${help}`;
    const col = $('input[type=color]', el);
    const txt = $(`#${id}`, el);
    col.addEventListener('input', () => { txt.value = '0x' + col.value.slice(1); setVal(tool, o.key, txt.value); mark(); });
    txt.addEventListener('input', () => { if (/^(0x|#)?[0-9a-f]{6}$/i.test(txt.value)) col.value = '#' + txt.value.replace(/^(0x|#)/, ''); setVal(tool, o.key, txt.value.trim()); mark(); });
    $('.reset', el).addEventListener('click', () => { txt.value = ''; setVal(tool, o.key, ''); mark(); });
    return el;
  }
  return el;
}

function toolsForMode() {
  return S.mode === 'encode'
    ? [['cwebp', 'Gambar statis (cwebp)'], ['gif2webp', 'GIF animasi (gif2webp)']]
    : [['dwebp', 'Decode (dwebp)']];
}

function renderOptions() {
  const tools = toolsForMode();
  if (!tools.some(([t]) => t === S.tool)) S.tool = tools[0][0];
  $('#toolTabs').innerHTML = tools.map(([t, l]) => `<button data-tool="${t}" aria-selected="${t === S.tool}">${esc(l)}</button>`).join('');
  $('#toolTabs').hidden = tools.length < 2;
  $$('#toolTabs button').forEach((b) => b.addEventListener('click', () => { S.tool = b.dataset.tool; save(); renderOptions(); }));

  const host = $('#opts');
  host.innerHTML = '';
  const schema = INFO.schemas[S.tool];
  const openSet = new Set(JSON.parse(sessionStorage.getItem('openGroups') || '["cwebp:dasar","gif2webp:dasar","dwebp:format"]'));
  for (const [g, label] of INFO.groups[S.tool]) {
    const d = document.createElement('details');
    d.className = 'grp';
    d.dataset.group = g;
    d.open = openSet.has(`${S.tool}:${g}`);
    d.innerHTML = `<summary>${esc(label)}<span class="badge" hidden></span></summary><div class="fields"></div>`;
    const box = $('.fields', d);
    for (const o of schema.filter((x) => x.group === g)) box.append(field(S.tool, o));
    d.addEventListener('toggle', () => {
      const key = `${S.tool}:${g}`;
      d.open ? openSet.add(key) : openSet.delete(key);
      sessionStorage.setItem('openGroups', JSON.stringify([...openSet]));
    });
    host.append(d);
  }
  updateBadges();
}

function updateBadges() {
  const schema = INFO.schemas[S.tool];
  $$('#opts details.grp').forEach((d) => {
    const n = schema.filter((o) => o.group === d.dataset.group && !isEmpty(S.values[S.tool][o.key])).length;
    const b = $('.badge', d);
    b.hidden = !n;
    b.textContent = n;
  });
}

function renderProfiles() {
  const list = PROFILES.filter((p) => p.mode === S.mode);
  $('#profiles').innerHTML = list.map((p) => `<button class="chip ${S.profile === p.id ? 'on' : ''}" data-p="${p.id}">${esc(p.label)}</button>`).join('');
  $$('#profiles .chip').forEach((b) => b.addEventListener('click', () => applyProfile(b.dataset.p)));
}

function applyProfile(id) {
  const p = PROFILES.find((x) => x.id === id);
  if (!p) return;
  const tools = p.mode === 'encode' ? ['cwebp', 'gif2webp'] : ['dwebp'];
  for (const t of tools) S.values[t] = structuredClone(p.values[t] || {});
  if (p.mode === 'encode') {
    S.app.maxKB = p.app?.maxKB ?? 0;
    if (p.app?.fitMode) S.app.fitMode = p.app.fitMode;
    syncAppInputs();
  }
  S.profile = id;
  renderProfiles();
  renderOptions();
  onOptsChanged();
  toast(`Profil "${p.label}" diterapkan`);
}

let cmdTimer;
function onOptsChanged() {
  save();
  clearTimeout(cmdTimer);
  cmdTimer = setTimeout(updateCmd, 180);
}

async function updateCmd() {
  const box = $('#cmd');
  try {
    const r = await api('/api/args', { opts: currentOpts() });
    optsError = null;
    const lines = S.mode === 'decode' ? [r.dwebp] : S.app.gifMode === 'anim' ? [r.cwebp, r.gif2webp] : [r.cwebp];
    box.innerHTML = lines.map((l) => `<code>${esc(l)}</code>`).join('');
    if (S.mode === 'encode' && S.app.maxKB > 0) {
      const steps = { quality: `kualitas dikunci (-q ${S.values.cwebp.q ?? 75}) → cari lebar terbesar yang muat`, near: 'lossless → near-lossless 60/30 → perkecil dimensi', strict: 'lossless → perkecil dimensi (tetap lossless)', lossy: 'lossless → near-lossless 60/30 → lossy target ukuran → perkecil dimensi bila perlu' }[S.app.fitMode || 'near'];
      box.insertAdjacentHTML('beforeend', `<div class="note">Batas <b>${S.app.maxKB} KB</b> aktif untuk cwebp: ${steps}. Opsi lossless/-z/-size di atas diatur otomatis.</div>`);
    }
  } catch (e) {
    optsError = e.message;
    box.innerHTML = `<div class="err">⚠ ${esc(e.message)}</div>`;
  }
  updateButtons();
}

// ---------- antrean ----------
const supported = (name) => (S.mode === 'decode' ? INFO.decodeExt : INFO.encodeExt).includes(extOf(name));

function addFiles(list) {
  if (S.source !== 'upload') return;
  const known = new Set(items.map((i) => `${i.rel}|${i.size}`));
  const all = new Set([...INFO.encodeExt, ...INFO.decodeExt]);
  const maxBytes = (INFO.maxUploadMB || 0) * 1048576;
  let added = 0, ignored = 0, tooBig = 0;
  for (const { file, rel } of list) {
    if (!all.has(extOf(file.name))) { ignored++; continue; }
    if (maxBytes && file.size > maxBytes) { tooBig++; continue; }
    const r = rel || file.name;
    if (known.has(`${r}|${file.size}`)) continue;
    known.add(`${r}|${file.size}`);
    items.push({ id: ++seq, name: file.name, rel: r, size: file.size, file, status: 'queued' });
    added++;
  }
  renderTable();
  if (tooBig) toast(`${tooBig} file dilewati: lebih dari ${INFO.maxUploadMB} MB per file`, 'error');
  if (added) toast(`${added} file ditambahkan${ignored ? `, ${ignored} bukan gambar dilewati` : ''}`);
  else if (ignored) toast(`${ignored} file bukan format gambar yang didukung`, 'error');
}

async function walkEntry(entry, prefix, out) {
  if (entry.isFile) {
    const f = await new Promise((ok, ko) => entry.file(ok, ko));
    out.push({ file: f, rel: prefix + f.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    let batch;
    do {
      batch = await new Promise((ok, ko) => reader.readEntries(ok, ko));
      for (const c of batch) await walkEntry(c, `${prefix}${entry.name}/`, out);
    } while (batch.length);
  }
}

function rowHtml(it) {
  const r = it.res || {};
  const outName = r.outRel || r.outPath || '';
  const thumbUrl = r.url && BROWSER_EXT.includes(extOf(outName)) ? r.url : null;
  const pct = r.outSize != null && it.size ? (1 - r.outSize / it.size) * 100 : null;
  const saveHtml = pct == null ? '—' : `<span class="${pct >= 0 ? 'pos' : 'neg'}">${pct >= 0 ? '−' : '+'}${nf.format(Math.abs(pct))}%</span>`;
  const dims = r.width ? `${r.width}×${r.height}${r.animated ? ' ▶' : ''}` : '—';
  const label = { queued: 'Antre', working: 'Proses…', done: 'Selesai', error: 'Gagal', skipped: 'Dilewati' }[it.status];
  const dir = it.rel.includes('/') ? it.rel.slice(0, it.rel.lastIndexOf('/')) : '';
  return `<td><span class="thumb" ${thumbUrl ? `style="background-image:url('${thumbUrl}')"` : ''}></span></td>
    <td class="fname" title="${esc(it.rel)}">${esc(it.name)}${dir ? `<small>${esc(dir)}/</small>` : ''}</td>
    <td class="r">${fmtBytes(it.size)}</td>
    <td class="r">${fmtBytes(r.outSize)}</td>
    <td class="r">${saveHtml}</td>
    <td class="r">${dims}</td>
    <td class="r">${it.status === 'done' ? fmtMs(r.ms) : '—'}</td>
    <td><span class="st ${it.status}">${label}</span>${it.msg ? `<span class="msg ${r.fit ? (r.fit.fits ? 'ok' : 'warn') : ''}">${esc(it.msg)}</span>` : ''}</td>
    <td class="c-act"><div class="acts">
      ${it.res && (r.url || r.log) ? `<button class="btn sm" data-act="detail">Detail</button>` : ''}
      ${r.url ? `<a class="btn sm" href="${r.url}?dl=1" title="Unduh">⇩</a>` : ''}
    </div></td>`;
}

function matchesFilter(it) {
  const f = $('#filter').value;
  const q = $('#search').value.trim().toLowerCase();
  if (q && !it.rel.toLowerCase().includes(q)) return false;
  if (f === 'all') return true;
  if (f === 'bigger') return it.status === 'done' && it.res?.outSize >= it.size;
  return it.status === f;
}

function renderRow(it) {
  if (!it.el) {
    it.el = document.createElement('tr');
    it.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b?.dataset.act === 'detail') openDetail(it);
    });
  }
  it.el.innerHTML = rowHtml(it);
  it.el.hidden = !matchesFilter(it);
}

function renderTable() {
  const tb = $('#rows');
  const frag = document.createDocumentFragment();
  for (const it of items) { renderRow(it); frag.append(it.el); }
  tb.replaceChildren(frag);
  $('#empty').hidden = items.length > 0;
  renderStats();
}

function renderStats() {
  const c = { queued: 0, working: 0, done: 0, error: 0, skipped: 0 };
  let inSum = 0, outSum = 0;
  for (const it of items) {
    c[it.status]++;
    if (it.status === 'done' && it.res?.outSize != null) { inSum += it.size; outSum += it.res.outSize; }
  }
  const total = items.length;
  const finished = c.done + c.error + c.skipped;
  $('#progress').style.width = total ? `${(finished / total) * 100}%` : '0';
  const savePct = inSum ? (1 - outSum / inSum) * 100 : 0;
  $('#stats').innerHTML = total ? `
    <span><b>${finished}</b> / ${total} file</span>
    <span>Selesai <b>${c.done}</b></span>
    ${c.error ? `<span>Gagal <b style="color:var(--err)">${c.error}</b></span>` : ''}
    ${c.skipped ? `<span>Dilewati <b>${c.skipped}</b></span>` : ''}
    ${c.done ? `<span>Total <b>${fmtBytes(inSum)}</b> → <b>${fmtBytes(outSum)}</b></span>
      <span class="save">Hemat <b>${nf.format(savePct)}%</b> (${fmtBytes(Math.max(inSum - outSum, 0))})</span>` : ''}` : '';
  updateButtons();
}

function updateButtons() {
  const count = (s) => items.filter((i) => i.status === s).length;
  const done = count('done');
  $('#btnStart').disabled = running || !count('queued') || !!optsError;
  $('#btnStop').hidden = !running;
  $('#btnRerun').disabled = running || !items.length || !!optsError;
  $('#btnRetry').hidden = running || !count('error');
  $('#btnClear').disabled = running || !items.length;
  const up = S.source === 'upload';
  const desk = !!INFO.features?.desktop;
  $('#btnZip').hidden = !up;
  $('#btnExport').hidden = !up || !desk;
  $('#btnOpen').hidden = !desk;
  $('#btnZip').disabled = !done;
  $('#btnExport').disabled = !done || running;
  $('#btnOpen').disabled = up ? !done : !scan;
}

// ---------- proses ----------
async function processItem(it, opts) {
  if (!supported(it.name)) {
    Object.assign(it, { status: 'skipped', msg: S.mode === 'decode' ? 'Bukan file WebP' : 'Format tidak didukung', res: null });
    return renderRow(it);
  }
  it.status = 'working'; it.msg = ''; it.res = null;
  renderRow(it); renderStats();
  try {
    let res;
    if (it.file) {
      const r = await fetch(`/api/convert?job=${jobId}`, {
        method: 'POST', body: it.file,
        headers: {
          'x-webp-ui': '1', 'content-type': 'application/octet-stream',
          'x-name': encodeURIComponent(it.name), 'x-rel': encodeURIComponent(it.rel),
          'x-opts': encodeURIComponent(JSON.stringify(opts)),
        },
      });
      res = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      if (!r.ok) throw new Error(res.error || `HTTP ${r.status}`);
    } else {
      res = await api('/api/convert-path', { scanId: scan.id, index: it.index, opts });
    }
    it.res = res;
    it.status = res.status;
    it.msg = res.status === 'done' ? res.note || (res.outSize >= it.size ? 'Hasil lebih besar dari asli' : '') : res.error || '';
  } catch (e) {
    it.status = 'error';
    it.msg = e.message;
  }
  renderRow(it); renderStats();
}

async function start() {
  if (running) return;
  await updateCmd();
  if (optsError) return toast(optsError, 'error');
  const queue = items.filter((i) => i.status === 'queued');
  if (!queue.length) return toast('Tidak ada file dalam antrean');
  const opts = structuredClone(currentOpts());
  running = true; stopFlag = false;
  updateButtons();
  const t0 = performance.now();
  const n = Math.max(1, Math.min(16, Number(S.app.concurrency) || Math.min(4, INFO.cpus || 4)));
  let idx = 0;
  const worker = async () => { while (!stopFlag && idx < queue.length) await processItem(queue[idx++], opts); };
  await Promise.all(Array.from({ length: n }, worker));
  running = false;
  renderStats();
  const ok = queue.filter((i) => i.status === 'done').length;
  const bad = queue.filter((i) => i.status === 'error').length;
  toast(stopFlag ? `Dihentikan. ${ok} file selesai.` : `Selesai: ${ok} berhasil${bad ? `, ${bad} gagal` : ''} dalam ${fmtMs(Math.round(performance.now() - t0))}`, bad ? 'error' : 'ok');
}

async function rerunAll() {
  if (running || !items.length) return;
  if (S.source === 'upload') {
    await api('/api/clear', { job: jobId }).catch(() => {});
    jobId = uuid();
  } else if (scan) {
    await api('/api/reset-scan', { scanId: scan.id }).catch(() => {});
  }
  items.forEach((i) => { i.status = 'queued'; i.res = null; i.msg = ''; });
  renderTable();
  start();
}

async function clearAll() {
  if (running) return;
  if (items.length && !confirm('Kosongkan daftar file? Hasil konversi upload yang belum diunduh akan dihapus.')) return false;
  if (S.source === 'upload') { await api('/api/clear', { job: jobId }).catch(() => {}); jobId = uuid(); }
  else if (scan) { await api('/api/clear', { scanId: scan.id }).catch(() => {}); scan = null; }
  items = [];
  renderTable();
  return true;
}

async function scanFolder() {
  const dir = $('#dirIn').value.trim();
  if (!dir) return toast('Isi folder sumber terlebih dahulu', 'error');
  const btn = $('#btnScan');
  btn.disabled = true; btn.textContent = 'Memindai…';
  try {
    if (scan) await api('/api/clear', { scanId: scan.id }).catch(() => {});
    const r = await api('/api/scan', { dir, outDir: $('#dirOut').value.trim(), recursive: S.app.recursive, mode: S.mode });
    scan = { id: r.scanId, root: r.root, outDir: r.outDir };
    $('#dirOut').placeholder = r.outDir;
    items = r.files.map((f) => ({ id: ++seq, name: f.rel.split('/').pop(), rel: f.rel, size: f.size, index: f.index, status: 'queued' }));
    renderTable();
    toast(r.files.length ? `${r.files.length} gambar ditemukan. Output → ${r.outDir}` : 'Tidak ada gambar yang didukung di folder ini', r.files.length ? 'ok' : 'error');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Pindai folder';
  }
}

// ---------- detail / bandingkan ----------
let objUrl = null;
function openDetail(it) {
  const r = it.res || {};
  const dlg = $('#dlg');
  $('#dlgTitle').textContent = it.rel;
  if (objUrl) URL.revokeObjectURL(objUrl);
  objUrl = null;
  let srcUrl = null;
  if (BROWSER_EXT.includes(extOf(it.name))) {
    if (it.file) srcUrl = objUrl = URL.createObjectURL(it.file);
    else if (scan) srcUrl = `/api/src/${scan.id}/${it.index}`;
  }
  const outUrl = r.url && BROWSER_EXT.includes(extOf(r.outRel || r.outPath || '')) ? r.url : null;
  const draw = () => {
    const box = $('#cmpBox');
    $$('#viewSeg button').forEach((b) => b.setAttribute('aria-selected', b.dataset.view === S.view));
    const na = (t) => `<div class="na">${esc(t)}</div>`;
    const srcEl = srcUrl ? `<img src="${srcUrl}" alt="Asli">` : na('Pratinjau file asli tidak didukung browser');
    const outEl = outUrl ? `<img src="${outUrl}" alt="Hasil">` : na(r.url ? 'Format hasil tidak bisa dipratinjau browser — unduh untuk melihat' : 'Belum ada hasil');
    if (S.view === 'slider' && srcUrl && outUrl) {
      box.className = 'cmp';
      box.innerHTML = `<img class="after" src="${outUrl}" alt="Hasil"><img class="before" src="${srcUrl}" alt="Asli">
        <div class="handle"></div><span class="tag l">Asli</span><span class="tag r">Hasil</span>
        <input type="range" min="0" max="100" value="50" aria-label="Geser perbandingan">`;
      $('input', box).addEventListener('input', (e) => box.style.setProperty('--x', `${e.target.value}%`));
      box.style.setProperty('--x', '50%');
    } else {
      box.className = 'cmp side';
      box.innerHTML = `<figure>${srcEl}<span class="tag l">Asli</span></figure><figure>${outEl}<span class="tag l">Hasil</span></figure>`;
    }
  };
  $$('#viewSeg button').forEach((b) => (b.onclick = () => { S.view = b.dataset.view; save(); draw(); }));
  draw();
  const pct = r.outSize != null && it.size ? (1 - r.outSize / it.size) * 100 : null;
  $('#dlgMeta').innerHTML = [
    ['Asli', fmtBytes(it.size)],
    ['Hasil', fmtBytes(r.outSize)],
    ['Hemat', pct == null ? '—' : `${nf.format(pct)}%`],
    ['Dimensi', r.width ? `${r.width} × ${r.height}${r.animated ? ' (animasi)' : ''}` : '—'],
    ['PSNR', r.psnr ? `${r.psnr} dB` : '—'],
    ['Waktu', fmtMs(r.ms)],
    ['Engine', r.tool || '—'],
    r.fit ? ['Batas ukuran', `${r.fit.limitKB} KB — ${r.fit.fits ? 'muat' : 'tidak muat'} (${r.fit.label}, ${r.fit.attempts.length} percobaan)`] : null,
    r.outPath ? ['Lokasi', `<code>${esc(r.outPath)}</code>`] : null,
    r.cmd ? ['Perintah', `<code>${esc(r.cmd)}</code>`] : null,
  ].filter(Boolean).map(([k, v]) => `<div><span>${k}:</span> ${v.startsWith('<code>') ? v : esc(v)}</div>`).join('');
  $('#dlgLog').textContent = r.log || r.error || '(kosong)';
  dlg.showModal();
}

// ---------- UI binding ----------
const FIT_NOTES = {
  quality: 'Kualitas mengikuti nilai <b>Kualitas (-q)</b> di Opsi engine (mis. 90). Gambar tetap tajam; yang dikecilkan hanya dimensinya, dicari yang <b>terbesar</b> yang masih muat.',
  near: 'Dicoba <b>lossless murni</b> dulu, lalu near-lossless, lalu dimensi diperkecil sampai muat.',
  strict: 'Piksel tetap <b>100% lossless</b>; hanya dimensi yang diperkecil sampai muat.',
  lossy: 'Dicoba lossless, lalu near-lossless, lalu <b>kualitas diturunkan</b> agar dimensi tetap besar. Bisa buram pada foto besar.',
};

function syncFitBox() {
  $('#fitWrap').hidden = S.mode !== 'encode';
  $('#fitWrap').classList.toggle('on', S.app.maxKB > 0);
  $('#fitNote').innerHTML = FIT_NOTES[S.app.fitMode || 'near'];
}

function syncAppInputs() {
  $('#maxKB').value = S.app.maxKB || '';
  $('#minWidth').value = S.app.minWidth || '';
  $('#fitMode').value = S.app.fitMode || 'near';
  syncFitBox();
}

function setMode(mode) {
  if (running) return;
  S.mode = mode;
  $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === mode));
  $('#gifModeWrap').hidden = mode !== 'encode';
  syncFitBox();
  $('#dropHint').textContent = mode === 'encode'
    ? (INFO.features?.wic
      ? 'JPG, PNG, HEIC/HEIF (foto iPhone)*, GIF, TIFF, BMP, ICO, WebP, AVIF* — *butuh codec Windows'
      : `JPG, PNG, ${INFO.encodeExt?.includes('.heic') ? 'HEIC/HEIF (foto iPhone), ' : ''}GIF, TIFF, WebP, PNM`)
    : 'File .webp (statis)';
  renderProfiles();
  renderOptions();
  onOptsChanged();
  if (S.source === 'folder' && scan) {
    scan = null; items = []; renderTable();
    toast('Mode berubah — pindai ulang folder');
  } else {
    items.forEach((i) => { if (i.status !== 'working') { i.status = 'queued'; i.msg = ''; i.res = null; } });
    renderTable();
  }
}

async function setSource(src) {
  if (running || src === S.source) return;
  if (items.length && !(await clearAll())) return;
  S.source = src;
  save();
  $$('[data-source]').forEach((b) => b.setAttribute('aria-selected', b.dataset.source === src));
  $('#srcUpload').hidden = src !== 'upload';
  $('#srcFolder').hidden = src !== 'folder';
  updateButtons();
}

function bind() {
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $$('[data-source]').forEach((b) => b.addEventListener('click', () => setSource(b.dataset.source)));

  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
  drop.addEventListener('drop', async (ev) => {
    ev.preventDefault();
    const entries = [...ev.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return addFiles([...ev.dataTransfer.files].map((f) => ({ file: f, rel: f.name })));
    const out = [];
    for (const e of entries) await walkEntry(e, '', out);
    addFiles(out);
  });
  drop.addEventListener('click', (e) => { e.preventDefault(); $('#inFiles').click(); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#inFiles').click(); } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());
  document.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length && S.source === 'upload') addFiles(files.map((f, i) => ({ file: f, rel: f.name === 'image.png' ? `tempel-${Date.now()}-${i}.png` : f.name })));
  });
  $('#btnPickFiles').addEventListener('click', () => $('#inFiles').click());
  $('#btnPickDir').addEventListener('click', () => $('#inDir').click());
  $('#inFiles').addEventListener('change', (e) => { addFiles([...e.target.files].map((f) => ({ file: f, rel: f.name }))); e.target.value = ''; });
  $('#inDir').addEventListener('change', (e) => { addFiles([...e.target.files].map((f) => ({ file: f, rel: f.webkitRelativePath || f.name }))); e.target.value = ''; });

  // folder
  $('#dirIn').value = S.dirIn; $('#dirOut').value = S.dirOut;
  $('#dirIn').addEventListener('input', (e) => { S.dirIn = e.target.value; save(); });
  $('#dirOut').addEventListener('input', (e) => { S.dirOut = e.target.value; save(); });
  $('#dirIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') scanFolder(); });
  $$('[data-pick]').forEach((b) => b.addEventListener('click', async () => {
    const input = $(`#${b.dataset.pick}`);
    b.disabled = true;
    try {
      const r = await api('/api/pick-folder', { initial: input.value || $('#dirIn').value, title: b.dataset.pick === 'dirIn' ? 'Pilih folder sumber gambar' : 'Pilih folder output' });
      if (r.dir) { input.value = r.dir; input.dispatchEvent(new Event('input')); }
    } catch (e) { toast(e.message, 'error'); }
    b.disabled = false;
  }));
  $('#btnScan').addEventListener('click', scanFolder);

  // app options
  const bindApp = (id, key, kind = 'value') => {
    const el = $(`#${id}`);
    if (kind === 'checked') el.checked = !!S.app[key]; else el.value = S.app[key] || '';
    el.addEventListener(kind === 'checked' ? 'change' : 'input', () => {
      S.app[key] = kind === 'checked' ? el.checked : kind === 'number' ? Number(el.value) || 0 : el.value;
      onOptsChanged();
    });
  };
  bindApp('nameMode', 'nameMode'); bindApp('suffix', 'suffix'); bindApp('gifMode', 'gifMode');
  bindApp('concurrency', 'concurrency', 'number');
  bindApp('maxKB', 'maxKB', 'number'); bindApp('minWidth', 'minWidth', 'number'); bindApp('fitMode', 'fitMode');
  if (!S.app.fitMode) S.app.fitMode = 'near';
  $('#fitMode').value = S.app.fitMode;
  ['maxKB', 'fitMode'].forEach((id) => $(`#${id}`).addEventListener('input', () => {
    const p = PROFILES.find((x) => x.id === S.profile);
    if (p?.app && (p.app.maxKB !== S.app.maxKB || p.app.fitMode !== S.app.fitMode)) { S.profile = null; renderProfiles(); }
    syncFitBox();
  }));
  syncFitBox();
  $('#concurrency').placeholder = `otomatis (${Math.min(4, INFO.cpus || 4)})`;
  bindApp('recursive', 'recursive', 'checked'); bindApp('keepStructure', 'keepStructure', 'checked'); bindApp('skipExisting', 'skipExisting', 'checked');

  $('#btnResetOpts').addEventListener('click', () => {
    for (const [t] of toolsForMode()) S.values[t] = {};
    S.profile = null;
    renderProfiles(); renderOptions(); onOptsChanged();
    toast('Opsi dikembalikan ke default libwebp');
  });

  // queue actions
  $('#btnStart').addEventListener('click', start);
  $('#btnStop').addEventListener('click', () => { stopFlag = true; toast('Menghentikan setelah file yang sedang diproses…'); });
  $('#btnRerun').addEventListener('click', rerunAll);
  $('#btnRetry').addEventListener('click', () => { items.forEach((i) => { if (i.status === 'error') { i.status = 'queued'; i.msg = ''; i.res = null; } }); renderTable(); start(); });
  $('#btnClear').addEventListener('click', clearAll);
  $('#btnZip').addEventListener('click', () => { location.href = `/api/zip?job=${jobId}`; });
  $('#btnExport').addEventListener('click', async () => {
    try {
      const p = await api('/api/pick-folder', { title: 'Pilih folder untuk menyimpan hasil' });
      if (!p.dir) return;
      const r = await api('/api/export', { job: jobId, dir: p.dir });
      toast(`${r.count} file disalin ke ${r.dir}`, 'ok');
    } catch (e) { toast(e.message, 'error'); }
  });
  $('#btnOpen').addEventListener('click', async () => {
    try { await api('/api/open', S.source === 'upload' ? { job: jobId } : { dir: scan.outDir }); }
    catch (e) { toast(e.message, 'error'); }
  });
  $('#search').addEventListener('input', () => items.forEach((i) => (i.el.hidden = !matchesFilter(i))));
  $('#filter').addEventListener('change', () => items.forEach((i) => (i.el.hidden = !matchesFilter(i))));

  // dialog
  const dlg = $('#dlg');
  $('#dlgClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; } $('#cmpBox').innerHTML = ''; });

  window.addEventListener('beforeunload', (e) => { if (running) { e.preventDefault(); e.returnValue = ''; } });
}

async function init() {
  try {
    INFO = await (await fetch('/api/info')).json();
  } catch {
    $('#engine').textContent = 'Server tidak terhubung — jalankan start.bat';
    return;
  }
  const v = INFO.versions;
  $('#engine').textContent = `libwebp ${v.cwebp || '?'} · ${INFO.runtime} · ${INFO.cpus} core`;
  $('#engine').title = INFO.bin;
  const F = INFO.features || {};
  if (!F.folder) {
    $('[data-source="folder"]').hidden = true;
    S.source = 'upload';
  }
  if (!F.wic) {
    $('#gifMode option[value="static"]').disabled = true;
    S.app.gifMode = 'anim';
  }
  if (INFO.serverMode) {
    $('#engine').textContent += ' · server';
    $('#privacyNote').textContent = `File diproses di server tim (maks ${INFO.maxUploadMB} MB per file) dan dihapus otomatis ${INFO.jobTtlMin} menit setelah dipakai. Jangan unggah dokumen berisi data pribadi.`;
  }
  bind();
  $$('[data-source]').forEach((b) => b.setAttribute('aria-selected', b.dataset.source === S.source));
  $('#srcUpload').hidden = S.source !== 'upload';
  $('#srcFolder').hidden = S.source !== 'folder';
  if (!localStorage.getItem(STORE)) { // kunjungan pertama: pakai profil web
    const p = PROFILES.find((x) => x.id === 'web');
    S.values.cwebp = structuredClone(p.values.cwebp); S.values.gif2webp = structuredClone(p.values.gif2webp);
  }
  setMode(S.mode);
  renderTable();
}

init();
