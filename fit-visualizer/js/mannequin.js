/*
 * Human-like mannequin drawing. Purely visual: it reads the landmarks and
 * widths of a body built by FitEngine.buildBody(), so the fit maths are
 * unaffected by anything here. Units are cm, front view, origin at the centre
 * line / top of head.
 */
(function (root) {
  'use strict';

  const TONES = {
    porcelain: { label: 'Light', skin: '#f3d9c6', hair: '#4a3426', human: true },
    light: { label: 'Light-medium', skin: '#e6bfa0', hair: '#3a2a1f', human: true },
    medium: { label: 'Medium', skin: '#c99672', hair: '#2b1d15', human: true },
    tan: { label: 'Tan', skin: '#a8714c', hair: '#21160f', human: true },
    deep: { label: 'Deep', skin: '#7a4c31', hair: '#140d09', human: true },
    rich: { label: 'Rich deep', skin: '#55331f', hair: '#0d0806', human: true },
    white: { label: 'Mannequin — matte white', skin: '#eeece8', hair: null, human: false },
    grey: { label: 'Mannequin — stone grey', skin: '#b8bbbf', hair: null, human: false },
  };

  const lerp = (a, b, t) => a + (b - a) * t;
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const mirror = (pts) => pts.map((p) => ({ x: -p.x, y: p.y }));
  const P = (x, y) => ({ x, y });

  function smooth(pts) {
    return root.FitRender.closedSmooth(pts);
  }

  /** Shared <defs>: soft inner shadow for volume, and a gentle highlight. */
  function defs() {
    return `<defs>
      <!-- 3D: the blurred silhouette is used as a height map and lit from the
           upper left (diffuse + a soft specular sheen), then multiplied onto
           the skin, so every limb reads as a rounded form. -->
      <filter id="mq3d" x="-6%" y="-4%" width="112%" height="108%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation="2.3" result="h"/>
        <feDiffuseLighting in="h" surfaceScale="5" diffuseConstant="1" lighting-color="#fff" result="d">
          <feDistantLight azimuth="225" elevation="52"/>
        </feDiffuseLighting>
        <feComponentTransfer in="d" result="dt">
          <feFuncR type="linear" slope="0.78" intercept="0.4"/><feFuncG type="linear" slope="0.78" intercept="0.4"/><feFuncB type="linear" slope="0.8" intercept="0.41"/>
        </feComponentTransfer>
        <feBlend in="SourceGraphic" in2="dt" mode="multiply" result="lit"/>
        <feSpecularLighting in="h" surfaceScale="5" specularConstant="0.55" specularExponent="16" lighting-color="#fff" result="sp">
          <feDistantLight azimuth="225" elevation="60"/>
        </feSpecularLighting>
        <feComposite in="lit" in2="sp" operator="arithmetic" k2="1" k3="0.22" result="lit2"/>
        <feGaussianBlur in="SourceAlpha" stdDeviation="0.8" result="rb"/>
        <feComposite in="SourceAlpha" in2="rb" operator="arithmetic" k2="1" k3="-1" result="rim"/>
        <feFlood flood-color="#000" flood-opacity="0.3"/>
        <feComposite in2="rim" operator="in" result="rimShade"/>
        <feMerge><feMergeNode in="lit2"/><feMergeNode in="rimShade"/></feMerge>
        <feComposite in2="SourceAlpha" operator="in"/>
      </filter>
      <!-- softer version for garments -->
      <filter id="gm3d" x="-6%" y="-4%" width="112%" height="108%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation="3" result="h"/>
        <feDiffuseLighting in="h" surfaceScale="4" diffuseConstant="1" lighting-color="#fff" result="d">
          <feDistantLight azimuth="225" elevation="55"/>
        </feDiffuseLighting>
        <feComponentTransfer in="d" result="dt">
          <feFuncR type="linear" slope="0.55" intercept="0.62"/><feFuncG type="linear" slope="0.55" intercept="0.62"/><feFuncB type="linear" slope="0.55" intercept="0.62"/>
        </feComponentTransfer>
        <feBlend in="SourceGraphic" in2="dt" mode="multiply"/>
        <feComposite in2="SourceAlpha" operator="in"/>
      </filter>
      <filter id="mqBlur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.9"/></filter>
      <radialGradient id="mqGround"><stop offset="0" stop-color="#000" stop-opacity="0.28"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <filter id="mqShade" x="-10%" y="-10%" width="120%" height="120%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="1.4" result="blur"/>
        <feComposite in="SourceAlpha" in2="blur" operator="arithmetic" k2="1" k3="-1" result="rim"/>
        <feFlood flood-color="#000" flood-opacity="0.38"/>
        <feComposite in2="rim" operator="in" result="shade"/>
        <feGaussianBlur in="SourceAlpha" stdDeviation="0.5" result="b2"/>
        <feOffset in="b2" dx="-0.5" dy="-0.6" result="off"/>
        <feComposite in="SourceAlpha" in2="off" operator="arithmetic" k2="1" k3="-1" result="lightRim"/>
        <feFlood flood-color="#fff" flood-opacity="0.16"/>
        <feComposite in2="lightRim" operator="in" result="light"/>
        <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="shade"/><feMergeNode in="light"/></feMerge>
      </filter>
      <filter id="mqShadeHair" x="-10%" y="-10%" width="120%" height="120%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="0.9" result="blur"/>
        <feComposite in="SourceAlpha" in2="blur" operator="arithmetic" k2="1" k3="-1" result="rim"/>
        <feFlood flood-color="#000" flood-opacity="0.5"/>
        <feComposite in2="rim" operator="in" result="shade"/>
        <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="shade"/></feMerge>
      </filter>
      <linearGradient id="mqSheen" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stop-color="#000" stop-opacity="0.10"/>
        <stop offset="0.3" stop-color="#fff" stop-opacity="0.05"/>
        <stop offset="0.45" stop-color="#fff" stop-opacity="0.12"/>
        <stop offset="0.7" stop-color="#fff" stop-opacity="0.02"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.12"/>
      </linearGradient>
    </defs>`;
  }

  // ------------------------------------------------------------- geometry
  function headShape(B) {
    const h = B.head;
    const hw = h.rx;
    const hH = h.ry * 2;
    const top = h.cy - h.ry;
    const pt = (fx, fy) => P(fx * hw, top + fy * hH);
    const right = [
      pt(0, 0),
      pt(0.5, 0.025),
      pt(0.85, 0.15),
      pt(0.99, 0.33),
      pt(0.98, 0.45),
      // ear
      pt(1.07, 0.44),
      pt(1.12, 0.5),
      pt(1.08, 0.6),
      pt(0.97, 0.65),
      // cheek, jaw, chin
      pt(0.9, 0.74),
      pt(0.74, 0.87),
      pt(0.45, 0.965),
      pt(0.18, 1),
    ];
    return { pts: right.concat(mirror(right.slice(1)).reverse()), hw, hH, top };
  }

  function bodyOutline(B) {
    const { y, H } = B;
    const c = B.legCenterAt;
    const lw = (yy) => B.legWidthAt(yy) / 2;
    const th = B.torsoHalfAt;
    const nh = B.neckHalf;
    const ax = B.acrX;
    const mens = B.figure === 'mens';
    const thighY = y.crotch + 4;
    const ribY = lerp(y.chest, y.waist, 0.55);
    const highHipY = lerp(y.waist, y.hip, 0.45);
    const trochY = lerp(y.hip, y.crotch, 0.55);
    const t6 = thighY + 6;
    const midT = lerp(thighY, y.knee, 0.55);
    const ak = y.knee - 5;
    const bk = y.knee + 5;
    const lc = lerp(y.calf, y.ankle, 0.5);
    const cA = c(y.ankle);
    const a = lw(y.ankle);
    const ankleGap = y.floor - y.ankle;

    const right = [
      // neck & shoulder line
      P(nh * 0.82, y.chin - 6),
      P(nh * 0.9, y.chin),
      P(nh * 0.94, y.hps - 3),
      P(nh + 0.8, y.hps - 0.8),
      P(nh + 3.2, y.hps + 0.5),
      P(lerp(nh, ax, 0.72), lerp(y.hps, y.acr, 0.7)),
      P(ax - 0.4, y.acr + 0.4),
      P(ax - 0.9, y.acr + 4),
      // torso side
      P(th(y.armpit) + 0.2, y.armpit + 0.5),
      P(th(y.chest) * (mens ? 1.01 : 1), y.chest),
      P(lerp(th(y.chest), th(y.waist), mens ? 0.4 : 0.5), ribY),
      P(th(y.waist), y.waist),
      P(lerp(th(y.waist), th(y.hip), mens ? 0.55 : 0.72), highHipY),
      P(th(y.hip), y.hip),
      P(Math.max(th(y.crotch), c(thighY) + lw(thighY)) + (mens ? 0 : 0.4), trochY),
      // outer leg
      P(c(t6) + lw(t6), t6),
      P(c(midT) + lw(midT) * 0.97, midT),
      P(c(ak) + lw(ak) * 0.9, ak),
      P(c(y.knee) + lw(y.knee) * 0.98, y.knee),
      P(c(bk) + lw(bk) * 0.93, bk),
      P(c(y.calf) + lw(y.calf) * 1.0, y.calf - 3),
      P(c(lc) + lw(lc) * 0.95, lc),
      P(cA + a * 0.95, y.ankle),
      // foot (lateral side, toes slightly turned out)
      P(cA + a + 0.5, y.floor - ankleGap * 0.62),
      P(cA + a + 0.35, y.floor - ankleGap * 0.45),
      P(cA + a + 1.4, y.floor - 1.5),
      P(cA + a + 1.3, y.floor - 0.25),
      P(cA + a * 0.2, y.floor),
      // big toe & arch (medial side)
      P(cA - a - 0.1, y.floor - 0.3),
      P(cA - a - 0.5, y.floor - 1.5),
      P(cA - a - 0.1, y.floor - ankleGap * 0.4),
      P(cA - a - 0.55, y.floor - ankleGap * 0.72),
      P(cA - a * 0.95, y.ankle),
      // inner leg
      P(c(lc) - lw(lc) * 0.98, lc),
      P(c(y.calf) - lw(y.calf) * 1.06, y.calf + 1),
      P(c(bk) - lw(bk) * 0.9, bk + 1),
      P(c(y.knee) - lw(y.knee) * 1.04, y.knee + 0.5),
      P(c(ak) - lw(ak) * 0.95, ak - 2),
      P(Math.max(0.4, c(midT) - lw(midT) * 0.98), midT),
      P(Math.max(0.3, c(t6) - lw(t6)), t6),
      P(0.25, y.crotch + 1),
      P(0, y.crotch),
    ];
    return right.concat(mirror(right.slice(0, -1)).reverse());
  }

  /** Arm with separate lateral (outer) and medial (inner) muscle profiles + hand with thumb. */
  function armShape(B) {
    const L = B.armLength;
    const uaW = B.m.bicep / Math.PI;
    const wW = B.m.wrist / Math.PI;
    const h = 0.108 * B.H;
    const outer = [
      [-0.22 * uaW, 0.05 * uaW],
      [-0.12 * uaW, 0.36 * uaW],
      [0.03 * L, 0.53 * uaW],
      [0.11 * L, 0.57 * uaW], // deltoid
      [0.22 * L, 0.5 * uaW], // deltoid insertion
      [0.36 * L, 0.5 * uaW],
      [0.5 * L, 0.43 * uaW],
      [0.56 * L, 0.42 * uaW], // elbow
      [0.66 * L, 0.46 * uaW], // forearm bulge
      [0.82 * L, 0.36 * uaW],
      [L, 0.52 * wW], // wrist
      [L + 0.18 * h, 0.62 * wW],
      [L + 0.5 * h, 0.72 * wW],
      [L + 0.82 * h, 0.58 * wW],
      [L + 0.97 * h, 0.25 * wW],
    ];
    const inner = [
      [0.0, 0.1 * uaW],
      [0.06 * L, 0.38 * uaW],
      [0.15 * L, 0.46 * uaW],
      [0.3 * L, 0.52 * uaW], // biceps / triceps
      [0.46 * L, 0.43 * uaW],
      [0.54 * L, 0.45 * uaW], // inner elbow
      [0.62 * L, 0.48 * uaW], // flexors
      [0.82 * L, 0.34 * uaW],
      [L, 0.5 * wW],
      [L + 0.18 * h, 0.62 * wW],
      [L + 0.36 * h, 0.86 * wW], // thumb
      [L + 0.5 * h, 0.8 * wW],
      [L + 0.56 * h, 0.6 * wW],
      [L + 0.8 * h, 0.58 * wW],
      [L + 0.97 * h, 0.25 * wW],
    ];
    const pts = outer.map(([t, o]) => B.armPoint(t, o));
    pts.push(B.armPoint(L + h, 0));
    for (let i = inner.length - 1; i >= 0; i--) pts.push(B.armPoint(inner[i][0], -inner[i][1]));
    return pts;
  }

  // --------------------------------------------------------------- details
  function detailLines(B) {
    const { y } = B;
    const th = B.torsoHalfAt;
    const c = B.legCenterAt;
    const lw = (yy) => B.legWidthAt(yy) / 2;
    const ax = B.acrX;
    const mens = B.figure === 'mens';
    const line = (d, op = 0.22, w = 0.25) => `<path d="${d}" fill="none" stroke="#000" stroke-opacity="${op}" stroke-width="${w}" stroke-linecap="round"/>`;
    let s = '';
    for (const sgn of [1, -1]) {
      const X = (v) => f(sgn * v);
      // collarbone
      s += line(`M${X(1.3)},${f(y.hps + 3.4)} Q${X(ax * 0.45)},${f(y.hps + 2)} ${X(ax * 0.86)},${f(y.acr - 0.2)}`, 0.18);
      const cw = th(y.chest);
      if (mens) {
        s += line(`M${X(0.8)},${f(y.chest + 1.8)} Q${X(cw * 0.45)},${f(y.chest + 3.6)} ${X(cw * 0.82)},${f(y.chest - 1.8)}`, 0.2);
      } else {
        const bx = cw * 0.44;
        const r = cw * 0.37;
        s += line(`M${X(bx - r)},${f(y.chest - 1)} Q${X(bx - r * 0.2)},${f(y.chest + r * 0.95)} ${X(bx + r * 0.95)},${f(y.chest - 2.5)}`, 0.2);
      }
      // hip crease
      s += line(`M${X(th(y.hip) * 0.62)},${f(lerp(y.waist, y.hip, 0.55))} Q${X(th(y.hip) * 0.35)},${f(y.hip + 2)} ${X(3)},${f(y.crotch - 3)}`, 0.13);
      // knee cap
      const kc = c(y.knee);
      const kw = lw(y.knee);
      s += line(`M${X(kc - kw * 0.5)},${f(y.knee - 1.6)} Q${X(kc)},${f(y.knee + 2.2)} ${X(kc + kw * 0.5)},${f(y.knee - 1.6)}`, 0.16);
    }
    // sternal notch + navel
    s += line(`M-1.2,${f(y.hps + 3.6)} Q0,${f(y.hps + 4.8)} 1.2,${f(y.hps + 3.6)}`, 0.18);
    s += `<ellipse cx="0" cy="${f(y.waist + 2.5)}" rx="0.38" ry="0.65" fill="#000" fill-opacity="0.22"/>`;
    return s;
  }

  function faceAndHair(B, tone) {
    const hd = headShape(B);
    const { hw, hH, top } = hd;
    const X = (fx) => fx * hw;
    const Y = (fy) => top + fy * hH;
    const mens = B.figure === 'mens';
    const dark = 'rgba(40,25,18,0.55)';
    let s = '';
    // brows, eyes, nose, mouth — kept low-contrast
    for (const sg of [1, -1]) {
      s += `<path d="M${f(sg * X(0.16))},${f(Y(0.43))} Q${f(sg * X(0.38))},${f(Y(0.405))} ${f(sg * X(0.6))},${f(Y(0.43))}" fill="none" stroke="${tone.hair || dark}" stroke-opacity="0.75" stroke-width="${f(hH * 0.018)}" stroke-linecap="round"/>`;
      s += `<path d="M${f(sg * X(0.22))},${f(Y(0.49))} Q${f(sg * X(0.39))},${f(Y(0.455))} ${f(sg * X(0.56))},${f(Y(0.49))} Q${f(sg * X(0.39))},${f(Y(0.515))} ${f(sg * X(0.22))},${f(Y(0.49))}Z" fill="#fff" fill-opacity="0.55"/>`;
      s += `<circle cx="${f(sg * X(0.39))}" cy="${f(Y(0.488))}" r="${f(hH * 0.017)}" fill="#2a1c14" fill-opacity="0.85"/>`;
      s += `<path d="M${f(sg * X(0.21))},${f(Y(0.487))} Q${f(sg * X(0.39))},${f(Y(0.448))} ${f(sg * X(0.57))},${f(Y(0.487))}" fill="none" stroke="${dark}" stroke-width="${f(hH * 0.01)}"/>`;
    }
    s += `<path d="M${f(X(0.03))},${f(Y(0.52))} Q${f(X(0.1))},${f(Y(0.64))} ${f(X(0.12))},${f(Y(0.69))}" fill="none" stroke="#000" stroke-opacity="0.18" stroke-width="${f(hH * 0.012)}"/>`;
    s += `<path d="M${f(X(-0.14))},${f(Y(0.7))} Q0,${f(Y(0.735))} ${f(X(0.14))},${f(Y(0.7))}" fill="none" stroke="#000" stroke-opacity="0.22" stroke-width="${f(hH * 0.012)}" stroke-linecap="round"/>`;
    s += `<path d="M${f(X(-0.24))},${f(Y(0.805))} Q0,${f(Y(0.78))} ${f(X(0.24))},${f(Y(0.805))} Q0,${f(Y(0.85))} ${f(X(-0.24))},${f(Y(0.805))}Z" fill="#8a3f36" fill-opacity="0.35"/>`;
    // hair
    if (tone.hair) {
      const hp = mens
        ? [P(0, Y(-0.03)), P(X(0.62), Y(-0.005)), P(X(0.98), Y(0.14)), P(X(1.04), Y(0.33)), P(X(0.99), Y(0.44)), P(X(0.92), Y(0.3)), P(X(0.6), Y(0.2)), P(X(0.25), Y(0.225)), P(0, Y(0.215))]
        : [P(0, Y(-0.04)), P(X(0.66), Y(-0.01)), P(X(1.02), Y(0.15)), P(X(1.08), Y(0.36)), P(X(1.03), Y(0.48)), P(X(0.93), Y(0.34)), P(X(0.62), Y(0.19)), P(X(0.28), Y(0.17)), P(0, Y(0.185))];
      const full = hp.concat(mirror(hp.slice(1, -1)).reverse());
      s += `<path d="${smooth(full)}" fill="${tone.hair}" filter="url(#mqShadeHair)"/>`;
      if (!mens) s += `<ellipse cx="0" cy="${f(Y(-0.06))}" rx="${f(hw * 0.42)}" ry="${f(hH * 0.085)}" fill="${tone.hair}" filter="url(#mqShadeHair)"/>`;
    }
    return s;
  }

  // ------------------------------------------------------------------ API
  function torsoSvg(B, look) {
    const tone = TONES[(look && look.tone) || 'light'] || TONES.light;
    const features = tone.human && !(look && look.features === false);
    const hd = headShape(B);
    const outline = smooth(bodyOutline(B));
    const head = smooth(hd.pts);
    // floor shadow
    const fw = B.legCenterAt(B.y.ankle) + B.legWidthAt(B.y.ankle) / 2 + 5;
    let s = `<ellipse cx="0" cy="${f(B.H)}" rx="${f(fw)}" ry="2.2" fill="url(#mqGround)"/>`;
    s += `<path d="${outline}" fill="${tone.skin}" filter="url(#mq3d)"/>`;
    s += detailLines(B);
    // the head casts a soft shadow on the neck
    s += `<ellipse cx="0.4" cy="${f(B.y.chin + 0.6)}" rx="${f(B.neckHalf * 1.05)}" ry="1.5" fill="#000" fill-opacity="0.2" filter="url(#mqBlur)"/>`;
    s += `<path d="${head}" fill="${tone.skin}" filter="url(#mq3d)"/>`;
    if (features) s += faceAndHair(B, tone);
    return s;
  }

  function armsSvg(B, look) {
    const tone = TONES[(look && look.tone) || 'light'] || TONES.light;
    const arm = armShape(B);
    let s = '';
    for (const pts of [arm, mirror(arm)]) {
      const d = smooth(pts);
      // the arm casts a soft shadow onto the body beside it
      s += `<path d="${d}" fill="#000" fill-opacity="0.2" transform="translate(0.7,0.5)" filter="url(#mqBlur)"/>`;
      s += `<path d="${d}" fill="${tone.skin}" filter="url(#mq3d)"/>`;
    }
    // finger hints on the hand
    const L = B.armLength;
    const h = 0.108 * B.H;
    const wW = B.m.wrist / Math.PI;
    for (const sg of [1, -1]) {
      for (const o of [-0.25, 0.05, 0.32]) {
        const a = B.armPoint(L + 0.58 * h, o * wW);
        const b = B.armPoint(L + 0.9 * h, o * wW * 0.7);
        s += `<line x1="${f(sg * a.x)}" y1="${f(a.y)}" x2="${f(sg * b.x)}" y2="${f(b.y)}" stroke="#000" stroke-opacity="0.16" stroke-width="0.18" stroke-linecap="round"/>`;
      }
    }
    // elbow hint
    for (const sg of [1, -1]) {
      const p = B.armPoint(0.55 * B.armLength, 0.1);
      s += `<path d="M${f(sg * (p.x - 1))},${f(p.y)} q${f(sg * 1)},0.6 ${f(sg * 2)},0" fill="none" stroke="#000" stroke-opacity="0.15" stroke-width="0.22"/>`;
    }
    return s;
  }

  root.FitMannequin = { TONES, defs, torsoSvg, armsSvg, bodyOutline, armShape, headShape };
})(typeof globalThis !== 'undefined' ? globalThis : this);
