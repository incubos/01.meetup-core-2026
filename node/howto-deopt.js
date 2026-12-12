'use strict';
// Like AsmGuard.java, this script calls score many times without the argument 42 and then once with 42.
// After that it calls score many times without 42 again, so that V8 optimizes the function anew.
// Then it does the same with getX: many calls with objects of one shape, one call with an object of another shape
// and many calls with the first shape again.
// With --trace-opt --trace-deopt V8 prints a line every time it optimizes a function or throws optimized code away.
// With --no-use-osr, which the recipe of make howto also passes, V8 does not switch a running loop to optimized code.

// Run from the project root:  node --no-use-osr --trace-opt --trace-deopt node/howto-deopt.js
const CALLS = 2_000_000;
let penalty = 0;

function score(x) {
  if (x === 42) {
    penalty += 1_000_000;
    return -1;
  }
  return x * 3 + 1;
}

function getX(point) {
  return point.x;
}

console.log('Node ' + process.version);
let sum = 0;
// The arguments stay below 32, so no call of the warm-up goes into the branch of 42
for (let i = 0; i < CALLS; i++) sum += score(i & 31);
console.log('warm', sum);
console.log('call with 42:', score(42));
for (let i = 0; i < CALLS; i++) sum += score(i & 31);
console.log(sum, penalty);

const points = Array.from({ length: 32 }, (_, i) => ({ x: i, y: 1 }));
let total = 0;
for (let i = 0; i < CALLS; i++) total += getX(points[i & 31]);
console.log('warm getX', total);
// The same fields in another order make another shape
console.log('call with another shape:', getX({ y: 1, x: 42 }));
for (let i = 0; i < CALLS; i++) total += getX(points[i & 31]);
console.log(total);
