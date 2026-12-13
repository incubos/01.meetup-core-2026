'use strict';
// Warms up sumX on the objects of each variant of node/shapes-real.js.
// Then the script prints three counts: objects in the dictionary mode, dictionary-mode objects without y
// and all objects without y.

// Run from the project root:  node --allow-natives-syntax node/howto-dictionary.js
const { sumX, variants, sample } = require('./shapes-real.js');

// The generator compares the printed version with results/node/version.txt, the version of the recorded times
console.log('Node', process.version);
for (const [name, create] of Object.entries(variants)) {
  const objects = sample(create);
  let sink = 0;
  for (let r = 0; r < 20000; r++) sink += sumX(objects);
  globalThis.sink = sink;
  const slow = objects.filter(object => !%HasFastProperties(object));
  const withoutY = list => list.filter(object => !Object.hasOwn(object, 'y')).length;
  console.log(name.padEnd(28), `в режиме словаря ${slow.length} из ${objects.length},`
    + ` из них без y ${withoutY(slow)}, всего без y ${withoutY(objects)}`);
}
