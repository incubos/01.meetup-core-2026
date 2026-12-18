'use strict';
// Memory, Node.js: the time to walk an array of objects as created, after a sort and after a young collection.
// The script measures all three with the default young generation and with a large one.

// Run from the project root:  node node/locality.js     (needs about 2 GB of free memory)
const { execFileSync } = require('node:child_process');
const { report } = require('./timing.js');

// The number of objects, which the heading of the output names
const SIZE = 10_000_000;
// The size of each semi-space of the large young generation in megabytes. The output names the flags with it.
const SEMI_SPACE_MB = 512;

function sumObjects(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i].v; return s; }
function sumNumbers(a)   { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }

function time(f, a) {
  for (let r = 0; r < 12; r++) f(a);

  const times = [];
  let sink = 0;
  for (let k = 0; k < 7; k++) {
    const t0 = process.hrtime.bigint();
    sink += f(a);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }

  // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
  globalThis.sink = sink;
  return report(times, { digits: 1, unit: 'мс', width: 6 });
}

if (process.argv[2] === undefined) {
  const base = ['--expose-gc', '--max-old-space-size=1800'];
  console.log(`${SIZE / 1e6} млн объектов {v}, время одного прохода\n`);
  console.log('Настройки по умолчанию');
  execFileSync(process.execPath, [...base, __filename, 'run'], { stdio: 'inherit' });
  const bigYoung = [`--min-semi-space-size=${SEMI_SPACE_MB}`, `--max-semi-space-size=${SEMI_SPACE_MB}`];
  console.log('\nМолодое поколение увеличено: ' + bigYoung.join(' '));
  execFileSync(process.execPath, [...base, ...bigYoung, __filename, 'run'], { stdio: 'inherit' });
} else {
  const objects = new Array(SIZE);
  const numbers = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) { const v = (Math.random() * 2 ** 20) | 0; objects[i] = { v }; numbers[i] = v; }
  console.log('  числа в Float64Array        ', time(sumNumbers, numbers));
  console.log('  объекты в порядке создания  ', time(sumObjects, objects));
  // The sort permutes the references
  objects.sort((a, b) => a.v - b.v);
  console.log('  объекты после сортировки    ', time(sumObjects, objects));
  global.gc({ type: 'minor' });
  console.log('  после сборки мусора         ', time(sumObjects, objects));
}
