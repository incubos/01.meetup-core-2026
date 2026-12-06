'use strict';
// Repeats the steps of node/locality.js without the timing. After the sort and after the young collection it counts,
// among every 1000th object of the array, the ones that V8 keeps in the young generation.

// Run from the project root:  node node/howto-young.js     (needs about 2 GB of free memory)
const { execFileSync } = require('node:child_process');

if (process.argv[2] === undefined) {
  // The generator compares the printed version with results/node/version.txt, the version of the recorded times
  console.log('Node', process.version);
  // The same flags as in node/locality.js
  const base = ['--allow-natives-syntax', '--expose-gc', '--max-old-space-size=1800'];
  const bigYoung = ['--min-semi-space-size=512', '--max-semi-space-size=512'];
  execFileSync(process.execPath, [...base, __filename, 'настройки по умолчанию'], { stdio: 'inherit' });
  execFileSync(process.execPath, [...base, ...bigYoung, __filename, 'semi-space 512 МБ'], { stdio: 'inherit' });
} else {
  const n = 10_000_000;
  const step = 1000;
  const objects = new Array(n);
  const numbers = new Float64Array(n);
  for (let i = 0; i < n; i++) { const v = (Math.random() * 2 ** 20) | 0; objects[i] = { v }; numbers[i] = v; }
  const young = new Function('objects', 'step',
    'let count = 0; for (let i = 0; i < objects.length; i += step) if (%InYoungGeneration(objects[i])) count++;'
    + ' return count;');
  objects.sort((a, b) => a.v - b.v);
  const afterSort = young(objects, step);
  global.gc({ type: 'minor' });
  const afterGc = young(objects, step);
  const sampled = Math.ceil(n / step);
  console.log(process.argv[2].padEnd(24),
    `в молодом поколении после сортировки ${afterSort} из ${sampled}, после сборки ${afterGc} из ${sampled}`);
}
