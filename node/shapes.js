'use strict';
// Compiler, Node.js: sumX reads x from objects with 1, 4, 5 or 8 shapes.
// A control repeats 5 and 6 shapes with a V8 flag that raises the limit of shapes per load site.

// Run from the project root:  node node/shapes.js
const { execFileSync } = require('node:child_process');
const { report } = require('./timing.js');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

const PASSES = 20000;
// A batch of passes, which the script times as one run.
// The script also calls passes before the series, so V8 can optimize the loop of the batch ahead of the timed runs.
function passes(arr) { let s = 0; for (let r = 0; r < PASSES; r++) s += sumX(arr); return s; }

// The same fields in another order or with another neighbor are different shapes for V8
const makers = [
  v => ({ x: v, y: 1 }), v => ({ y: 1, x: v }), v => ({ x: v, z: 1 }), v => ({ z: 1, x: v }),
  v => ({ a: 1, x: v }), v => ({ x: v, a: 1 }), v => ({ b: 1, x: v }), v => ({ x: v, b: 1 }),
];

// By default V8 tracks up to 4 shapes per load site, and the control raises this limit to 5
const LIMIT = '--max-valid-polymorphic-map-count=5';
// The number of objects, which the heading of the output names
const SIZE = 1000;

if (process.argv[2] === undefined) {
  // Every variant runs in its own process because V8 remembers the shapes it has seen at the load site of arr[i].x
  const run = (kinds, ...flags) =>
    execFileSync(process.execPath, [...flags, __filename, String(kinds)], { stdio: 'inherit' });
  console.log(`Суммируем x у ${SIZE} объектов. Время в расчёте на объект:`);
  for (const kinds of [1, 4, 5, 8]) run(kinds);

  console.log(`\nС флагом ${LIMIT}:`);
  for (const kinds of [5, 6]) run(kinds, LIMIT);
} else {
  const kinds = Number(process.argv[2]);
  const arr = new Array(SIZE);
  for (let i = 0; i < SIZE; i++) arr[i] = makers[i % kinds](i & 1023);
  let sink = 0;
  for (let k = 0; k < 10; k++) sink += passes(arr);           // Warmup

  const times = [];
  for (let k = 0; k < 9; k++) {
    const t0 = process.hrtime.bigint();
    sink += passes(arr);
    times.push(Number(process.hrtime.bigint() - t0) / PASSES / SIZE);
  }

  // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
  globalThis.sink = sink;
  console.log(`форм объектов: ${kinds}`.padEnd(20), report(times, { digits: 2, unit: 'нс' }));
}
