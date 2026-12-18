'use strict';

const fs = require('fs');

// Minimal uncompressed KSplat (PlayCanvas SplatBuffer v0.1) writer.
// Layout: 4096-byte header, 1024-byte section header, 44 bytes per splat:
// center xyz (3 f32), scale xyz (3 f32), rotation wxyz (4 f32), rgba (4 u8).
function writeKsplat(filePath, data, keepMask = null) {
  const total = data.positions.length / 3;
  let n = total;
  if (keepMask) {
    n = 0;
    for (let i = 0; i < total; i++) if (keepMask[i]) n++;
  }
  const HEADER = 4096;
  const SECTION = 1024;
  const BYTES_PER_SPLAT = 44;
  const buf = Buffer.allocUnsafe(HEADER + SECTION + n * BYTES_PER_SPLAT);
  buf.fill(0, 0, HEADER + SECTION);
  buf.writeUInt8(0, 0);
  buf.writeUInt8(1, 1);
  buf.writeUInt32LE(1, 4);
  buf.writeUInt32LE(1, 8);
  buf.writeUInt32LE(n, 12);
  buf.writeUInt32LE(n, 16);
  buf.writeUInt16LE(0, 20);
  buf.writeFloatLE(0, 24);
  buf.writeFloatLE(0, 28);
  buf.writeFloatLE(0, 32);
  buf.writeFloatLE(-1.5, 36);
  buf.writeFloatLE(1.5, 40);
  buf.writeUInt32LE(n, HEADER + 0);
  buf.writeUInt32LE(n, HEADER + 4);
  buf.writeUInt32LE(n * BYTES_PER_SPLAT, HEADER + 28);
  let o = HEADER + SECTION;
  for (let i = 0; i < total; i++) {
    if (keepMask && !keepMask[i]) continue;
    buf.writeFloatLE(data.positions[i * 3 + 0], o);
    buf.writeFloatLE(data.positions[i * 3 + 1], o + 4);
    buf.writeFloatLE(data.positions[i * 3 + 2], o + 8);
    buf.writeFloatLE(data.scales[i * 3 + 0], o + 12);
    buf.writeFloatLE(data.scales[i * 3 + 1], o + 16);
    buf.writeFloatLE(data.scales[i * 3 + 2], o + 20);
    buf.writeFloatLE(data.rotations[i * 4 + 0] ?? 1, o + 24);
    buf.writeFloatLE(data.rotations[i * 4 + 1] ?? 0, o + 28);
    buf.writeFloatLE(data.rotations[i * 4 + 2] ?? 0, o + 32);
    buf.writeFloatLE(data.rotations[i * 4 + 3] ?? 0, o + 36);
    buf.writeUInt8(data.colors[i * 4 + 0], o + 40);
    buf.writeUInt8(data.colors[i * 4 + 1], o + 41);
    buf.writeUInt8(data.colors[i * 4 + 2], o + 42);
    buf.writeUInt8(Math.max(0, Math.min(255, Math.round((data.opacities[i] ?? 0.95) * 255))), o + 43);
    o += BYTES_PER_SPLAT;
  }
  fs.writeFileSync(filePath, buf);
  return n;
}

module.exports = { writeKsplat };
