'use strict';

// Robust view framing for imported splat files. Full bounds are dominated by a
// handful of distant outlier splats, which makes the initial camera extremely
// far away. Use a 5–95 percentile box so imported files open on the subject.
function robustViewBounds(samples) {
  if (!samples || !samples.length) return null;
  const percentile = (values, p) => {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
  };
  const lo = [];
  const hi = [];
  for (let axis = 0; axis < 3; axis++) {
    const values = samples.map((s) => s[axis]);
    lo.push(percentile(values, 0.05));
    hi.push(percentile(values, 0.95));
  }
  return {
    center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
    floorY: lo[1],
    radius: Math.max(0.001, 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])),
  };
}

module.exports = { robustViewBounds };
