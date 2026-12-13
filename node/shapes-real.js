'use strict';
// Compiler, Node.js: object shapes from real code. An optional field and delete change the shape of an object.

// Run from the project root:  node node/shapes-real.js
const { execFileSync } = require('node:child_process');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

const variants = {
  // All fields are set at creation even when there is no value yet. That gives one shape.
  'все поля заданы сразу':        i => ({ x: i, y: 1, z: undefined }),
  // An optional field is added later to only some of the objects. That gives two shapes.
  'поле добавлено позже':         i => { const o = { x: i, y: 1 }; if (i % 2) o.z = 0; return o; },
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
    for (let r = 0; r < 20000; r++) sink += sumX(arr);          // Warmup
    let best = Infinity;
    for (let k = 0; k < 9; k++) {
      const t0 = process.hrtime.bigint();
      for (let r = 0; r < 20000; r++) sink += sumX(arr);
      best = Math.min(best, Number(process.hrtime.bigint() - t0) / 20000 / arr.length);
    }
    // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
    globalThis.sink = sink;
    console.log(name.padEnd(28), best.toFixed(2), 'нс');
  }
}
