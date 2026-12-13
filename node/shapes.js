'use strict';
// Compiler, Node.js: a loop that reads a field of objects of 1, 4 and 8 shapes

// Run from the project root:  node node/shapes.js
const { execFileSync } = require('node:child_process');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

// The same fields in another order or with another neighbor are different shapes for V8
const makers = [
  v => ({ x: v, y: 1 }), v => ({ y: 1, x: v }), v => ({ x: v, z: 1 }), v => ({ z: 1, x: v }),
  v => ({ a: 1, x: v }), v => ({ x: v, a: 1 }), v => ({ b: 1, x: v }), v => ({ x: v, b: 1 }),
];

if (process.argv[2] === undefined) {
  // Every variant runs in its own process because V8 remembers which shapes it has seen at this place in the code
  console.log('Суммируем x у 1000 объектов. Время в расчёте на объект:');
  for (const kinds of [1, 4, 8]) execFileSync(process.execPath, [__filename, String(kinds)], { stdio: 'inherit' });
} else {
  const kinds = Number(process.argv[2]);
  const n = 1000;
  const arr = new Array(n);
  for (let i = 0; i < n; i++) arr[i] = makers[i % kinds](i & 1023);
  let sink = 0;
  for (let r = 0; r < 20000; r++) sink += sumX(arr);          // Warmup
  let best = Infinity;
  for (let k = 0; k < 9; k++) {
    const t0 = process.hrtime.bigint();
    for (let r = 0; r < 20000; r++) sink += sumX(arr);
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / 20000 / n);
  }
  // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
  globalThis.sink = sink;
  console.log(`форм объектов: ${kinds}`.padEnd(20), best.toFixed(2), 'нс');
}
