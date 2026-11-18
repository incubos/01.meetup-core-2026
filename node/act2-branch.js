'use strict';
// Act 2 for Node.js: the Stack Overflow classic. In Node sorting speeds up a loop with a condition.
//
// Run from the project root:  node node/act2-branch.js
const { execFileSync } = require('node:child_process');

function withBranch(a)    { let s = 0; for (let i = 0; i < a.length; i++) { if (a[i] >= 128) s += a[i]; } return s; }
// The same condition without a branch. (v >= 128) gives true or false, and the minus turns that into -1 or 0.
// Then & keeps v or 0.
function withoutBranch(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const v = a[i]; s += v & -(v >= 128); }
  return s;
}

if (process.argv[2] === undefined) {
  console.log('1 млн чисел от 0 до 255, сумма тех, что не меньше 128, время одного прохода');
  for (const order of ['случайный', 'отсортированный']) {
    execFileSync(process.execPath, [__filename, order], { stdio: 'inherit' });
  }
} else {
  const order = process.argv[2];
  const n = 1_000_000;
  const data = new Int32Array(n);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 256) | 0;
  // The warmup sample comes from unsorted data so that both outcomes of the condition occur in it
  const small = data.slice(0, 2000).sort(() => Math.random() - 0.5);
  if (order === 'отсортированный') data.sort();
  for (const [name, f] of [['с веткой', withBranch], ['без ветки', withoutBranch]]) {
    for (let r = 0; r < 20000; r++) f(small);                 // Warmup
    let best = Infinity, sink = 0;
    for (let k = 0; k < 15; k++) {
      const t0 = process.hrtime.bigint();
      sink += f(data);
      best = Math.min(best, Number(process.hrtime.bigint() - t0));
    }
    // An observable store keeps V8 from dropping the sums
    globalThis.sink = sink;
    console.log(`${order}, ${name}`.padEnd(30), (best / 1e6).toFixed(2), 'мс');
  }
}
