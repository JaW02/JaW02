// Run with: node test/engine.test.js
const assert = require('assert');
const E = require('../js/engine.js');
const S = require('../js/samples.js');

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok -', name); }

function allFinite(geom) {
  const pts = [].concat(...geom.bodyRuns, ...geom.sleeves.flat());
  return pts.every(p => isFinite(p.x) && isFinite(p.y));
}

test('ellipse half-width round trip', () => {
  const C = 100, k = 0.75;
  const a = E.halfWidth(C, k);
  assert(Math.abs(a * E.ellipseFactor(k) - C) < 1e-9);
  assert(Math.abs(E.halfWidth(2 * Math.PI * 10, 1) - 10) < 1e-6); // circle
});

test('every sample garment builds on every sample body without NaN', () => {
  for (const b of S.bodies) {
    const B = E.buildBody(b);
    assert(B.outline.every(p => isFinite(p.x) && isFinite(p.y)), b.name);
    for (const g of S.garments) for (const size of g.sizes) {
      const geom = E.buildGarment(B, g, size);
      assert(allFinite(geom), `${g.name} ${size} on ${b.name}`);
      for (const m of geom.metrics) assert(m.status, m.key);
    }
  }
});

test('ease grows with size and statuses go tight → loose', () => {
  const B = E.buildBody(S.bodies[1]); // Mens M, chest 98
  const tee = S.garments[0];
  const eases = tee.sizes.map(s => E.buildGarment(B, tee, s).metrics.find(m => m.key === 'chest').ease);
  for (let i = 1; i < eases.length; i++) assert(eases[i] > eases[i - 1]);
  const xs = E.buildGarment(B, tee, 'XS').metrics.find(m => m.key === 'chest');
  assert.strictEqual(xs.status, 'tight'); // 94 vs 98
  const xxl = E.buildGarment(B, tee, 'XXL').metrics.find(m => m.key === 'chest');
  assert(['relaxed', 'oversized'].includes(xxl.status));
});

test('stretch turns a small negative ease into "fitted"', () => {
  const r0 = E.classify(-2, E.BANDS.topChest, 0);
  const r1 = E.classify(-2, E.BANDS.topChest, 3);
  assert.strictEqual(r0.status, 'tight');
  assert.strictEqual(r1.status, 'snug');
});

test('size recommendation is sensible', () => {
  const tee = S.garments[0];
  assert.strictEqual(E.recommendSize(E.buildBody(S.bodies[1]), tee).best, 'M');
  const bigger = E.recommendSize(E.buildBody(S.bodies[2]), tee).best;
  assert(['XL', 'XXL'].includes(bigger), bigger);
});

test('dropped shoulder hoodie is flagged as dropped', () => {
  const B = E.buildBody(S.bodies[1]);
  const m = E.buildGarment(B, S.garments[1], 'M').metrics.find(x => x.key === 'shoulder');
  assert.strictEqual(m.status, 'oversized');
});

test('trousers: waistband and length notes', () => {
  const B = E.buildBody(S.bodies[1]);
  const g = E.buildGarment(B, S.garments[2], 'M');
  const rise = g.metrics.find(m => m.key === 'rise');
  const len = g.metrics.find(m => m.key === 'inseam');
  assert(/rise/i.test(rise.note));
  assert(/Full length/.test(len.note), len.note);
});

test('missing measurements are filled from height', () => {
  const B = E.buildBody({ figure: 'mens', m: { height: 180 } });
  assert(B.m.chest > 80 && B.m.chest < 120);
});

test('drape changes the look but never the fit numbers', () => {
  const B = E.buildBody(S.bodies[1]);
  for (const base of S.garments) {
    const fluid = E.buildGarment(B, { ...base, drape: 0.05 }, base.sizes[2]);
    const crisp = E.buildGarment(B, { ...base, drape: 0.95 }, base.sizes[2]);
    for (const m of fluid.metrics) {
      const c = crisp.metrics.find((x) => x.key === m.key);
      assert.strictEqual(m.status, c.status, base.name + ' ' + m.key);
      assert.strictEqual(m.ease, c.ease, base.name + ' ' + m.key);
    }
    assert(fluid.wornRef <= crisp.wornRef + 1e-9, base.name + ': fluid should sit closer to the body');
  }
  // an oversized hoodie in a fluid fabric falls into folds
  const hood = E.buildGarment(B, { ...S.garments[1], drape: 0.05 }, 'M');
  assert(hood.creases.filter((c) => c.kind === 'fold').length >= 2);
});

test('too-tight areas get strain lines', () => {
  const B = E.buildBody(S.bodies[2]); // Mens XL athletic in a tee XS
  const g = E.buildGarment(B, S.garments[0], 'XS');
  assert(g.creases.some((c) => c.kind === 'strain'));
});

console.log(`\n${n} tests passed`);
