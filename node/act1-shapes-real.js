'use strict';
// Act 1 for Node.js: object shapes from real code. An optional field and delete change the shape of an object.
//
// Run from the project root:  node node/act1-shapes-real.js
const { execFileSync } = require('node:child_process');

function sumX(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].x; return s; }

const variants = {
  // All fields are set at creation even when there is no value yet. That gives one shape.
  'все поля заданы сразу':        i => ({ x: i, y: 1, z: undefined }),
  // An optional field is added later to only some of the objects. That gives two shapes.
  'поле добавлено позже':         i => { const o = { x: i, y: 1 }; if (i % 2) o.z = 0; return o; },
  // Deleting a field from the middle makes V8 switch such an object to the slow dictionary mode
  'поле удалено через delete':    i => { const o = { x: i, y: 1, z: 0 }; if (i % 2) delete o.y; return o; },
};

if (process.argv[2] === undefined) {
  console.log('1000 объектов, время чтения поля x на один объект');
  for (const name of Object.keys(variants)) execFileSync(process.execPath, [__filename, name], { stdio: 'inherit' });
} else {
  const name = process.argv[2];
  const n = 1000;
  const arr = new Array(n);
  for (let i = 0; i < n; i++) arr[i] = variants[name](i & 1023);
  let sink = 0;
  for (let r = 0; r < 20000; r++) sink += sumX(arr);          // Warmup
  let best = Infinity;
  for (let k = 0; k < 9; k++) {
    const t0 = process.hrtime.bigint();
    for (let r = 0; r < 20000; r++) sink += sumX(arr);
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / 20000 / n);
  }
  // An observable store keeps V8 from dropping the sums
  globalThis.sink = sink;
  console.log(name.padEnd(28), best.toFixed(2), 'нс');
}
