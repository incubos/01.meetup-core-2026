'use strict';
// The objects with the same fields in another order have different shapes
//
// Run from the project root:  node --allow-natives-syntax node/howto-same-map.js
const a = { x: 1, y: 2 };
const b = { x: 3, y: 4 };
const c = { y: 4, x: 3 };
console.log('a и b:', %HaveSameMap(a, b));
console.log('a и c:', %HaveSameMap(a, c));
