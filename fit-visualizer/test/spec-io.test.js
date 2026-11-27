// Run with: node test/spec-io.test.js
const assert = require('assert');
const IO = require('../js/spec-io.js');
const E = require('../js/engine.js');
const S = require('../js/samples.js');

// Round trip every sample garment through CSV
for (const g of S.garments) {
  const csv = IO.toCsv(g, E.POMS[g.type]);
  const back = IO.parseSpec(csv, g.type);
  assert.deepStrictEqual(back.sizes, g.sizes);
  assert.strictEqual(back.unmatched.length, 0, back.unmatched.join());
  for (const p of E.POMS[g.type]) assert.deepStrictEqual(back.spec[p.key], g.spec[p.key], g.name + ' ' + p.key);
}

// Pasted from a spreadsheet, in inches with fractions and a tolerance column
const tsv = 'POM\tTol\tS\tM\tL\nBody Length HPS\t1/2\t27\t28\t29\nChest Circumference\t1\t40\t42\t44\nSleeve length\t\t8 1/2\t8¾\t9\nSomething odd\t\t1\t2\t3';
const r = IO.parseSpec(tsv, 'top', 2.54);
assert.deepStrictEqual(r.sizes, ['S', 'M', 'L']);
assert.strictEqual(r.spec.length.M, 71.12);
assert.strictEqual(r.spec.chest.S, 50.8); // full circumference halved
assert.strictEqual(r.spec.sleeve.L, 22.86);
assert.deepStrictEqual(r.unmatched, ['Something odd']);
assert.strictEqual(IO.matchPom('Waist 1/2 (relaxed)', 'pants'), 'waist');
assert.strictEqual(IO.matchPom('Inside leg', 'pants'), 'inseam');
console.log('spec-io tests passed');
