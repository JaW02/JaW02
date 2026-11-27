/* SVG rendering of bodies and garments. Scene units are centimetres. */
(function (root) {
  'use strict';

  const STATUS_COLOR = {
    // Earthy palette to sit with the brand burgundy (#6B1E2A) on cream.
    // "Too tight" is a brighter brick so it never reads as the brand accent.
    tight: '#A3342B',
    snug: '#9A5B22',
    regular: '#4C6A43',
    relaxed: '#3A6272',
    oversized: '#4B3A5E',
    info: '#7A706A',
    warn: '#9A5B22',
  };

  const f = (v) => (Math.round(v * 100) / 100).toString();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Catmull-Rom through each run; runs are joined with straight lines (corners). */
  function runsToPath(runs, closed = true) {
    let d = '';
    let last = null;
    for (const run of runs) {
      if (!run.length) continue;
      const p0 = run[0];
      if (!last) d += `M${f(p0.x)},${f(p0.y)}`;
      else if (Math.hypot(last.x - p0.x, last.y - p0.y) > 0.01) d += `L${f(p0.x)},${f(p0.y)}`;
      for (let i = 0; i < run.length - 1; i++) {
        const pm = run[i - 1] || run[i];
        const pa = run[i];
        const pb = run[i + 1];
        const pn = run[i + 2] || pb;
        const c1 = { x: pa.x + (pb.x - pm.x) / 6, y: pa.y + (pb.y - pm.y) / 6 };
        const c2 = { x: pb.x - (pn.x - pa.x) / 6, y: pb.y - (pn.y - pa.y) / 6 };
        d += `C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(pb.x)},${f(pb.y)}`;
      }
      last = run[run.length - 1];
    }
    return closed ? d + 'Z' : d;
  }

  /** Smooth closed path through a point list. */
  function closedSmooth(pts) {
    const n = pts.length;
    let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
    for (let i = 0; i < n; i++) {
      const pm = pts[(i - 1 + n) % n];
      const pa = pts[i];
      const pb = pts[(i + 1) % n];
      const pn = pts[(i + 2) % n];
      const c1 = { x: pa.x + (pb.x - pm.x) / 6, y: pa.y + (pb.y - pm.y) / 6 };
      const c2 = { x: pb.x - (pn.x - pa.x) / 6, y: pb.y - (pn.y - pa.y) / 6 };
      d += `C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(pb.x)},${f(pb.y)}`;
    }
    return d + 'Z';
  }

  const SKIN = '#e9d3c0';
  const SKIN_LINE = '#b99780';

  function torsoSvg(B, look) {
    if (root.FitMannequin) return root.FitMannequin.torsoSvg(B, look);
    const h = B.head;
    return `<path d="${closedSmooth(B.outline)}" fill="${SKIN}" stroke="${SKIN_LINE}" stroke-width="0.25"/>
      <ellipse cx="${f(h.cx)}" cy="${f(h.cy)}" rx="${f(h.rx)}" ry="${f(h.ry)}" fill="${SKIN}" stroke="${SKIN_LINE}" stroke-width="0.25"/>`;
  }
  function armsSvg(B, look) {
    if (root.FitMannequin) return root.FitMannequin.armsSvg(B, look);
    const armR = closedSmooth(B.arm);
    const armL = closedSmooth(B.arm.map((p) => ({ x: -p.x, y: p.y })));
    return `<path d="${armR}" fill="${SKIN}" stroke="${SKIN_LINE}" stroke-width="0.25"/><path d="${armL}" fill="${SKIN}" stroke="${SKIN_LINE}" stroke-width="0.25"/>`;
  }

  /**
   * Garment fills are drawn opaque inside a group that carries the opacity,
   * so overlapping pieces (sleeve over body) don't double up in darkness.
   * part = 'body' | 'sleeves'
   */
  function garmentFill(layer, part) {
    const g = layer.geom;
    if (!layer.fill || layer.fill === 'none') return '';
    const fo = layer.fillOpacity == null ? 0.6 : layer.fillOpacity;
    const paths = part === 'body' ? [g.bodyRuns] : g.sleeves;
    if (!paths.length) return '';
    const lit = layer.lit === false ? '' : ' filter="url(#gm3d)"';
    return `<g opacity="${f(fo)}"><g${lit}>${paths.map((r) => `<path d="${runsToPath(r)}" fill="${layer.fill}"/>`).join('')}</g></g>`;
  }

  function garmentStroke(layer, part) {
    const g = layer.geom;
    const stroke = layer.stroke || '#1f2937';
    const sw = layer.strokeWidth || 0.3;
    const dash = layer.dash ? ` stroke-dasharray="${layer.dash}"` : '';
    const paths = part === 'body' ? [g.bodyRuns] : g.sleeves;
    return paths.map((r) => `<path d="${runsToPath(r)}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"${dash}/>`).join('');
  }

  function garmentExtras(layer) {
    const g = layer.geom;
    const stroke = layer.stroke || '#1f2937';
    const sw = layer.strokeWidth || 0.3;
    let s = '';
    if (layer.details !== false) {
      for (const dt of g.details || []) {
        s += `<line x1="${f(dt.a.x)}" y1="${f(dt.a.y)}" x2="${f(dt.b.x)}" y2="${f(dt.b.y)}" stroke="${stroke}" stroke-width="${f(sw * 0.6)}" opacity="0.6"/>`;
      }
    }
    if (layer.details !== false) s += creasesSvg(g.creases);
    if (layer.showLines) {
      for (const ln of g.lines) {
        const mt = g.metrics.find((m) => m.key === ln.key);
        const col = STATUS_COLOR[mt ? mt.status : 'info'];
        s += `<line x1="${f(ln.a.x)}" y1="${f(ln.a.y)}" x2="${f(ln.b.x)}" y2="${f(ln.b.y)}" stroke="${col}" stroke-width="0.8" stroke-linecap="round"/>`;
      }
    }
    return s;
  }

  /** Drape folds (shadow + highlight pair) and strain/drag lines. */
  function creasesSvg(creases) {
    if (!creases || !creases.length) return '';
    let s = '<g class="creases" stroke-linecap="round" fill="none">';
    for (const c of creases) {
      const d = runsToPath([c.pts], false);
      const k = c.strength == null ? 1 : c.strength;
      if (c.kind === 'strain') {
        s += `<path d="${d}" stroke="#000" stroke-opacity="${f(0.38 * k)}" stroke-width="0.32"/>`;
        s += `<path d="${d}" stroke="#fff" stroke-opacity="${f(0.25 * k)}" stroke-width="0.25" transform="translate(0,0.45)"/>`;
      } else {
        s += `<path d="${d}" stroke="#000" stroke-opacity="${f(0.42 * k)}" stroke-width="0.75"/>`;
        s += `<path d="${d}" stroke="#fff" stroke-opacity="${f(0.28 * k)}" stroke-width="0.5" transform="translate(0.7,0)"/>`;
      }
    }
    return s + '</g>';
  }

  /**
   * Draw order: model photo → body (incl. arms) → garment photo → garment
   * bodies → sleeves → fit lines. Garments are semi-transparent so the body
   * (and therefore the ease) stays visible underneath.
   */
  function figureSvg(fg) {
    const vec = fg.layers.filter((l) => l.geom && l.vector !== false);
    const photos = fg.layers.filter((l) => l.photo);
    const bo = fg.bodyOpacity == null ? 1 : fg.bodyOpacity;
    let s = '';
    if (fg.modelPhoto) s += imageSvg(fg.modelPhoto);
    if (bo > 0) s += `<g opacity="${f(bo)}">${torsoSvg(fg.B, fg.look)}${armsSvg(fg.B, fg.look)}</g>`;
    for (const l of photos) s += imageSvg(l.photo);
    for (const l of vec) s += garmentFill(l, 'body') + garmentStroke(l, 'body');
    for (const l of vec) s += garmentFill(l, 'sleeves') + garmentStroke(l, 'sleeves');
    for (const l of vec) s += garmentExtras(l);
    return s;
  }

  function imageSvg(img) {
    if (!img || !img.href) return '';
    return `<image href="${img.href}" x="${f(img.x)}" y="${f(img.y)}" width="${f(img.w)}" height="${f(img.h)}" opacity="${f(img.opacity == null ? 1 : img.opacity)}" preserveAspectRatio="none"/>`;
  }

  function labelsSvg(metrics, fmtEase, rightX) {
    const items = metrics
      .filter((m) => m.anchor && m.ease != null)
      .map((m) => ({ m, y: m.anchor.y }))
      .sort((a, b) => a.y - b.y);
    const minGap = 5.2;
    for (let i = 1; i < items.length; i++) if (items[i].y < items[i - 1].y + minGap) items[i].y = items[i - 1].y + minGap;
    let s = '';
    for (const it of items) {
      const m = it.m;
      const col = STATUS_COLOR[m.status] || STATUS_COLOR.info;
      const a = m.anchor;
      s += `<path d="M${f(a.x)},${f(a.y)} L${f(rightX - 2)},${f(it.y)} L${f(rightX)},${f(it.y)}" fill="none" stroke="${col}" stroke-width="0.2"/>`;
      s += `<circle cx="${f(a.x)}" cy="${f(a.y)}" r="0.55" fill="${col}"/>`;
      s += `<text x="${f(rightX + 0.8)}" y="${f(it.y + 0.75)}" font-size="2.5" fill="#111827" paint-order="stroke" stroke="#fff" stroke-width="0.7" stroke-linejoin="round"><tspan font-weight="600">${esc(shortLabel(m))}</tspan> <tspan fill="${col}" font-weight="600">${esc(fmtEase(m.ease))} · ${esc(statusText(m))}</tspan></text>`;
    }
    return s;
  }

  const shortLabel = (m) => m.label.replace(/\s*\(.*\)/, '');
  function statusText(m) {
    if (m.key === 'shoulder' && /Dropped/.test(m.note)) return m.note;
    return (root.FitEngine && root.FitEngine.STATUS_LABEL[m.status]) || m.status;
  }

  /**
   * scene = {
   *   figures: [{ x, B, name, modelPhoto, bodyOpacity, layers:[layer], labels:[metric] }],
   *   showLabels, fmtEase(cm)->string, fmtLen(cm)->string, legend:[{color,label,dash}]
   * }
   */
  function renderScene(scene) {
    const figs = scene.figures;
    const maxH = Math.max(...figs.map((fg) => fg.B.H));
    const labelRoom = scene.showLabels && figs.some((fg) => fg.labels) ? 50 : 8;
    const minX = Math.min(...figs.map((fg) => fg.x)) - 62;
    const maxX = Math.max(...figs.map((fg) => fg.x)) + 48 + labelRoom;
    const top = -8;
    const bottom = maxH + (figs.length > 1 ? 12 : 8);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(minX)} ${f(top)} ${f(maxX - minX)} ${f(bottom - top)}" font-family="Inter, system-ui, sans-serif">`;
    if (root.FitMannequin) s += root.FitMannequin.defs();

    // grid & ruler (height above the floor)
    s += '<g class="grid">';
    for (let h = 0; h <= maxH + 5; h += 10) {
      const yy = maxH - h;
      s += `<line x1="${f(minX + 10)}" y1="${f(yy)}" x2="${f(maxX)}" y2="${f(yy)}" stroke="#E2DCD1" stroke-width="${h % 50 === 0 ? 0.25 : 0.12}"/>`;
      s += `<text x="${f(minX + 9)}" y="${f(yy + 0.7)}" font-size="1.8" fill="#A39890" text-anchor="end">${esc(scene.fmtLen(h))}</text>`;
    }
    s += `<line x1="${f(minX + 10)}" y1="${f(maxH)}" x2="${f(maxX)}" y2="${f(maxH)}" stroke="#A39890" stroke-width="0.35"/>`;
    s += '</g>';

    for (const fg of figs) {
      const dy = maxH - fg.B.H; // stand everyone on the same floor
      s += `<g transform="translate(${f(fg.x)},${f(dy)})">`;
      s += figureSvg(fg);
      if (scene.showLabels && fg.labels) s += labelsSvg(fg.labels, scene.fmtEase, 30);
      if (fg.name) {
        s += `<text x="0" y="${f(fg.B.H + 5)}" font-size="2.6" font-weight="600" text-anchor="middle" fill="#111827">${esc(fg.name)}</text>`;
        if (fg.sub) s += `<text x="0" y="${f(fg.B.H + 8.4)}" font-size="2.1" text-anchor="middle" fill="${fg.subColor || '#4b5563'}">${esc(fg.sub)}</text>`;
      }
      s += '</g>';
    }

    if (scene.legend && scene.legend.length) {
      let ly = top + 4;
      const lx = minX + 14;
      for (const it of scene.legend) {
        s += `<line x1="${f(lx)}" y1="${f(ly)}" x2="${f(lx + 5)}" y2="${f(ly)}" stroke="${it.color}" stroke-width="0.8"${it.dash ? ` stroke-dasharray="${it.dash}"` : ''}/>`;
        s += `<text x="${f(lx + 6.5)}" y="${f(ly + 0.8)}" font-size="2.3" fill="#111827"${it.bold ? ' font-weight="700"' : ''}>${esc(it.label)}</text>`;
        ly += 3.6;
      }
    }
    return s + '</svg>';
  }

  root.FitRender = { renderScene, runsToPath, closedSmooth, STATUS_COLOR };
})(typeof globalThis !== 'undefined' ? globalThis : this);
