'use strict';
// Compiler, Node.js: the script times two loops that call sumX, one at the top level and one inside a function.
// It prints the time per object of every timed run.
// With --no-use-osr, V8 does not switch a running loop to optimized code.

// Run from the project root:  node node/toplevel.js
const { execFileSync } = require('node:child_process');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

const PASSES = 20000;
function passes(arr) { let s = 0; for (let r = 0; r < PASSES; r++) s += sumX(arr); return s; }

// The first five shapes of node/shapes.js
const makers = [
  v => ({ x: v, y: 1 }), v => ({ y: 1, x: v }), v => ({ x: v, z: 1 }), v => ({ z: 1, x: v }), v => ({ a: 1, x: v }),
];

const SIZE = 1000;
const NO_OSR = '--no-use-osr';
const IN_FUNCTION = 'цикл в функции passes';

if (process.argv[2] === undefined) {
  // The script starts every series in a new process, so sumX is warmed up anew each time
  const run = (kinds, place, ...flags) =>
    execFileSync(process.execPath, [...flags, __filename, String(kinds), place], { stdio: 'inherit' });
  console.log(`За один замер ${PASSES} раз суммируем поле x у ${SIZE} объектов. Время на объект, нс:`);
  for (const kinds of [1, 5]) {
    console.log(`форм объектов: ${kinds}`);
    run(kinds, 'цикл на верхнем уровне скрипта');
    run(kinds, `то же с флагом ${NO_OSR}`, NO_OSR);
    run(kinds, IN_FUNCTION);
  }
} else {
  const kinds = Number(process.argv[2]);
  const place = process.argv[3];
  const arr = new Array(SIZE);
  for (let i = 0; i < SIZE; i++) arr[i] = makers[i % kinds](i & 1023);

  let sink = 0;
  const times = [];
  if (place === IN_FUNCTION) {
    for (let k = 0; k < 10; k++) sink += passes(arr);           // Warmup

    for (let k = 0; k < 9; k++) {
      const t0 = process.hrtime.bigint();
      sink += passes(arr);
      times.push(Number(process.hrtime.bigint() - t0) / PASSES / SIZE);
    }
  } else {
    for (let r = 0; r < PASSES; r++) sink += sumX(arr);         // Warmup

    for (let k = 0; k < 9; k++) {
      const t0 = process.hrtime.bigint();
      for (let r = 0; r < PASSES; r++) sink += sumX(arr);
      times.push(Number(process.hrtime.bigint() - t0) / PASSES / SIZE);
    }
  }

  // V8 may discard a computation whose result the script does not use
  globalThis.sink = sink;
  console.log(`  ${place}`.padEnd(34), times.map(time => time.toFixed(2)).join(' '));
}
