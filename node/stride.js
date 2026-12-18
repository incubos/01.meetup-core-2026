'use strict';
// Memory, Node.js: every Nth element. An int takes 4 bytes, so 16 numbers fit into 64 bytes.

// Run from the project root:  node node/stride.js       (needs 1 GB of free memory)
const { median } = require('./timing.js');

const STRIDES = [1, 2, 4, 8, 16, 32, 64, 128];

// A separate function per step: the step is written in the code as a number, like in the Java version
const fns = {};
for (const st of STRIDES) {
  fns[st] = new Function('a', `let s = 0; for (let i = 0; i < a.length; i += ${st}) s ^= a[i]; return s;`);
}

// The heading of each line names the number of elements, so a record of another size has another heading
function run(n, unit, div) {
  const label = n >= 1e6 ? `${n / 1e6} млн чисел` : `${n} чисел`;
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.imul(i, 2654435761);
  const reps = Math.max(5, Math.min(20000, (2e8 / n) | 0));
  const row = [];
  const medians = [];
  for (const st of STRIDES) {
    const f = fns[st];
    for (let r = 0; r < Math.min(reps, 300); r++) f(a);       // Warmup

    const times = [];
    let sink = 0;
    for (let k = 0; k < 5; k++) {
      const t0 = process.hrtime.bigint();
      for (let r = 0; r < reps; r++) sink ^= f(a);
      times.push(Number(process.hrtime.bigint() - t0) / reps / div);
    }

    // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
    globalThis.sink = sink;
    row.push(`шаг ${st}: ${Math.min(...times).toFixed(2)}`);
    medians.push(`шаг ${st}: ${median(times).toFixed(2)}`);
  }
  console.log(`${label}, ${unit}:  ` + row.join('   '));
  console.log(`медианы, ${label}, ${unit}:  ` + medians.join('   '));
}

if (process.argv[2] === undefined) {
  // Every size runs in its own process so the measurements do not affect each other
  const { execFileSync } = require('node:child_process');
  for (const size of ['small', 'big']) execFileSync(process.execPath, [__filename, size], { stdio: 'inherit' });
} else if (process.argv[2] === 'small') {
  run(4000, 'мкс', 1e3);         // 16 000 bytes: fits into the cache
} else {
  run(100000000, 'мс', 1e6);  // 400 MB: far larger than the L2 caches of the measured machine
}
