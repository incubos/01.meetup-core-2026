'use strict';
// Creates short-lived objects so that V8 has young collections to print
//
// Run from the project root:  node --trace-gc node/howto-gc.js
let live = [];
for (let i = 0; i < 3e6; i++) {
  live.push({ v: i });
  if (live.length > 1e5) live = [];
}
console.log(live.length);
