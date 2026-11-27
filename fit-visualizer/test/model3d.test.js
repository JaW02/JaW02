// Run with: node test/model3d.test.js
const assert = require('assert');
const E = require('../js/engine.js');
const S = require('../js/samples.js');
const M3 = require('../js/model3d.js');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
const finite = (m) => m.positions.every(Number.isFinite) && m.indices.every((i) => i >= 0 && i < m.positions.length / 3);

test('3D body circumferences equal the measurements', () => {
  for (const b of S.bodies) {
    const B = E.buildBody(b);
    const th = M3.thetas(96);
    const T = M3.torsoModel(B, th);
    for (const [key, yy] of [['chest', B.y.chest], ['waist', B.y.waist], ['hip', B.y.hip]]) {
      const p = M3.perimeter(T.ringAt(yy), th);
      assert(Math.abs(p - B.m[key]) < 0.5, `${b.name} ${key}: ${p.toFixed(1)} vs ${B.m[key]}`);
    }
    const L = M3.legModel(B, M3.thetas(56));
    const pk = M3.perimeter(L.ringAt(B.y.knee), M3.thetas(56));
    assert(Math.abs(pk - B.m.knee) < 0.5, `${b.name} knee ${pk}`);
  }
});

test('every body and garment builds valid 3D meshes', () => {
  for (const b of S.bodies) {
    const B = E.buildBody(b);
    const body = M3.buildBody(B, { features: true, hair: '#000' });
    assert(finite(body.skin) && finite(body.hair));
    for (const g of S.garments) for (const size of g.sizes) for (const drape of [0.05, 0.5, 0.95]) {
      const geom = E.buildGarment(B, { ...g, drape }, size);
      const gm = M3.buildGarment(B, geom, {});
      assert(finite(gm.fabric), `${b.name} ${g.name} ${size} ${drape}`);
      assert.strictEqual(gm.fabric.colors.length, gm.fabric.positions.length);
      assert.strictEqual(gm.fabric.uv1.length / 2, gm.fabric.positions.length / 3);
    }
  }
});

test('garment rings never sit inside the body and match the garment circumference', () => {
  const th = M3.thetas(128);
  const B = E.buildBody(S.bodies[1]);
  const rb = M3.torsoModel(B, th).ringAt(B.y.chest + 3);
  for (const drape of [0.05, 0.95]) {
    const target = M3.perimeter(rb, th) + 20;
    const g = M3.garmentRing(rb, th, target, 20, drape, (1 - drape) * 0.6, 12, 100, 32);
    g.r.forEach((r, j) => assert(r >= rb[j] - 1e-6 - g.A, 'inside body'));
    const p = M3.perimeter(g.r, th);
    assert(Math.abs(p - target) / target < 0.08, `perimeter ${p} vs ${target}`);
  }
});

test('tops never pass inside the body (no skin showing through)', () => {
  for (const b of S.bodies) {
    const B = E.buildBody(b);
    const th = M3.thetas(128);
    const T = M3.torsoModel(B, th, { noLegSplit: true });
    for (const g of S.garments.filter((x) => x.type === 'top')) for (const sz of g.sizes) {
      const gm = M3.buildGarment(B, E.buildGarment(B, g, sz), {});
      const P = gm.fabric.positions;
      for (let i = 0; i < 70 * 128; i++) {
        const yy = B.H - P[i * 3 + 1];
        if (yy > T.bottom - 1) continue;
        // compare with the body as rendered: 1 cm slices joined by straight lines
        const y0 = T.top + Math.floor(yy - T.top);
        const f = yy - y0;
        const rbody = (1 - f) * T.ringAt(y0)[i % 128] + f * T.ringAt(y0 + 1)[i % 128];
        const gap = Math.hypot(P[i * 3], P[i * 3 + 2]) - rbody;
        assert(gap > 0.1, `${b.name} ${g.name} ${sz} y=${yy.toFixed(1)} gap=${gap.toFixed(2)}`);
      }
    }
  }
});

console.log(`\n${n} tests passed`);
