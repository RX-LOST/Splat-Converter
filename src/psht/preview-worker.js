'use strict';

const { parentPort, workerData } = require('worker_threads');
const { readPsht } = require('./reader');
const { writeKsplat } = require('../formats/ksplat');

// Decode the project's float32 splat arrays exactly as stored and pack them
// into an uncompressed KSplat for the viewport. No scale offset, no scale
// clamping: the preview uses the same positions, rotations, scales and
// opacities that the exporter writes.
(async () => {
  try {
    const { filePath, outPath, includeSky, useEdits } = workerData;
    const data = readPsht(filePath, {
      maxSplats: 0,
      includeSky: !!includeSky,
      useEdits: useEdits !== false,
      includeShRest: false,
      onProgress: (p, d) => parentPort.postMessage({ type: 'progress', p, d }),
    });

    const count = writeKsplat(outPath, data, null);
    parentPort.postMessage({ type: 'done', meta: { ...data.meta, loadedCount: count } });
  } catch (err) {
    parentPort.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
  }
})();
