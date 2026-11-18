'use strict';
// Act 2 for Node.js: sorting an array of objects breaks the order in memory.
// Garbage collection restores the order only while the objects are still in the young generation.
//
// Run from the project root:  node node/act2-locality.js     (needs about 2 GB of free memory)
const { execFileSync } = require('node:child_process');

function sumObjects(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].v; return s; }
function sumNumbers(a)   { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }

function time(f, a) {
  for (let r = 0; r < 12; r++) f(a);
  let best = Infinity, sink = 0;
  for (let k = 0; k < 7; k++) {
    const t0 = process.hrtime.bigint();
    sink += f(a);
    best = Math.min(best, Number(process.hrtime.bigint() - t0));
  }
  // An observable store keeps V8 from dropping the sums
  globalThis.sink = sink;
  return (best / 1e6).toFixed(1).padStart(6) + ' мс';
}

if (process.argv[2] === undefined) {
  const base = ['--expose-gc', '--max-old-space-size=1800'];
  console.log('5 млн объектов {v}, время одного прохода\n');
  console.log('Настройки по умолчанию');
  execFileSync(process.execPath, [...base, __filename, 'run'], { stdio: 'inherit' });
  const bigYoung = ['--min-semi-space-size=512', '--max-semi-space-size=512'];
  console.log('\nМолодое поколение увеличено: ' + bigYoung.join(' '));
  execFileSync(process.execPath, [...base, ...bigYoung, __filename, 'run'], { stdio: 'inherit' });
} else {
  const n = 5_000_000;
  const objects = new Array(n);
  const numbers = new Float64Array(n);
  for (let i = 0; i < n; i++) { const v = (Math.random() * 2 ** 20) | 0; objects[i] = { v }; numbers[i] = v; }
  console.log('  числа в Float64Array        ', time(sumNumbers, numbers));
  console.log('  объекты в порядке создания  ', time(sumObjects, objects));
  // Only the references are permuted. The objects stay in place.
  objects.sort((a, b) => a.v - b.v);
  console.log('  объекты после сортировки    ', time(sumObjects, objects));
  global.gc({ type: 'minor' });                                // One young generation collection
  console.log('  после сборки мусора         ', time(sumObjects, objects));
}
