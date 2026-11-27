/*
 * Fit engine: builds a parametric front-view body from measurements, places a
 * garment on it from its flat spec measurements, and analyses the fit (ease).
 *
 * All values are in centimetres. Garment "½" measurements are flat (laid-flat)
 * widths, so the garment circumference is 2 × the flat width.
 *
 * Works in the browser (window.FitEngine) and in Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FitEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------- helpers
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isNum = (v) => typeof v === 'number' && isFinite(v);

  /** Linear interpolation in a table of [y, value] rows sorted by y. */
  function interp(table, y) {
    if (y <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) {
      if (y <= table[i][0]) {
        const [y0, v0] = table[i - 1];
        const [y1, v1] = table[i];
        return y1 === y0 ? v1 : lerp(v0, v1, (y - y0) / (y1 - y0));
      }
    }
    return table[table.length - 1][1];
  }

  /**
   * Cross-sections are modelled as ellipses whose depth = k × width.
   * Ramanujan's perimeter approximation lets us go from a circumference to
   * the visible front width.
   */
  function ellipseFactor(k) {
    return Math.PI * (3 * (1 + k) - Math.sqrt((3 + k) * (1 + 3 * k)));
  }
  /** Half of the visible front width for a circumference C and depth ratio k. */
  function halfWidth(C, k) {
    return C / ellipseFactor(k);
  }

  // ------------------------------------------------------------ definitions
  const STATUS_ORDER = ['tight', 'snug', 'regular', 'relaxed', 'oversized'];
  const STATUS_LABEL = {
    tight: 'Too tight',
    snug: 'Fitted',
    regular: 'Regular',
    relaxed: 'Relaxed',
    oversized: 'Oversized',
    info: '—',
    warn: 'Check',
  };
  const INTENTS = { slim: 1, regular: 2, relaxed: 3, oversized: 4 };

  const BODY_FIELDS = [
    { key: 'height', label: 'Height' },
    { key: 'chest', label: 'Chest / bust' },
    { key: 'waist', label: 'Waist (natural)' },
    { key: 'hip', label: 'Hip (fullest)' },
    { key: 'shoulder', label: 'Shoulder width' },
    { key: 'neck', label: 'Neck' },
    { key: 'arm', label: 'Arm length (shoulder→wrist)' },
    { key: 'bicep', label: 'Upper arm' },
    { key: 'wrist', label: 'Wrist' },
    { key: 'inseam', label: 'Inseam' },
    { key: 'thigh', label: 'Thigh' },
    { key: 'knee', label: 'Knee' },
    { key: 'calf', label: 'Calf' },
    { key: 'ankle', label: 'Ankle' },
  ];

  const POMS = {
    top: [
      { key: 'length', label: 'Body length (HPS to hem)' },
      { key: 'chest', label: 'Chest ½ (2.5cm below armhole)', half: true },
      { key: 'waist', label: 'Waist ½', half: true, optional: true },
      { key: 'hem', label: 'Hem / sweep ½', half: true },
      { key: 'shoulder', label: 'Shoulder (seam to seam)' },
      { key: 'armhole', label: 'Armhole depth (HPS, straight)', optional: true },
      { key: 'sleeve', label: 'Sleeve length (from shoulder seam)' },
      { key: 'bicep', label: 'Bicep ½', half: true },
      { key: 'opening', label: 'Sleeve opening ½', half: true },
      { key: 'neck', label: 'Neck width (seam to seam)', optional: true },
      { key: 'neckDrop', label: 'Front neck drop', optional: true },
    ],
    pants: [
      { key: 'waist', label: 'Waist ½ (relaxed)', half: true },
      { key: 'hip', label: 'Hip / seat ½', half: true },
      { key: 'rise', label: 'Front rise (incl. waistband)' },
      { key: 'inseam', label: 'Inseam' },
      { key: 'thigh', label: 'Thigh ½ (2.5cm below crotch)', half: true },
      { key: 'knee', label: 'Knee ½', half: true },
      { key: 'opening', label: 'Leg opening ½', half: true },
    ],
  };

  // Ease bands: [tight below, fitted below, regular below, relaxed below] → else oversized
  const BANDS = {
    topChest: [0, 5, 12, 22],
    topWaist: [0, 6, 14, 26],
    topHem: [0, 4, 12, 24],
    shoulder: [-2.5, -0.5, 3, 7],
    armhole: [0.5, 3, 7.5, 12],
    bicep: [0, 3, 8, 14],
    sleeveOpening: [0, 3, 8, 15],
    pantsWaist: [-1.5, 0.5, 4, 8],
    pantsHip: [0, 4, 9, 16],
    thigh: [0, 3, 8, 14],
    knee: [0, 4, 10, 18],
  };

  /** Classify an ease value. `allowance` widens the tight limit for stretch fabrics. */
  function classify(ease, bands, allowance) {
    allowance = allowance || 0;
    if (ease < bands[0] - allowance) return { status: 'tight' };
    if (ease < bands[0]) return { status: 'snug', stretch: true };
    if (ease < bands[1]) return { status: 'snug' };
    if (ease < bands[2]) return { status: 'regular' };
    if (ease < bands[3]) return { status: 'relaxed' };
    return { status: 'oversized' };
  }

  // Body proportions (fractions of height measured from the top of the head)
  const FIGURES = {
    womens: { label: 'Womenswear block', kChest: 0.8, kWaist: 0.72, kHip: 0.74, hps: 0.172, acr: 0.2, armpit: 0.256, chest: 0.275, waist: 0.383, hip: 0.485 },
    mens: { label: 'Menswear block', kChest: 0.72, kWaist: 0.78, kHip: 0.76, hps: 0.168, acr: 0.197, armpit: 0.262, chest: 0.274, waist: 0.405, hip: 0.49 },
  };

  /** Fill in any missing body measurements from height (rough averages). */
  function completeMeasurements(m, figure) {
    const H = isNum(m.height) ? m.height : 170;
    const mens = figure === 'mens';
    const d = {
      height: H,
      chest: H * (mens ? 0.56 : 0.53),
      waist: H * (mens ? 0.47 : 0.43),
      hip: H * (mens ? 0.56 : 0.58),
      shoulder: H * (mens ? 0.255 : 0.228),
      neck: H * (mens ? 0.22 : 0.2),
      arm: H * 0.35,
      bicep: H * (mens ? 0.175 : 0.165),
      wrist: H * (mens ? 0.096 : 0.092),
      inseam: H * 0.455,
      thigh: H * (mens ? 0.32 : 0.335),
      knee: H * 0.22,
      calf: H * 0.21,
      ankle: H * 0.13,
    };
    const out = {};
    for (const f of BODY_FIELDS) out[f.key] = isNum(m[f.key]) && m[f.key] > 0 ? m[f.key] : d[f.key];
    return out;
  }

  // ------------------------------------------------------------------- body
  function buildBody(body) {
    const F = FIGURES[body.figure] || FIGURES.womens;
    const m = completeMeasurements(body.m || {}, body.figure);
    const H = m.height;
    const y = {
      head: 0,
      chin: 0.125 * H,
      hps: F.hps * H,
      acr: F.acr * H,
      armpit: F.armpit * H,
      chest: F.chest * H,
      waist: F.waist * H,
      hip: F.hip * H,
      crotch: H - m.inseam,
      knee: H * 0.717,
      calf: H * 0.8,
      ankle: H * 0.955,
      floor: H,
    };
    y.hip = Math.min(y.hip, y.crotch - 4);
    y.waist = Math.min(y.waist, y.hip - 6);

    // Torso circumference profile [y, C, k]
    const torso = [
      [y.armpit, m.chest * 0.97, F.kChest],
      [y.chest, m.chest, F.kChest],
      [y.waist, m.waist, F.kWaist],
      [y.hip, m.hip, F.kHip],
      [y.crotch, m.hip * 0.97, F.kHip],
    ];
    const circTable = torso.map((r) => [r[0], r[1]]);
    const kTable = torso.map((r) => [r[0], r[2]]);
    const circAt = (yy) => interp(circTable, yy);
    const kAt = (yy) => interp(kTable, yy);
    const torsoHalfAt = (yy) => halfWidth(circAt(yy), kAt(yy));

    const acrX = m.shoulder / 2;
    const neckHalf = (m.neck / Math.PI / 2) * 1.05;
    const shoulderYAt = (x) =>
      x <= neckHalf ? y.hps : lerp(y.hps, y.acr, clamp((x - neckHalf) / (acrX - neckHalf), 0, 1.5));

    // Arms hang in a slight A-pose; t = distance along the arm axis.
    const uaW = m.bicep / Math.PI;
    const S = { x: acrX - uaW * 0.25, y: y.acr + uaW * 0.25 };
    // Arms hang at ~13°, opening out further on wider hips so the forearm
    // clears the hip (and a garment's side seam) by a few centimetres.
    const hipH = halfWidth(m.hip, F.kHip);
    let theta = (13 * Math.PI) / 180;
    for (let i = 0; i < 40; i++) {
      const tHip = (y.hip - S.y) / Math.cos(theta);
      const inner = S.x + Math.sin(theta) * tHip - ((m.bicep / Math.PI) * 0.45) * Math.cos(theta);
      if (inner >= hipH + 4 || theta > (24 * Math.PI) / 180) break;
      theta += Math.PI / 360;
    }
    const d = { x: Math.sin(theta), y: Math.cos(theta) };
    const n = { x: Math.cos(theta), y: -Math.sin(theta) };
    const L = m.arm;
    const hand = 0.108 * H;
    const wristW = m.wrist / Math.PI;
    const armTable = [
      [-uaW * 0.45, uaW * 0.55],
      [-uaW * 0.15, uaW * 0.98],
      [0.12 * L, uaW * 1.06],
      [0.3 * L, uaW],
      [0.55 * L, uaW * 0.82],
      [0.6 * L, uaW * 0.84],
      [0.72 * L, uaW * 0.8],
      [L, wristW * 1.05],
      [L + hand * 0.35, wristW * 1.45],
      [L + hand * 0.8, wristW * 1.25],
      [L + hand, wristW * 0.6],
    ];
    const armWidthAt = (t) => interp(armTable, t);
    const armCircAt = (t) => armWidthAt(t) * Math.PI;
    const armPoint = (t, off) => ({ x: S.x + d.x * t + n.x * off, y: S.y + d.y * t + n.y * off });
    const armT = (p) => (p.x - S.x) * d.x + (p.y - S.y) * d.y;
    const tAcromion = armT({ x: acrX, y: y.acr });

    /** Walk `dist` cm from the acromion down the outer surface of the arm. */
    function walkOuterArm(dist, gap) {
      let prev = { x: acrX, y: y.acr - gap };
      let acc = 0;
      for (let t = tAcromion; t <= L; t += 0.5) {
        const p = armPoint(t, armWidthAt(t) / 2 + gap);
        const seg = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (acc + seg >= dist) {
          const f = seg ? (dist - acc) / seg : 0;
          return { x: lerp(prev.x, p.x, f), y: lerp(prev.y, p.y, f) };
        }
        acc += seg;
        prev = p;
      }
      return prev;
    }

    // Legs
    const hipHalf = halfWidth(m.hip, F.kHip);
    const legC0 = hipHalf * 0.5;
    const legC1 = Math.max(hipHalf * 0.42, 7);
    const legCenterAt = (yy) => lerp(legC0, legC1, clamp((yy - y.crotch) / (y.ankle - y.crotch), 0, 1));
    const thighY = y.crotch + 4;
    const legCircTable = [
      [y.crotch, m.thigh * 1.02],
      [thighY, m.thigh],
      [y.knee, m.knee],
      [y.calf, m.calf],
      [y.ankle, m.ankle],
    ];
    const legCircAt = (yy) => interp(legCircTable, yy);
    const legWidthAt = (yy) => legCircAt(yy) / Math.PI;

    // ---- outline (right half, from neck down to crotch)
    const lw = (yy) => legWidthAt(yy) / 2;
    const c = legCenterAt;
    const ankleH = lw(y.ankle);
    const right = [
      { x: neckHalf * 0.95, y: y.chin - 1 },
      { x: neckHalf, y: y.hps - 1.2 },
      { x: neckHalf + 1.6, y: y.hps + 0.2 },
      { x: lerp(neckHalf, acrX, 0.6), y: lerp(y.hps, y.acr, 0.6) },
      { x: acrX, y: y.acr + 0.8 },
      { x: torsoHalfAt(y.armpit) + 0.6, y: y.armpit },
      { x: torsoHalfAt(y.chest), y: y.chest },
      { x: torsoHalfAt(y.waist), y: y.waist },
      { x: torsoHalfAt(y.hip), y: y.hip },
      { x: Math.max(torsoHalfAt(y.crotch), c(thighY) + lw(thighY)), y: y.crotch },
      { x: c(thighY) + lw(thighY), y: thighY + 3 },
      { x: c(y.knee) + lw(y.knee), y: y.knee },
      { x: c(y.calf) + lw(y.calf), y: y.calf },
      { x: c(y.ankle) + ankleH, y: y.ankle },
      { x: c(y.ankle) + ankleH + 1, y: H - 2.5 },
      { x: c(y.ankle) + ankleH + 2.5, y: H - 0.3 },
      { x: c(y.ankle) - ankleH - 0.3, y: H },
      { x: c(y.ankle) - ankleH, y: y.ankle },
      { x: c(y.calf) - lw(y.calf), y: y.calf },
      { x: c(y.knee) - lw(y.knee), y: y.knee },
      { x: Math.max(0.3, c(thighY) - lw(thighY)), y: thighY + 3 },
      { x: 0, y: y.crotch },
    ];
    const left = right.slice(0, -1).reverse().map((p) => ({ x: -p.x, y: p.y }));
    const outline = right.concat(left);

    // Arm tube (right arm)
    const armOuter = [];
    const armInner = [];
    const tStart = -uaW * 0.45;
    for (let t = tStart; t <= L + hand + 0.01; t += 2) {
      const w = armWidthAt(t) / 2;
      armOuter.push(armPoint(t, w));
      armInner.push(armPoint(t, -w));
    }
    const tip = armPoint(L + hand + 0.5, 0);
    const arm = armOuter.concat([tip], armInner.reverse());

    return {
      figure: body.figure,
      m,
      H,
      y,
      F,
      acrX,
      neckHalf,
      hipHalf,
      head: { cx: 0, cy: 0.065 * H, rx: 0.044 * H, ry: 0.066 * H },
      outline,
      arm,
      circAt,
      kAt,
      torsoHalfAt,
      shoulderYAt,
      armWidthAt,
      armCircAt,
      armPoint,
      armT,
      tAcromion,
      armLength: L,
      walkOuterArm,
      legCenterAt,
      legCircAt,
      legWidthAt,
    };
  }

  // ---------------------------------------------------------------- garments
  /** Visible half-width of a garment of circumference gC over a body section bC. */
  /**
   * Visible half-width of a garment of circumference gC over a body section bC.
   * drape: 0 = fluid (excess collapses towards the body, into folds),
   *        1 = crisp (holds its cut shape and stands away from the body).
   */
  function wornHalf(gC, bC, k, drape) {
    const d = isNum(drape) ? drape : 0.5;
    const bodyH = halfWidth(bC, k) + 0.15;
    const ease = gC - bC;
    if (ease <= 0) return bodyH;
    const cut = halfWidth(gC, k * (1 - 0.28 * Math.min(1, ease / 20))) + 0.15;
    return bodyH + (cut - bodyH) * drapeFactor(d);
  }
  /** Share of the garment's excess width that stands away from the body. */
  const drapeFactor = (d) => lerp(0.55, 1.08, d);

  const DRAPE_PRESETS = [
    { key: 'fluid', label: 'Fluid', examples: 'silk, viscose, chiffon, fine jersey', value: 0.1 },
    { key: 'soft', label: 'Soft', examples: 'cotton jersey, modal, light knits', value: 0.35 },
    { key: 'medium', label: 'Medium', examples: 'poplin, fleece, twill, sweatshirting', value: 0.6 },
    { key: 'crisp', label: 'Crisp', examples: 'denim, canvas, taffeta, scuba', value: 0.88 },
  ];
  const garmentDrape = (g) => (isNum(g.drape) ? clamp(g.drape, 0, 1) : 0.5);

  /** Deterministic pseudo-random 0..1 so folds don't jump between redraws. */
  const jitter = (i, salt) => {
    const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };

  /**
   * Vertical drape folds across a hem of half-width hw at hemY.
   * Returns { folds, hemRun } where hemRun is the right half of the hem
   * (corner → centre) with a gentle wave where the folds fall.
   */
  function hemFolds(hw, hemY, topY, excess, drape, salt) {
    const spacing = lerp(4.5, 11, drape);
    const n = clamp(Math.round(excess / spacing), 0, 7);
    const folds = [];
    const corner = { x: hw, y: hemY };
    if (!n) return { folds, hemRun: [corner, { x: 0, y: hemY }] };
    const span = hw * 1.6;
    const sp = span / n;
    const amp = lerp(1.1, 0.3, drape) * Math.min(1, n / 3);
    const strength = clamp(excess / 18, 0.35, 1) * (1 - 0.35 * drape);
    for (let i = 0; i < n; i++) {
      const x = -hw * 0.8 + (i + 0.5) * sp;
      const j = jitter(Math.abs(Math.round(x * 10)), salt);
      const top = topY + j * (hemY - topY) * 0.35;
      folds.push({
        kind: 'fold',
        strength,
        pts: [
          { x: x * lerp(0.72, 0.95, drape), y: top },
          { x: x * lerp(0.86, 0.98, drape) + (j - 0.5) * 0.8, y: lerp(top, hemY, 0.55) },
          { x, y: hemY + amp * 0.8 },
        ],
      });
    }
    const hemRun = [];
    for (let k = 0; k <= 16; k++) {
      const x = hw * (1 - k / 16);
      const u = (x + hw * 0.8) / sp - 0.5;
      const win = clamp((hw - Math.abs(x)) / (hw * 0.2), 0, 1);
      hemRun.push({ x, y: hemY + amp * Math.cos(2 * Math.PI * u) * win });
    }
    return { folds, hemRun };
  }

  /** Horizontal strain (drag) lines across a span — shown where a garment is too tight. */
  function strainLines(x0, x1, y0, n, sag) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const yy = y0 + i * 2.2;
      const inset = (x1 - x0) * 0.08 * i;
      out.push({ kind: 'strain', strength: 1 - i * 0.2, pts: [{ x: x0 + inset, y: yy - sag }, { x: (x0 + x1) / 2, y: yy + sag }, { x: x1 - inset, y: yy - sag }] });
    }
    return out;
  }

  function mirrorRuns(runs) {
    return runs
      .slice()
      .reverse()
      .map((r) => r.slice().reverse().map((p) => ({ x: -p.x, y: p.y })));
  }

  function stretchAllowance(bodyC, stretch) {
    return ((bodyC * (stretch || 0)) / 100) * 0.5;
  }

  function metric(key, label, bodyVal, garmentVal, bands, allowance, anchor) {
    const ease = garmentVal - bodyVal;
    const cls = classify(ease, bands, allowance);
    return {
      key,
      label,
      body: bodyVal,
      garment: garmentVal,
      ease,
      status: cls.status,
      note: cls.stretch ? 'Relies on fabric stretch' : '',
      bands,
      anchor,
    };
  }

  function topLengthLanding(B, hemY) {
    const y = B.y;
    if (hemY < y.waist - 2) return 'Cropped — above the waist';
    if (hemY < lerp(y.waist, y.hip, 0.5)) return 'Cropped — at the waist / high hip';
    if (hemY < y.hip + 2) return 'Mid-hip length';
    if (hemY < y.crotch + 3) return 'Low hip — covers the seat';
    if (hemY < lerp(y.crotch, y.knee, 0.6)) return 'Long / tunic — upper thigh';
    return 'Dress length — to the knee or beyond';
  }

  function sleeveLanding(B, tEnd) {
    const f = (tEnd - B.tAcromion) / B.armLength;
    if (f < 0.18) return 'Cap sleeve';
    if (f < 0.42) return 'Short sleeve — mid upper arm';
    if (f < 0.62) return 'Elbow length';
    if (f < 0.86) return 'Three-quarter sleeve';
    if (f < 0.97) return 'Long sleeve — slightly short of wrist';
    if (f < 1.06) return 'Full length — at the wrist';
    if (f < 1.15) return 'Long — past the wrist';
    return 'Extra long — covers the hand';
  }

  function buildTop(B, s, garment) {
    const y = B.y;
    const m = B.m;
    const stretch = garment.stretch || 0;
    const chest = s.chest;
    const chestC = 2 * chest;
    const hemC = 2 * (isNum(s.hem) ? s.hem : chest);
    const waistC = isNum(s.waist) ? 2 * s.waist : null;
    const armhole = isNum(s.armhole) ? s.armhole : 0.42 * chest + 1.5;
    const neckW = isNum(s.neck) ? s.neck : B.neckHalf * 2 + 3;
    const neckDrop = isNum(s.neckDrop) ? s.neckDrop : 8;
    const length = isNum(s.length) ? s.length : 70;
    const drape = garmentDrape(garment);

    const gArmYRaw = y.hps + armhole;
    const gArmY = Math.max(gArmYRaw, y.armpit - 0.5);
    // Some length is taken up draping over the shoulder slope and chest/bust.
    const uptake = 0.035 * length + (B.figure === 'womens' ? 1 : 0);
    const hemY = Math.max(gArmY + 4, y.hps + length - uptake);

    const gTable = [[gArmY, chestC]];
    if (waistC && y.waist > gArmY + 2 && y.waist < hemY - 2) gTable.push([y.waist, waistC]);
    gTable.push([hemY, hemC]);
    const gCircAt = (yy) => interp(gTable, yy);
    const rawSide = (yy) => wornHalf(gCircAt(yy), B.circAt(yy), B.kAt(yy), drape);
    // Fluid fabric falls from its widest supported point (chest / bust) rather
    // than holding a cut flare; crisp fabric keeps the cut shape.
    const supportW = Math.max(rawSide(gArmY), rawSide(Math.min(y.chest + 2, hemY)));
    const hang = clamp((1 - drape) * 1.25 - 0.1, 0, 1);
    const sideAt = (yy) => {
      const raw = rawSide(yy);
      const bodyH = halfWidth(B.circAt(yy), B.kAt(yy)) + 0.35;
      const fluid = Math.max(bodyH, Math.min(raw, supportW + 0.6));
      return lerp(raw, fluid, hang);
    };

    // Shoulder seam point
    const sh = (isNum(s.shoulder) ? s.shoulder : m.shoulder) / 2;
    let P;
    if (sh <= B.acrX) P = { x: sh, y: B.shoulderYAt(sh) - 0.6 };
    else P = B.walkOuterArm(sh - B.acrX, 0.6);
    const N = { x: Math.min(neckW / 2, P.x - 2), y: 0 };
    N.y = B.shoulderYAt(N.x) - 0.6;
    const neckCY = y.hps + neckDrop;

    const A = { x: sideAt(gArmY), y: gArmY };

    // side seam samples
    const ys = [gArmY];
    for (let yy = gArmY + 4; yy < hemY - 1; yy += 4) ys.push(yy);
    ys.push(hemY);
    const side = ys.map((yy) => ({ x: sideAt(yy), y: yy }));
    const hemHalf = side[side.length - 1].x;

    // Drape folds: excess width at the hem (and any flare the fabric let go of)
    // falls into folds — many soft ones for fluid fabric, a few for crisp.
    const hemEase = hemC - B.circAt(hemY);
    const flareLost = Math.max(0, rawSide(hemY) - hemHalf) * 2;
    // loose fabric between chest and hem also drapes into folds
    const excess = Math.max(0, hemEase, (chestC - m.chest) * 0.7) * 0.45 + flareLost * 1.5;
    const hf = hemFolds(hemHalf, hemY, lerp(gArmY + 5, hemY - 14, drape), excess, drape, 1);
    const creases = hf.folds;

    const neckline = [
      { x: 0, y: neckCY },
      { x: N.x * 0.5, y: lerp(neckCY, N.y, 0.15) },
      { x: N.x * 0.88, y: lerp(neckCY, N.y, 0.62) },
      N,
    ];
    const armholeBody = [P, { x: lerp(A.x, P.x, 0.3), y: lerp(P.y, A.y, 0.62) }, A];
    side[side.length - 1] = hf.hemRun[0];
    // Over the shoulder the fabric follows the body; a dropped seam continues down the arm.
    const shoulderRun = [N];
    if (sh > B.acrX) {
      shoulderRun.push({ x: lerp(N.x, B.acrX, 0.55), y: B.shoulderYAt(lerp(N.x, B.acrX, 0.55)) - 0.6 });
      shoulderRun.push({ x: B.acrX, y: B.y.acr - 0.7 });
      const extra = sh - B.acrX;
      if (extra > 2) shoulderRun.push(B.walkOuterArm(extra * 0.5, 0.6));
    }
    shoulderRun.push(P);
    const rightRuns = [neckline, shoulderRun, armholeBody, side, hf.hemRun];
    const bodyRuns = rightRuns.concat(mirrorRuns(rightRuns));

    // Sleeves
    const sleeves = [];
    const lines = [];
    let sleeveInfo = null;
    const sleeveLen = isNum(s.sleeve) ? s.sleeve : 0;
    if (sleeveLen > 0) {
      const tP = Math.max(B.armT(P), B.tAcromion);
      const tEnd = tP + sleeveLen;
      const tU = B.armT(A);
      const tB = Math.min(tU + 2.5, tEnd);
      const bicepC = 2 * (isNum(s.bicep) ? s.bicep : chest * 0.38);
      const openC = 2 * (isNum(s.opening) ? s.opening : bicepC / 2);
      const bicepW = Math.max(2 * halfWidth(bicepC, 0.85), B.armWidthAt(tB) + 0.6);
      const openW = Math.max(2 * halfWidth(openC, 0.85), B.armWidthAt(tEnd) + 0.4);
      const wTable = tEnd > tB + 0.5 ? [[tP, bicepW * 1.04], [tB, bicepW], [tEnd, openW]] : [[tP, bicepW * 1.04], [tEnd, Math.max(openW, bicepW * 0.98)]];
      const wAt = (t) => {
        const arm = B.armWidthAt(t) + 0.4;
        return Math.max(arm, arm + (interp(wTable, t) - arm) * drapeFactor(drape));
      };
      const outer = [P];
      for (let t = tP + 2; t < tEnd; t += 3) outer.push(B.armPoint(t, wAt(t) / 2));
      const outerEnd = B.armPoint(tEnd, wAt(tEnd) / 2);
      outer.push(outerEnd);
      const innerEnd = B.armPoint(tEnd, -wAt(tEnd) / 2);
      const inner = [innerEnd];
      const tInnerStop = Math.min(tU + 1, tEnd);
      for (let t = tEnd - 3; t > tInnerStop; t -= 3) inner.push(B.armPoint(t, -wAt(t) / 2));
      inner.push(B.armPoint(tInnerStop, -wAt(tInnerStop) / 2));
      inner.push(A);
      const runs = [outer, [outerEnd, innerEnd], inner, [A, { x: lerp(A.x, P.x, 0.3), y: lerp(P.y, A.y, 0.62) }, P]];
      sleeves.push(runs, runs.map((r) => r.map((p) => ({ x: -p.x, y: p.y }))));
      const cTable = tEnd > tB + 0.5 ? [[tP, bicepC * 1.04], [tB, bicepC], [tEnd, openC]] : [[tP, bicepC * 1.04], [tEnd, Math.max(openC, bicepC * 0.98)]];
      sleeveInfo = { tP, tEnd, tB, tU, bicepC, openC, wAt, circAt: (t) => interp(cTable, t) };
      // Sleeve longer than the arm bunches up above the cuff.
      const extra = tEnd - B.armLength;
      if (extra > 1) {
        const nb = Math.min(4, Math.floor(extra / 2.2) + 1);
        for (let j = 0; j < nb; j++) {
          const t = tEnd - 2 - j * 2.6;
          const w = wAt(t) / 2;
          const arc = [B.armPoint(t, -w * 0.85), B.armPoint(t + 0.9 - drape * 0.5, 0), B.armPoint(t, w * 0.85)];
          for (const sg of [1, -1]) creases.push({ kind: 'fold', strength: 0.8, pts: arc.map((p) => ({ x: sg * p.x, y: p.y })) });
        }
      }
      lines.push({ key: 'bicep', a: B.armPoint(tB, -wAt(tB) / 2), b: B.armPoint(tB, wAt(tB) / 2) });
    }

    // ---- metrics
    const metrics = [];
    const chestY = Math.min(gArmY + 2.5, hemY);
    metrics.push(
      metric('chest', 'Chest', m.chest, chestC, BANDS.topChest, stretchAllowance(m.chest, stretch), { x: sideAt(chestY), y: chestY })
    );
    lines.push({ key: 'chest', a: { x: -sideAt(chestY), y: chestY }, b: { x: sideAt(chestY), y: chestY } });
    if (waistC && y.waist < hemY) {
      metrics.push(
        metric('waist', 'Waist', m.waist, waistC, BANDS.topWaist, stretchAllowance(m.waist, stretch), { x: sideAt(y.waist), y: y.waist })
      );
      lines.push({ key: 'waist', a: { x: -sideAt(y.waist), y: y.waist }, b: { x: sideAt(y.waist), y: y.waist } });
    }
    const bodyAtHem = B.circAt(hemY);
    const hemM = metric('hem', 'Hem (vs body at hem line)', bodyAtHem, hemC, BANDS.topHem, stretchAllowance(bodyAtHem, stretch), { x: hemHalf, y: hemY - 0.6 });
    if (hemM.status === 'tight') hemM.note = 'Hem will ride up / cling';
    metrics.push(hemM);
    lines.push({ key: 'hem', a: { x: -hemHalf, y: hemY - 0.6 }, b: { x: hemHalf, y: hemY - 0.6 } });

    const shM = metric('shoulder', 'Shoulder', m.shoulder, sh * 2, BANDS.shoulder, 0, P);
    if (shM.status === 'oversized') shM.note = 'Dropped shoulder';
    else if (shM.status === 'relaxed') shM.note = 'Slightly dropped shoulder';
    else if (shM.status === 'tight') shM.note = 'Seam sits inside the shoulder point — restricts movement';
    metrics.push(shM);

    const ahM = metric('armhole', 'Armhole depth (vs armpit)', y.armpit - y.hps, armhole, BANDS.armhole, 0, A);
    if (ahM.status === 'tight') ahM.note = 'Armhole will cut into the underarm';
    if (!isNum(s.armhole)) ahM.note = (ahM.note ? ahM.note + '; ' : '') + 'estimated (no armhole spec)';
    metrics.push(ahM);

    if (sleeveInfo) {
      const bm = metric('bicep', 'Bicep', m.bicep, sleeveInfo.bicepC, BANDS.bicep, stretchAllowance(m.bicep, stretch), lines.find((l) => l.key === 'bicep').b);
      metrics.push(bm);
      // past the wrist the cuff gathers at the wrist rather than the hand
      const armC = B.armCircAt(Math.min(sleeveInfo.tEnd, B.armLength));
      const om = metric('opening', 'Sleeve opening (vs arm there)', armC, sleeveInfo.openC, BANDS.sleeveOpening, stretchAllowance(armC, stretch), B.armPoint(sleeveInfo.tEnd, 0));
      metrics.push(om);
      metrics.push({
        key: 'sleeveLength',
        label: 'Sleeve length',
        body: B.armLength,
        garment: sleeveLen,
        ease: null,
        status: 'info',
        note: sleeveLanding(B, sleeveInfo.tEnd),
        penalty: /covers the hand/.test(sleeveLanding(B, sleeveInfo.tEnd)) ? 2 : 0,
      });
    }
    metrics.push({
      key: 'length',
      label: 'Body length',
      body: null,
      garment: length,
      ease: null,
      status: 'info',
      note: topLengthLanding(B, hemY),
      penalty: hemY > lerp(y.crotch, y.knee, 0.6) && length < 85 ? 2 : 0,
    });

    // Drag lines where the garment is too tight
    const tightKeys = new Set(metrics.filter((mt) => mt.status === 'tight').map((mt) => mt.key));
    if (tightKeys.has('chest')) {
      const w = sideAt(chestY);
      creases.push(...strainLines(-w * 0.8, w * 0.8, chestY - 1, 3, 0.9));
    }
    if (tightKeys.has('waist')) {
      const w = sideAt(y.waist);
      creases.push(...strainLines(-w * 0.75, w * 0.75, y.waist - 1, 2, 0.6));
    }
    if (tightKeys.has('hem')) {
      for (const sg of [1, -1]) creases.push({ kind: 'strain', strength: 0.9, pts: [{ x: sg * hemHalf * 0.95, y: hemY - 1 }, { x: sg * hemHalf * 0.6, y: hemY - 6 }, { x: sg * hemHalf * 0.25, y: hemY - 9 }] });
    }
    if (tightKeys.has('bicep') && sleeveInfo) {
      for (let i = 0; i < 2; i++) {
        const t = sleeveInfo.tB - 1 + i * 2.2;
        const w = B.armWidthAt(t) / 2;
        const arc = [B.armPoint(t, -w * 0.8), B.armPoint(t - 0.6, 0), B.armPoint(t, w * 0.8)];
        for (const sg of [1, -1]) creases.push({ kind: 'strain', strength: 0.9, pts: arc.map((p) => ({ x: sg * p.x, y: p.y })) });
      }
    }

    return {
      type: 'top',
      creases,
      drape,
      bodyRuns,
      sleeves,
      lines,
      metrics,
      anchorY: y.hps,
      flatRef: chest,
      wornRef: 2 * sideAt(chestY),
      refKey: 'chest',
      lengthRef: length,
      wornLength: hemY - y.hps,
      levels: { gArmY, hemY, neckCY },
      // shape data for the 3D view (same numbers as the 2D drawing and the fit maths)
      g3d: { gCircAt, sideAt, gArmY, hemY, neckCY, neckDrop, neckHalfW: N.x, P, sleeve: sleeveInfo, drape },
    };
  }

  function buildPants(B, s, garment) {
    const y = B.y;
    const m = B.m;
    const H = B.H;
    const stretch = garment.stretch || 0;
    const waistC = 2 * (isNum(s.waist) ? s.waist : m.waist / 2);
    const hipC = 2 * (isNum(s.hip) ? s.hip : m.hip / 2 + 3);
    const rise = isNum(s.rise) ? s.rise : 26;
    const inseam = isNum(s.inseam) ? s.inseam : m.inseam;
    const thighC = 2 * (isNum(s.thigh) ? s.thigh : m.thigh / 2 + 3);
    const kneeC = 2 * (isNum(s.knee) ? s.knee : m.knee / 2 + 4);
    const openC = 2 * (isNum(s.opening) ? s.opening : kneeC / 2 - 2);

    const crotchG = y.crotch + 2;
    const wbY = crotchG - rise * 0.92; // rise follows the body curve
    const hipYG = y.hip > wbY + 5 ? y.hip : lerp(wbY, crotchG, 0.6);
    const thighY = crotchG + 2.5;
    const kneeY = crotchG + inseam * 0.47;
    const hemYG = crotchG + inseam;
    const hemDraw = Math.min(hemYG, H - 0.3);

    const drape = garmentDrape(garment);
    const wbHalf = wornHalf(waistC, B.circAt(wbY), B.kAt(wbY), drape);
    const hipHalfG = wornHalf(hipC, B.circAt(hipYG), B.kAt(hipYG), drape);
    const legW = (gC, yy) => {
      const bodyH = B.legWidthAt(yy) / 2 + 0.3;
      return Math.max(bodyH, bodyH + (halfWidth(gC, 0.8) - bodyH) * drapeFactor(drape));
    };
    const legTable = [[thighY, thighC], [kneeY, kneeC], [hemYG, openC]];
    const rawLeg = (yy) => legW(interp(legTable, yy), Math.min(yy, B.y.ankle));
    // Fluid legs hang straight down from the thigh instead of holding a flare.
    const legSupport = rawLeg(thighY);
    const legHang = clamp((1 - drape) * 1.25 - 0.1, 0, 1);
    const legHalfAt = (yy) => {
      const raw = rawLeg(yy);
      const bodyH = B.legWidthAt(Math.min(yy, B.y.ankle)) / 2 + 0.3;
      return lerp(raw, Math.max(bodyH, Math.min(raw, legSupport + 0.4)), legHang);
    };
    // Leg centre: follows the body's leg, but legs separate below the crotch
    // (a small gap that grows towards the hem) instead of overlapping.
    const cAt = (yy) => {
      const h = legHalfAt(yy);
      const gap = lerp(0, 1.8, clamp((yy - thighY) / Math.max(1, hemDraw - thighY), 0, 1));
      return Math.max(B.legCenterAt(yy), h + gap);
    };

    const outer = [{ x: wbHalf, y: wbY }];
    if (hipYG > wbY + 2) outer.push({ x: hipHalfG, y: hipYG });
    outer.push({ x: Math.max(hipHalfG * 0.98, cAt(crotchG) + legHalfAt(thighY)), y: crotchG });
    for (const yy of [thighY + 6, kneeY, lerp(kneeY, hemDraw, 0.5), hemDraw]) {
      if (yy > crotchG + 1 && yy <= hemDraw) outer.push({ x: cAt(yy) + legHalfAt(yy), y: yy });
    }
    const innerHem = { x: Math.max(0, cAt(hemDraw) - legHalfAt(hemDraw)), y: hemDraw };
    const inner = [innerHem];
    for (const yy of [lerp(kneeY, hemDraw, 0.5), kneeY, thighY + 3]) {
      if (yy < hemDraw && yy > crotchG) inner.push({ x: Math.max(0, cAt(yy) - legHalfAt(yy)), y: yy });
    }
    inner.push({ x: 0, y: crotchG });
    const rightRuns = [[{ x: 0, y: wbY }, { x: wbHalf, y: wbY }], outer, [outer[outer.length - 1], innerHem], inner];
    const bodyRuns = rightRuns.concat(mirrorRuns(rightRuns));

    const details = [
      { a: { x: -wbHalf, y: wbY + 4 }, b: { x: wbHalf, y: wbY + 4 } },
      { a: { x: 0, y: wbY + 4 }, b: { x: 0, y: crotchG - 4 } },
    ];
    if (hemYG > H + 3) {
      for (let i = 1; i <= 3; i++) {
        const yy = H - i * 2.2;
        const cc = cAt(yy);
        const hw = legHalfAt(yy);
        details.push({ a: { x: cc - hw, y: yy }, b: { x: cc + hw, y: yy } }, { a: { x: -cc + hw, y: yy }, b: { x: -cc - hw, y: yy } });
      }
    }

    // Drape folds down each leg
    const creases = [];
    const ankleRef = Math.min(hemYG, y.ankle);
    const legExcess = Math.max(0, (rawLeg(hemDraw) - B.legWidthAt(ankleRef) / 2) * 2) * 0.9 + Math.max(0, rawLeg(hemDraw) - legHalfAt(hemDraw)) * 2;
    const nLeg = clamp(Math.round(legExcess / lerp(4, 12, drape)), 0, 3);
    for (let i = 0; i < nLeg; i++) {
      const fx = (i + 0.5) / nLeg - 0.5; // -0.5..0.5 across the leg
      const top = lerp(thighY + 4, kneeY + 8, drape) + jitter(i, 3) * 8;
      for (const sg of [1, -1]) {
        const at = (yy, sh) => sg * (cAt(yy) + fx * legHalfAt(yy) * 1.4 * sh);
        creases.push({
          kind: 'fold',
          strength: clamp(legExcess / 14, 0.35, 1) * (1 - 0.35 * drape),
          pts: [{ x: at(top, 0.6), y: top }, { x: at(lerp(top, hemDraw, 0.5), 0.85), y: lerp(top, hemDraw, 0.5) }, { x: at(hemDraw, 1), y: hemDraw }],
        });
      }
    }

    const metrics = [];
    const lines = [];
    const bodyWaistAtWb = B.circAt(wbY);
    const wm = metric('waist', 'Waist (at waistband)', bodyWaistAtWb, waistC, BANDS.pantsWaist, stretchAllowance(bodyWaistAtWb, stretch), { x: wbHalf, y: wbY + 2 });
    if (wm.status === 'oversized') wm.note = 'Will need a belt';
    metrics.push(wm);
    lines.push({ key: 'waist', a: { x: -wbHalf, y: wbY + 2 }, b: { x: wbHalf, y: wbY + 2 } });

    const bodyHip = B.circAt(hipYG);
    metrics.push(metric('hip', 'Hip / seat', bodyHip, hipC, BANDS.pantsHip, stretchAllowance(bodyHip, stretch), { x: hipHalfG, y: hipYG }));
    lines.push({ key: 'hip', a: { x: -hipHalfG, y: hipYG }, b: { x: hipHalfG, y: hipYG } });

    const bodyThigh = B.legCircAt(thighY);
    const tx = cAt(thighY);
    const th = legHalfAt(thighY);
    metrics.push(metric('thigh', 'Thigh', bodyThigh, thighC, BANDS.thigh, stretchAllowance(bodyThigh, stretch), { x: tx + th, y: thighY }));
    lines.push({ key: 'thigh', a: { x: Math.max(0, tx - th), y: thighY }, b: { x: tx + th, y: thighY } });

    const bodyKnee = B.legCircAt(kneeY);
    const kx = cAt(kneeY);
    const kh = legHalfAt(kneeY);
    metrics.push(metric('knee', 'Knee', bodyKnee, kneeC, BANDS.knee, stretchAllowance(bodyKnee, stretch), { x: kx + kh, y: kneeY }));
    lines.push({ key: 'knee', a: { x: Math.max(0, kx - kh), y: kneeY }, b: { x: kx + kh, y: kneeY } });

    // Leg opening: the foot has to pass through (heel ≈ 1.35 × ankle)
    const heelC = m.ankle * 1.35;
    const om = {
      key: 'opening',
      label: 'Leg opening (vs heel)',
      body: heelC,
      garment: openC,
      ease: openC - heelC,
      status: 'info',
      note: '',
      anchor: { x: cAt(hemDraw) + legHalfAt(hemDraw), y: hemDraw - 0.5 },
    };
    if (openC < heelC - stretchAllowance(heelC, stretch) * 2) {
      om.status = 'tight';
      om.note = 'Foot may not pass through — add a zip/split or stretch';
    } else if (openC < heelC) {
      om.status = 'snug';
      om.note = 'Relies on fabric stretch to get the foot through';
    }
    metrics.push(om);

    const below = wbY - y.waist;
    const riseNote =
      below <= 2 ? 'High rise — sits at the natural waist' : below <= 7 ? `Mid rise — sits ${below.toFixed(1)}cm below the waist` : `Low rise — sits ${below.toFixed(1)}cm below the waist`;
    metrics.push({ key: 'rise', label: 'Rise / waistband position', body: null, garment: rise, ease: null, status: 'info', note: riseNote });

    const lenDiff = hemYG - H;
    let lenNote;
    let lenStatus = 'info';
    if (hemYG < y.knee + 4) lenNote = 'Shorts — above the knee';
    else if (hemYG < y.calf + 4) lenNote = 'Capri / below-knee length';
    else if (hemYG < y.ankle - 6) lenNote = 'Cropped — mid calf';
    else if (hemYG < y.ankle) lenNote = 'Ankle length / cropped';
    else if (lenDiff < -1) lenNote = 'Full length — no break';
    else if (lenDiff < 3) lenNote = 'Full length — slight break on the shoe';
    else {
      lenNote = `Too long — stacks ${lenDiff.toFixed(1)}cm at the floor`;
      lenStatus = 'warn';
    }
    metrics.push({ key: 'inseam', label: 'Inseam / length', body: m.inseam, garment: inseam, ease: inseam - m.inseam, status: lenStatus, note: lenNote });

    const tightP = new Set(metrics.filter((mt) => mt.status === 'tight').map((mt) => mt.key));
    if (tightP.has('waist')) creases.push(...strainLines(-wbHalf * 0.8, wbHalf * 0.8, wbY + 5.5, 2, -0.4));
    if (tightP.has('hip')) {
      // "smile" lines pulling towards the crotch
      for (let i = 0; i < 3; i++) {
        const yy = crotchG - 9 + i * 2.4;
        const w = hipHalfG * (0.75 - i * 0.12);
        creases.push({ kind: 'strain', strength: 1 - i * 0.2, pts: [{ x: -w, y: yy - 2.5 }, { x: 0, y: yy + 1.5 }, { x: w, y: yy - 2.5 }] });
      }
    }
    for (const [key, yy] of [['thigh', thighY], ['knee', kneeY]]) {
      if (!tightP.has(key)) continue;
      const cc = cAt(yy);
      const hw = legHalfAt(yy);
      for (const sg of [1, -1]) creases.push(...strainLines(sg * (cc - hw * 0.8), sg * (cc + hw * 0.8), yy - 1, 2, 0.5));
    }

    return {
      type: 'pants',
      creases,
      drape,
      bodyRuns,
      sleeves: [],
      details,
      lines,
      metrics,
      anchorY: wbY,
      flatRef: hipC / 2,
      wornRef: 2 * hipHalfG,
      refKey: 'hip',
      lengthRef: rise + inseam,
      wornLength: hemYG - wbY,
      levels: { wbY, crotchG, hemYG },
      g3d: {
        wbY, hipYG, crotchG, thighY, kneeY, hemYG, hemDraw, drape,
        torsoCircAt: (yy) => interp([[wbY, waistC], [Math.max(hipYG, wbY + 0.1), hipC], [Math.max(crotchG, hipYG + 0.2), hipC]], yy),
        torsoHalfAt: (yy) => interp([[wbY, wbHalf], [Math.max(hipYG, wbY + 0.1), hipHalfG], [Math.max(crotchG, hipYG + 0.2), Math.max(hipHalfG * 0.98, cAt(crotchG) + legHalfAt(thighY))]], yy),
        legCircAt: (yy) => interp(legTable, yy),
        legHalfAt,
        legCenterAt: cAt,
      },
    };
  }

  /** Get the spec for one size as { key: number|null }. */
  function sizeSpec(garment, size) {
    const out = {};
    const poms = POMS[garment.type] || [];
    for (const p of poms) {
      const row = (garment.spec || {})[p.key] || {};
      const v = row[size];
      out[p.key] = isNum(v) ? v : null;
    }
    return out;
  }

  function buildGarment(B, garment, size) {
    const s = sizeSpec(garment, size);
    return garment.type === 'pants' ? buildPants(B, s, garment) : buildTop(B, s, garment);
  }

  /** Penalty score for a size on a body; lower is better. */
  function scoreFit(metrics, intent) {
    const target = INTENTS[intent] || 2;
    let score = 0;
    for (const mt of metrics) {
      let i = STATUS_ORDER.indexOf(mt.status);
      score += mt.penalty || 0;
      if (mt.status === 'tight') score += 10;
      else if (mt.status === 'warn') score += 1;
      else if (i >= 0) {
        // Far beyond the oversized threshold counts as a step further out,
        // so an "oversized" style doesn't simply recommend the biggest size.
        if (mt.bands && mt.status === 'oversized') {
          const b = mt.bands;
          const span = b[3] - b[2];
          i += Math.floor((mt.ease - b[3]) / (span * 0.75));
        }
        score += Math.abs(i - target) * (i < target ? 1.5 : 1);
      }
    }
    return score;
  }

  function recommendSize(B, garment) {
    let best = null;
    const results = [];
    for (const size of garment.sizes || []) {
      const g = buildGarment(B, garment, size);
      const score = scoreFit(g.metrics, garment.intent);
      results.push({ size, score, geom: g });
      if (!best || score < best.score) best = { size, score };
    }
    return { best: best && best.size, results };
  }

  return {
    BODY_FIELDS,
    POMS,
    BANDS,
    FIGURES,
    DRAPE_PRESETS,
    INTENTS,
    STATUS_ORDER,
    STATUS_LABEL,
    halfWidth,
    ellipseFactor,
    interp,
    classify,
    completeMeasurements,
    buildBody,
    buildGarment,
    sizeSpec,
    scoreFit,
    recommendSize,
  };
});
