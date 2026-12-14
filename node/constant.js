'use strict';
// Compiler, Node.js: V8 keeps the loop even when the mask is the literal 0

// Run from the project root:  MASK=0 node node/constant.js
const { report } = require('./timing.js');

const MASK = Number(process.env.MASK ?? 0) | 0;   // A numeric feature from the environment: 0 means off
const config = { mask: MASK };                    // A settings object: nobody changes the field

function mix(v) {                                 // A pure function with some work in it
  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b);
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
  return v ^ (v >>> 16);
}

function fromParam(data, m) { let s = 0; for (let i = 0; i < data.length; i++) s ^= mix(data[i]) & m; return s; }
function fromConst(data)    { let s = 0; for (let i = 0; i < data.length; i++) s ^= mix(data[i]) & MASK; return s; }
function fromConfig(data) {
  let s = 0;
  for (let i = 0; i < data.length; i++) s ^= mix(data[i]) & config.mask;
  return s;
}
function literalZero(data)  { let s = 0; for (let i = 0; i < data.length; i++) s ^= mix(data[i]) & 0; return s; }
function emptyLoop(data)    { let s = 0; for (let i = 0; i < data.length; i++) s ^= 0; return s; }
// The loop of literalZero with one more statement in its body: a store into another array
function zeroAndStore(data, out) {
  let s = 0;
  for (let i = 0; i < data.length; i++) { s ^= mix(data[i]) & 0; out[0] = 1; }
  return s;
}

const N = 1_000_000;
const big = new Int32Array(N);
for (let i = 0; i < N; i++) big[i] = (Math.random() * 2 ** 31) | 0;
const small = big.slice(0, 2000);

function measure(name, f, arg) {
  // Many short calls warm the function up before the timed runs
  for (let r = 0; r < 20000; r++) f(small, arg);

  const times = [];
  let sink = 0;
  for (let k = 0; k < 9; k++) {
    const t0 = process.hrtime.bigint();
    for (let r = 0; r < 20; r++) sink ^= f(big, arg);
    times.push(Number(process.hrtime.bigint() - t0) / 20 / 1e6);
  }

  // Stores the result of the measured calls: a compiler may drop a computation whose result is unused
  globalThis.sink = sink;
  console.log(name.padEnd(28), report(times, { digits: 2, unit: 'мс' }));
}

console.log(`MASK=${MASK}, массив на ${N} элементов, время одного прохода`);
measure('значение из параметра', fromParam, MASK);
measure('значение из const', fromConst);
measure('значение из config.mask', fromConfig);
measure('литерал 0 в коде', literalZero);
measure('пустой цикл', emptyLoop);
measure('литерал 0 и запись в массив', zeroAndStore, new Int32Array(1));
