// Checks median and report of node/timing.js. Usage: node tests/timing-test.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { median, report } = createRequire(import.meta.url)('../node/timing.js');

// Sorting these values as strings would give a median of 100 instead of 10
assert.equal(median([100, 9, 10]), 10);
assert.equal(median([7]), 7);
// The mean of the list is 4, and the half-sum of its smallest and largest values is 5.5
assert.equal(median([10, 1, 3, 2]), 2.5);

// The best time and the median stand at different places of the lists.
// The last two lists have one unit and different numbers of decimals, so report must take the decimals from digits.
assert.equal(report([3.05, 2.796, 2.904], { digits: 2, unit: 'нс' }), '2.80 нс   медиана 2.90');
assert.equal(report([12.34, 96.04, 6.41], { digits: 1, unit: 'мс', width: 6 }), '   6.4 мс   медиана 12.3');
assert.equal(report([2.914, 2.826, 3.05], { digits: 2, unit: 'мс' }), '2.83 мс   медиана 2.91');
