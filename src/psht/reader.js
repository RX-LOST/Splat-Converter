'use strict';

const fs = require('fs');

const SH_C0 = 0.28209479177387814;
const MAX_COUNT = 300000000;

// Postshot saves the splat field as a "structure of arrays" snapshot:
//
//   splats                         <- struct, starts with a uint32 record count
//     points
//       pos        x / y / z      -> float32 array each
//       rotation   x / y / z / w  -> float32 array each
//       scale      x / y / z      -> float32 array each
//       opacity                   -> float32 array
//       sph_hrm_deg0 x / y / z    -> float32 SH DC each
//       sph_hrm_degN              -> float32 SH rest (45 values per splat)
//       min_scale                 -> float32; negative marks a retired splat
//
// The first `num_sky_splats` records are the generated background ("sky")
// splats. They are large, fully opaque splats and are not part of the
// reconstructed subject, so they are optional on export.

function readRange(fd, offset, length) {
  const buf = Buffer.allocUnsafe(length);
  const n = fs.readSync(fd, buf, 0, length, offset);
  return n === length ? buf : buf.subarray(0, n);
}

function parseFields(buf, start) {
  const fields = [];
  let pos = start;
  while (pos + 32 < buf.length && fields.length < 250000) {
    const nameLen = buf.readUInt32LE(pos + 16);
    if (nameLen < 1 || nameLen > 200) break;
    const nameBuf = buf.subarray(pos + 20, pos + 20 + nameLen);
    let valid = true;
    for (const c of nameBuf) {
      if (c < 32 || c > 126) {
        valid = false;
        break;
      }
    }
    if (!valid) break;
    const np = pos + 20 + nameLen;
    if (np + 24 > buf.length) break;
    fields.push({
      pos,
      name: nameBuf.toString('latin1'),
      fid: Number(buf.readBigUInt64LE(np)),
      value: Number(buf.readBigUInt64LE(np + 8)),
      type: Number(buf.readBigUInt64LE(np + 16)),
    });
    pos = np + 24;
  }
  return fields;
}

// The four bytes between the field id and the name length are a per-file tag
// (0x242, 0x20b, 0x244, ...), so locate the table by the root record's name
// length + name and validate the parse instead of matching a fixed tag.
function findRootTable(tail) {
  const needle = Buffer.from([4, 0, 0, 0, 0x72, 0x6f, 0x6f, 0x74], 'latin1');
  let best = null;
  let idx = tail.indexOf(needle);
  while (idx >= 0) {
    const start = idx - 16;
    if (start >= 0) {
      const fields = parseFields(tail, start);
      if (fields.length && fields[0].name === 'root' && fields[0].type === 3) {
        if (!best || fields.length > best.fields.length) best = { start, fields };
      }
    }
    idx = tail.indexOf(needle, idx + 1);
  }
  return best;
}

function detectBase(fd, field, fileSize) {
  for (const base of [0, 0x40000, 0x20000, 0x80000, 0x100000, 0x1000, 0x2000, 0x8000]) {
    const off = field.fid + base;
    if (off < 0 || off + 32 > fileSize) continue;
    let header;
    try {
      header = readRange(fd, off, 32);
    } catch {
      continue;
    }
    if (header.length < 32) continue;
    const count = header.readUInt32LE(0);
    if (count <= 0 || count > MAX_COUNT) continue;
    const end = off + field.value;
    if (field.value > 0 && end > fileSize + 64) continue;
    return base;
  }
  return null;
}

// Walk the flattened field table between the `splats` struct and its next
// sibling and pick out every attribute's `data` offset.
function collectAttributes(fields, splatsIndex, base) {
  const groups = new Set(['pos', 'rotation', 'scale', 'opacity', 'sph_hrm_deg0', 'sph_hrm_degN', 'min_scale']);
  const comps = new Set(['x', 'y', 'z', 'w']);
  const attrs = {};
  let group = null;
  let comp = null;
  for (let i = splatsIndex + 1; i < fields.length; i++) {
    const f = fields[i];
    if (f.name === 'attributes') break;
    if (groups.has(f.name)) {
      group = f.name;
      comp = null;
      continue;
    }
    if (comps.has(f.name)) {
      comp = f.name;
      continue;
    }
    if (f.name === 'data' && group) {
      const key = comp ? `${group}.${comp}` : group;
      attrs[key] = { offset: f.fid + base, size: f.value };
    }
  }
  return attrs;
}

function readScalarU64(fd, field, base) {
  if (!field) return 0;
  try {
    return Number(readRange(fd, field.fid + base, 8).readBigUInt64LE(0));
  } catch {
    return 0;
  }
}

function readScalarU32(fd, field, base) {
  if (!field) return 0;
  try {
    return readRange(fd, field.fid + base, 4).readUInt32LE(0);
  } catch {
    return 0;
  }
}

function readFloatArray(fd, attr, count) {
  const out = new Float32Array(count);
  const chunk = 262144;
  let written = 0;
  while (written < count) {
    const n = Math.min(chunk, count - written);
    const raw = readRange(fd, attr.offset + written * 4, n * 4);
    const usable = Math.floor(raw.length / 4);
    if (!usable) break;
    for (let i = 0; i < usable; i++) out[written + i] = raw.readFloatLE(i * 4);
    written += usable;
    if (usable < n) break;
  }
  return out;
}

function sigmoid(v) {
  if (v === Infinity) return 1;
  if (v === -Infinity) return 0;
  if (!Number.isFinite(v)) return 0.5;
  if (v >= 20) return 1;
  if (v <= -20) return 0;
  return 1 / (1 + Math.exp(-v));
}

function emptyCovariance() {
  return { n: 0, sx: 0, sy: 0, sz: 0, sxx: 0, syy: 0, szz: 0, sxy: 0, sxz: 0, syz: 0 };
}

function addCovariance(acc, x, y, z) {
  acc.n++;
  acc.sx += x; acc.sy += y; acc.sz += z;
  acc.sxx += x * x; acc.syy += y * y; acc.szz += z * z;
  acc.sxy += x * y; acc.sxz += x * z; acc.syz += y * z;
}

function smallestAxisY(acc) {
  if (!acc || acc.n < 32) return 0;
  const n = acc.n;
  const mx = acc.sx / n, my = acc.sy / n, mz = acc.sz / n;
  const cxx = acc.sxx / n - mx * mx;
  const cyy = acc.syy / n - my * my;
  const czz = acc.szz / n - mz * mz;
  const cxy = acc.sxy / n - mx * my;
  const cxz = acc.sxz / n - mx * mz;
  const cyz = acc.syz / n - my * mz;
  const trace = cxx + cyy + czz;
  const m = [
    [trace - cxx, -cxy, -cxz],
    [-cxy, trace - cyy, -cyz],
    [-cxz, -cyz, trace - czz],
  ];
  let v = [0.37, 0.62, 0.69];
  let len = Math.hypot(v[0], v[1], v[2]);
  v = v.map((x) => x / len);
  for (let iter = 0; iter < 48; iter++) {
    const w = [
      m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
      m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
      m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    ];
    len = Math.hypot(w[0], w[1], w[2]);
    if (!len || !Number.isFinite(len)) return 0;
    v = [w[0] / len, w[1] / len, w[2] / len];
  }
  return Math.abs(v[1]);
}

// Some Postshot projects store the final orientation in the splat arrays; the
// separate render transform would double-rotate those. Other projects store
// the correction in the transform. Pick whichever leaves the model's plane
// closer to horizontal, and use it for both raw and edited data.
function measureOrientation(fd, attrs, count, numSky, minScale, R, scene) {
  const raw = emptyCovariance();
  const oriented = emptyCovariance();
  const chunk = 262144;
  const maxChunks = 24;
  const chunkStep = Math.max(1, Math.ceil(count / chunk / maxChunks));
  for (let chunkStart = 0; chunkStart < count; chunkStart += chunk * chunkStep) {
    const span = Math.min(chunk, count - chunkStart);
    const bx = readRange(fd, attrs['pos.x'].offset + chunkStart * 4, span * 4);
    const by = readRange(fd, attrs['pos.y'].offset + chunkStart * 4, span * 4);
    const bz = readRange(fd, attrs['pos.z'].offset + chunkStart * 4, span * 4);
    const fx = new Float32Array(bx.buffer, bx.byteOffset, Math.floor(bx.length / 4));
    const fy = new Float32Array(by.buffer, by.byteOffset, Math.floor(by.length / 4));
    const fz = new Float32Array(bz.buffer, bz.byteOffset, Math.floor(bz.length / 4));
    const stride = Math.max(1, Math.floor(span / 4096));
    for (let i = 0; i < span; i += stride) {
      const gi = chunkStart + i;
      if (gi < numSky || !(minScale[gi] >= 0)) continue;
      const x = fx[i], y = fy[i], z = fz[i];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      addCovariance(raw, x, y, z);
      const sx = x * scene.scale[0], sy = y * scene.scale[1], sz = z * scene.scale[2];
      const tx = R[0][0] * sx + R[0][1] * sy + R[0][2] * sz + scene.trans[0];
      const ty = R[1][0] * sx + R[1][1] * sy + R[1][2] * sz + scene.trans[1];
      const tz = R[2][0] * sx + R[2][1] * sy + R[2][2] * sz + scene.trans[2];
      addCovariance(oriented, tx, ty, tz);
    }
  }
  return { rawUp: smallestAxisY(raw), sceneUp: smallestAxisY(oriented), samples: raw.n };
}

function readVec3Double(fd, field, base) {
  if (!field || field.value < 24) return null;
  try {
    const b = readRange(fd, field.fid + base, 24);
    const v = [b.readDoubleLE(0), b.readDoubleLE(8), b.readDoubleLE(16)];
    return v.every((x) => Number.isFinite(x)) ? v : null;
  } catch {
    return null;
  }
}

// The saved "Default Camera" node stores two camera states:
//   target_camera - the view that was active when the project was saved
//   home_camera   - the view restored by Postshot's Home action
// Each is position/rotation/target (3 doubles each) + focal + principal point.
function parseDefaultCamera(fd, fields, base, toYUp) {
  const idx = fields.findIndex((f) => f.name === 'Default Camera' && f.type === 2);
  if (idx < 0) return null;
  const states = {};
  let current = null;
  for (let i = idx + 1; i < fields.length; i++) {
    const f = fields[i];
    if (f.name === 'target_camera' || f.name === 'home_camera') {
      current = f.name === 'target_camera' ? 'target' : 'home';
      states[current] = {};
      continue;
    }
    if (!current) continue;
    if (f.name === 'position' || f.name === 'target') {
      const v = readVec3Double(fd, f, base);
      if (v) states[current][f.name] = v;
    } else if (f.name === 'focal_length' && f.value >= 8) {
      try {
        states[current].focal = readRange(fd, f.fid + base, 8).readDoubleLE(0);
      } catch {
        // ignore
      }
    }
    if (f.name === 'Animator') break;
  }
  // The Default Camera node is authored in Postshot's Y-up editor frame,
  // while the splat arrays are Z-down. The reader converts splats to Y-up,
  // so the camera values are already in the same space.
  const fix = (v) => v || null;
  const out = {};
  for (const key of ['target', 'home']) {
    const s = states[key];
    if (s && s.position) {
      out[key] = {
        position: fix(s.position),
        target: fix(s.target),
        focal: s.focal,
      };
    }
  }
  return Object.keys(out).length ? out : null;
}

function readPsht(filePath, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const maxSplats = Number(opts.maxSplats) > 0 ? Number(opts.maxSplats) : 0;
  const includeSky = !!opts.includeSky;
  // Postshot authors projects in a Z-down frame. Rotate +90 degrees about X
  // so the scene is upright in the standard Y-up viewer/export convention.
  const toYUp = opts.toYUp !== false;
  const includeShRest = !!opts.includeShRest;
  const includeShDc = !!opts.includeShDc;
  // Postshot records edits in the per-splat `min_scale` field: negative values
  // are splats that were deleted/edited out in the project. By default we load
  // the edited model; `useEdits: false` returns the raw trained splat set.
  const useEdits = opts.useEdits !== false;
  const quatOrder = opts.quatOrder || 'wxyz';
  const quatConjugate = !!opts.quatConjugate;
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const fileSize = stat.size;
    if (fileSize < 1024) throw new Error('File is too small to be a Postshot project.');

    let tailSize = Math.min(fileSize, 16 * 1024 * 1024);
    let root = null;
    while (!root && tailSize <= Math.min(fileSize, 512 * 1024 * 1024)) {
      const tail = readRange(fd, fileSize - tailSize, tailSize);
      root = findRootTable(tail);
      if (!root) tailSize *= 4;
    }
    if (!root) throw new Error('Could not find the Postshot project table. Is this a valid .psht file?');
    const fields = root.fields;
    if (!fields.length) throw new Error('Could not parse the Postshot project table.');

    const splatsFields = fields
      .filter((f) => f.name === 'splats' && f.type === 2 && f.value > 0)
      .sort((a, b) => b.value - a.value);
    if (!splatsFields.length) throw new Error('No splat data block was found in this project.');
    const splatsField = splatsFields[0];

    const base = detectBase(fd, splatsField, fileSize);
    if (base == null) throw new Error('Could not locate the splat data section in this project.');

    // The Scene node's transform is Postshot's orientation/scale correction.
    // It is stored as rotate (yaw, pitch, roll in radians), scale, translate,
    // transform/rotation order flags and an invert flag.
    let scene = { rot: [0, 0, 0], scale: [1, 1, 1], trans: [0, 0, 0], invert: false };
    const sceneTransform = fields.find((f) => f.name === 'transform' && f.type === 6 && f.value === 81);
    if (sceneTransform) {
      try {
        const tb = readRange(fd, sceneTransform.fid + base, 81);
        const rot = [tb.readDoubleLE(0), tb.readDoubleLE(8), tb.readDoubleLE(16)];
        const scale = [tb.readDoubleLE(24), tb.readDoubleLE(32), tb.readDoubleLE(40)];
        const trans = [tb.readDoubleLE(48), tb.readDoubleLE(56), tb.readDoubleLE(64)];
        const invert = tb.readUInt8(80) !== 0;
        if (rot.every(Number.isFinite) && scale.every((v) => Number.isFinite(v) && v !== 0) && trans.every(Number.isFinite)) {
          scene = { rot, scale, trans, invert };
        }
      } catch {
        // keep identity
      }
    }
    // Postshot stores the project's fine orientation adjustment in the crop /
    // ROI transform. It is applied on top of the main scene alignment.
    let crop = { rot: [0, 0, 0], scale: [1, 1, 1], trans: [0, 0, 0], invert: false };
    const cropTransform = fields.find((f) => f.name === 'crop_transform' && f.type === 6 && f.value === 81);
    if (cropTransform) {
      try {
        const cb = readRange(fd, cropTransform.fid + base, 81);
        const cRot = [cb.readDoubleLE(0), cb.readDoubleLE(8), cb.readDoubleLE(16)];
        const cScale = [cb.readDoubleLE(24), cb.readDoubleLE(32), cb.readDoubleLE(40)];
        const cTrans = [cb.readDoubleLE(48), cb.readDoubleLE(56), cb.readDoubleLE(64)];
        const cInv = cb.readUInt8(80) !== 0;
        if (cRot.every(Number.isFinite) && cScale.every((v) => Number.isFinite(v) && v !== 0) && cTrans.every(Number.isFinite)) {
          crop = { rot: cRot, scale: cScale, trans: cTrans, invert: cInv };
        }
      } catch {
        // keep identity
      }
    }
    const [cax, cay, caz] = crop.rot;
    const ccx = Math.cos(cax), csx = Math.sin(cax);
    const ccy = Math.cos(cay), csy = Math.sin(cay);
    const ccz = Math.cos(caz), csz = Math.sin(caz);
    const Rcrop = [
      [ccy * ccz, -ccy * csz, csy],
      [csx * csy * ccz + ccx * csz, -csx * csy * csz + ccx * ccz, -csx * ccy],
      [-ccx * csy * ccz + csx * csz, ccx * csy * csz + csx * ccz, ccx * ccy],
    ];

    const [ax, ay, az] = scene.rot;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const cz = Math.cos(az), sz = Math.sin(az);
    // The Scene transform stores XYZ Euler angles (rotation about X, then Y,
    // then Z): R = Rx * Ry * Rz. This was verified against the project's
    // ground plane, which becomes +Y after this rotation (and is diagonal
    // under the row-vector/Rz-first composition).
    let R = [
      [cy * cz, -cy * sz, sy],
      [sx * sy * cz + cx * sz, -sx * sy * sz + cx * cz, -sx * cy],
      [-cx * sy * cz + sx * sz, cx * sy * sz + sx * cz, cx * cy],
    ];
    if (scene.invert) {
      R = [
        [R[0][0], R[1][0], R[2][0]],
        [R[0][1], R[1][1], R[2][1]],
        [R[0][2], R[1][2], R[2][2]],
      ];
    }
    R = R.map((row) => [
      row[0] * Rcrop[0][0] + row[1] * Rcrop[1][0] + row[2] * Rcrop[2][0],
      row[0] * Rcrop[0][1] + row[1] * Rcrop[1][1] + row[2] * Rcrop[2][1],
      row[0] * Rcrop[0][2] + row[1] * Rcrop[1][2] + row[2] * Rcrop[2][2],
    ]);
    const qMul = (a, b) => [
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
    ];
    const qX = [Math.cos(ax / 2), Math.sin(ax / 2), 0, 0];
    const qY = [Math.cos(ay / 2), 0, Math.sin(ay / 2), 0];
    const qZ = [Math.cos(az / 2), 0, 0, Math.sin(az / 2)];
    let qR = qMul(qMul(qX, qY), qZ);
    if (scene.invert) qR = [qR[0], -qR[1], -qR[2], -qR[3]];
    // The raw splat arrays are authored 180 degrees about X from Postshot's
    // editor/camera frame, so splat orientations get the same frame conversion
    // as the positions below.
    const qCx = [Math.cos(cax / 2), Math.sin(cax / 2), 0, 0];
    const qCy = [Math.cos(cay / 2), 0, Math.sin(cay / 2), 0];
    const qCz = [Math.cos(caz / 2), 0, 0, Math.sin(caz / 2)];
    const qCrop = qMul(qMul(qCx, qCy), qCz);
    const qFrame = [0, 1, 0, 0];
    qR = qMul(qMul(qFrame, qR), qCrop);

    const splatsIndex = fields.indexOf(splatsField);
    const attrs = collectAttributes(fields, splatsIndex, base);
    const required = [
      'pos.x', 'pos.y', 'pos.z',
      'rotation.x', 'rotation.y', 'rotation.z', 'rotation.w',
      'scale.x', 'scale.y', 'scale.z',
      'opacity',
      'sph_hrm_deg0.x', 'sph_hrm_deg0.y', 'sph_hrm_deg0.z',
      'min_scale',
    ];
    const missing = required.filter((k) => !attrs[k] || !(attrs[k].size > 0));
    if (missing.length) {
      throw new Error(`Postshot splat attributes are incomplete (missing ${missing.slice(0, 3).join(', ')}).`);
    }

    const posBytes = attrs['pos.x'].size;
    let count = Math.floor(posBytes / 4);
    const headerCount = readRange(fd, splatsField.fid + base, 4).readUInt32LE(0);
    if (headerCount > 0 && headerCount <= MAX_COUNT) count = Math.min(count, headerCount);
    if (!count || count > MAX_COUNT) throw new Error('Unexpected splat count in the project file.');

    const numSky = Math.min(count, readScalarU64(fd, fields.find((f) => f.name === 'num_sky_splats' && f.type === 0), base));
    const activeSplats = readScalarU64(fd, fields.find((f) => f.name === 'active_splats' && f.type === 0), base);
    const projectShDegree = readScalarU32(fd, fields.find((f) => f.name === 'splat.sph_hrm_degree' && f.type === 0), base);
    const hasShRest = !!(attrs.sph_hrm_degN && attrs.sph_hrm_degN.size >= count * 4);
    const restCount = hasShRest ? Math.floor(attrs.sph_hrm_degN.size / count / 4) : 0;

    onProgress(0.04, 'Reading splat state');
    const minScale = readFloatArray(fd, attrs.min_scale, count);

    const orientation = measureOrientation(fd, attrs, count, numSky, minScale, R, scene);
    const useRawOrientation = orientation.samples >= 128 &&
      orientation.rawUp > 0.75 &&
      orientation.rawUp > orientation.sceneUp + 0.08;
    if (useRawOrientation) {
      // Postshot already baked the project's orientation into the splat
      // arrays, so applying the stored Scene transform would rotate it twice.
      // Keep the arrays exactly as authored.
      // The main alignment is already baked into the splats; keep only the
      // fine crop rotation.
      R = Rcrop;
      scene = { ...scene, rot: [0, 0, 0], scale: [1, 1, 1], trans: [0, 0, 0], invert: false };
      qR = qMul(qFrame, qCrop);
    }

    // `min_scale` is the project's per-splat edit mask:
    //   < 0  removed/hidden in Postshot
    //   = 0  generated sky splats (or unconstrained splats in projects with no sky)
    //   > 0  normal live splats
    // The raw model keeps the removed splats; the edited model drops them.
    const includeRemoved = opts.useEdits === false;
    let live = 0;
    let dead = 0;
    for (let i = 0; i < count; i++) {
      if (minScale[i] >= 0) live++;
      else dead++;
    }
    const startIndex = includeSky ? 0 : numSky;
    let candidates = 0;
    for (let i = startIndex; i < count; i++) {
      if (!includeRemoved && minScale[i] < 0) continue;
      candidates++;
    }
    if (!candidates) throw new Error('No live splats were found in this project.');

    let step = 1;
    if (maxSplats > 0 && candidates > maxSplats) step = Math.ceil(candidates / maxSplats);
    const selected = new Int32Array(Math.ceil(candidates / step));
    let si = 0;
    let seen = 0;
    for (let i = startIndex; i < count; i++) {
      if (!includeRemoved && minScale[i] < 0) continue;
      if (seen % step === 0) selected[si++] = i;
      seen++;
    }

    onProgress(0.12, `Decoding ${selected.length.toLocaleString()} splats`);

    const n = selected.length;
    const positions = new Float32Array(n * 3);
    const scales = new Float32Array(n * 3);
    const rotations = new Float32Array(n * 4);
    const colors = new Uint8Array(n * 4);
    const opacities = new Float32Array(n);
    const wantRest = includeShRest && hasShRest && restCount > 0;
    const wantDc = wantRest || includeShDc;
    const shDc = wantDc ? new Float32Array(n * 3) : null;
    const shRest = wantRest ? new Float32Array(n * restCount) : null;

    const keys = {
      px: 'pos.x', py: 'pos.y', pz: 'pos.z',
      sx: 'scale.x', sy: 'scale.y', sz: 'scale.z',
      rx: 'rotation.x', ry: 'rotation.y', rz: 'rotation.z', rw: 'rotation.w',
      cr: 'sph_hrm_deg0.x', cg: 'sph_hrm_deg0.y', cb: 'sph_hrm_deg0.z',
      op: 'opacity',
    };

    const chunk = (includeShRest && hasShRest) ? 32768 : 262144;
    let written = 0;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let selPos = 0;
    const centerSamples = [];

    for (let chunkStart = 0; chunkStart < count; chunkStart += chunk) {
      const chunkEnd = Math.min(count, chunkStart + chunk);
      // Advance the selection pointer to this chunk.
      while (selPos < n && selected[selPos] < chunkStart) selPos++;
      if (selPos >= n) break;
      if (selected[selPos] >= chunkEnd) continue;

      const span = chunkEnd - chunkStart;
      const buffers = {};
      for (const [key, name] of Object.entries(keys)) {
        const raw = readRange(fd, attrs[name].offset + chunkStart * 4, span * 4);
        buffers[key] = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
      }
      let restBuf = null;
      if (wantRest) {
        const raw = readRange(fd, attrs.sph_hrm_degN.offset + chunkStart * restCount * 4, span * restCount * 4);
        restBuf = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
      }

      for (let k = selPos; k < n; k++) {
        const src = selected[k];
        if (src >= chunkEnd) { selPos = k; break; }
        if (src < chunkStart) continue;
        const j = src - chunkStart;
        const px = buffers.px[j], py = buffers.py[j], pz = buffers.pz[j];
        if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) continue;
        // Apply Postshot's scene transform, then rotate the result into the
        // standard Y-up preview/export frame.
        let tx, ty, tz;
        if (scene.invert) {
          const dx = px - scene.trans[0];
          const dy = py - scene.trans[1];
          const dz = pz - scene.trans[2];
          tx = (R[0][0] * dx + R[0][1] * dy + R[0][2] * dz) / scene.scale[0];
          ty = (R[1][0] * dx + R[1][1] * dy + R[1][2] * dz) / scene.scale[1];
          tz = (R[2][0] * dx + R[2][1] * dy + R[2][2] * dz) / scene.scale[2];
        } else {
          const rx = px * scene.scale[0];
          const ry = py * scene.scale[1];
          const rz = pz * scene.scale[2];
          tx = R[0][0] * rx + R[0][1] * ry + R[0][2] * rz + scene.trans[0];
          ty = R[1][0] * rx + R[1][1] * ry + R[1][2] * rz + scene.trans[1];
          tz = R[2][0] * rx + R[2][1] * ry + R[2][2] * rz + scene.trans[2];
        }
        const wx = tx;
        const wy = ty;
        const wz = tz;
        const o3 = written * 3;
        positions[o3] = wx;
        positions[o3 + 1] = wy;
        positions[o3 + 2] = wz;
        if (wx < minX) minX = wx;
        if (wy < minY) minY = wy;
        if (wz < minZ) minZ = wz;
        if (wx > maxX) maxX = wx;
        if (wy > maxY) maxY = wy;
        if (wz > maxZ) maxZ = wz;
        if ((written & 31) === 0 && centerSamples.length < 300000) centerSamples.push([wx, wy, wz]);

        const sx = buffers.sx[j], sy = buffers.sy[j], sz = buffers.sz[j];
        scales[o3] = Math.exp(Math.max(-30, Math.min(30, Number.isFinite(sx) ? sx : -10)));
        scales[o3 + 1] = Math.exp(Math.max(-30, Math.min(30, Number.isFinite(sy) ? sy : -10)));
        scales[o3 + 2] = Math.exp(Math.max(-30, Math.min(30, Number.isFinite(sz) ? sz : -10)));

        let qw = buffers.rw[j], qx = buffers.rx[j], qy = buffers.ry[j], qz = buffers.rz[j];
        if (quatOrder === 'xyzw') {
          qw = buffers.rx[j]; qx = buffers.ry[j]; qy = buffers.rz[j]; qz = buffers.rw[j];
        }
        if (quatConjugate) {
          qx = -qx; qy = -qy; qz = -qz;
        }
        if (!Number.isFinite(qw) || !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz)) {
          qw = 1; qx = 0; qy = 0; qz = 0;
        }
        {
          // Rotate the splat orientation into the scene/camera frame.
          const w1 = qR[0] * qw - qR[1] * qx - qR[2] * qy - qR[3] * qz;
          const x1 = qR[0] * qx + qR[1] * qw + qR[2] * qz - qR[3] * qy;
          const y1 = qR[0] * qy - qR[1] * qz + qR[2] * qw + qR[3] * qx;
          const z1 = qR[0] * qz + qR[1] * qy - qR[2] * qx + qR[3] * qw;
          qw = w1; qx = x1; qy = y1; qz = z1;
        }
        const ql = Math.hypot(qw, qx, qy, qz) || 1;
        const o4 = written * 4;
        rotations[o4] = qw / ql;
        rotations[o4 + 1] = qx / ql;
        rotations[o4 + 2] = qy / ql;
        rotations[o4 + 3] = qz / ql;

        const r = 0.5 + SH_C0 * (Number.isFinite(buffers.cr[j]) ? buffers.cr[j] : 0);
        const g = 0.5 + SH_C0 * (Number.isFinite(buffers.cg[j]) ? buffers.cg[j] : 0);
        const b = 0.5 + SH_C0 * (Number.isFinite(buffers.cb[j]) ? buffers.cb[j] : 0);
        colors[o4] = Math.max(0, Math.min(255, Math.round(r * 255)));
        colors[o4 + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
        colors[o4 + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
        colors[o4 + 3] = 255;

        opacities[written] = sigmoid(buffers.op[j]);
        if (shDc) {
          const od = written * 3;
          shDc[od] = buffers.cr[j];
          shDc[od + 1] = buffers.cg[j];
          shDc[od + 2] = buffers.cb[j];
        }
        if (wantRest) {
          const or = written * restCount;
          for (let cc = 0; cc < restCount; cc++) shRest[or + cc] = restBuf[j * restCount + cc];
        }
        written++;
      }

      onProgress(0.12 + 0.8 * (chunkEnd / count), 'Decoding splat attributes');
    }

    if (!written) throw new Error('No readable splat attributes were found in this project.');
    onProgress(1, 'Done');

    const sizeX = maxX - minX, sizeY = maxY - minY, sizeZ = maxZ - minZ;
    const skyExcluded = includeSky ? 0 : numSky;
    // Postshot's editor camera targets the origin of the centred model. Centre
    // the decoded scene on the robust middle of its dense region so the saved
    // Default Camera position/target line up with the splats.
    let center = [0, 0, 0];
    let viewRadius = 1;
    let viewSize = [0, 0, 0];
    let viewFloor = 0;
    if (centerSamples.length) {
      const pct = (arr, p) => {
        arr.sort((a, b) => a - b);
        return arr[Math.min(arr.length - 1, Math.floor((arr.length - 1) * p))];
      };
      const lo = [];
      const hi = [];
      for (let axis = 0; axis < 3; axis++) {
        const vals = centerSamples.map((s) => s[axis]);
        lo.push(pct(vals, 0.05));
        hi.push(pct(vals, 0.95));
      }
      center = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      viewSize = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      // The positions are flipped 180 degrees about X after decoding, so the
      // model's floor is the mirrored lower percentile.
      viewFloor = center[1] - hi[1];
      viewRadius = Math.max(0.001, 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]));
    }
    // Rotate the raw splat frame 180 degrees about X into Postshot's editor
    // frame and centre the scene on the middle of its dense region, which is
    // the origin Postshot's saved Default Camera targets.
    const noFlip = process.env.NOFLIP === '1';
    const noCenter = process.env.NOCENTER === '1';
    const fm = noFlip ? 1 : -1;
    const ctr = noCenter ? [0, 0, 0] : center;
    if (ctr[0] || ctr[1] || ctr[2]) {
      for (let i = 0; i < written * 3; i += 3) {
        positions[i] = positions[i] - ctr[0];
        positions[i + 1] = fm * (positions[i + 1] - ctr[1]);
        positions[i + 2] = fm * (positions[i + 2] - ctr[2]);
      }
    } else {
      for (let i = 0; i < written * 3; i += 3) {
        positions[i + 1] = fm * positions[i + 1];
        positions[i + 2] = fm * positions[i + 2];
      }
    }
    const oldMinY = minY, oldMaxY = maxY, oldMinZ = minZ, oldMaxZ = maxZ;
    minX -= ctr[0]; maxX -= ctr[0];
    if (noFlip) {
      minY = oldMinY - ctr[1]; maxY = oldMaxY - ctr[1];
      minZ = oldMinZ - ctr[2]; maxZ = oldMaxZ - ctr[2];
    } else {
      minY = -(oldMaxY - ctr[1]); maxY = -(oldMinY - ctr[1]);
      minZ = -(oldMaxZ - ctr[2]); maxZ = -(oldMinZ - ctr[2]);
    }
    const camera = parseDefaultCamera(fd, fields, base, toYUp);
    return {
      kind: 'psht',
      positions: positions.slice(0, written * 3),
      scales: scales.slice(0, written * 3),
      rotations: rotations.slice(0, written * 4),
      colors: colors.slice(0, written * 4),
      opacities: opacities.slice(0, written),
      shDc: shDc ? shDc.slice(0, written * 3) : undefined,
      shRest: shRest ? shRest.slice(0, written * restCount) : undefined,
      shRestCount: wantRest ? restCount : 0,
      shRestOrder: 'coefficient',
      meta: {
        source: 'Postshot project',
        storedCount: count,
        activeSplats: activeSplats || live,
        liveSplats: live,
        subjectSplats: Math.max(0, live - numSky),
        deletedSplats: dead,
        edited: useEdits,
        skySplats: numSky,
        shDegree: hasShRest ? projectShDegree : 0,
        projectShDegree,
        hasShRest,
        loadedCount: written,
        skipped: count - written,
        decoder: 'soa-float32',
        camera,
        bounds: {
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
          size: [sizeX, sizeY, sizeZ],
        },
        viewBounds: { center: [0, 0, 0], radius: viewRadius, size: viewSize, floorY: viewFloor },
        dataBase: base,
        note: useEdits
          ? (includeSky
            ? `Edited project.${numSky > 0 ? ' Includes the generated sky splats.' : ''} ${dead.toLocaleString()} edited-out splats excluded.`
            : `Edited project. ${skyExcluded.toLocaleString()} sky splats and ${dead.toLocaleString()} edited-out splats excluded.`)
          : (includeSky
            ? `Raw trained splats. Deleted/edited-out splats are included${numSky > 0 ? ', as are sky splats' : ''}.`
            : `Raw trained splats. Deleted/edited-out splats are included; ${skyExcluded.toLocaleString()} sky splats excluded.`),
      },
    };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { readPsht };
