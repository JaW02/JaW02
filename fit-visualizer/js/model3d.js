/*
 * 3D geometry for the fit visualiser — plain maths, no rendering library.
 *
 * The body is built from the same measured cross-sections the fit engine uses
 * (each ring's circumference equals the measurement), and garments are built
 * around it from the garment's own circumferences and the 2D drape-adjusted
 * widths. Drape is rule-based rather than simulated:
 *   - fabric rests on the shoulders,
 *   - below the bust / seat it can only taper in slowly ("bridging"),
 *   - fluid fabric puts part of its excess width into folds that deepen
 *     towards the hem; crisp fabric keeps it as a smooth, stand-away shape.
 *
 * Output meshes are { positions:number[], indices:number[], uvs?, uv1?, colors? }
 * in centimetres with Y up (floor at y = 0) and +Z facing the viewer.
 * Works in the browser (window.FitModel3D) and Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FitModel3D = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const gauss = (x, s) => Math.exp(-0.5 * (x / s) * (x / s));
  const angDiff = (a, b) => {
    const d = (((a - b + Math.PI) % TAU) + TAU) % TAU;
    return d - Math.PI;
  };

  /** Monotone cubic (Fritsch–Carlson) interpolation — smooth, no overshoot. */
  function monotone(xs, ys) {
    const n = xs.length;
    if (n === 1) return () => ys[0];
    const d = [];
    const m = new Array(n);
    for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0;
      while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i];
      const t = (x - xs[i]) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }

  /** Sort and de-duplicate spline keys (y must strictly increase). */
  function cleanKeys(keys) {
    keys.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const k of keys) {
      if (out.length && k[0] <= out[out.length - 1][0] + 0.3) continue;
      out.push(k);
    }
    return out;
  }

  const thetas = (n) => Array.from({ length: n }, (_, j) => (j / n) * TAU);

  // sin/cos tables per angle array (perimeters are evaluated many times)
  const trig = new WeakMap();
  function trigOf(th) {
    let t = trig.get(th);
    if (!t) {
      t = { s: th.map(Math.sin), c: th.map(Math.cos) };
      trig.set(th, t);
    }
    return t;
  }

  function perimeter(r, th) {
    const { s, c } = trigOf(th);
    let p = 0;
    const n = r.length;
    for (let j = 0; j < n; j++) {
      const k = j + 1 === n ? 0 : j + 1;
      const dx = r[k] * s[k] - r[j] * s[j];
      const dz = r[k] * c[k] - r[j] * c[j];
      p += Math.sqrt(dx * dx + dz * dz);
    }
    return p;
  }

  /** Superellipse radius (half-width a along x, half-depth D along z) at angle θ (0 = front). */
  function superR(a, D, p, t) {
    const c = Math.abs(Math.cos(t)) / D;
    const s = Math.abs(Math.sin(t)) / a;
    return 1 / Math.pow(Math.pow(c, p) + Math.pow(s, p), 1 / p);
  }

  /** Ring with fixed half-width a; depth solved so the perimeter equals C (if given). */
  function fitRing(a, C, k, p, lobe, th) {
    const { s, c } = trigOf(th);
    const lob = lobe ? th.map(lobe) : null;
    const make = (D) =>
      th.map((t, j) => {
        const r = 1 / Math.pow(Math.pow(Math.abs(c[j]) / D, p) + Math.pow(Math.abs(s[j]) / a, p), 1 / p);
        return Math.max(0.2, r + (lob ? lob[j] : 0));
      });
    if (!C) return make(Math.max(0.5, k * a));
    let lo = 0.15 * a;
    let hi = 3 * a;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      if (perimeter(make(mid), th) < C) lo = mid;
      else hi = mid;
    }
    return make((lo + hi) / 2);
  }

  // ------------------------------------------------------------ mesh utils
  function mesh() {
    return { positions: [], indices: [], uvs: [], uv1: [], colors: [] };
  }

  /** Grid of rows × cols vertices wrapped around (cols closed). vfn(i,j) → [x,y,z]. */
  function addGrid(M, rows, cols, vfn, extra) {
    const base = M.positions.length / 3;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const v = vfn(i, j);
        M.positions.push(v[0], v[1], v[2]);
        if (extra) extra(M, i, j, v);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols; j++) {
        const a = base + i * cols + j;
        const b = base + i * cols + ((j + 1) % cols);
        const c = base + (i + 1) * cols + j;
        const d = base + (i + 1) * cols + ((j + 1) % cols);
        M.indices.push(a, c, b, b, c, d);
      }
    }
    return base;
  }

  /** Mirror a mesh across x = 0 (flips winding so normals stay outward). */
  function mirror(M) {
    const O = { positions: M.positions.slice(), indices: [], uvs: M.uvs.slice(), uv1: M.uv1.slice(), colors: M.colors.slice() };
    for (let i = 0; i < O.positions.length; i += 3) O.positions[i] = -O.positions[i];
    for (let i = 0; i < M.indices.length; i += 3) O.indices.push(M.indices[i], M.indices[i + 2], M.indices[i + 1]);
    return O;
  }

  function merge(list) {
    const O = mesh();
    for (const M of list) {
      const base = O.positions.length / 3;
      O.positions.push(...M.positions);
      O.uvs.push(...M.uvs);
      O.uv1.push(...M.uv1);
      O.colors.push(...M.colors);
      for (const i of M.indices) O.indices.push(i + base);
    }
    return O;
  }

  /** Ellipsoid on local axes (ex, ey, ez unit vectors). deform(v, local) can tweak vertices. */
  function ellipsoid(c, ex, ey, ez, rx, ry, rz, rows, cols, deform) {
    const M = mesh();
    addGrid(M, rows, cols, (i, j) => {
      const ph = (i / (rows - 1)) * Math.PI;
      const t = (j / cols) * TAU;
      const lx = rx * Math.sin(ph) * Math.sin(t);
      const ly = ry * Math.cos(ph);
      const lz = rz * Math.sin(ph) * Math.cos(t);
      let v = [c[0] + ex[0] * lx + ey[0] * ly + ez[0] * lz, c[1] + ex[1] * lx + ey[1] * ly + ez[1] * lz, c[2] + ex[2] * lx + ey[2] * ly + ez[2] * lz];
      if (deform) v = deform(v, { lx, ly, lz, ph, t });
      return v;
    });
    return M;
  }

  /**
   * Tube along a sequence of rings. rings[i] = { c:[x,y,z], u:[..], v:[..], r:number[] }
   * where a ring point is c + u·r·sinθ + v·r·cosθ (u ≈ outward, v = forward).
   */
  function tube(rings, th, extra) {
    const M = mesh();
    addGrid(
      M,
      rings.length,
      th.length,
      (i, j) => {
        const R = rings[i];
        const s = R.r[j] * Math.sin(th[j]);
        const c = R.r[j] * Math.cos(th[j]);
        return [R.c[0] + R.u[0] * s + R.v[0] * c, R.c[1] + R.u[1] * s + R.v[1] * c, R.c[2] + R.u[2] * s + R.v[2] * c];
      },
      extra
    );
    return M;
  }

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };

  // ================================================================== BODY
  /** Torso cross-section model: returns ringAt(y) → radii over θ. */
  function torsoModel(B, th, opt) {
    const split = !(opt && opt.noLegSplit);
    const { y, m } = B;
    const nh = B.neckHalf;
    const ax = B.acrX;
    const T = B.torsoHalfAt;
    const mens = B.figure === 'mens';
    const rib = lerp(y.chest, y.waist, 0.55);
    const highHip = lerp(y.waist, y.hip, 0.45);
    const troch = lerp(y.hip, y.crotch, 0.55);
    const yc = (yy) => B.circAt(yy);
    const uaW = m.bicep / Math.PI;
    const keys = cleanKeys([
      [y.chin - 5, nh * 0.86, 1.0, 0, 2],
      [y.hps - 2.5, nh, 1.0, 0, 2],
      [y.hps + 0.6, nh + 2.4, 0.8, 0, 2.2],
      [lerp(y.hps, y.acr, 0.6), lerp(nh, ax, 0.72), 0.55, 0, 2.4],
      [y.acr + 0.8, ax - 0.9, 0.52, 0, 2.3],
      [y.acr + 4, ax - 1.5, 0.6, 0, 2.3],
      [y.armpit, T(y.armpit), B.kAt(y.armpit), yc(y.armpit), 2.3],
      [y.chest, T(y.chest), B.kAt(y.chest), m.chest, 2.3],
      [rib, T(rib), B.kAt(rib), yc(rib), 2.25],
      [y.waist, T(y.waist), B.kAt(y.waist), m.waist, 2.2],
      [highHip, T(highHip), B.kAt(highHip), yc(highHip), 2.2],
      [y.hip, T(y.hip), B.kAt(y.hip), m.hip, 2.25],
      [troch, T(troch), B.kAt(troch), yc(troch), 2.25],
      [y.crotch - 0.3, T(y.crotch), B.kAt(y.crotch), yc(y.crotch), 2.2],
    ]);
    const ys = keys.map((k) => k[0]);
    const aF = monotone(ys, keys.map((k) => k[1]));
    const kF = monotone(ys, keys.map((k) => k[2]));
    const pF = monotone(ys, keys.map((k) => k[4]));
    const cKeys = keys.filter((k) => k[3] > 0);
    const cF = monotone(cKeys.map((k) => k[0]), cKeys.map((k) => k[3]));
    const bustA = clamp((m.chest - m.waist) * 0.11, 1.2, 4);
    const gluteA = clamp((m.hip - m.waist) * 0.09, 0.8, 3);
    const pair = (t, c, s) => gauss(angDiff(t, c), s) + gauss(angDiff(t, -c), s);

    function lobe(yy) {
      return (t) => {
        let s = 0;
        if (!mens) s += bustA * gauss(yy - y.chest, 4.5) * pair(t, 0.4, 0.32);
        else s += 0.7 * gauss(yy - (y.chest - 1.5), 4) * pair(t, 0.5, 0.45);
        s += gluteA * gauss(yy - (y.hip + 2), 6) * pair(t, Math.PI - 0.42, 0.42);
        s += 0.5 * gauss(yy - (y.chest - 5), 4) * pair(t, Math.PI - 0.65, 0.35);
        if (yy > y.armpit - 4 && yy < y.hip) s -= 0.35 * gauss(angDiff(t, Math.PI), 0.1);
        s += (mens ? 0.4 : 0.6) * gauss(yy - (y.waist + 6), 6) * gauss(angDiff(t, 0), 0.7);
        s += 0.35 * gauss(yy - (y.hps + 3.2), 1.2) * pair(t, 0.55, 0.4);
        return s;
      };
    }
    const cache = new Map();
    function ringAt(yy) {
      const key = Math.round(yy * 5);
      if (cache.has(key)) return cache.get(key);
      const yUp = y.acr + 4;
      let C = yy >= y.armpit ? cF(yy) : 0;
      if (!C && yy > yUp) {
        // blend smoothly from the shoulder shape into the measured chest circumference
        const free = perimeter(fitRing(aF(yy), 0, kF(yy), pF(yy), lobe(yy), th), th);
        C = lerp(free, cF(y.armpit), smooth01((yy - yUp) / Math.max(1, y.armpit - yUp)));
      }
      let r = fitRing(aF(yy), C, kF(yy), pF(yy), lobe(yy), th);
      // below the seat the torso turns into the two legs (no flat bottom)
      if (split && yy > troch) {
        const w = smooth01((yy - troch) / Math.max(1, y.crotch - troch));
        const cx = B.legCenterAt(y.crotch);
        const rL = B.legWidthAt(y.crotch) / 2 - 0.3;
        r = r.map((v, j) => {
          const s = Math.sin(th[j]);
          const c = Math.cos(th[j]);
          const disc = rL * rL - cx * cx * c * c;
          const env = disc > 0 ? Math.abs(cx * s) + Math.sqrt(disc) : rL;
          return lerp(v, env, w);
        });
      }
      if (!split && yy > y.hip) {
        // a top hangs across both thighs: take the outer envelope of torso and legs
        const yl = Math.max(yy, y.crotch);
        const cx = B.legCenterAt(yl);
        const legTop = y.hip + 2;
        const k = yy >= y.crotch ? 1 : lerp(0.8, 1, smooth01((yy - legTop) / Math.max(1, y.crotch - legTop)));
        const rL = (B.legWidthAt(Math.min(yl, y.knee)) / 2) * 1.02 * k + 0.45;
        r = r.map((v, j) => {
          const s = Math.sin(th[j]);
          const c = Math.cos(th[j]);
          const disc = rL * rL - cx * cx * c * c;
          return Math.max(v, disc > 0 ? Math.abs(cx * s) + Math.sqrt(disc) : 0);
        });
      }
      cache.set(key, r);
      return r;
    }
    return { ringAt, top: y.chin - 5, bottom: split ? y.crotch - 0.3 : y.knee };
  }

  function legModel(B, th) {
    const { y } = B;
    const lobe = (yy, R) => (t) => {
      let s = 0;
      s += 0.6 * gauss(yy - y.knee, 3) * gauss(angDiff(t, 0), 0.5);
      s += 0.12 * R * gauss(yy - (y.calf - 2), 8) * gauss(angDiff(t, -(Math.PI - 0.4)), 0.8);
      s += 0.05 * R * gauss(yy - (y.crotch + 10), 10) * gauss(angDiff(t, 0.3), 0.8);
      return s;
    };
    // the top of the leg tapers into the hip so it never pokes out of the torso
    const top = y.hip + 2;
    const scaleAt = (yy) => (yy >= y.crotch ? 1 : lerp(0.8, 1, smooth01((yy - top) / Math.max(1, y.crotch - top))));
    const ringAt = (yy) => {
      const yl = Math.max(yy, y.crotch);
      const R = B.legWidthAt(yl) / 2;
      const k = scaleAt(yy);
      return fitRing(R, B.legCircAt(yl), 0.94, 2, lobe(yy, R), th).map((r) => r * k);
    };
    return { ringAt, scaleAt, centerAt: (yy) => B.legCenterAt(Math.max(yy, y.crotch)) };
  }

  function armFrame(B) {
    const p0 = B.armPoint(0, 0);
    const p1 = B.armPoint(10, 0);
    const H = B.H;
    const dd = norm([p1.x - p0.x, -(p1.y - p0.y), 0]);
    const v = [0, 0, 1];
    const u = norm(cross(v, dd));
    const at = (t) => {
      const p = B.armPoint(t, 0);
      return [p.x, H - p.y, 0];
    };
    return { dd, u, v, at };
  }

  function buildBody(B, look) {
    const H = B.H;
    const { y } = B;
    const out = { skin: [], hair: [] };

    // torso
    const thT = thetas(96);
    const TM = torsoModel(B, thT);
    const rings = [];
    for (let yy = TM.top; yy <= TM.bottom + 0.01; yy += 1) rings.push({ c: [0, H - yy, 0], u: [1, 0, 0], v: [0, 0, 1], r: TM.ringAt(yy) });
    const lastR = rings[rings.length - 1].r;
    rings.push({ c: [0, H - y.crotch - 0.4, 0], u: [1, 0, 0], v: [0, 0, 1], r: lastR.map((r) => r * 0.6) });
    rings.push({ c: [0, H - y.crotch - 0.8, 0], u: [1, 0, 0], v: [0, 0, 1], r: lastR.map(() => 0.01) });
    out.skin.push(tube(rings, thT));

    // legs
    const thL = thetas(56);
    const LM = legModel(B, thL);
    const legRings = [];
    const yLegTop = y.hip + 2;
    for (let yy = yLegTop; yy <= H - 2.5; yy += 1.2) legRings.push({ c: [LM.centerAt(yy), H - yy, 0], u: [1, 0, 0], v: [0, 0, 1], r: LM.ringAt(yy) });
    const leg = tube(legRings, thL);

    // foot (toes slightly out, flat sole, lower at the toes)
    const ankleR = B.legWidthAt(y.ankle) / 2;
    const footLen = 0.152 * H;
    const cx = B.legCenterAt(y.ankle) + 0.6;
    const ang = (8 * Math.PI) / 180;
    const ex = [Math.cos(ang), 0, -Math.sin(ang)];
    const ez = [Math.sin(ang), 0, Math.cos(ang)];
    const foot = ellipsoid([cx, 3.4, footLen / 2 - 6.5], ex, [0, 1, 0], ez, ankleR * 1.12 + 0.7, 3.9, footLen / 2, 18, 32, (v, l) => {
      const toe = clamp(l.lz / (footLen / 2), 0, 1);
      v[1] = Math.max(0, v[1] - toe * toe * 1.6 * (l.ly > 0 ? 1 : 0.3));
      return v;
    });
    const legs = merge([leg, foot]);
    out.skin.push(legs, mirror(legs));

    // arms with hands
    const F = armFrame(B);
    const L = B.armLength;
    const uaW = B.m.bicep / Math.PI;
    const thA = thetas(40);
    const armRings = [];
    const tTop = -0.32 * uaW;
    armRings.push({ c: F.at(tTop - 0.4), u: F.u, v: F.v, r: thA.map(() => 0.01) });
    for (let t = tTop; t <= L + 0.5; t += 1) {
      const a = B.armWidthAt(Math.min(t, L)) / 2;
      const bic = 0.4 * gauss(t - 0.3 * L, 6);
      armRings.push({ c: F.at(t), u: F.u, v: F.v, r: thA.map((q) => superR(a, a * 0.92, 2, q) + bic * gauss(angDiff(q, 0), 0.6)) });
    }
    const arm = tube(armRings, thA);
    const hl = 0.108 * H;
    const wW = B.m.wrist / Math.PI;
    const down = [-F.dd[0], -F.dd[1], -F.dd[2]];
    const hand = ellipsoid(F.at(L + hl * 0.42), F.u, down, F.v, 1.45, hl * 0.5, Math.max(3.1, wW * 0.66), 16, 24, (v, l) => {
      // narrower towards the fingertips
      const k = l.ly < 0 ? 1 - 0.3 * Math.min(1, -l.ly / (hl * 0.5)) : 1;
      return [v[0] - F.v[0] * l.lz * (1 - k), v[1] - F.v[1] * l.lz * (1 - k), v[2] - l.lz * (1 - k)];
    });
    const tc = F.at(L + hl * 0.28);
    const thumb = ellipsoid([tc[0] - F.u[0] * 0.6, tc[1], tc[2] + 2.6], F.u, down, F.v, 0.95, hl * 0.24, 1.0, 10, 14);
    const arms = merge([arm, hand, thumb]);
    out.skin.push(arms, mirror(arms));

    // head
    const h = B.head;
    const rzH = h.rx * 1.2;
    const hc = [0, H - h.cy, 0.6];
    out.skin.push(ellipsoid(hc, [1, 0, 0], [0, 1, 0], [0, 0, 1], h.rx, h.ry, rzH, 28, 40));
    out.skin.push(ellipsoid([0, H - (h.cy + h.ry * 0.36), 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1], h.rx * 0.8, h.ry * 0.62, h.rx * 0.9, 20, 32));
    const top = h.cy - h.ry;
    const hH = h.ry * 2;
    const features = !look || look.features !== false;
    if (features) {
      const ny = top + 0.62 * hH;
      const nz = 0.6 + rzH * Math.sqrt(Math.max(0, 1 - Math.pow((ny - h.cy) / h.ry, 2)));
      out.skin.push(ellipsoid([0, H - ny, nz - 0.3], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.75, 1.9, 1.0, 10, 16));
    }
    for (const sg of [1, -1]) out.skin.push(ellipsoid([sg * h.rx * 0.97, H - (top + 0.52 * hH), 0.2], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.8, 2.9, 1.7, 10, 14));
    if (features && look && look.hair) {
      // hair shell: lower at the back than the front
      const mens = B.figure === 'mens';
      const cols = 48;
      const rows = 16;
      const M = mesh();
      const s = 1.06;
      addGrid(M, rows, cols, (i, j) => {
        const t = (j / cols) * TAU;
        const back = (1 - Math.cos(t)) / 2;
        const phMax = Math.PI * (mens ? lerp(0.3, 0.62, back) : lerp(0.32, 0.68, back));
        const ph = (i / (rows - 1)) * phMax;
        return [hc[0] + h.rx * s * Math.sin(ph) * Math.sin(t), hc[1] + h.ry * s * Math.cos(ph), hc[2] + rzH * s * Math.sin(ph) * Math.cos(t)];
      });
      out.hair.push(M);
      if (!mens) out.hair.push(ellipsoid([0, hc[1] + h.ry * 0.62, hc[2] - rzH * 0.75], [1, 0, 0], [0, 1, 0], [0, 0, 1], h.rx * 0.42, h.rx * 0.4, h.rx * 0.42, 14, 20));
    }
    return { skin: merge(out.skin), hair: out.hair.length ? merge(out.hair) : null };
  }

  // =============================================================== GARMENT
  /**
   * Garment ring around a body ring.
   * rb: body radii; target: garment circumference; W: visible half-width (2D,
   * drape-adjusted); fold: { share, n, phase } — part of the excess that goes into folds.
   */
  function garmentRing(rb, th, target, W, drape, foldShare, nF, yy, sideIdx) {
    const Pb = perimeter(rb, th);
    const E = target - Pb;
    if (!(E > 0.6)) return { r: rb.map((r) => r + 0.5), A: 0, f: rb.map(() => 0) };
    const baseTarget = Pb + E * (1 - foldShare);
    const rSide = (rb[sideIdx] + rb[(th.length - sideIdx) % th.length]) / 2;
    const gSide = Math.max(0.3, W - rSide);
    const make = (gFB) =>
      rb.map((r, j) => {
        const c = Math.cos(th[j]);
        const s = Math.sin(th[j]);
        return r + gFB * c * c + gSide * s * s;
      });
    let lo = 0.25;
    let hi = 60;
    let base = make(lo);
    if (perimeter(base, th) < baseTarget) {
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2;
        if (perimeter(make(mid), th) < baseTarget) lo = mid;
        else hi = mid;
      }
      base = make((lo + hi) / 2);
    } else {
      // the width alone already uses the fabric: shrink the whole offset to fit
      let a = 0;
      let b = 1;
      for (let i = 0; i < 22; i++) {
        const mid = (a + b) / 2;
        if (perimeter(rb.map((r, j) => r + mid * (base[j] - r)), th) < baseTarget) a = mid;
        else b = mid;
      }
      base = rb.map((r, j) => r + Math.max(0.3, a * (base[j] - r)));
    }
    const Ef = E * foldShare;
    const R = baseTarget / TAU;
    const A = Ef > 0 ? Math.min(3.2, Math.sqrt((2 * R * Ef) / (Math.PI * nF * nF)) * 1.15) : 0;
    const f = th.map((t) => {
      const ph = 0.55 * Math.sin(3 * t + 0.7) + 0.25 * Math.sin(yy / 14 + t);
      return Math.cos(nF * t + ph) * (0.75 + 0.25 * Math.sin(2 * t + 1.3));
    });
    return { r: base.map((r, j) => Math.max(rb[j] + 0.45, r + A * f[j])), A, f };
  }

  /** Top-down pass: below `fromY` fabric can only taper inwards slowly at the front and back. */
  function bridge(levels, ringsR, rbs, th, fromY, taper, targets) {
    for (let i = 1; i < levels.length; i++) {
      if (levels[i] < fromY) continue;
      const dy = levels[i] - levels[i - 1];
      const r = ringsR[i];
      const prev = ringsR[i - 1];
      for (let j = 0; j < th.length; j++) {
        const w = smooth01((Math.abs(Math.cos(th[j])) - 0.2) / 0.35);
        const lim = prev[j] - taper * dy;
        if (lim > r[j]) r[j] += w * (lim - r[j]);
      }
      // a fitted garment can't bridge: pull back towards the body to keep its circumference
      const tgt = targets[i];
      if (tgt && perimeter(r, th) > tgt + 0.5) {
        const rb = rbs[i];
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 20; k++) {
          const mid = (lo + hi) / 2;
          if (perimeter(r.map((v, j) => rb[j] + 0.45 + (v - rb[j] - 0.45) * mid), th) > tgt) hi = mid;
          else lo = mid;
        }
        for (let j = 0; j < r.length; j++) r[j] = rb[j] + 0.45 + Math.max(0, r[j] - rb[j] - 0.45) * lo;
      }
    }
  }

  function interpRings(levels, ringsR, yy, j) {
    if (yy <= levels[0]) return ringsR[0][j];
    const n = levels.length;
    if (yy >= levels[n - 1]) return ringsR[n - 1][j];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (levels[mid] <= yy) lo = mid;
      else hi = mid;
    }
    const t = (yy - levels[lo]) / (levels[hi] - levels[lo]);
    return lerp(ringsR[lo][j], ringsR[hi][j], t);
  }

  /** Colour stops [[pos, [r,g,b]]] → colour at pos. */
  function colorAt(stops, pos) {
    if (!stops || !stops.length) return [1, 1, 1];
    if (pos <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (pos <= stops[i][0]) {
        const t = (pos - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0] || 1);
        const a = stops[i - 1][1];
        const b = stops[i][1];
        return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      }
    }
    return stops[stops.length - 1][1];
  }

  /**
   * Vertex extras: fit colour, photo UV (front-facing torso only) and a
   * cylindrical "fabric weave" UV in uv1 (1 unit = 1 cm).
   */
  function garmentExtras(opts, H, part) {
    const photo = opts.photo;
    return (M, i, j, v, th, circ) => {
      const yy = H - v[1];
      const c = part.colorStops ? colorAt(part.colorStops, part.colorPos(yy, i, j)) : [1, 1, 1];
      M.colors.push(c[0], c[1], c[2]);
      if (photo && part.photo && v[2] > -0.5) {
        M.uvs.push(photo.u(v[0]), photo.v(yy));
      } else M.uvs.push(photo ? photo.padU : 0, photo ? photo.padV : 0);
      M.uv1.push(((th / TAU) * circ) / 1.0, yy / 1.0);
    };
  }

  function buildTop(B, geom, opts) {
    const g = geom.g3d;
    const H = B.H;
    const { y } = B;
    const d = g.drape;
    const th = thetas(128);
    const sideIdx = 32;
    const TM = torsoModel(B, th, { noLegSplit: true });
    const levels = [];
    for (let yy = y.hps - 3; yy <= g.hemY + 3; yy += 0.5) levels.push(yy);
    const rest = y.acr + 2.5;
    const supportY = Math.max(y.chest, g.gArmY) + 2;
    const nF = Math.round(lerp(16, 6, d));
    const rbs = [];
    const R = [];
    const targets = [];
    const foldA = [];
    const foldF = [];
    for (const yy of levels) {
      const rb = TM.ringAt(Math.min(Math.max(yy, TM.top), TM.bottom));
      rbs.push(rb);
      if (yy < rest) {
        R.push(rb.map((r) => r + 0.7));
        targets.push(0);
        foldA.push(0);
        foldF.push(null);
        continue;
      }
      const Pb = perimeter(rb, th);
      const u = smooth01((yy - rest) / Math.max(1, g.gArmY - rest));
      const rbSide = rb[sideIdx];
      const target = yy < g.gArmY ? lerp(Pb + 3, g.gCircAt(g.gArmY), u) : g.gCircAt(yy);
      const W = yy < g.gArmY ? lerp(rbSide + 0.5, g.sideAt(g.gArmY), u) : g.sideAt(yy);
      const fy = smooth01((yy - supportY) / Math.max(1, g.hemY - supportY));
      const share = (1 - d) * 0.6 * fy;
      const gr = garmentRing(rb, th, target, Math.max(W, rbSide + 0.3), d, share, nF, yy, sideIdx);
      R.push(gr.r);
      targets.push(target);
      foldA.push(gr.A);
      foldF.push(gr.f);
    }
    bridge(levels, R, rbs, th, y.chest - 2, lerp(0.07, 0.22, d), targets);

    // columns: neckline at the top, a gently waved hem at the bottom
    const neckW = g.neckHalfW;
    const neckR = (t) => superR(neckW, neckW * 0.9, 2, t);
    const yTop = th.map((t, j) => {
      let yy = levels[0];
      for (let i = 0; i < levels.length; i++) {
        if (R[i][j] >= neckR(t) || levels[i] > y.acr) {
          yy = levels[i];
          break;
        }
      }
      const front = y.hps + g.neckDrop * Math.pow(Math.max(0, Math.cos(t)), 1.6);
      const back = y.hps + 1.5 * Math.pow(Math.max(0, -Math.cos(t)), 2);
      return Math.max(yy, front, back);
    });
    const last = foldF.length - 1;
    const hemA = foldA[last] || 0;
    const yBot = th.map((t, j) => g.hemY + (foldF[last] ? 0.6 * hemA * foldF[last][j] : 0));
    const rows = 70;
    const body = mesh();
    const ex = garmentExtras(opts, H, { photo: true, colorStops: opts.torsoStops, colorPos: (yy) => yy });
    const circAtY = (yy) => g.gCircAt(Math.max(yy, g.gArmY));
    addGrid(
      body,
      rows,
      th.length,
      (i, j) => {
        const s = Math.pow(i / (rows - 1), 1.1);
        const yy = lerp(yTop[j], yBot[j], s);
        const r = Math.max(interpRings(levels, R, yy, j), interpRings(levels, rbs, yy, j) + 0.4);
        return [r * Math.sin(th[j]), H - yy, r * Math.cos(th[j])];
      },
      (M, i, j, v) => ex(M, i, j, v, th[j], circAtY(H - v[1]))
    );

    const parts = [body];
    if (g.sleeve) parts.push(...buildSleeves(B, g, opts));
    return merge(parts);
  }

  function buildSleeves(B, g, opts) {
    const H = B.H;
    const sl = g.sleeve;
    const d = g.drape;
    const F = armFrame(B);
    const L = B.armLength;
    const uaW = B.m.bicep / Math.PI;
    const th = thetas(64);
    const tTop = -0.32 * uaW;
    const easeStart = Math.max(sl.tP, tTop + 4);
    const nF = Math.round(lerp(9, 5, d));
    const ex = garmentExtras(opts, H, { photo: false, colorStops: opts.sleeveStops, colorPos: (yy, i) => ts[i] });
    const ts = [];
    const rings = [];
    ts.push(tTop - 0.9);
    rings.push({ c: F.at(tTop - 0.9), u: F.u, v: F.v, r: th.map(() => 0.01) });
    for (let t = tTop; t <= sl.tEnd + 0.01; t += 1) {
      const tt = Math.min(t, sl.tEnd);
      const a = B.armWidthAt(Math.min(tt, L)) / 2;
      const rb = th.map((q) => superR(a, a * 0.92, 2, q));
      const k = smooth01((tt - tTop) / Math.max(1, easeStart - tTop));
      const target = lerp(perimeter(rb, th) + 2.5, sl.circAt(Math.max(tt, sl.tP)), k);
      const W = lerp(a + 0.5, sl.wAt(Math.max(tt, sl.tP)) / 2, k);
      const fy = smooth01((tt - sl.tB) / Math.max(1, sl.tEnd - sl.tB));
      const gr = garmentRing(rb, th, target, Math.max(W, a + 0.3), d, (1 - d) * 0.5 * fy, nF, tt, 16);
      let r = gr.r;
      if (sl.tEnd > L + 1 && tt > L - 1) {
        const bunch = 0.7 * Math.pow(Math.sin((tt - L) * 2.4), 2) * clamp((tt - (L - 1)) / 2, 0, 1);
        r = r.map((v) => v + bunch);
      }
      ts.push(tt);
      rings.push({ c: F.at(tt), u: F.u, v: F.v, r });
    }
    const M = mesh();
    addGrid(
      M,
      rings.length,
      th.length,
      (i, j) => {
        const Rg = rings[i];
        const s = Rg.r[j] * Math.sin(th[j]);
        const c = Rg.r[j] * Math.cos(th[j]);
        return [Rg.c[0] + Rg.u[0] * s + Rg.v[0] * c, Rg.c[1] + Rg.u[1] * s + Rg.v[1] * c, Rg.c[2] + Rg.u[2] * s + Rg.v[2] * c];
      },
      (Mm, i, j, v) => ex(Mm, i, j, v, th[j], sl.circAt(Math.max(ts[i], sl.tP)))
    );
    return [M, mirror(M)];
  }

  function buildPants(B, geom, opts) {
    const g = geom.g3d;
    const H = B.H;
    const { y } = B;
    const d = g.drape;
    const parts = [];

    // --- seat section: waistband → crotch
    const th = thetas(112);
    const sideIdx = 28;
    const TM = torsoModel(B, th);
    const levels = [];
    for (let yy = g.wbY - 1.5; yy <= g.crotchG + 0.6; yy += 0.8) levels.push(yy);
    const R = [];
    const rbs = [];
    const targets = [];
    for (const yy of levels) {
      const rb = TM.ringAt(clamp(yy, TM.top, TM.bottom));
      rbs.push(rb);
      const target = g.torsoCircAt(yy);
      const gr = garmentRing(rb, th, target, Math.max(g.torsoHalfAt(yy), rb[sideIdx] + 0.3), d, 0, 6, yy, sideIdx);
      R.push(gr.r);
      targets.push(target);
    }
    bridge(levels, R, rbs, th, y.hip - 3, lerp(0.1, 0.25, d), targets);
    // --- legs
    const thL = thetas(72);
    const legLevels = [];
    for (let yy = g.crotchG - 5; yy <= g.hemDraw + 0.01; yy += 0.9) legLevels.push(yy);
    if (legLevels[legLevels.length - 1] < g.hemDraw) legLevels.push(g.hemDraw);
    const nF = Math.round(lerp(10, 5, d));
    const foldTop = g.thighY + lerp(6, 25, d);
    const LR = [];
    const Lrb = [];
    const Lt = [];
    const LA = [];
    const LF = [];
    for (const yy of legLevels) {
      const yb = Math.max(yy, g.crotchG);
      const gx = g.legCenterAt(yb);
      const bx = B.legCenterAt(Math.min(yb, y.ankle));
      const Rb = B.legWidthAt(Math.min(yb, y.ankle)) / 2;
      const o = gx - bx;
      const rb = thL.map((t) => {
        const s = Math.sin(t);
        const c = Math.cos(t);
        const disc = Rb * Rb - o * o * c * c;
        return Math.max(0.5, -o * s + Math.sqrt(Math.max(0, disc)));
      });
      Lrb.push(rb);
      const target = g.legCircAt(yb);
      const fy = smooth01((yy - foldTop) / Math.max(1, g.hemDraw - foldTop));
      const gr = garmentRing(rb, thL, target, Math.max(g.legHalfAt(yb), Rb + 0.3), d, (1 - d) * 0.6 * fy, nF, yy, 18);
      let r = gr.r;
      if (g.hemYG > H && yy > H - 7) {
        const st = Math.min(1.3, (g.hemYG - H) * 0.25) * Math.pow(Math.sin((yy - (H - 7)) * 1.3), 2);
        r = r.map((v) => v + st);
      }
      LR.push(r);
      Lt.push(target);
      LA.push(gr.A);
      LF.push(gr.f);
    }
    bridge(legLevels, LR, Lrb, thL, g.crotchG, lerp(0.05, 0.18, d), Lt);
    const lastL = LF.length - 1;
    const legM = mesh();
    const exL = garmentExtras(opts, H, { photo: true, colorStops: opts.legStops, colorPos: (yy) => yy });
    const lrows = Math.max(2, legLevels.length);
    addGrid(
      legM,
      lrows,
      thL.length,
      (i, j) => {
        let yy = lerp(legLevels[0], g.hemDraw, i / (lrows - 1));
        if (i === lrows - 1) yy += 0.5 * (LA[lastL] || 0) * (LF[lastL] ? LF[lastL][j] : 0);
        const yb = Math.max(Math.min(yy, g.hemDraw), g.crotchG);
        const gx = g.legCenterAt(yb);
        const r = interpRings(legLevels, LR, Math.min(yy, g.hemDraw), j);
        return [gx + r * Math.sin(thL[j]), H - Math.min(yy, H - 0.05), r * Math.cos(thL[j])];
      },
      (M, i, j, v) => exL(M, i, j, v, thL[j], g.legCircAt(Math.max(H - v[1], g.crotchG)))
    );
    // Near the crotch the seat turns into the two legs: blend each ring into the
    // outline of the two actual leg tubes so there is no ledge.
    const iC = legLevels.findIndex((yy) => yy >= g.crotchG);
    const ringC = LR[Math.max(0, iC)];
    const gx = g.legCenterAt(g.crotchG);
    // both leg outlines as polygons in the x–z plane
    const legPoly = (sg) => thL.map((t, j) => [sg * (gx + (ringC[j] + 0.2) * Math.sin(t)), (ringC[j] + 0.2) * Math.cos(t)]);
    const polys = [legPoly(1), legPoly(-1)];
    const env = th.map((t) => {
      const dx = Math.sin(t);
      const dz = Math.cos(t);
      let far = 0;
      for (const poly of polys) {
        for (let k = 0; k < poly.length; k++) {
          const [ax, az] = poly[k];
          const [bx, bz] = poly[(k + 1) % poly.length];
          const ex = bx - ax;
          const ez = bz - az;
          const den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const tt = (ax * ez - az * ex) / den;
          const u = (ax * dz - az * dx) / den;
          if (tt > 0 && u >= 0 && u <= 1) far = Math.max(far, tt);
        }
      }
      return far || 1;
    });
    levels.forEach((yy, i) => {
      const w = smooth01((yy - (g.crotchG - 10)) / 10);
      // finish just inside the leg tubes so their surface covers the join
      if (w > 0) R[i] = R[i].map((r, j) => lerp(r, Math.max(env[j] - 0.45, rbs[i][j] + 0.3), w));
    });
    const yTop = th.map((t) => g.wbY + 0.8 * Math.cos(t));
    const seat = mesh();
    const ex = garmentExtras(opts, H, { photo: true, colorStops: opts.seatStops, colorPos: (yy) => yy });
    const rows = 28;
    addGrid(
      seat,
      rows + 2,
      th.length,
      (i, j) => {
        if (i >= rows) {
          // close the bottom into the crotch
          const f = i === rows ? 0.55 : 0.01;
          const r = interpRings(levels, R, g.crotchG, j) * f;
          return [r * Math.sin(th[j]), H - g.crotchG - (i === rows ? 0.6 : 1.2), r * Math.cos(th[j])];
        }
        const yy = lerp(yTop[j], g.crotchG, i / (rows - 1));
        const r = interpRings(levels, R, yy, j);
        return [r * Math.sin(th[j]), H - yy, r * Math.cos(th[j])];
      },
      (M, i, j, v) => ex(M, i, j, v, th[j], g.torsoCircAt(H - v[1]))
    );
    parts.push(seat);

    // waistband (slightly proud, coloured darker by the viewer via a separate mesh)
    const band = mesh();
    addGrid(band, 6, th.length, (i, j) => {
      const yy = yTop[j] + (i / 5) * 4;
      const r = interpRings(levels, R, yy, j) + 0.25;
      return [r * Math.sin(th[j]), H - yy, r * Math.cos(th[j])];
    });

    parts.push(legM, mirror(legM));
    return { fabric: merge(parts), band };
  }

  function buildGarment(B, geom, opts) {
    opts = opts || {};
    if (!geom || !geom.g3d) return null;
    if (geom.type === 'pants') return buildPants(B, geom, opts);
    return { fabric: buildTop(B, geom, opts), band: null };
  }

  return { buildBody, buildGarment, torsoModel, legModel, perimeter, thetas, fitRing, garmentRing, monotone, colorAt, superR };
});
