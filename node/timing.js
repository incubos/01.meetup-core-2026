'use strict';
// The scripts print two times for a series of timed runs: the best time and the median. The charts use the best time.

function median(times) {
  const sorted = times.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The width pads the best time on the left, so the rows of a table line up
const report = (times, { digits, unit, width = 0 }) =>
  `${Math.min(...times).toFixed(digits).padStart(width)} ${unit}   медиана ${median(times).toFixed(digits)}`;

module.exports = { median, report };
