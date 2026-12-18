'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SH_C0 = 0.28209479177387814;

const { readPsht } = require('../psht/reader');
const { readPly } = require('./ply');
const { readSplat } = require('./splat');

function readSplatFile(filePath, opts = {}) {
  const stat = fs.statSync(filePath);
  if (stat.size % 32 !== 0) throw new Error('Preview cache is not a valid SPLAT file.');
  const total = stat.size / 32;
  const threshold = Math.max(0, Math.min(255, Math.round((opts.alphaThreshold ?? 0) * 255)));
  const scaleMul = opts.scaleMultiplier ?? 1;
  const opacityMul = opts.opacityMultiplier ?? 1;

  const positions = [];
  const scales = [];
  const rotations = [];
  const colors = [];
  const opacities = [];

  const fd = fs.openSync(filePath, 'r');
  try {
    const chunk = 100000;
    let index = 0;
    while (index < total) {
      const take = Math.min(chunk, total - index);
      const buf = Buffer.allocUnsafe(take * 32);
      const got = fs.readSync(fd, buf, 0, buf.length, index * 32);
      if (got < buf.length) break;
      for (let i = 0; i < take; i++) {
        const o = i * 32;
        const alpha = buf.readUInt8(o + 27);
        if (alpha < threshold) continue;
        positions.push(buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8));
        scales.push(
          buf.readFloatLE(o + 12) * scaleMul,
          buf.readFloatLE(o + 16) * scaleMul,
          buf.readFloatLE(o + 20) * scaleMul
        );
        colors.push(buf.readUInt8(o + 24), buf.readUInt8(o + 25), buf.readUInt8(o + 26), 255);
        opacities.push(Math.max(0, Math.min(1, (alpha / 255) * opacityMul)));
        rotations.push(
          (buf.readUInt8(o + 28) - 128) / 128,
          (buf.readUInt8(o + 29) - 128) / 128,
          (buf.readUInt8(o + 30) - 128) / 128,
          (buf.readUInt8(o + 31) - 128) / 128
        );
      }
      index += take;
    }
  } finally {
    fs.closeSync(fd);
  }

  const count = positions.length / 3;
  return {
    count,
    positions: Float32Array.from(positions),
    scales: Float32Array.from(scales),
    rotations: Float32Array.from(rotations),
    colors: Uint8Array.from(colors),
    opacities: Float32Array.from(opacities),
  };
}

function writePly(filePath, d, opts, onProgress) {
  const n = d.count;
  if (opts.plyPointCloud) {
    const pointHeader = [
      'ply',
      'format binary_little_endian 1.0',
      ...(opts.writeComments === false ? [] : ['comment Splat Converter 0.1.0 point cloud']),
      `element vertex ${n}`,
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      'property uchar green',
      'property uchar blue',
      'end_header',
      '',
    ].join('\n');
    const pfd = fs.openSync(filePath, 'w');
    try {
      fs.writeSync(pfd, pointHeader);
      const pc = 100000;
      for (let start = 0; start < n; start += pc) {
        const take = Math.min(pc, n - start);
        const buf = Buffer.allocUnsafe(take * 15);
        for (let k = 0; k < take; k++) {
          const i = start + k;
          const o = k * 15;
          buf.writeFloatLE(d.positions[i * 3 + 0], o + 0);
          buf.writeFloatLE(d.positions[i * 3 + 1], o + 4);
          buf.writeFloatLE(d.positions[i * 3 + 2], o + 8);
          buf.writeUInt8(d.colors[i * 4 + 0], o + 12);
          buf.writeUInt8(d.colors[i * 4 + 1], o + 13);
          buf.writeUInt8(d.colors[i * 4 + 2], o + 14);
        }
        fs.writeSync(pfd, buf);
        if (onProgress) onProgress(0.15 + 0.8 * ((start + take) / n), 'Writing point cloud');
      }
    } finally {
      fs.closeSync(pfd);
    }
    return;
  }
  const restCount = d.shRestCount || 0;
  const restProps = [];
  for (let c = 0; c < restCount; c++) restProps.push(`property float f_rest_${c}`);
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    ...(opts.writeComments === false ? [] : ['comment Splat Converter 0.1.0']),
    `element vertex ${n}`,
    'property float x',
    'property float y',
    'property float z',
    'property float nx',
    'property float ny',
    'property float nz',
    'property float f_dc_0',
    'property float f_dc_1',
    'property float f_dc_2',
    ...restProps,
    'property float opacity',
    'property float scale_0',
    'property float scale_1',
    'property float scale_2',
    'property float rot_0',
    'property float rot_1',
    'property float rot_2',
    'property float rot_3',
    'end_header',
    '',
  ].join('\n');

  const stride = 68 + restCount * 4;
  const fd = fs.openSync(filePath, 'w');
  try {
    fs.writeSync(fd, header);
    const chunk = restCount ? 40000 : 100000;
    const coeffsPerChannel = restCount ? restCount / 3 : 0;
    for (let start = 0; start < n; start += chunk) {
      const take = Math.min(chunk, n - start);
      const buf = Buffer.allocUnsafe(take * stride);
      for (let k = 0; k < take; k++) {
        const i = start + k;
        const o = k * stride;
        buf.writeFloatLE(d.positions[i * 3 + 0], o + 0);
        buf.writeFloatLE(d.positions[i * 3 + 1], o + 4);
        buf.writeFloatLE(d.positions[i * 3 + 2], o + 8);
        buf.writeFloatLE(0, o + 12);
        buf.writeFloatLE(0, o + 16);
        buf.writeFloatLE(0, o + 20);
        for (let c = 0; c < 3; c++) {
          let dc;
          if (d.shDc) dc = d.shDc[i * 3 + c];
          else {
            const rgb = d.colors[i * 4 + c] / 255;
            dc = (rgb - 0.5) / SH_C0;
          }
          buf.writeFloatLE(dc, o + 24 + c * 4);
        }
        let opOff = o + 36;
        if (restCount && d.shRest) {
          // PLY f_rest is channel-major: R coefficients, then G, then B.
          // Postshot's array is coefficient-major: c0r, c0g, c0b, c1r, ...
          const channelMajor = d.shRestOrder !== 'coefficient';
          for (let ch = 0; ch < 3; ch++) {
            for (let c = 0; c < coeffsPerChannel; c++) {
              const src = channelMajor ? ch * coeffsPerChannel + c : c * 3 + ch;
              buf.writeFloatLE(d.shRest[i * restCount + src], opOff);
              opOff += 4;
            }
          }
        }
        const op = Math.max(1e-6, Math.min(1 - 1e-6, d.opacities[i]));
        buf.writeFloatLE(Math.log(op / (1 - op)), opOff);
        for (let c = 0; c < 3; c++) {
          buf.writeFloatLE(Math.log(Math.max(1e-8, d.scales[i * 3 + c])), opOff + 4 + c * 4);
        }
        const q = [d.rotations[i * 4], d.rotations[i * 4 + 1], d.rotations[i * 4 + 2], d.rotations[i * 4 + 3]];
        const len = Math.hypot(...q) || 1;
        for (let c = 0; c < 4; c++) buf.writeFloatLE(q[c] / len, opOff + 16 + c * 4);
      }
      fs.writeSync(fd, buf);
      if (onProgress) onProgress(0.15 + 0.8 * ((start + take) / n), 'Writing PLY');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function srgbByte(v) {
  const c = v / 255;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function writeSplat(filePath, d, onProgress, writeOpts = {}) {
  const n = d.count;
  const enc = writeOpts.displayColors ? srgbByte : (v) => v;
  const fd = fs.openSync(filePath, 'w');
  try {
    const chunk = 100000;
    for (let start = 0; start < n; start += chunk) {
      const take = Math.min(chunk, n - start);
      const buf = Buffer.allocUnsafe(take * 32);
      for (let k = 0; k < take; k++) {
        const i = start + k;
        const o = k * 32;
        buf.writeFloatLE(d.positions[i * 3 + 0], o + 0);
        buf.writeFloatLE(d.positions[i * 3 + 1], o + 4);
        buf.writeFloatLE(d.positions[i * 3 + 2], o + 8);
        buf.writeFloatLE(d.scales[i * 3 + 0], o + 12);
        buf.writeFloatLE(d.scales[i * 3 + 1], o + 16);
        buf.writeFloatLE(d.scales[i * 3 + 2], o + 20);
        buf.writeUInt8(enc(d.colors[i * 4 + 0]), o + 24);
        buf.writeUInt8(enc(d.colors[i * 4 + 1]), o + 25);
        buf.writeUInt8(enc(d.colors[i * 4 + 2]), o + 26);
        buf.writeUInt8(Math.max(0, Math.min(255, Math.round(d.opacities[i] * 255))), o + 27);
        buf.writeUInt8(Math.max(0, Math.min(255, Math.round(d.rotations[i * 4 + 0] * 128 + 128))), o + 28);
        buf.writeUInt8(Math.max(0, Math.min(255, Math.round(d.rotations[i * 4 + 1] * 128 + 128))), o + 29);
        buf.writeUInt8(Math.max(0, Math.min(255, Math.round(d.rotations[i * 4 + 2] * 128 + 128))), o + 30);
        buf.writeUInt8(Math.max(0, Math.min(255, Math.round(d.rotations[i * 4 + 3] * 128 + 128))), o + 31);
      }
      fs.writeSync(fd, buf);
      if (onProgress) onProgress(0.15 + 0.8 * ((start + take) / n), 'Writing SPLAT');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function packQuatSmallestThree(q) {
  let [w, x, y, z] = q;
  const len = Math.hypot(w, x, y, z) || 1;
  w /= len; x /= len; y /= len; z /= len;
  const a = [w, x, y, z];
  let largest = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(a[i]) > Math.abs(a[largest])) largest = i;
  const negate = a[largest] < 0;
  let comp = largest;
  const invSqrt2 = 1 / Math.SQRT2;
  for (let i = 0; i < 4; i++) {
    if (i === largest) continue;
    const negbit = (a[i] < 0) ^ negate ? 1 : 0;
    const mag = Math.round(511 * (Math.abs(a[i]) / Math.SQRT2));
    comp = (comp << 10) | (negbit << 9) | (mag & 0x1ff);
  }
  return comp >>> 0;
}

function gzipBuffer(buf, opts) {
  return new Promise((resolve, reject) => {
    zlib.gzip(buf, opts, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

async function writeSpz(filePath, d, opts, onProgress) {
  const n = d.count;
  const version = opts.spzVersion === 3 ? 3 : 2;
  const shDegree = 0;
  const headerSize = 16;
  const posBytes = n * 9;
  const alphaBytes = n;
  const colorBytes = n * 3;
  const scaleBytes = n * 3;
  const rotBytes = n * (version >= 3 ? 4 : 3);
  const total = headerSize + posBytes + alphaBytes + colorBytes + scaleBytes + rotBytes;
  const out = Buffer.allocUnsafe(total);
  let o = 0;
  out.writeUInt32LE(0x5053474e, o); o += 4;
  out.writeUInt32LE(version, o); o += 4;
  out.writeUInt32LE(n, o); o += 4;
  out.writeUInt8(shDegree, o++);
  out.writeUInt8(12, o++);
  out.writeUInt8(0, o++);
  out.writeUInt8(0, o++);

  const frac = 4096;
  const clamp24 = (v) => Math.max(-8388608, Math.min(8388607, v));
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const fixed = clamp24(Math.round(d.positions[i * 3 + c] * frac));
      out.writeUInt8(fixed & 0xff, o++);
      out.writeUInt8((fixed >> 8) & 0xff, o++);
      out.writeUInt8((fixed >> 16) & 0xff, o++);
    }
  }
  if (onProgress) onProgress(0.5, 'Packing positions');
  for (let i = 0; i < n; i++) {
    out.writeUInt8(Math.max(0, Math.min(255, Math.round(d.opacities[i] * 255))), o++);
  }
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const rgb = d.colors[i * 4 + c] / 255;
      const dc = (rgb - 0.5) / SH_C0;
      const v = Math.round(dc * 0.15 * 255 + 127.5);
      out.writeUInt8(Math.max(0, Math.min(255, v)), o++);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const logScale = Math.log(Math.max(1e-8, d.scales[i * 3 + c]));
      const v = Math.round((logScale + 10) * 16);
      out.writeUInt8(Math.max(0, Math.min(255, v)), o++);
    }
  }
  for (let i = 0; i < n; i++) {
    if (version >= 3) {
      const comp = packQuatSmallestThree([
        d.rotations[i * 4],
        d.rotations[i * 4 + 1],
        d.rotations[i * 4 + 2],
        d.rotations[i * 4 + 3],
      ]);
      out.writeUInt32LE(comp, o); o += 4;
    } else {
      let w = d.rotations[i * 4 + 0];
      let x = d.rotations[i * 4 + 1];
      let y = d.rotations[i * 4 + 2];
      let z = d.rotations[i * 4 + 3];
      const len = Math.hypot(w, x, y, z) || 1;
      w /= len; x /= len; y /= len; z /= len;
      if (w < 0) { x = -x; y = -y; z = -z; }
      out.writeUInt8(Math.max(0, Math.min(255, Math.round(x * 127.5 + 127.5))), o++);
      out.writeUInt8(Math.max(0, Math.min(255, Math.round(y * 127.5 + 127.5))), o++);
      out.writeUInt8(Math.max(0, Math.min(255, Math.round(z * 127.5 + 127.5))), o++);
    }
  }
  if (onProgress) onProgress(0.75, 'Compressing SPZ');
  const gz = await gzipBuffer(out, { level: 6 });
  await fs.promises.writeFile(filePath, gz);
}

function htmlTemplate(title, base64Scene, separateFile, bounds, background) {
  const bundlePath = path.join(__dirname, '..', 'vendor', 'viewer-splat.bundle.js');
  let bundle = '';
  try {
    bundle = fs.readFileSync(bundlePath, 'utf8');
  } catch {
    bundle = '';
  }
  const sceneExpr = separateFile
    ? `(await fetch('./${separateFile}')).blob()`
    : `new Blob([Uint8Array.from(atob('${base64Scene}'), c => c.charCodeAt(0))], { type: 'application/octet-stream' })`;
  const bg = background || 'dark';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  html,body{margin:0;height:100%;overflow:hidden;background:#16181c;color:#e8eaee;font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
  #viewer{position:absolute;inset:0}
  #bar{position:absolute;top:12px;left:12px;z-index:3;display:flex;gap:8px;align-items:center;
       padding:7px 10px;border-radius:8px;background:rgba(24,26,31,.72);border:1px solid rgba(255,255,255,.12);
       backdrop-filter:blur(12px);font-size:12px;color:#cfd3da}
  #bar b{font-weight:600;color:#fff;margin-right:8px}
  #bar button{height:26px;padding:0 10px;border-radius:5px;border:1px solid rgba(255,255,255,.16);
              background:rgba(255,255,255,.06);color:#fff;cursor:pointer;font:inherit}
  #bar button:hover{background:rgba(255,255,255,.12)}
  #help{position:absolute;right:12px;bottom:12px;z-index:3;font-size:11px;color:rgba(255,255,255,.5)}
  #loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:2;
           font-size:13px;color:#cfd3da;background:#16181c}
</style>
</head>
<body>
<div id="viewer"></div>
<div id="bar"><b>${escapeHtml(title)}</b><button id="bg">Background</button><button id="fit">Frame</button></div>
<div id="help">Drag to orbit · Middle-drag to pan · Right-drag to dolly · Double-click to target</div>
<div id="loading">Loading splat…</div>
<script type="module">
${bundle}
const V = globalThis.__SplatViewer;
V.initViewer(document.getElementById('viewer'), { background: '${bg}' });
const blob = ${sceneExpr};
const url = URL.createObjectURL(blob);
const bounds = ${JSON.stringify(bounds || null)};
try {
  await V.loadScene(url, { bounds, coordinate: 'y-up' });
  document.getElementById('loading').style.display = 'none';
  document.getElementById('fit').onclick = () => V.fitCamera(bounds, 'y-up');
  let dark = true;
  document.getElementById('bg').onclick = () => { dark = !dark; V.setBackground(dark ? 'dark' : 'light'); };
} catch (e) {
  document.getElementById('loading').textContent = 'Could not load splat: ' + (e && e.message ? e.message : e);
}
</script>
</body>
</html>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function applyExportFilters(d, opts) {
  const alpha = Math.max(0, Math.min(1, opts.alphaThreshold ?? 0));
  const scaleMul = opts.scaleMultiplier ?? 1;
  const opacityMul = opts.opacityMultiplier ?? 1;
  if (alpha <= 0 && scaleMul === 1 && opacityMul === 1) return d;
  const keep = [];
  for (let i = 0; i < d.count; i++) {
    if (d.opacities[i] < alpha) continue;
    keep.push(i);
  }
  const n = keep.length;
  const positions = new Float32Array(n * 3);
  const scales = new Float32Array(n * 3);
  const rotations = new Float32Array(n * 4);
  const colors = new Uint8Array(n * 4);
  const opacities = new Float32Array(n);
  const shDc = d.shDc ? new Float32Array(n * 3) : null;
  const restCount = d.shRestCount || 0;
  const shRest = d.shRest ? new Float32Array(n * restCount) : null;
  for (let k = 0; k < n; k++) {
    const i = keep[k];
    positions[k * 3] = d.positions[i * 3];
    positions[k * 3 + 1] = d.positions[i * 3 + 1];
    positions[k * 3 + 2] = d.positions[i * 3 + 2];
    scales[k * 3] = d.scales[i * 3] * scaleMul;
    scales[k * 3 + 1] = d.scales[i * 3 + 1] * scaleMul;
    scales[k * 3 + 2] = d.scales[i * 3 + 2] * scaleMul;
    rotations[k * 4] = d.rotations[i * 4];
    rotations[k * 4 + 1] = d.rotations[i * 4 + 1];
    rotations[k * 4 + 2] = d.rotations[i * 4 + 2];
    rotations[k * 4 + 3] = d.rotations[i * 4 + 3];
    colors[k * 4] = d.colors[i * 4];
    colors[k * 4 + 1] = d.colors[i * 4 + 1];
    colors[k * 4 + 2] = d.colors[i * 4 + 2];
    colors[k * 4 + 3] = 255;
    opacities[k] = Math.max(0, Math.min(1, d.opacities[i] * opacityMul));
    if (shDc) {
      shDc[k * 3] = d.shDc[i * 3];
      shDc[k * 3 + 1] = d.shDc[i * 3 + 1];
      shDc[k * 3 + 2] = d.shDc[i * 3 + 2];
    }
    if (shRest) {
      for (let c = 0; c < restCount; c++) shRest[k * restCount + c] = d.shRest[i * restCount + c];
    }
  }
  return {
    count: n, positions, scales, rotations, colors, opacities,
    shDc: shDc || undefined,
    shRest: shRest || undefined,
    shRestCount: d.shRestCount || 0,
    shRestOrder: d.shRestOrder,
  };
}

async function exportFile(payload, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const { format, outputPath, splatPath, sourcePath, meta, options = {} } = payload;
  if (!outputPath) throw new Error('No output path was provided.');

  let data;
  let decodedMeta = null;
  if (sourcePath && /\.psht$/i.test(sourcePath)) {
    // Export straight from the project so the result is not limited by the
    // preview cache's splat budget.
    onProgress(0.02, 'Reading Postshot project');
    const decoded = readPsht(sourcePath, {
      maxSplats: 0,
      includeSky: !!options.includeSky,
      useEdits: options.useEdits !== false,
      includeShRest: format === 'ply' && !!options.includeShRest && !options.plyPointCloud,
      includeShDc: format === 'ply' && !options.plyPointCloud,
      onProgress: (p, d) => onProgress(0.02 + 0.55 * p, d),
    });
    decodedMeta = decoded.meta;
    data = applyExportFilters({
      count: decoded.positions.length / 3,
      positions: decoded.positions,
      scales: decoded.scales,
      rotations: decoded.rotations,
      colors: decoded.colors,
      opacities: decoded.opacities,
      shDc: decoded.shDc,
      shRest: decoded.shRest,
      shRestCount: decoded.shRestCount,
      shRestOrder: decoded.shRestOrder,
    }, options);
  } else if (sourcePath && /\.ply$/i.test(sourcePath)) {
    onProgress(0.02, 'Reading PLY');
    const decoded = readPly(sourcePath, {
      onProgress: (p, d) => onProgress(0.02 + 0.55 * p, d),
    });
    data = applyExportFilters({
      count: decoded.positions.length / 3,
      positions: decoded.positions,
      scales: decoded.scales,
      rotations: decoded.rotations,
      colors: decoded.colors,
      opacities: decoded.opacities,
    }, options);
  } else if (sourcePath && /\.splat$/i.test(sourcePath)) {
    onProgress(0.02, 'Reading SPLAT');
    const decoded = readSplat(sourcePath, {
      onProgress: (p, d) => onProgress(0.02 + 0.55 * p, d),
    });
    data = applyExportFilters({
      count: decoded.positions.length / 3,
      positions: decoded.positions,
      scales: decoded.scales,
      rotations: decoded.rotations,
      colors: decoded.colors,
      opacities: decoded.opacities,
    }, options);
  } else {
    if (!splatPath || !fs.existsSync(splatPath)) throw new Error('Preview cache is missing. Reopen the source file.');
    onProgress(0.02, 'Reading source');
    data = readSplatFile(splatPath, options);
  }
  if (!data.count) throw new Error('No splats remain after filtering.');

  if (format === 'ply') {
    writePly(outputPath, data, options, onProgress);
    onProgress(1, 'Done');
    return { path: outputPath, format, count: data.count };
  }
  if (format === 'splat') {
    writeSplat(outputPath, data, onProgress);
    onProgress(1, 'Done');
    return { path: outputPath, format, count: data.count };
  }
  if (format === 'spz') {
    await writeSpz(outputPath, data, options, onProgress);
    onProgress(1, 'Done');
    return { path: outputPath, format, count: data.count };
  }
  if (format === 'html') {
    const title = options.title || path.basename(outputPath, path.extname(outputPath));
    const bounds = decodedMeta?.viewBounds || decodedMeta?.bounds || meta?.viewBounds || meta?.bounds || null;
    const html = htmlTemplate(title, '', options.separateFile ? 'scene.splat' : '', bounds, options.background || 'dark');
    if (options.separateFile) {
      const folder = path.dirname(outputPath);
      fs.mkdirSync(folder, { recursive: true });
      writeSplat(path.join(folder, 'scene.splat'), data, (p, d) => onProgress(0.1 + 0.75 * p, d), { displayColors: false });
      fs.writeFileSync(outputPath, html.replace("'./scene.splat'", "'./scene.splat'"));
    } else {
      // Build the .splat buffer and inline it.
      const tmp = path.join(path.dirname(outputPath), `.splat-tmp-${Date.now()}.splat`);
      writeSplat(tmp, data, (p, d) => onProgress(0.1 + 0.7 * p, d), { displayColors: false });
      const b64 = fs.readFileSync(tmp).toString('base64');
      try { fs.unlinkSync(tmp); } catch {}
      const html2 = htmlTemplate(title, b64, '', bounds, options.background || 'dark');
      fs.writeFileSync(outputPath, html2);
    }
    onProgress(1, 'Done');
    return { path: outputPath, format, count: data.count };
  }
  throw new Error(`Unsupported export format: ${format}`);
}

module.exports = { exportFile, writeSpz };
