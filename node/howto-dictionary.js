'use strict';
// The script warms up sumA for each variant in node/shapes-real.js.
// It counts objects in dictionary mode, those among them without b and all objects without b.

// Run from the project root:  node --allow-natives-syntax node/howto-dictionary.js
const { sumA, variants, sample } = require('./shapes-real.js');

// The generator compares the printed version with results/node/version.txt, the version of the recorded times
console.log('Node', process.version);
for (const [name, create] of Object.entries(variants)) {
  const objects = sample(create);
  let sink = 0;
  for (let r = 0; r < 20000; r++) sink += sumA(objects);
  globalThis.sink = sink;
  const slow = objects.filter(object => !%HasFastProperties(object));
  const withoutB = list => list.filter(object => !Object.hasOwn(object, 'b')).length;
  console.log(name.padEnd(28), `в режиме словаря ${slow.length} из ${objects.length},`
    + ` из них без b ${withoutB(slow)}, всего без b ${withoutB(objects)}`);
}
