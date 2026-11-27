/* Fit Visualiser — UI, state and persistence. */
(function () {
  'use strict';
  const E = window.FitEngine;
  const R = window.FitRender;
  const IO = window.SpecIO;
  const STORE_KEY = 'fitvis.v1';
  const $ = (id) => document.getElementById(id);
  const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 9);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const SIZE_COLORS = ['#0f766e', '#2563eb', '#6B1E2A', '#7c3aed', '#c2410c', '#ca8a04', '#65a30d', '#0891b2', '#c026d3', '#475569'];

  // ------------------------------------------------------------------ state
  function defaultState() {
    return {
      units: 'cm',
      view: 'single',
      display: 'vector',
      showLabels: true,
      bodies: clone(window.FitSamples.bodies),
      garments: clone(window.FitSamples.garments),
      bodyId: 'b-mens-m',
      garmentId: 'g-tee',
      size: 'M',
    };
  }

  let state;
  try {
    state = JSON.parse(localStorage.getItem(STORE_KEY)) || defaultState();
  } catch (e) {
    state = defaultState();
  }
  if (!state.bodies || !state.bodies.length || !state.garments || !state.garments.length) state = defaultState();

  let saveTimer = null;
  let saveWarned = false;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
      } catch (e) {
        if (!saveWarned) {
          toast('Browser storage is full (photos are large). Your work is kept until you close the page — use Export to save it to a file.', 6000);
          saveWarned = true;
        }
      }
    }, 250);
  }

  const body = () => state.bodies.find((b) => b.id === state.bodyId) || state.bodies[0];
  const garment = () => state.garments.find((g) => g.id === state.garmentId) || state.garments[0];
  function ensureSize() {
    const g = garment();
    if (!g.sizes.includes(state.size)) state.size = g.sizes[Math.floor(g.sizes.length / 2)] || g.sizes[0];
  }

  // ------------------------------------------------------------------ units
  const isIn = () => state.units === 'in';
  const factor = () => (isIn() ? 2.54 : 1);
  const unit = () => (isIn() ? 'in' : 'cm');
  const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  const toDisp = (cm) => (cm == null || cm === '' ? '' : round(cm / factor(), isIn() ? 2 : 1));
  const fromDisp = (v) => {
    const n = parseFloat(v);
    return isFinite(n) ? round(n * factor(), 3) : null;
  };
  const fmtLen = (cm) => (cm == null ? '—' : `${round(cm / factor(), isIn() ? 1 : 1)}${unit()}`);
  const fmtEase = (cm) => (cm == null ? '' : `${cm >= 0 ? '+' : '−'}${round(Math.abs(cm) / factor(), 1)}${unit()}`);
  const fmtRuler = (cm) => (isIn() ? `${Math.round(cm / 2.54)}"` : `${cm}`);

  /** In-page confirm (native confirm() is blocked in sandboxed frames). */
  function askConfirm(message) {
    return new Promise((resolve) => {
      const dlg = $('confirmDlg');
      $('confirmText').textContent = message;
      dlg.returnValue = '';
      dlg.onclose = () => resolve(dlg.returnValue === 'ok');
      dlg.showModal();
    });
  }

  // ------------------------------------------------------------------ toast
  let toastTimer;
  function toast(msg, ms = 3000) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  // =================================================================== PANELS
  function renderBodyPanel() {
    const b = body();
    $('bodySelect').innerHTML = state.bodies.map((x) => `<option value="${x.id}"${x.id === b.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    $('bodyName').value = b.name;
    $('bodyFigure').innerHTML = Object.entries(E.FIGURES)
      .map(([k, v]) => `<option value="${k}"${k === b.figure ? ' selected' : ''}>${v.label}</option>`)
      .join('');
    const look = b.look || {};
    $('bodyTone').innerHTML = Object.entries(window.FitMannequin.TONES)
      .map(([k, v]) => `<option value="${k}"${k === (look.tone || 'light') ? ' selected' : ''}>${v.label}</option>`)
      .join('');
    $('bodyFeatures').checked = look.features !== false;
    $('bodyFeatures').disabled = !(window.FitMannequin.TONES[look.tone] || window.FitMannequin.TONES.light).human;
    const est = E.completeMeasurements(b.m, b.figure);
    $('bodyFields').innerHTML = E.BODY_FIELDS.map(
      (f) => `<label>${f.label} (${unit()})
        <input type="number" step="0.1" data-bkey="${f.key}" value="${toDisp(b.m[f.key])}" placeholder="${toDisp(est[f.key])}"></label>`
    ).join('');
    renderModelPhotoBox();
  }

  function renderGarmentPanel() {
    ensureSize();
    const g = garment();
    $('garmentSelect').innerHTML = state.garments
      .map((x) => `<option value="${x.id}"${x.id === g.id ? ' selected' : ''}>${esc(x.name)} (${x.type === 'pants' ? 'bottoms' : 'top'})</option>`)
      .join('');
    $('garmentName').value = g.name;
    $('garmentIntent').value = g.intent || 'regular';
    $('garmentStretch').value = g.stretch || 0;
    renderDrape();
    $('specUnits').textContent = `(${unit()})`;
    renderSizeChips();
    renderSpecTable();
    renderGarmentPhotoBox();
  }

  function renderDrape() {
    const g = garment();
    const d = g.drape == null ? 0.5 : g.drape;
    const P = E.DRAPE_PRESETS;
    const near = P.reduce((a, b) => (Math.abs(b.value - d) < Math.abs(a.value - d) ? b : a));
    $('drapePresets').innerHTML = P.map(
      (p) => `<button data-drape="${p.value}" class="${Math.abs(p.value - d) < 0.03 ? 'active' : ''}" title="${esc(p.examples)}">${esc(p.label)}</button>`
    ).join('');
    $('garmentDrape').value = d;
    $('drapeName').textContent = `— ${Math.abs(near.value - d) < 0.03 ? '' : 'close to '}${near.label.toLowerCase()}: ${near.examples}`;
  }

  function renderSizeChips() {
    const g = garment();
    let best = null;
    try {
      best = E.recommendSize(E.buildBody(body()), g).best;
    } catch (e) {}
    $('sizeChips').innerHTML = g.sizes
      .map((s) => `<button data-size="${esc(s)}" class="${s === state.size ? 'active' : ''}" title="${s === best ? 'Best fit for this body' : ''}">${esc(s)}${s === best ? '<span class="rec">★</span>' : ''}</button>`)
      .join('');
  }

  function renderSpecTable() {
    const g = garment();
    const poms = E.POMS[g.type];
    let h = '<thead><tr><th>Point of measure</th>';
    g.sizes.forEach((s, i) => {
      h += `<th class="${s === state.size ? 'selcol' : ''}"><input data-size-rename="${i}" value="${esc(s)}"><button class="x" data-size-del="${i}" title="Remove size">×</button></th>`;
    });
    h += '</tr></thead><tbody>';
    for (const p of poms) {
      h += `<tr><td>${esc(p.label)}${p.optional ? ' <span class="opt">optional</span>' : ''}</td>`;
      for (const s of g.sizes) {
        const v = ((g.spec[p.key] || {})[s]);
        h += `<td class="${s === state.size ? 'selcol' : ''}"><input type="number" step="0.1" data-pom="${p.key}" data-size="${esc(s)}" value="${toDisp(v)}"></td>`;
      }
      h += '</tr>';
    }
    $('specTable').innerHTML = h + '</tbody>';
  }

  // ---------------------------------------------------------- photo boxes
  function renderModelPhotoBox() {
    const b = body();
    const p = b.photo;
    let h = '<div class="photo-box">';
    if (p) {
      h += `<img class="thumb" src="${p.src}" alt="model photo">`;
      h += p.head ? '<div class="ok">✓ Scaled to body height</div>' : '<div class="warn">Not calibrated yet — click "Calibrate".</div>';
      h += `<label>Silhouette opacity <input type="range" min="0" max="1" step="0.05" data-bodyopt="silhouette" value="${b.silhouette == null ? 0.35 : b.silhouette}"></label>`;
      h += `<label>Photo opacity <input type="range" min="0" max="1" step="0.05" data-bodyopt="photoOpacity" value="${p.opacity == null ? 1 : p.opacity}"></label>`;
      h += `<div class="grid2"><label>Nudge ←→ <input type="range" min="-20" max="20" step="0.5" data-bodyopt="dx" value="${p.dx || 0}"></label>
            <label>Nudge ↑↓ <input type="range" min="-20" max="20" step="0.5" data-bodyopt="dy" value="${p.dy || 0}"></label></div>`;
      h += '<div class="row btns"><button data-act="model-calib">Calibrate</button><button data-act="model-replace">Replace</button><button class="danger" data-act="model-remove">Remove</button></div>';
    } else {
      h += '<p class="hint">Upload a full-length, front-facing photo of the model (arms slightly away from the body). You\'ll click the top of the head and the floor so it is scaled to their height, then garments are drawn on top.</p>';
      h += '<button data-act="model-upload">Upload model photo</button>';
    }
    h += '<input type="file" accept="image/*" id="modelFile" hidden></div>';
    $('modelPhotoBox').innerHTML = h;
  }

  function renderGarmentPhotoBox() {
    const g = garment();
    const p = g.photo;
    let h = '<div class="photo-box">';
    if (p) {
      h += `<img class="thumb" src="${p.src}" alt="garment photo">`;
      if (p.p1 && p.p2 && p.anchor) {
        h += `<div class="ok">✓ Calibrated on size ${esc(p.sample)} (${esc(refLabel(g))} = ${fmtLen(p.cm)})</div>`;
      } else h += '<div class="warn">Not calibrated yet — click "Calibrate".</div>';
      h += `<label>Photo opacity <input type="range" min="0.1" max="1" step="0.05" data-gphoto="opacity" value="${p.opacity == null ? 0.95 : p.opacity}"></label>`;
      h += `<label>Background removal tolerance <input type="range" min="0" max="120" step="2" data-gphoto="tol" value="${p.tol == null ? 0 : p.tol}"></label>`;
      h += '<div class="row btns"><button data-act="g-calib">Calibrate</button><button data-act="g-replace">Replace</button><button class="danger" data-act="g-remove">Remove</button></div>';
    } else {
      h += `<p class="hint">Photograph the actual sample laid flat, from directly above, on a plain contrasting background (sleeves angled down ~45°). You'll click two points with a known measurement (e.g. pit-to-pit) and the ${g.type === 'pants' ? 'centre of the waistband top' : 'centre point between the two neck/shoulder points (HPS)'} so it can be placed on the body at true scale — and graded to other sizes.</p>`;
      h += '<button data-act="g-upload">Upload garment photo</button>';
    }
    h += '<input type="file" accept="image/*" id="garmentFile" hidden></div>';
    $('garmentPhotoBox').innerHTML = h;
  }

  const refLabel = (g) => (g.type === 'pants' ? 'hip ½' : 'chest ½');

  // =================================================================== STAGE
  function photoLayer(B, g, geom) {
    const p = g.photo;
    if (!p || !p.p1 || !p.p2 || !p.anchor || !p.src) return null;
    const src = p.processed || p.src;
    const distPx = Math.hypot(p.p2.x - p.p1.x, p.p2.y - p.p1.y);
    if (!distPx) return null;
    const s = p.cm / distPx; // cm per pixel
    let sample;
    try {
      sample = E.buildGarment(B, g, p.sample);
    } catch (e) {
      sample = geom;
    }
    // Horizontal: the flat-lay width becomes the worn (wrapped) width for the selected size.
    const fx = geom.wornRef / (sample.flatRef || geom.flatRef);
    // Vertical: the photographed length becomes this size's worn length on this body.
    const fy = sample.lengthRef ? geom.wornLength / sample.lengthRef : 1;
    return {
      href: src,
      x: -p.anchor.x * s * fx,
      y: geom.anchorY - p.anchor.y * s * fy,
      w: p.w * s * fx,
      h: p.h * s * fy,
      opacity: p.opacity == null ? 0.95 : p.opacity,
    };
  }

  function modelPhoto(b, B) {
    const p = b.photo;
    if (!p || !p.head || !p.floor) return null;
    const s = B.H / Math.max(1, p.floor.y - p.head.y);
    return {
      href: p.src,
      x: -p.floor.x * s + (p.dx || 0),
      y: -p.head.y * s + (p.dy || 0),
      w: p.w * s,
      h: p.h * s,
      opacity: p.opacity == null ? 1 : p.opacity,
    };
  }

  function bodyOpacity(b) {
    if (b.photo && b.photo.head) return b.silhouette == null ? 0.35 : b.silhouette;
    return 1;
  }

  function primaryLayer(B, g, size) {
    const geom = E.buildGarment(B, g, size);
    const showVec = state.display !== 'photo' || !g.photo || !g.photo.anchor;
    const photo = state.display !== 'vector' ? photoLayer(B, g, geom) : null;
    return {
      geom,
      layer: {
        geom,
        vector: showVec,
        photo,
        fill: '#5B4F4B',
        fillOpacity: photo ? 0.15 : 0.86,
        stroke: '#2A2220',
        showLines: showVec,
      },
    };
  }

  function buildScene() {
    const g = garment();
    const scene = { figures: [], showLabels: state.showLabels, fmtEase, fmtLen: fmtRuler, legend: [] };
    if (state.view === 'lineup') {
      const spacing = 80;
      state.bodies.forEach((b, i) => {
        const B = E.buildBody(b);
        const { geom, layer } = primaryLayer(B, g, state.size);
        const rec = E.recommendSize(B, g).best;
        const tight = geom.metrics.filter((m) => m.status === 'tight').map((m) => m.label.replace(/\s*\(.*\)/, '').toLowerCase());
        scene.figures.push({
          x: i * spacing,
          B,
          name: b.name,
          sub: tight.length ? `Too tight: ${tight.join(', ')} · best ${rec}` : `Best size: ${rec}${rec === state.size ? ' ✓' : ''}`,
          subColor: tight.length ? R.STATUS_COLOR.tight : '#4b5563',
          modelPhoto: modelPhoto(b, B),
          bodyOpacity: bodyOpacity(b), look: b.look,
          layers: [layer],
          labels: null, // too small to read side by side — numbers are in the table
        });
      });
    } else if (state.view === 'compare') {
      const b = body();
      const B = E.buildBody(b);
      const rec = E.recommendSize(B, g).best;
      const layers = [];
      g.sizes.forEach((s, i) => {
        const col = SIZE_COLORS[i % SIZE_COLORS.length];
        const geom = E.buildGarment(B, g, s);
        const sel = s === state.size;
        layers.push({ geom, fill: sel ? col : 'none', fillOpacity: 0.12, stroke: col, strokeWidth: sel ? 0.55 : 0.3, dash: sel ? null : '1.2 0.8', details: sel, order: sel ? 1 : 0 });
        scene.legend.push({ color: col, label: `${s}${s === rec ? '  ★ best fit' : ''}`, dash: sel ? null : '1.2 0.8', bold: sel });
      });
      layers.sort((a, b2) => a.order - b2.order);
      const selGeom = E.buildGarment(B, g, state.size);
      if (state.display !== 'vector') {
        const ph = photoLayer(B, g, selGeom);
        if (ph) layers.unshift({ photo: ph, vector: false });
      }
      const selLayer = layers.find((l) => l.order === 1);
      if (selLayer) selLayer.showLines = true;
      scene.figures.push({ x: 0, B, modelPhoto: modelPhoto(b, B), bodyOpacity: bodyOpacity(b), look: b.look, layers, labels: selGeom.metrics });
    } else {
      const b = body();
      const B = E.buildBody(b);
      const { geom, layer } = primaryLayer(B, g, state.size);
      scene.figures.push({ x: 0, B, modelPhoto: modelPhoto(b, B), bodyOpacity: bodyOpacity(b), look: b.look, layers: [layer], labels: geom.metrics });
    }
    if (state.display === 'none') {
      for (const fg of scene.figures) {
        fg.layers = [];
        fg.labels = null;
      }
      scene.legend = [];
    }
    return scene;
  }

  let viewer3dReady = null;
  function render3d() {
    const V = window.FitViewer3D;
    if (viewer3dReady === null) {
      viewer3dReady = !!(V && V.init($('stage3d'), {
        onColour: (hex) => {
          garment().color = hex;
          save();
          render3d();
        },
        onToggleFit: (on) => {
          state.fit3d = on;
          save();
          render3d();
        },
      }));
    }
    if (!viewer3dReady) return;
    V.onShow();
    const b = body();
    const B = E.buildBody(b);
    const g = garment();
    const showGarment = state.display !== 'none';
    const geom = showGarment ? E.buildGarment(B, g, state.size) : null;
    const photo = geom && ['photo', 'both'].includes(state.display) ? photoLayer(B, g, geom) : null;
    const tones = window.FitMannequin.TONES;
    V.update({
      B,
      tone: tones[(b.look && b.look.tone) || 'light'] || tones.light,
      look: b.look,
      geom,
      photo,
      colour: g.color || '#5B4F4B',
      fit: !!state.fit3d,
      statusColor: R.STATUS_COLOR,
    });
  }

  let pending3d = null;
  function renderStage() {
    const is3d = state.view === '3d';
    $('stage').hidden = is3d;
    $('stage3d').hidden = !is3d;
    if (is3d) {
      // coalesce rapid changes (typing, sliders) into one 3D rebuild
      clearTimeout(pending3d);
      pending3d = setTimeout(() => {
        try {
          render3d();
        } catch (e) {
          console.error(e);
          toast('3D view error: ' + e.message, 5000);
        }
      }, 40);
      renderReport();
      renderSizeChips();
      return;
    }
    try {
      const scene = buildScene();
      $('stage').innerHTML = R.renderScene(scene);
    } catch (e) {
      console.error(e);
      $('stage').innerHTML = `<p style="padding:20px;color:#c2410c">Could not draw: ${esc(e.message)}</p>`;
    }
    renderReport();
    renderSizeChips();
  }

  function renderStatusLegend() {
    const items = ['tight', 'snug', 'regular', 'relaxed', 'oversized'];
    $('statusLegend').innerHTML =
      items.map((s) => `<span style="--c:${R.STATUS_COLOR[s]}">${E.STATUS_LABEL[s]}</span>`).join('') +
      '<span class="muted" style="--c:transparent">Ease = garment circumference − body circumference</span>';
  }

  // =================================================================== REPORT
  const pill = (m) => `<span class="pill" style="background:${R.STATUS_COLOR[m.status]}">${esc(m.status === 'info' ? 'Info' : E.STATUS_LABEL[m.status])}</span>`;

  function renderReport() {
    const g = garment();
    let h = '';
    if (state.view === 'single' || state.view === '3d') {
      const b = body();
      const B = E.buildBody(b);
      const geom = E.buildGarment(B, g, state.size);
      const rec = E.recommendSize(B, g).best;
      h += `<h3>${esc(g.name)} · size ${esc(state.size)} on ${esc(b.name)} <span class="muted">— recommended size: <b>${esc(rec)}</b> (for a ${esc(g.intent)} fit)</span></h3>`;
      h += `<table><thead><tr><th>Point</th><th>Body</th><th>Garment</th><th>Ease</th><th>Fit</th><th>Notes</th></tr></thead><tbody>`;
      for (const m of geom.metrics) {
        h += `<tr><td>${esc(m.label)}</td><td class="num">${m.body == null ? '' : fmtLen(m.body)}</td><td class="num">${fmtLen(m.garment)}</td>
          <td class="num">${m.ease == null ? '' : fmtEase(m.ease)}</td><td>${pill(m)}</td><td class="note">${esc(m.note || '')}</td></tr>`;
      }
      h += '</tbody></table>';
      h += '<p class="hint">Body/garment widths are circumferences (garment = 2 × flat ½ measurement). Lengths show where the garment lands on this body.</p>';
    } else if (state.view === 'compare') {
      const b = body();
      const B = E.buildBody(b);
      const r = E.recommendSize(B, g);
      h += `<h3>All sizes of ${esc(g.name)} on ${esc(b.name)} <span class="muted">— ★ = best for a ${esc(g.intent)} fit; click a row to select</span></h3>`;
      h += matrix(r.results.map((x) => ({ label: x.size, geom: x.geom, best: x.size === r.best, current: x.size === state.size, size: x.size })));
    } else {
      h += `<h3>${esc(g.name)} · size ${esc(state.size)} across all bodies</h3>`;
      const rows = state.bodies.map((b) => {
        const B = E.buildBody(b);
        const r = E.recommendSize(B, g);
        return { label: b.name, geom: E.buildGarment(B, g, state.size), best: false, current: b.id === state.bodyId, extra: r.best, bodyId: b.id };
      });
      h += matrix(rows, 'Best size');
    }
    $('report').innerHTML = h;
  }

  function matrix(rows, extraHeader) {
    if (!rows.length) return '';
    const cols = rows[0].geom.metrics;
    let h = '<table><thead><tr><th></th>';
    for (const c of cols) h += `<th>${esc(c.label.replace(/\s*\(.*\)/, ''))}</th>`;
    if (extraHeader) h += `<th>${esc(extraHeader)}</th>`;
    h += '</tr></thead><tbody>';
    for (const r of rows) {
      const attrs = r.size != null ? `data-pick-size="${esc(r.size)}"` : `data-pick-body="${esc(r.bodyId)}"`;
      h += `<tr class="${r.best ? 'best' : ''} ${r.current ? 'current' : ''}" ${attrs} style="cursor:pointer"><td>${esc(r.label)}</td>`;
      for (const c of cols) {
        const m = r.geom.metrics.find((x) => x.key === c.key);
        if (!m) { h += '<td></td>'; continue; }
        if (m.ease == null || m.status === 'info' || m.status === 'warn') {
          const col = m.status === 'warn' ? R.STATUS_COLOR.warn : null;
          h += `<td class="note"${col ? ` style="color:${col};font-weight:600"` : ''}>${esc(m.note || fmtLen(m.garment))}</td>`;
        } else {
          h += `<td class="num cell" style="background:${R.STATUS_COLOR[m.status]}" title="${esc(E.STATUS_LABEL[m.status] + (m.note ? ' — ' + m.note : ''))}">${fmtEase(m.ease)}</td>`;
        }
      }
      if (extraHeader) h += `<td><b>${esc(r.extra || '')}</b></td>`;
      h += '</tr>';
    }
    return h + '</tbody></table>';
  }

  // =================================================================== IMAGES
  function readImage(file, maxDim = 1400) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const sc = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.round(img.width * sc);
          const h = Math.round(img.height * sc);
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          const isPng = /png|webp/.test(file.type);
          resolve({ src: cv.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.88), w, h });
        };
        img.onerror = () => reject(new Error('Could not read that image'));
        img.src = fr.result;
      };
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
  }

  function loadImg(src) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = src;
    });
  }

  /** Make the background transparent by flood-filling from the image border. */
  async function removeBackground(src, tol) {
    const img = await loadImg(src);
    const w = img.width;
    const h = img.height;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    if (!tol) return cv.toDataURL('image/png');
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    // background colour = median of border pixels
    const border = [];
    for (let x = 0; x < w; x += 4) border.push((0 * w + x) * 4, ((h - 1) * w + x) * 4);
    for (let y = 0; y < h; y += 4) border.push((y * w) * 4, (y * w + w - 1) * 4);
    const med = (k) => border.map((i) => px[i + k]).sort((a, b) => a - b)[border.length >> 1];
    const bg = [med(0), med(1), med(2)];
    const near = (i) => Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) <= tol * 1.5;
    const seen = new Uint8Array(w * h);
    const stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const p = stack.pop();
      if (seen[p]) continue;
      seen[p] = 1;
      if (!near(p * 4)) continue;
      px[p * 4 + 3] = 0;
      const x = p % w;
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      if (p >= w) stack.push(p - w);
      if (p < w * (h - 1)) stack.push(p + w);
    }
    ctx.putImageData(data, 0, 0);
    return cv.toDataURL('image/png');
  }

  // ============================================================== CALIBRATION
  /**
   * Opens the calibration dialog. steps = [{name, hint}], returns Promise<{points, extra}|null>.
   */
  function calibrate({ title, src, steps, extraHtml, initial, onExtraInit, readExtra }) {
    return new Promise(async (resolve) => {
      const dlg = $('calib');
      const cv = $('calibCanvas');
      const img = await loadImg(src);
      cv.width = img.width;
      cv.height = img.height;
      const ctx = cv.getContext('2d');
      let points = initial && initial.length === steps.length ? initial.slice() : [];
      $('calibTitle').textContent = title;
      $('calibExtra').innerHTML = extraHtml || '';
      if (onExtraInit) onExtraInit($('calibExtra'));
      const r = Math.max(4, img.width / 160);

      function draw() {
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0);
        ctx.lineWidth = Math.max(2, r / 2);
        if (points[0] && points[1] && steps[1].line !== false) {
          ctx.strokeStyle = '#e11d48';
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          ctx.lineTo(points[1].x, points[1].y);
          ctx.stroke();
        }
        points.forEach((p, i) => {
          ctx.fillStyle = steps[i].color || '#e11d48';
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = `${r * 3}px sans-serif`;
          ctx.fillText(String(i + 1), p.x + r * 1.5, p.y - r * 1.5);
        });
        const next = steps[points.length];
        $('calibStep').textContent = next ? `Step ${points.length + 1}/${steps.length}: ${next.hint}` : 'All points set — check the values below and Save (or Undo to redo a point).';
        $('calibDone').disabled = points.length < steps.length;
      }
      cv.onclick = (ev) => {
        if (points.length >= steps.length) return;
        const rect = cv.getBoundingClientRect();
        points.push({ x: ((ev.clientX - rect.left) / rect.width) * cv.width, y: ((ev.clientY - rect.top) / rect.height) * cv.height });
        draw();
      };
      $('calibUndo').onclick = () => {
        points.pop();
        draw();
      };
      $('calibDone').onclick = () => {
        const extra = readExtra ? readExtra($('calibExtra')) : null;
        if (extra === false) return;
        dlg.close('done');
        resolve({ points, extra });
      };
      dlg.onclose = () => {
        if (dlg.returnValue !== 'done') resolve(null);
      };
      dlg.returnValue = '';
      draw();
      dlg.showModal();
    });
  }

  async function calibrateGarment() {
    const g = garment();
    const p = g.photo;
    if (!p) return;
    const refKey = g.type === 'pants' ? 'hip' : 'chest';
    const sample = p.sample && g.sizes.includes(p.sample) ? p.sample : state.size;
    const refVal = (g.spec[refKey] || {})[sample];
    const steps =
      g.type === 'pants'
        ? [
            { hint: 'click one side of the hip/seat line' },
            { hint: 'click the other side of the hip/seat line' },
            { hint: 'click the centre of the top of the waistband', color: '#2563eb' },
          ]
        : [
            { hint: 'click the left underarm point (chest line)' },
            { hint: 'click the right underarm point (chest line)' },
            { hint: 'click the centre point between the two neck/shoulder points (HPS level)', color: '#2563eb' },
          ];
    const res = await calibrate({
      title: `Calibrate garment photo — ${g.name}`,
      src: p.processed || p.src,
      steps,
      initial: p.p1 && p.p2 && p.anchor ? [p.p1, p.p2, p.anchor] : null,
      extraHtml: `<label>Photographed sample size <select id="calSample">${g.sizes.map((s) => `<option${s === sample ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
        <label>Distance between points 1 &amp; 2 (${unit()}) <input id="calDist" type="number" step="0.1" value="${toDisp(p.cm || refVal)}"></label>
        <span class="hint">Default = the ${refKey} ½ spec of the sample size.</span>`,
      onExtraInit: (el) => {
        el.querySelector('#calSample').onchange = (ev) => {
          const v = (g.spec[refKey] || {})[ev.target.value];
          if (v) el.querySelector('#calDist').value = toDisp(v);
        };
      },
      readExtra: (el) => {
        const cm = fromDisp(el.querySelector('#calDist').value);
        if (!cm) {
          toast('Enter the distance between points 1 and 2');
          return false;
        }
        return { sample: el.querySelector('#calSample').value, cm };
      },
    });
    if (!res) return;
    Object.assign(p, { p1: res.points[0], p2: res.points[1], anchor: res.points[2], sample: res.extra.sample, cm: res.extra.cm });
    if (state.display === 'vector') {
      state.display = 'both';
      $('display').value = 'both';
    }
    save();
    renderGarmentPhotoBox();
    renderStage();
  }

  async function calibrateModel() {
    const b = body();
    const p = b.photo;
    if (!p) return;
    const res = await calibrate({
      title: `Calibrate model photo — ${b.name}`,
      src: p.src,
      steps: [
        { hint: 'click the very top of the head' },
        { hint: 'click the floor midway between the feet (sets centre line too)', line: false, color: '#2563eb' },
      ],
      initial: p.head && p.floor ? [p.head, p.floor] : null,
      extraHtml: `<span class="hint">The photo is scaled so head-to-floor equals this body's height (${fmtLen(E.completeMeasurements(b.m, b.figure).height)}). Use the nudge sliders afterwards to line up the silhouette.</span>`,
    });
    if (!res) return;
    p.head = res.points[0];
    p.floor = res.points[1];
    save();
    renderModelPhotoBox();
    renderStage();
  }

  // ================================================================== EVENTS
  function bind() {
    // view tabs
    $('viewTabs').addEventListener('click', (e) => {
      const v = e.target.dataset.view;
      if (!v) return;
      state.view = v;
      syncTabs();
      save();
      renderStage();
    });
    $('units').onchange = (e) => {
      state.units = e.target.value;
      save();
      renderAll();
    };
    $('display').onchange = (e) => {
      state.display = e.target.value;
      const g = garment();
      if (['photo', 'both'].includes(state.display) && !(g.photo && g.photo.anchor)) toast('This garment has no calibrated photo yet — add one in the Garment panel.');
      save();
      renderStage();
    };
    $('showLabels').onchange = (e) => {
      state.showLabels = e.target.checked;
      save();
      renderStage();
    };

    // body panel
    $('bodySelect').onchange = (e) => {
      state.bodyId = e.target.value;
      save();
      renderBodyPanel();
      renderStage();
    };
    $('bodyName').oninput = (e) => {
      body().name = e.target.value;
      save();
      renderStage();
    };
    $('bodyName').onchange = () => renderBodyPanel();
    $('bodyTone').onchange = (e) => {
      body().look = Object.assign({}, body().look, { tone: e.target.value });
      save();
      renderBodyPanel();
      renderStage();
    };
    $('bodyFeatures').onchange = (e) => {
      body().look = Object.assign({}, body().look, { features: e.target.checked });
      save();
      renderStage();
    };
    $('bodyFigure').onchange = (e) => {
      body().figure = e.target.value;
      save();
      renderBodyPanel();
      renderStage();
    };
    $('bodyFields').addEventListener('input', (e) => {
      const k = e.target.dataset.bkey;
      if (!k) return;
      const v = fromDisp(e.target.value);
      if (v == null) delete body().m[k];
      else body().m[k] = v;
      save();
      renderStage();
    });
    $('bodyNew').onclick = () => {
      const b = { id: uid('b'), name: 'New body', figure: 'womens', m: { height: 170 } };
      state.bodies.push(b);
      state.bodyId = b.id;
      save();
      renderBodyPanel();
      renderStage();
    };
    $('bodyDup').onclick = () => {
      const b = clone(body());
      b.id = uid('b');
      b.name += ' (copy)';
      state.bodies.push(b);
      state.bodyId = b.id;
      save();
      renderBodyPanel();
      renderStage();
    };
    $('bodyDel').onclick = async () => {
      if (state.bodies.length <= 1) return toast('Keep at least one body');
      if (!(await askConfirm(`Delete body "${body().name}"?`))) return;
      state.bodies = state.bodies.filter((b) => b.id !== state.bodyId);
      state.bodyId = state.bodies[0].id;
      save();
      renderBodyPanel();
      renderStage();
    };
    $('modelPhotoBox').addEventListener('click', async (e) => {
      const act = e.target.dataset.act;
      if (!act) return;
      if (act === 'model-upload' || act === 'model-replace') $('modelFile').click();
      if (act === 'model-calib') calibrateModel();
      if (act === 'model-remove') {
        delete body().photo;
        save();
        renderModelPhotoBox();
        renderStage();
      }
    });
    $('modelPhotoBox').addEventListener('change', async (e) => {
      if (e.target.id !== 'modelFile' || !e.target.files[0]) return;
      try {
        const img = await readImage(e.target.files[0], 1600);
        body().photo = { src: img.src, w: img.w, h: img.h, opacity: 1 };
        save();
        renderModelPhotoBox();
        calibrateModel();
      } catch (err) {
        toast(err.message);
      }
    });
    $('modelPhotoBox').addEventListener('input', (e) => {
      const k = e.target.dataset.bodyopt;
      if (!k) return;
      const b = body();
      const v = parseFloat(e.target.value);
      if (k === 'silhouette') b.silhouette = v;
      else if (k === 'photoOpacity') b.photo.opacity = v;
      else b.photo[k] = v;
      save();
      renderStage();
    });

    // garment panel
    $('garmentSelect').onchange = (e) => {
      state.garmentId = e.target.value;
      save();
      renderGarmentPanel();
      renderStage();
    };
    $('garmentName').oninput = (e) => {
      garment().name = e.target.value;
      save();
      renderReport();
    };
    $('garmentName').onchange = () => renderGarmentPanel();
    $('garmentIntent').onchange = (e) => {
      garment().intent = e.target.value;
      save();
      renderStage();
    };
    $('garmentDrape').oninput = (e) => {
      garment().drape = parseFloat(e.target.value);
      save();
      renderDrape();
      renderStage();
    };
    $('drapePresets').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      garment().drape = parseFloat(btn.dataset.drape);
      save();
      renderDrape();
      renderStage();
    });
    $('garmentStretch').oninput = (e) => {
      garment().stretch = Math.max(0, parseFloat(e.target.value) || 0);
      save();
      renderStage();
    };
    const newGarment = (type) => {
      const sizes = ['XS', 'S', 'M', 'L', 'XL'];
      const g = { id: uid('g'), name: type === 'pants' ? 'New bottoms' : 'New top', type, intent: 'regular', stretch: 0, drape: 0.5, sizes, spec: {}, photo: null };
      // Start from the matching sample's grading so the drawing isn't empty.
      const base = window.FitSamples.garments.find((x) => x.type === type && x.intent === 'regular');
      for (const p of E.POMS[type]) {
        g.spec[p.key] = {};
        for (const s of sizes) g.spec[p.key][s] = base && base.spec[p.key] ? base.spec[p.key][s] ?? null : null;
      }
      state.garments.push(g);
      state.garmentId = g.id;
      state.size = 'M';
      save();
      renderGarmentPanel();
      renderStage();
      toast('Created from a template grade — overwrite with your own spec.');
    };
    $('garmentNewTop').onclick = () => newGarment('top');
    $('garmentNewPants').onclick = () => newGarment('pants');
    $('garmentDup').onclick = () => {
      const g = clone(garment());
      g.id = uid('g');
      g.name += ' (copy)';
      state.garments.push(g);
      state.garmentId = g.id;
      save();
      renderGarmentPanel();
      renderStage();
    };
    $('garmentDel').onclick = async () => {
      if (state.garments.length <= 1) return toast('Keep at least one garment');
      if (!(await askConfirm(`Delete garment "${garment().name}"?`))) return;
      state.garments = state.garments.filter((g) => g.id !== state.garmentId);
      state.garmentId = state.garments[0].id;
      save();
      renderGarmentPanel();
      renderStage();
    };
    $('sizeChips').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      state.size = btn.dataset.size;
      save();
      renderSpecTable();
      renderStage();
    });
    $('report').addEventListener('click', (e) => {
      const tr = e.target.closest('tr');
      if (!tr) return;
      if (tr.dataset.pickSize) {
        state.size = tr.dataset.pickSize;
        renderSpecTable();
      } else if (tr.dataset.pickBody) {
        state.bodyId = tr.dataset.pickBody;
        renderBodyPanel();
      } else return;
      save();
      renderStage();
    });

    // spec table edits
    $('specTable').addEventListener('input', (e) => {
      const t = e.target;
      const g = garment();
      if (t.dataset.pom) {
        g.spec[t.dataset.pom] = g.spec[t.dataset.pom] || {};
        g.spec[t.dataset.pom][t.dataset.size] = fromDisp(t.value);
        save();
        renderStage();
      }
    });
    $('specTable').addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.sizeRename == null) return;
      const g = garment();
      const i = +t.dataset.sizeRename;
      const old = g.sizes[i];
      const nu = t.value.trim();
      if (!nu || (nu !== old && g.sizes.includes(nu))) {
        toast('Size names must be unique');
        t.value = old;
        return;
      }
      g.sizes[i] = nu;
      for (const k of Object.keys(g.spec)) {
        if (old in g.spec[k]) {
          g.spec[k][nu] = g.spec[k][old];
          if (nu !== old) delete g.spec[k][old];
        }
      }
      if (state.size === old) state.size = nu;
      if (g.photo && g.photo.sample === old) g.photo.sample = nu;
      save();
      renderGarmentPanel();
      renderStage();
    });
    $('specTable').addEventListener('click', async (e) => {
      const i = e.target.dataset.sizeDel;
      if (i == null) return;
      const g = garment();
      if (g.sizes.length <= 1) return toast('Keep at least one size');
      const s = g.sizes[+i];
      if (!(await askConfirm(`Remove size ${s}?`))) return;
      g.sizes.splice(+i, 1);
      for (const k of Object.keys(g.spec)) delete g.spec[k][s];
      save();
      renderGarmentPanel();
      renderStage();
    });
    $('sizeAdd').onclick = () => {
      const g = garment();
      const last = g.sizes[g.sizes.length - 1];
      const prev = g.sizes[g.sizes.length - 2];
      let name = 'New';
      let n = 1;
      while (g.sizes.includes(name)) name = 'New' + ++n;
      g.sizes.push(name);
      // Continue the last grade increment
      for (const k of Object.keys(g.spec)) {
        const a = g.spec[k][last];
        const b = prev != null ? g.spec[k][prev] : null;
        g.spec[k][name] = a == null ? null : b == null ? a : round(a + (a - b), 2);
      }
      save();
      renderGarmentPanel();
      renderStage();
      toast('Added a size using the last grade step — rename it in the table header.');
    };

    // CSV
    $('csvImport').onclick = () => $('csvFile').click();
    $('csvFile').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      importSpecText(await f.text());
      e.target.value = '';
    };
    $('csvPaste').onclick = () => {
      $('pasteText').value = '';
      $('pasteDlg').returnValue = '';
      $('pasteDlg').showModal();
    };
    $('pasteDlg').onclose = () => {
      if ($('pasteDlg').returnValue === 'ok') importSpecText($('pasteText').value);
    };
    $('csvExport').onclick = () => {
      const g = garment();
      download(`${g.name.replace(/[^\w-]+/g, '_')}_spec_${unit()}.csv`, IO.toCsv(g, E.POMS[g.type], factor()), 'text/csv');
    };

    // garment photo
    $('garmentPhotoBox').addEventListener('click', (e) => {
      const act = e.target.dataset.act;
      if (!act) return;
      if (act === 'g-upload' || act === 'g-replace') $('garmentFile').click();
      if (act === 'g-calib') calibrateGarment();
      if (act === 'g-remove') {
        garment().photo = null;
        save();
        renderGarmentPhotoBox();
        renderStage();
      }
    });
    $('garmentPhotoBox').addEventListener('change', async (e) => {
      if (e.target.id !== 'garmentFile' || !e.target.files[0]) return;
      try {
        const img = await readImage(e.target.files[0]);
        garment().photo = { src: img.src, w: img.w, h: img.h, opacity: 0.95, tol: 0, sample: state.size };
        save();
        renderGarmentPhotoBox();
        calibrateGarment();
      } catch (err) {
        toast(err.message);
      }
    });
    let bgTimer;
    $('garmentPhotoBox').addEventListener('input', (e) => {
      const k = e.target.dataset.gphoto;
      if (!k) return;
      const p = garment().photo;
      const v = parseFloat(e.target.value);
      if (k === 'opacity') {
        p.opacity = v;
        save();
        renderStage();
      } else if (k === 'tol') {
        p.tol = v;
        clearTimeout(bgTimer);
        bgTimer = setTimeout(async () => {
          p.processed = v ? await removeBackground(p.src, v) : null;
          save();
          const th = $('garmentPhotoBox').querySelector('img.thumb');
          if (th) th.src = p.processed || p.src;
          renderStage();
        }, 200);
      }
    });

    // export / import / png
    $('btnExport').onclick = () => download('fit-visualiser.json', JSON.stringify(state, null, 1), 'application/json');
    $('btnImport').onclick = () => $('importFile').click();
    $('importFile').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const s = JSON.parse(await f.text());
        if (!s.bodies || !s.garments) throw new Error('Not a Fit Visualiser file');
        state = s;
        save();
        renderAll();
        toast('Imported');
      } catch (err) {
        toast('Import failed: ' + err.message);
      }
      e.target.value = '';
    };
    $('btnPng').onclick = downloadPng;
  }

  async function importSpecText(text) {
    const g = garment();
    try {
      const r = IO.parseSpec(text, g.type, factor());
      if (!r.matched.length) throw new Error('No rows matched a known point of measure.');
      if (!(await askConfirm(`Replace the grading of "${g.name}" with ${r.sizes.length} sizes (${r.sizes.join(', ')}) and ${r.matched.length} measurements?${r.unmatched.length ? `\n\nIgnored rows: ${r.unmatched.join(', ')}` : ''}`))) return;
      g.sizes = r.sizes;
      g.spec = {};
      for (const p of E.POMS[g.type]) {
        g.spec[p.key] = r.spec[p.key] || Object.fromEntries(r.sizes.map((s) => [s, null]));
      }
      ensureSize();
      save();
      renderGarmentPanel();
      renderStage();
      toast(`Imported ${r.matched.length} measurements`);
    } catch (err) {
      toast('Import failed: ' + err.message, 5000);
    }
  }

  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function downloadPng() {
    if (state.view === '3d') {
      if (!window.FitViewer3D) return;
      window.FitViewer3D.toBlob((b) => b && download(`fit_${garment().name}_${state.size}_3d.png`.replace(/[^\w.-]+/g, '_'), b));
      return;
    }
    const svg = $('stage').querySelector('svg');
    if (!svg) return;
    const vb = svg.viewBox.baseVal;
    const scale = 12; // px per cm
    const w = Math.round(vb.width * scale);
    const h = Math.round(vb.height * scale);
    const xml = new XMLSerializer().serializeToString(svg).replace('<svg ', `<svg width="${w}" height="${h}" `);
    const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    cv.toBlob((b) => download(`fit_${garment().name}_${state.size}_${state.view}.png`.replace(/[^\w.-]+/g, '_'), b), 'image/png');
  }

  function syncTabs() {
    for (const b of $('viewTabs').querySelectorAll('button')) b.classList.toggle('active', b.dataset.view === state.view);
  }

  function renderAll() {
    $('units').value = state.units;
    $('display').value = state.display;
    $('showLabels').checked = state.showLabels;
    syncTabs();
    renderStatusLegend();
    renderBodyPanel();
    renderGarmentPanel();
    renderStage();
  }

  bind();
  renderAll();
})();
