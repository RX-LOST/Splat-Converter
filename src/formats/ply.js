'use strict';

const fs = require('fs');
const { robustViewBounds } = require('./bounds');

const SH_C0 = 0.28209479177387814;
const TYPE_SIZE = {
  char: 1, uchar: 1, int8: 1, uint8: 1,
  short: 2, ushort: 2, int16: 2, uint16: 2,
  int: 4, uint: 4, int32: 4, uint32: 4,
  float: 4, float32: 4,
  double: 8, float64: 8,
};

function readOne(buf, offset, type) {
  switch (type) {
    case 'char': case 'int8': return buf.readInt8(offset);
    case 'uchar': case 'uint8': return buf.readUInt8(offset);
    case 'short': case 'int16': return buf.readInt16LE(offset);
    case 'ushort': case 'uint16': return buf.readUInt16LE(offset);
    case 'int': case 'int32': return buf.readInt32LE(offset);
    case 'uint': case 'uint32': return buf.readUInt32LE(offset);
    case 'float': case 'float32': return buf.readFloatLE(offset);
    case 'double': case 'float64': return buf.readDoubleLE(offset);
    default: return 0;
  }
}

function readPly(filePath, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const headerBuf = Buffer.alloc(65536);
    const n = fs.readSync(fd, headerBuf, 0, headerBuf.length, 0);
    const headerText = headerBuf.subarray(0, n).toString('ascii');
    const endIdx = headerText.indexOf('end_header');
    if (endIdx < 0) throw new Error('Not a PLY file (missing end_header).');
    const headerEnd = endIdx + 'end_header'.length;
    const lineEnd = headerText.indexOf('\n', headerEnd);
    const dataStart = lineEnd >= 0 ? lineEnd + 1 : headerEnd;

    const lines = headerText.slice(0, endIdx).split(/\r?\n/);
    let format = 'binary_little_endian';
    let vertexCount = 0;
    let inVertex = false;
    const props = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const p = line.split(/\s+/);
      if (p[0] === 'format') format = p[1];
      else if (p[0] === 'element') {
        inVertex = p[1] === 'vertex';
        if (inVertex) vertexCount = parseInt(p[2], 10);
      } else if (p[0] === 'property' && inVertex) {
        if (p[1] === 'list') throw new Error('PLY vertex list properties are not supported.');
        const type = p[1];
        const name = p[2];
        if (!TYPE_SIZE[type]) throw new Error(`Unsupported PLY property type: ${type}`);
        props.push({ type, name, size: TYPE_SIZE[type] });
      }
    }
    if (!vertexCount) throw new Error('PLY has no vertices.');
    if (format === 'ascii') throw new Error('ASCII PLY is not supported yet. Use binary_little_endian.');
    if (format === 'binary_big_endian') throw new Error('Big-endian PLY is not supported.');

    let stride = 0;
    const offsets = {};
    for (const pr of props) {
      offsets[pr.name] = { ...pr, offset: stride };
      stride += pr.size;
    }
    const has = (name) => !!offsets[name];
    if (!has('x') || !has('y') || !has('z')) throw new Error('PLY is missing x/y/z properties.');

    const positions = new Float32Array(vertexCount * 3);
    const scales = new Float32Array(vertexCount * 3);
    const rotations = new Float32Array(vertexCount * 4);
    const colors = new Uint8Array(vertexCount * 4);
    const opacities = new Float32Array(vertexCount);
    const samples = [];

    const chunk = 50000;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    let done = 0;
    while (done < vertexCount) {
      const take = Math.min(chunk, vertexCount - done);
      const buf = Buffer.allocUnsafe(take * stride);
      const got = fs.readSync(fd, buf, 0, buf.length, dataStart + done * stride);
      if (got < buf.length) throw new Error('PLY vertex data is truncated.');
      for (let i = 0; i < take; i++) {
        const base = i * stride;
        const idx = done + i;
        const x = readOne(buf, base + offsets.x.offset, offsets.x.type);
        const y = readOne(buf, base + offsets.y.offset, offsets.y.type);
        const z = readOne(buf, base + offsets.z.offset, offsets.z.type);
        positions[idx * 3 + 0] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
        if ((idx & 31) === 0 && samples.length < 300000) samples.push([x, y, z]);

        if (has('scale_0')) {
          scales[idx * 3 + 0] = Math.exp(readOne(buf, base + offsets.scale_0.offset, offsets.scale_0.type));
          scales[idx * 3 + 1] = Math.exp(readOne(buf, base + offsets.scale_1.offset, offsets.scale_1.type));
          scales[idx * 3 + 2] = Math.exp(readOne(buf, base + offsets.scale_2.offset, offsets.scale_2.type));
        } else {
          scales[idx * 3 + 0] = 0.01;
          scales[idx * 3 + 1] = 0.01;
          scales[idx * 3 + 2] = 0.01;
        }

        if (has('rot_0')) {
          const q0 = readOne(buf, base + offsets.rot_0.offset, offsets.rot_0.type);
          const q1 = readOne(buf, base + offsets.rot_1.offset, offsets.rot_1.type);
          const q2 = readOne(buf, base + offsets.rot_2.offset, offsets.rot_2.type);
          const q3 = readOne(buf, base + offsets.rot_3.offset, offsets.rot_3.type);
          const len = Math.hypot(q0, q1, q2, q3) || 1;
          rotations[idx * 4 + 0] = q0 / len;
          rotations[idx * 4 + 1] = q1 / len;
          rotations[idx * 4 + 2] = q2 / len;
          rotations[idx * 4 + 3] = q3 / len;
        } else {
          rotations[idx * 4 + 0] = 1;
        }

        let r = 128, g = 128, b = 128;
        if (has('f_dc_0')) {
          const dc0 = readOne(buf, base + offsets.f_dc_0.offset, offsets.f_dc_0.type);
          const dc1 = readOne(buf, base + offsets.f_dc_1.offset, offsets.f_dc_1.type);
          const dc2 = readOne(buf, base + offsets.f_dc_2.offset, offsets.f_dc_2.type);
          r = Math.max(0, Math.min(255, Math.round((0.5 + SH_C0 * dc0) * 255)));
          g = Math.max(0, Math.min(255, Math.round((0.5 + SH_C0 * dc1) * 255)));
          b = Math.max(0, Math.min(255, Math.round((0.5 + SH_C0 * dc2) * 255)));
        } else if (has('red')) {
          const rr = readOne(buf, base + offsets.red.offset, offsets.red.type);
          const gg = readOne(buf, base + offsets.green.offset, offsets.green.type);
          const bb = readOne(buf, base + offsets.blue.offset, offsets.blue.type);
          const isByte = offsets.red.type === 'uchar' || offsets.red.type === 'uint8';
          const scale = isByte ? 1 : 255;
          r = Math.max(0, Math.min(255, Math.round(rr * scale)));
          g = Math.max(0, Math.min(255, Math.round(gg * scale)));
          b = Math.max(0, Math.min(255, Math.round(bb * scale)));
        }
        colors[idx * 4 + 0] = r;
        colors[idx * 4 + 1] = g;
        colors[idx * 4 + 2] = b;
        colors[idx * 4 + 3] = 255;

        let op = 0.95;
        if (has('opacity')) {
          op = 1 / (1 + Math.exp(-readOne(buf, base + offsets.opacity.offset, offsets.opacity.type)));
        } else if (has('alpha')) {
          const rawOp = readOne(buf, base + offsets.alpha.offset, offsets.alpha.type);
          op = rawOp > 1 ? rawOp / 255 : rawOp;
        }
        opacities[idx] = Math.max(0, Math.min(1, op));
      }
      done += take;
      onProgress(done / vertexCount, `Reading ${done.toLocaleString()} / ${vertexCount.toLocaleString()}`);
    }

    onProgress(1, 'Done');
    return {
      kind: 'ply',
      positions,
      scales,
      rotations,
      colors,
      opacities,
      meta: {
        source: 'PLY',
        storedCount: vertexCount,
        loadedCount: vertexCount,
        bounds: {
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
          size: [maxX - minX, maxY - minY, maxZ - minZ],
        },
        viewBounds: robustViewBounds(samples),
        note: 'Binary little-endian Gaussian-splat PLY.',
      },
    };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { readPly, SH_C0 };
