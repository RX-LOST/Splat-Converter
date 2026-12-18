import {
  initViewer,
  loadScene,
  fitCamera,
  resetCamera,
  setBackground,
  setSceneScale,
  setFpsCallback,
  setGrid,
  getCameraState,
  dispose as disposeViewer,
  getBounds,
} from './vendor/viewer-splat.bundle.js';

const api = window.splatApp;

const icons = {
  folder: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h4l1.5 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z"/></svg>',
  'folder-open': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2.5 6V5A1.5 1.5 0 0 1 4 3.5h4L9.5 5.5H16A1.5 1.5 0 0 1 17.5 7v1"/><path d="M3 8.5h14.5l-1.7 6.2A1.5 1.5 0 0 1 14.3 16H4.7a1.5 1.5 0 0 1-1.45-1.1L2.5 8.5Z"/></svg>',
  eye: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.8 10s3-5 8.2-5 8.2 5 8.2 5-3 5-8.2 5-8.2-5-8.2-5Z"/><circle cx="10" cy="10" r="2.2"/></svg>',
  export: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3v8.5"/><path d="m6.5 8 3.5 3.5L13.5 8"/><path d="M3.5 13.5v1A1.5 1.5 0 0 0 5 16h10a1.5 1.5 0 0 0 1.5-1.5v-1"/></svg>',
  gear: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="10" cy="10" r="2.4"/><path d="M10 2.8v1.4M10 15.8v1.4M17.2 10h-1.4M4.2 10H2.8M15.1 4.9l-1 1M5.9 14.1l-1 1M15.1 15.1l-1-1M5.9 5.9l-1-1"/></svg>',
  open: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M9 4H4.5A1.5 1.5 0 0 0 3 5.5v9A1.5 1.5 0 0 0 4.5 16h9a1.5 1.5 0 0 0 1.5-1.5V10"/><path d="M12 3h5v5"/><path d="m8.5 11.5 8-8"/></svg>',
  frame: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M13 3h2.5A1.5 1.5 0 0 1 17 4.5V7M17 13v2.5a1.5 1.5 0 0 1-1.5 1.5H13M7 17H4.5A1.5 1.5 0 0 1 3 15.5V13"/><circle cx="10" cy="10" r="2.2"/></svg>',
  reset: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a6 6 0 1 0 1.8-4.3"/><path d="M4 4v3.5h3.5"/></svg>',
};

function injectIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const svg = icons[el.dataset.icon];
    if (svg) el.innerHTML = svg;
  });
}

const els = {
  navItems: [...document.querySelectorAll('.nav-item')],
  pages: [...document.querySelectorAll('.page')],
  titleFile: document.getElementById('title-file'),
  dropzone: document.getElementById('dropzone'),
  btnOpen: document.getElementById('btn-open'),
  btnOpenPreview: document.getElementById('btn-open-preview'),
  navOpen: document.getElementById('nav-open'),
  navDataDir: document.getElementById('nav-data-dir'),
  fileBadge: document.getElementById('file-badge'),
  fileName: document.getElementById('file-name'),
  fileType: document.getElementById('file-type'),
  fileSize: document.getElementById('file-size'),
  filePath: document.getElementById('file-path'),
  btnReveal: document.getElementById('btn-reveal'),
  btnPostshot: document.getElementById('btn-postshot'),
  splatBadge: document.getElementById('splat-badge'),
  splatCount: document.getElementById('splat-count'),
  splatStored: document.getElementById('splat-stored'),
  splatSh: document.getElementById('splat-sh'),
  splatBounds: document.getElementById('splat-bounds'),
  readerNote: document.getElementById('reader-note'),
  recentList: document.getElementById('recent-list'),
  btnClearRecent: document.getElementById('btn-clear-recent'),
  viewer: document.getElementById('viewer'),
  viewerEmpty: document.getElementById('viewer-empty'),
  viewerLoading: document.getElementById('viewer-loading'),
  viewerLoadingText: document.getElementById('viewer-loading-text'),
  statSplats: document.getElementById('stat-splats'),
  statFps: document.getElementById('stat-fps'),
  btnFit: document.getElementById('btn-fit'),
  btnResetCamera: document.getElementById('btn-reset-camera'),
  previewScale: document.getElementById('preview-scale'),
  previewScaleOut: document.getElementById('preview-scale-out'),
  previewBg: document.getElementById('preview-bg'),
  exportSource: document.getElementById('export-source'),
  formatList: document.getElementById('format-list'),
  formatHeading: document.getElementById('format-heading'),
  formatSettings: document.getElementById('format-settings'),
  exportPath: document.getElementById('export-path'),
  btnExportBrowse: document.getElementById('btn-export-browse'),
  btnExport: document.getElementById('btn-export'),
  statusText: document.getElementById('status-text'),
  statusDetail: document.getElementById('status-detail'),
  progress: document.getElementById('progress'),
  progressFill: document.getElementById('progress-fill'),
  toast: document.getElementById('toast'),
  themeSegment: document.getElementById('theme-segment'),
  settingGrid: document.getElementById('setting-grid'),
  settingMaxPreview: document.getElementById('setting-max-preview'),
  settingRememberCamera: document.getElementById('setting-remember-camera'),
  settingCoord: document.getElementById('setting-coord'),
  settingPostshot: document.getElementById('setting-postshot'),
  btnPostshotBrowse: document.getElementById('btn-postshot-browse'),
  btnOpenData: document.getElementById('btn-open-data'),
  settingPshtSky: document.getElementById('setting-psht-sky'),
  btnPshtReload: document.getElementById('btn-psht-reload'),
  btnRegisterAssoc: document.getElementById('btn-register-assoc'),
  pshtChoice: document.getElementById('psht-choice'),
  pshtChoiceFile: document.getElementById('psht-choice-file'),
  pshtChoiceEdited: document.getElementById('psht-choice-edited'),
  pshtChoiceRaw: document.getElementById('psht-choice-raw'),
  pshtChoiceCancel: document.getElementById('psht-choice-cancel'),
};

const state = {
  settings: null,
  project: null,
  format: 'ply',
  exportOptions: {},
  previewLoadedFor: null,
  recent: [],
  toastTimer: null,
  dialogOpen: false,
  pshtChoiceResolve: null,
};

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtNum(n) {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString();
}

function fmtVec(v) {
  if (!Array.isArray(v)) return '—';
  return v.map((x) => (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2))).join(', ');
}

function basename(p) {
  const s = String(p).replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1);
}

function dirname(p) {
  const s = String(p).replace(/\\/g, '/');
  return s.slice(0, Math.max(0, s.lastIndexOf('/'))).replace(/\//g, '\\');
}

function stem(p) {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(0, i) : b;
}

function showToast(message, isError = false) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.toggle('error', isError);
  els.toast.classList.add('show');
  state.toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3800);
}

function setStatus(text, detail = '') {
  els.statusText.textContent = text;
  els.statusDetail.textContent = detail;
}

function setProgress(p) {
  if (p == null) {
    els.progress.classList.add('hidden');
    els.progressFill.style.width = '0%';
    return;
  }
  els.progress.classList.remove('hidden');
  els.progressFill.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`;
}

function setTheme(theme) {
  state.settings.theme = theme;
  document.body.dataset.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('#theme-segment button').forEach((b) => {
    b.classList.toggle('is-selected', b.dataset.themeValue === theme);
  });
  saveSettingsSoon();
}

function cameraKey(p) {
  return `cam:${p.file.path}`;
}

function saveCameraState() {
  if (!state.settings?.rememberCamera || !state.project?.splatPath) return;
  const s = getCameraState();
  if (!s) return;
  try {
    localStorage.setItem(cameraKey(state.project), JSON.stringify(s));
  } catch {
    // ignore
  }
}

function switchPage(name) {
  const current = document.querySelector('.nav-item.is-active')?.dataset.page;
  if (current === 'preview' && name !== 'preview') saveCameraState();
  els.navItems.forEach((b) => b.classList.toggle('is-active', b.dataset.page === name));
  els.pages.forEach((p) => p.classList.toggle('is-visible', p.id === `page-${name}`));
  if (name === 'preview') {
    const previewKey = state.project?.previewPath || state.project?.splatPath;
    if (previewKey && state.previewLoadedFor !== previewKey) {
      loadPreview();
    } else {
      els.viewerEmpty.classList.toggle('hidden', !!state.project?.splatPath);
    }
  }
  if (name === 'export') {
    updateExportPage();
  }
}

function addRecent(file) {
  const path = file.path;
  state.recent = state.recent.filter((r) => r.path !== path);
  state.recent.unshift({ path, name: file.name, time: Date.now() });
  state.recent = state.recent.slice(0, 12);
  localStorage.setItem('splatRecent', JSON.stringify(state.recent));
  renderRecent();
}

function renderRecent() {
  if (!state.recent.length) {
    els.recentList.innerHTML = '<div class="empty-row">No recent files.</div>';
    return;
  }
  els.recentList.innerHTML = '';
  for (const r of state.recent) {
    const row = document.createElement('div');
    row.className = 'recent-row';
    row.innerHTML = `<div class="recent-icon">${icons.folder}</div>
      <div><div class="recent-name">${escapeHtml(r.name)}</div><div class="recent-path">${escapeHtml(r.path)}</div></div>
      <div class="recent-time">${new Date(r.time).toLocaleDateString()}</div>`;
    row.addEventListener('click', () => loadFile(r.path));
    els.recentList.appendChild(row);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let settingsTimer = null;
function saveSettingsSoon() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(async () => {
    await api.setSettings(state.settings);
  }, 250);
}

function askPshtMode(filePath) {
  return new Promise((resolve) => {
    state.pshtChoiceResolve = resolve;
    els.pshtChoiceFile.textContent = filePath;
    els.pshtChoice.classList.remove('hidden');
    els.pshtChoiceEdited.focus();
  });
}

function closePshtChoice(value) {
  const resolve = state.pshtChoiceResolve;
  state.pshtChoiceResolve = null;
  els.pshtChoice.classList.add('hidden');
  if (resolve) resolve(value);
}

async function loadFile(filePath, options = {}) {
  if (!filePath) return;
  let useEdits = options.useEdits;
  if (/\.psht$/i.test(filePath) && useEdits === undefined) {
    useEdits = await askPshtMode(filePath);
    if (useEdits === null) {
      setStatus('Ready');
      return;
    }
  }
  saveCameraState();
  setStatus('Opening…', basename(filePath));
  setProgress(0.02);
  els.viewerLoading?.classList.add('hidden');
  try {
    const res = await api.loadProject(filePath, {
      maxSplats: state.settings?.previewSplatLimit ?? 0,
      psht: {
        includeSky: !!state.settings?.pshtIncludeSky,
        useEdits: useEdits !== false,
      },
    });
    if (res?.error) {
      showToast(res.error, true);
      setStatus('Ready');
      setProgress(null);
      return;
    }
    res.pshtUseEdits = res.meta?.edited !== false;
    state.project = res;
    state.previewLoadedFor = res.previewPath || res.splatPath;
    updateFileUI(res);
    addRecent(res.file);
    setProgress(null);
    setStatus('Ready', `${fmtNum(res.meta?.loadedCount)} splats`);
    switchPage('preview');
    await loadPreview();
  } catch (err) {
    showToast(err.message || String(err), true);
    setStatus('Ready');
    setProgress(null);
  }
}

function updateFileUI(res) {
  const f = res.file;
  els.titleFile.textContent = f.name;
  document.title = `${f.name} — Splat Converter`;
  els.fileName.textContent = f.name;
  els.fileType.textContent = (f.ext || '').replace('.', '').toUpperCase();
  els.fileSize.textContent = fmtBytes(f.size);
  els.filePath.textContent = f.path;
  els.filePath.title = f.path;
  els.fileBadge.textContent = (f.ext || '').replace('.', '').toUpperCase() || 'File';
  els.fileBadge.className = 'badge accent';
  els.btnReveal.disabled = false;
  els.btnPostshot.disabled = f.ext !== '.psht';

  const m = res.meta || {};
  const previewOnly = !!res.previewOnly;
  els.splatCount.textContent = previewOnly ? 'Preview only' : fmtNum(m.loadedCount);
  els.splatStored.textContent = previewOnly ? '—' : fmtNum(m.storedCount);
  els.splatSh.textContent = m.shDegree != null ? String(m.shDegree) : '—';
  els.splatBounds.textContent = m.viewBounds?.size ? fmtVec(m.viewBounds.size) : m.bounds?.size ? fmtVec(m.bounds.size) : '—';
  els.splatBadge.textContent = previewOnly ? 'Preview' : res.experimental ? 'Experimental' : 'Loaded';
  els.splatBadge.className = `badge ${previewOnly ? 'accent' : res.experimental ? 'warn' : 'good'}`;
  if (res.kind === 'psht') {
    const edited = m.edited !== false;
    els.splatBadge.textContent = edited ? 'Edited' : 'Raw model';
    els.splatBadge.className = `badge ${edited ? 'good' : 'warn'}`;
  }
  if (m.note) {
    els.readerNote.textContent = m.note;
    els.readerNote.classList.remove('hidden');
    els.readerNote.classList.toggle('warn', !!res.experimental);
  } else {
    els.readerNote.classList.add('hidden');
  }
  updateExportPage();
}

function boundsFromMeta(meta) {
  const b = meta?.bounds;
  if (!b) return null;
  const min = b.min || [0, 0, 0];
  const max = b.max || [0, 0, 0];
  const center = [ (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2 ];
  const size = b.size || [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const radius = Math.max(0.001, 0.5 * Math.hypot(size[0], size[1], size[2]));
  return { center, radius, size, min, max };
}

async function loadPreview() {
  if (state.previewLoading) return;
  const p = state.project;
  if (!p?.splatPath) {
    els.viewerEmpty.classList.remove('hidden');
    return;
  }
  state.previewLoading = true;
  const previewFile = p.previewPath || p.splatPath;
  const url = `splatfile://local/?p=${encodeURIComponent(previewFile)}`;
  const bounds = boundsFromMeta(p.meta);
  els.viewerEmpty.classList.add('hidden');
  els.viewerLoading.classList.remove('hidden');
  els.viewerLoadingText.textContent = 'Loading splat scene…';
  state.previewLoadedFor = previewFile;
  let cameraState = null;
  if (state.settings.rememberCamera) {
    try {
      cameraState = JSON.parse(localStorage.getItem(cameraKey(p)) || 'null');
    } catch {
      cameraState = null;
    }
  }
  // Postshot's saved Default Camera is the canonical home view. Fall back to
  // the app's remembered camera only for files that do not carry one.
  const postshotCamera = p.meta?.camera?.target || p.meta?.camera?.home || null;
  const initialCamera = postshotCamera?.position ? postshotCamera : null;
  if (p.file?.ext === '.psht') cameraState = null;
  try {
    await loadScene(url, {
      bounds,
      viewBounds: p.meta?.viewBounds,
      format: p.previewFormat || p.cacheFormat || p.externalFormat,
      cameraState,
      initialCamera,
      homeCamera: p.meta?.camera?.home || null,
      coordinate: state.settings.coordinateSystem,
      background: els.previewBg.value,
      onProgress: (pct) => {
        if (typeof pct === 'number') {
          const clamped = Math.max(0, Math.min(100, pct));
          els.viewerLoadingText.textContent = `Loading splat scene… ${Math.round(clamped)}%`;
        }
      },
    });
    els.viewerLoading.classList.add('hidden');
    els.statSplats.textContent = p.previewOnly ? `${p.file.ext.slice(1).toUpperCase()} preview` : `${fmtNum(p.meta?.loadedCount)} splats`;
    setSceneScale(Number(els.previewScale.value) || 1);
    setGrid(!!state.settings.showGrid, getBounds());
    setStatus('Ready', p.previewOnly ? `${p.file.ext.slice(1).toUpperCase()} preview` : `${fmtNum(p.meta?.loadedCount)} splats`);
    setProgress(null);
  } catch (err) {
    els.viewerLoading.classList.add('hidden');
    els.viewerEmpty.classList.remove('hidden');
    showToast(`Preview failed: ${err.message || err}`, true);
    setStatus('Ready');
    setProgress(null);
  } finally {
    state.previewLoading = false;
  }
}

function updateExportPage() {
  const p = state.project;
  const previewOnly = !!p?.previewOnly;
  const sky = state.settings?.pshtIncludeSky ? 0 : (p?.meta?.skySplats || 0);
  const exportCount = p ? Math.max(0, (p.meta?.loadedCount || p.meta?.storedCount || 0) - sky) : 0;
  els.exportSource.textContent = previewOnly
    ? 'Preview only'
    : p
      ? `${fmtNum(exportCount)} splats`
      : 'No scene';
  els.exportSource.className = `badge ${p && !previewOnly ? 'accent' : 'neutral'}`;
  if (p && !els.exportPath.value) {
    els.exportPath.value = defaultExportPath();
  }
  els.btnExport.disabled = !p || previewOnly;
  if (previewOnly) {
    els.formatSettings.innerHTML =
      '<div class="note warn" style="margin-top:0">This file type is currently preview-only. Export as PLY or SPLAT by opening the source project or a PLY file.</div>';
    els.formatHeading.textContent = p.file.ext.slice(1).toUpperCase();
    return;
  }
  renderFormatSettings();
}

function defaultExportPath() {
  const p = state.project;
  if (!p) return '';
  const ext = state.format === 'html' ? 'html' : state.format === 'spz' ? 'spz' : state.format;
  const sourceExt = (p.file.ext || '').replace('.', '');
  const suffix = sourceExt === ext ? '-converted' : '';
  const dir = state.exportDir || p.file.dir;
  return `${dir}\\${stem(p.file.name)}${suffix}.${ext}`;
}

function selectedFormat() {
  const f = state.format;
  return {
    ply: { name: 'PLY', heading: 'PLY' },
    spz: { name: 'SPZ', heading: 'SPZ' },
    splat: { name: 'SPLAT', heading: 'SPLAT' },
    html: { name: 'HTML', heading: 'HTML viewer' },
  }[f];
}

function renderFormatSettings() {
  const f = selectedFormat();
  els.formatHeading.textContent = f.heading;
  const o = state.exportOptions;
  const num = (id, label, value, min, max, step, hint) => `
    <div class="form-row">
      <div class="form-label"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div>
      <input id="${id}" class="text-input narrow" type="number" min="${min}" max="${max}" step="${step}" value="${value}" />
    </div>`;
  const range = (id, label, value, min, max, step, hint) => `
    <div class="form-row">
      <div class="form-label"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div>
      <div class="inline-field" style="min-width:220px">
        <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" style="flex:1" />
        <output id="${id}-out" class="muted" style="width:46px;text-align:right">${value}</output>
      </div>
    </div>`;
  const check = (id, label, checked, hint) => `
    <div class="form-row">
      <div class="form-label"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div>
      <label class="switch"><input id="${id}" type="checkbox" ${checked ? 'checked' : ''}/><span class="switch-track"></span></label>
    </div>`;
  let html = '';
  if (state.format === 'ply') {
    html += `
      <div class="form-row">
        <div class="form-label"><span>PLY content</span><small>Gaussian splat keeps scale/rotation/opacity; point cloud is positions and RGB only.</small></div>
        <select id="opt-ply-mode" class="select">
          <option value="gaussian" ${o.plyPointCloud ? '' : 'selected'}>Gaussian splat (3DGS)</option>
          <option value="point" ${o.plyPointCloud ? 'selected' : ''}>Point cloud (XYZ + RGB)</option>
        </select>
      </div>`;
    html += check('opt-shrest', 'Higher-order SH', !!o.includeShRest, 'Include the project\'s view-dependent SH coefficients (f_rest).');
    html += range('opt-alpha', 'Alpha threshold', o.alphaThreshold ?? 0, 0, 0.5, 0.01, '0 keeps every splat; raise to drop nearly transparent ones.');
    html += range('opt-scale', 'Splat scale', o.scaleMultiplier ?? 1, 0.1, 5, 0.05, 'Multiplies exported Gaussian radii.');
    html += check('opt-comments', 'Write metadata comments', true, 'Producer, coordinate system and SH degree.');
    html += '<div class="note">Gaussian PLY is the standard 3DGS file used by Unreal, Unity and Blender splat plugins. Enable Higher-order SH for view-dependent colour if your plugin supports <code>f_rest</code>.</div>';
  } else if (state.format === 'spz') {
    html += num('opt-sh', 'Spherical harmonics', 0, 0, 0, 1, 'SPZ export currently writes SH0.');
    html += range('opt-quality', 'SPZ quality', o.spzQuality ?? 2, 0, 5, 1, 'Quantization quality hint.');
    html += range('opt-alpha', 'Alpha threshold', o.alphaThreshold ?? 0, 0, 0.5, 0.01, '0 keeps every splat; raise to drop nearly transparent ones.');
    html += '<div class="note">Writes SPZ v2, the version supported by the built-in preview and most third-party viewers.</div>';
  } else if (state.format === 'splat') {
    html += range('opt-alpha', 'Alpha threshold', o.alphaThreshold ?? 0, 0, 0.5, 0.01, '0 keeps every splat; raise to drop nearly transparent ones.');
    html += range('opt-scale', 'Splat scale', o.scaleMultiplier ?? 1, 0.1, 5, 0.05, 'Multiplies exported Gaussian radii.');
    html += '<div class="note">SPLAT is a widely supported 32-byte format for Unreal/Unity/web splat viewers. It stores SH0 colour only.</div>';
  } else if (state.format === 'html') {
    html += check('opt-separate', 'Separate scene file', o.separateFile ?? false, 'Writes viewer.html and scene.splat side by side.');
    html += num('opt-sh', 'Spherical harmonics', 0, 0, 0, 1, 'Standalone viewer currently renders SH0.');
    html += range('opt-alpha', 'Alpha threshold', o.alphaThreshold ?? 0, 0, 0.5, 0.01, '0 keeps every splat; raise to drop nearly transparent ones.');
    html += `
      <div class="form-row">
        <div class="form-label"><span>Background</span><small>Viewer canvas background.</small></div>
        <select id="opt-bg" class="select"><option value="dark">Dark</option><option value="light">Light</option></select>
      </div>
      <div class="form-row">
        <div class="form-label"><span>Title</span><small>Shown in the viewer toolbar.</small></div>
        <input id="opt-title" class="text-input" type="text" value="${escapeHtml(stem(state.project?.file?.name || 'splat'))}" />
      </div>`;
  }
  els.formatSettings.innerHTML = html;
  els.formatSettings.querySelectorAll('input,select').forEach((input) => {
    input.addEventListener('input', () => {
      const id = input.id;
      if (id === 'opt-alpha') state.exportOptions.alphaThreshold = Number(input.value);
      else if (id === 'opt-scale') state.exportOptions.scaleMultiplier = Number(input.value);
      else if (id === 'opt-quality') state.exportOptions.spzQuality = Number(input.value);
      else if (id === 'opt-version') state.exportOptions.spzVersion = Number(input.value);
      else if (id === 'opt-ply-mode') state.exportOptions.plyPointCloud = input.value === 'point';
      else if (id === 'opt-separate') state.exportOptions.separateFile = input.checked;
      else if (id === 'opt-bg') state.exportOptions.background = input.value;
      else if (id === 'opt-title') state.exportOptions.title = input.value;
      else if (id === 'opt-comments') state.exportOptions.writeComments = input.checked;
      else if (id === 'opt-shrest') state.exportOptions.includeShRest = input.checked;
      const out = document.getElementById(`${id}-out`);
      if (out) out.textContent = Number(input.value).toFixed(2);
    });
  });
}

async function doExport() {
  const p = state.project;
  if (!p?.splatPath) { showToast('Open a splat before exporting.', true); return; }
  const outputPath = els.exportPath.value.trim();
  if (!outputPath) { showToast('Choose an output file.', true); return; }
  els.btnExport.disabled = true;
  setStatus('Exporting…', basename(outputPath));
  setProgress(0);
  try {
    const options = {
      alphaThreshold: state.exportOptions.alphaThreshold ?? 0,
      scaleMultiplier: state.exportOptions.scaleMultiplier ?? 1,
      opacityMultiplier: 1,
      separateFile: !!state.exportOptions.separateFile,
      background: state.exportOptions.background || 'dark',
      title: state.exportOptions.title || stem(outputPath),
      spzQuality: state.exportOptions.spzQuality ?? 2,
      spzVersion: 2,
      plyPointCloud: !!state.exportOptions.plyPointCloud,
      includeShRest: !!state.exportOptions.includeShRest,
      writeComments: state.exportOptions.writeComments ?? true,
      useEdits: state.project?.pshtUseEdits !== false,
    };
    const res = await api.exportProject({
      format: state.format,
      outputPath,
      splatPath: p.splatPath,
      sourcePath: p.file?.path,
      meta: p.meta,
      options: { ...options, includeSky: !!state.settings?.pshtIncludeSky },
    });
    if (!res?.ok) throw new Error(res?.error || 'Export failed.');
    setProgress(1);
    setStatus('Export complete', `${fmtNum(res.count)} splats`);
    showToast(`Exported ${basename(outputPath)}`);
    setTimeout(() => setProgress(null), 900);
  } catch (err) {
    setProgress(null);
    setStatus('Ready');
    showToast(err.message || String(err), true);
  } finally {
    els.btnExport.disabled = false;
  }
}

function bindEvents() {
  els.navItems.forEach((b) => b.addEventListener('click', () => switchPage(b.dataset.page)));
  els.pshtChoiceEdited.addEventListener('click', () => closePshtChoice(true));
  els.pshtChoiceRaw.addEventListener('click', () => closePshtChoice(false));
  els.pshtChoiceCancel.addEventListener('click', () => closePshtChoice(null));
  els.pshtChoice.addEventListener('click', (event) => {
    if (event.target === els.pshtChoice) closePshtChoice(null);
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.pshtChoice.classList.contains('hidden')) closePshtChoice(null);
  });
  const openDialog = async () => {
    if (state.dialogOpen) return;
    state.dialogOpen = true;
    try {
      const p = await api.openFileDialog();
      if (p) loadFile(p);
    } finally {
      state.dialogOpen = false;
    }
  };
  [els.btnOpen, els.btnOpenPreview, els.navOpen].forEach((b) => b.addEventListener('click', (e) => {
    // The dropzone contains its own button; stop the click so a single press
    // cannot open two native file dialogs.
    e.stopPropagation();
    openDialog();
  }));
  els.dropzone.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    openDialog();
  });
  els.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.dropzone.click(); }
  });
  window.addEventListener('dragover', (e) => { e.preventDefault(); els.dropzone.classList.add('is-drag'); });
  window.addEventListener('dragleave', () => els.dropzone.classList.remove('is-drag'));
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropzone.classList.remove('is-drag');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    const p = f.path || f.webkitRelativePath;
    if (p) {
      if (/\.(psht|ply|spz|splat|ksplat)$/i.test(p)) loadFile(p);
      else showToast('Unsupported file type.', true);
    } else {
      showToast('Drop a file from Explorer to open it.', true);
    }
  });

  els.btnReveal.addEventListener('click', () => state.project && api.showInFolder(state.project.file.path));
  els.btnPostshot.addEventListener('click', async () => {
    if (!state.project) return;
    const ok = await api.openInPostshot(state.project.file.path);
    if (!ok) showToast('Postshot executable was not found. Set it in Settings.', true);
  });
  els.btnClearRecent.addEventListener('click', () => {
    state.recent = [];
    localStorage.removeItem('splatRecent');
    renderRecent();
  });
  els.navDataDir.addEventListener('click', () => api.openDataDir());

  els.btnFit.addEventListener('click', () => fitCamera(getBounds(), state.settings.coordinateSystem));
  els.btnResetCamera.addEventListener('click', () => resetCamera(state.settings.coordinateSystem));
  els.previewScale.addEventListener('input', () => {
    const v = Number(els.previewScale.value);
    els.previewScaleOut.textContent = `${v.toFixed(2)}×`;
    setSceneScale(v);
  });
  els.previewBg.addEventListener('change', () => setBackground(els.previewBg.value));

  els.formatList.querySelectorAll('.format-item').forEach((b) => {
    b.addEventListener('click', () => {
      state.format = b.dataset.format;
      els.formatList.querySelectorAll('.format-item').forEach((x) => x.classList.toggle('is-selected', x === b));
      els.exportPath.value = defaultExportPath();
      renderFormatSettings();
    });
  });
  els.btnExportBrowse.addEventListener('click', async () => {
    const ext = state.format === 'html' ? 'html' : state.format;
    const p = await api.saveFileDialog({
      title: 'Export splat',
      defaultPath: els.exportPath.value || defaultExportPath(),
      filters: [
        { name: `${ext.toUpperCase()} file`, extensions: [ext] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (p) els.exportPath.value = p;
  });
  els.btnExport.addEventListener('click', doExport);

  els.themeSegment.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => setTheme(b.dataset.themeValue));
  });
  els.settingMaxPreview.addEventListener('change', () => {
    const v = Math.max(0, Math.min(200000000, Number(els.settingMaxPreview.value) || 0));
    els.settingMaxPreview.value = v;
    state.settings.previewSplatLimit = v;
    saveSettingsSoon();
  });
  els.settingRememberCamera.addEventListener('change', () => {
    state.settings.rememberCamera = els.settingRememberCamera.checked;
    saveSettingsSoon();
  });
  els.settingCoord.addEventListener('change', () => {
    state.settings.coordinateSystem = els.settingCoord.value;
    saveSettingsSoon();
    if (state.project) fitCamera(getBounds(), state.settings.coordinateSystem);
  });
  els.settingGrid.addEventListener('change', () => {
    state.settings.showGrid = els.settingGrid.checked;
    setGrid(!!state.settings.showGrid, getBounds());
    saveSettingsSoon();
  });
  els.settingPostshot.addEventListener('change', () => {
    state.settings.postshotPath = els.settingPostshot.value.trim();
    saveSettingsSoon();
  });
  els.btnPostshotBrowse.addEventListener('click', async () => {
    const p = await api.openFileDialog({
      title: 'Select Postshot executable',
      filters: [{ name: 'Executable', extensions: ['exe'] }, { name: 'All files', extensions: ['*'] }],
    });
    if (p) {
      els.settingPostshot.value = p;
      state.settings.postshotPath = p;
      saveSettingsSoon();
    }
  });
  els.btnOpenData.addEventListener('click', () => api.openDataDir());
  els.btnRegisterAssoc.addEventListener('click', async () => {
    els.btnRegisterAssoc.disabled = true;
    try {
      const res = await api.registerFileAssociations();
      if (res?.ok) showToast('Splat Converter added to the Windows “Open with” menu.');
      else showToast(res?.error || 'Could not register file associations.', true);
    } catch (err) {
      showToast(err.message || String(err), true);
    } finally {
      els.btnRegisterAssoc.disabled = false;
    }
  });

  els.settingPshtSky.addEventListener('change', () => {
    state.settings.pshtIncludeSky = els.settingPshtSky.checked;
    saveSettingsSoon();
  });
  els.btnPshtReload.addEventListener('click', () => {
    if (state.project?.file?.ext === '.psht') loadFile(state.project.file.path);
    else showToast('Open a .psht project first.', true);
  });

  api.onOpenFile((p) => loadFile(p));
  window.addEventListener('beforeunload', saveCameraState);

  api.onProgress(({ stage, progress, detail }) => {
    if (typeof progress === 'number') setProgress(progress);
    setStatus(stage || 'Working…', detail || '');
    if (stage && stage.toLowerCase().includes('reading') && state.project === null) {
      els.viewerLoadingText.textContent = detail || stage;
    }
  });
}

async function boot() {
  injectIcons();
  state.recent = JSON.parse(localStorage.getItem('splatRecent') || '[]');
  renderRecent();

  state.settings = await api.getSettings();
  try { state.exportDir = await api.exportDir(); } catch { state.exportDir = ''; }
  document.body.dataset.theme = state.settings.theme || 'system';
  document.documentElement.dataset.theme = state.settings.theme || 'system';
  document.querySelectorAll('#theme-segment button').forEach((b) => {
    b.classList.toggle('is-selected', b.dataset.themeValue === (state.settings.theme || 'system'));
  });
  els.settingMaxPreview.value = state.settings.previewSplatLimit ?? 0;
  els.settingRememberCamera.checked = !!state.settings.rememberCamera;
  els.settingCoord.value = state.settings.coordinateSystem || 'y-up';
  els.settingGrid.checked = !!state.settings.showGrid;
  els.settingPostshot.value = state.settings.postshotPath || '';
  els.settingPshtSky.checked = !!state.settings.pshtIncludeSky;

  initViewer(els.viewer, { background: els.previewBg.value });
  setFpsCallback((fps) => { els.statFps.textContent = `${fps} fps`; });

  bindEvents();
  updateExportPage();
  setStatus('Ready');

  const initial = await api.getInitialFile();
  if (initial) loadFile(initial);
}

boot();
