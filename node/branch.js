'use strict';
// Processor, Node.js: compares how sorting affects a loop with `if` and a loop with a mask

// Run from the project root:  node node/branch.js
const { execFileSync } = require('node:child_process');
const { report } = require('./timing.js');

// Both child processes get one seed, so their arrays match before the sort
const SEED = '--random-seed=42';
// The number of elements, which the heading of the output names
const SIZE = 1_000_000;

function withBranch(a)    { let s = 0; for (let i = 0; i < a.length; i++) { if (a[i] >= 128) s += a[i]; } return s; }
// The same condition as a mask: the minus turns true into -1 and false into -0, so & gives v or zero
function withoutBranch(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const v = a[i]; s += v & -(v >= 128); }
  return s;
}

if (process.argv[2] === undefined) {
  console.log(`${SIZE / 1e6} млн чисел от 0 до 255, сумма тех, что не меньше 128, время одного прохода`);
  for (const order of ['случайный', 'отсортированный']) {
    execFileSync(process.execPath, [SEED, __filename, order], { stdio: 'inherit' });
  }
} else {
  const order = process.argv[2];
  const data = new Int32Array(SIZE);
  for (let i = 0; i < SIZE; i++) data[i] = (Math.random() * 256) | 0;
  // The warmup sample comes from unsorted data so that both outcomes of the condition occur in it
  const small = data.slice(0, 2000);
  if (order === 'отсортированный') data.sort();
  for (const [name, f] of [['с if', withBranch], ['без if', withoutBranch]]) {
    for (let r = 0; r < 20000; r++) f(small);                 // Warmup

    const times = [];
    let sink = 0;
    for (let k = 0; k < 15; k++) {
      const t0 = process.hrtime.bigint();
      sink += f(data);
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }

    // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
    globalThis.sink = sink;
    console.log(`${order}, ${name}`.padEnd(30), report(times, { digits: 2, unit: 'мс' }));
  }
}
