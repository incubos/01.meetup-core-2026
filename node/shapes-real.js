'use strict';
// Compiler, Node.js: two ways to get objects without the field y, at creation and through delete

// Run from the project root:  node node/shapes-real.js
const { execFileSync } = require('node:child_process');
const { report } = require('./timing.js');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

const PASSES = 20000;
// A batch of passes, which the script times as one run.
// The script also calls passes before the series, so V8 can optimize the loop of the batch ahead of the timed runs.
function passes(arr) { let s = 0; for (let r = 0; r < PASSES; r++) s += sumX(arr); return s; }

const variants = {
  // All fields are set at creation even when there is no value yet, so every object has the same set of fields
  'все поля заданы сразу':        i => ({ x: i, y: 1, z: undefined }),
  // Every second object has only x and z, as it would after deleting y
  'поле не задано сразу':         i => (i % 2 ? { x: i, z: undefined } : { x: i, y: 1, z: undefined }),
  // This variant creates the same objects as the first, then deletes the middle field, y, from every second object.
  // V8 switches such an object to the dictionary mode.
  'поле удалено через delete':    i => { const o = { x: i, y: 1, z: undefined }; if (i % 2) delete o.y; return o; },
};

const SIZE = 1000;

function sample(create) {
  const arr = new Array(SIZE);
  for (let i = 0; i < SIZE; i++) arr[i] = create(i & 1023);
  return arr;
}

// The check in node/howto-dictionary.js builds its objects with the same function
module.exports = { sumX, variants, sample };

if (require.main === module) {
  if (process.argv[2] === undefined) {
    console.log(`Суммируем x у ${SIZE} объектов. Время в расчёте на объект:`);
    for (const name of Object.keys(variants)) execFileSync(process.execPath, [__filename, name], { stdio: 'inherit' });
  } else {
    const name = process.argv[2];
    const arr = sample(variants[name]);
    let sink = 0;
    for (let k = 0; k < 10; k++) sink += passes(arr);           // Warmup

    const times = [];
    for (let k = 0; k < 9; k++) {
      const t0 = process.hrtime.bigint();
      sink += passes(arr);
      times.push(Number(process.hrtime.bigint() - t0) / PASSES / arr.length);
    }

    // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
    globalThis.sink = sink;
    console.log(name.padEnd(28), report(times, { digits: 2, unit: 'нс' }));
  }
}
