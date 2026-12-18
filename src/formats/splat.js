'use strict';

const fs = require('fs');
const { robustViewBounds } = require('./bounds');

function readSplat(filePath, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (stat.size % 32 !== 0) throw new Error('SPLAT file size is not a multiple of 32 bytes.');
    const count = stat.size / 32;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count * 3);
    const rotations = new Float32Array(count * 4);
    const colors = new Uint8Array(count * 4);
    const opacities = new Float32Array(count);
    const samples = [];

    const chunk = 50000;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let done = 0;
    while (done < count) {
      const take = Math.min(chunk, count - done);
      const buf = Buffer.allocUnsafe(take * 32);
      const got = fs.readSync(fd, buf, 0, buf.length, done * 32);
      if (got < buf.length) throw new Error('SPLAT data is truncated.');
      for (let i = 0; i < take; i++) {
        const o = i * 32;
        const idx = done + i;
        const x = buf.readFloatLE(o);
        const y = buf.readFloatLE(o + 4);
        const z = buf.readFloatLE(o + 8);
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
        scales[idx * 3 + 0] = buf.readFloatLE(o + 12);
        scales[idx * 3 + 1] = buf.readFloatLE(o + 16);
        scales[idx * 3 + 2] = buf.readFloatLE(o + 20);
        colors[idx * 4 + 0] = buf.readUInt8(o + 24);
        colors[idx * 4 + 1] = buf.readUInt8(o + 25);
        colors[idx * 4 + 2] = buf.readUInt8(o + 26);
        colors[idx * 4 + 3] = 255;
        opacities[idx] = buf.readUInt8(o + 27) / 255;
        rotations[idx * 4 + 0] = (buf.readUInt8(o + 28) - 128) / 128;
        rotations[idx * 4 + 1] = (buf.readUInt8(o + 29) - 128) / 128;
        rotations[idx * 4 + 2] = (buf.readUInt8(o + 30) - 128) / 128;
        rotations[idx * 4 + 3] = (buf.readUInt8(o + 31) - 128) / 128;
      }
      done += take;
      onProgress(done / count, `Reading ${done.toLocaleString()} / ${count.toLocaleString()}`);
    }
    onProgress(1, 'Done');
    return {
      kind: 'splat',
      positions,
      scales,
      rotations,
      colors,
      opacities,
      meta: {
        source: 'SPLAT',
        storedCount: count,
        loadedCount: count,
        bounds: {
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
          size: [maxX - minX, maxY - minY, maxZ - minZ],
        },
        viewBounds: robustViewBounds(samples),
        note: '32-byte .splat records (SH0 colours).',
      },
    };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { readSplat };
