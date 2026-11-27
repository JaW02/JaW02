/*
 * 3D viewer: turns FitModel3D meshes into a lit three.js scene with soft
 * shadows, fabric materials and drag-to-rotate controls. Renders on demand.
 */
(function (root) {
  'use strict';
  const M3 = root.FitModel3D;

  let THREE = null;
  let ready = false;
  let renderer, scene, camera, container, canvas, ui;
  let bodyGroup, garmentGroup, ground, keyLight;
  let H = 175;
  const cam = { az: 0.35, el: 0.08, dist: 420, target: null, defaultDist: 420 };
  let autoRotate = false;
  let fitColours = false;
  let dirty = true;
  let rafId = null;
  let onColour = null;
  let onToggleFit = null;
  let lastPhotoKey = null;
  let photoTex = null;
  let weaveTex = null;
  let lastBodyKey = null;

  // ------------------------------------------------------------- setup
  function init(el, handlers) {
    container = el;
    handlers = handlers || {};
    onColour = handlers.onColour;
    onToggleFit = handlers.onToggleFit;
    THREE = root.THREE;
    if (!THREE || !M3) {
      container.innerHTML = '<p class="v3d-msg">3D view could not load (three.js missing).</p>';
      return false;
    }
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      container.innerHTML = '<p class="v3d-msg">Your browser or device does not support WebGL, which the 3D view needs.</p>';
      return false;
    }
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    canvas = renderer.domElement;
    canvas.className = 'v3d-canvas';
    container.appendChild(canvas);

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#F3F0EA');
    camera = new THREE.PerspectiveCamera(26, 1, 10, 6000);

    scene.add(new THREE.HemisphereLight(0xfffaf2, 0xcabfae, 1.25));
    keyLight = new THREE.DirectionalLight(0xfff3e6, 2.3);
    keyLight.position.set(-130, 380, 240);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    const sc = keyLight.shadow.camera;
    sc.left = -120;
    sc.right = 120;
    sc.top = 230;
    sc.bottom = -20;
    sc.near = 50;
    sc.far = 1000;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.6;
    keyLight.shadow.radius = 5;
    scene.add(keyLight);
    scene.add(keyLight.target);
    const fill = new THREE.DirectionalLight(0xe9efff, 0.75);
    fill.position.set(240, 160, 140);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.3);
    rim.position.set(60, 260, -320);
    scene.add(rim);

    ground = new THREE.Mesh(new THREE.CircleGeometry(170, 64), new THREE.ShadowMaterial({ opacity: 0.2 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(75, 64),
      new THREE.MeshBasicMaterial({ color: 0xe8e2d7, transparent: true, opacity: 0.6 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    scene.add(floor);

    bodyGroup = new THREE.Group();
    garmentGroup = new THREE.Group();
    scene.add(bodyGroup, garmentGroup);

    weaveTex = makeWeaveTexture();
    buildUi();
    bindControls();
    new ResizeObserver(resize).observe(container);
    resize();
    ready = true;
    return true;
  }

  function buildUi() {
    ui = document.createElement('div');
    ui.className = 'v3d-ui';
    ui.innerHTML = `
      <div class="v3d-group">
        <button data-v="front">Front</button><button data-v="three">¾</button><button data-v="side">Side</button><button data-v="back">Back</button>
      </div>
      <div class="v3d-group">
        <button data-act="spin" aria-pressed="false" title="Turn the model slowly">⟳ Rotate</button>
        <button data-act="fit" aria-pressed="false" title="Colour the garment by fit">Fit colours</button>
        <label class="v3d-colour" title="Garment colour"><input type="color" data-act="colour"><span>Colour</span></label>
      </div>`;
    container.appendChild(ui);
    const hint = document.createElement('div');
    hint.className = 'v3d-hint';
    hint.textContent = 'Drag to rotate · scroll or pinch to zoom · double-click to reset';
    container.appendChild(hint);
    ui.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.v) setView(b.dataset.v);
      if (b.dataset.act === 'spin') {
        autoRotate = !autoRotate;
        b.setAttribute('aria-pressed', autoRotate);
        kick();
      }
      if (b.dataset.act === 'fit') {
        fitColours = !fitColours;
        b.setAttribute('aria-pressed', fitColours);
        if (onToggleFit) onToggleFit(fitColours);
      }
    });
    ui.querySelector('[data-act=colour]').addEventListener('input', (e) => onColour && onColour(e.target.value));
  }

  function setView(v) {
    const views = { front: [0, 0.06], three: [0.62, 0.1], side: [Math.PI / 2, 0.06], back: [Math.PI, 0.08] };
    const [az, el] = views[v] || views.front;
    animateTo(az, el, cam.defaultDist);
  }

  function animateTo(az, el, dist) {
    const from = { ...cam };
    // shortest way round
    let dAz = ((az - from.az) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const t0 = performance.now();
    const dur = 450;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      cam.az = from.az + dAz * e;
      cam.el = from.el + (el - from.el) * e;
      cam.dist = from.dist + (dist - from.dist) * e;
      dirty = true;
      render();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function bindControls() {
    const pts = new Map();
    let pinch0 = 0;
    let dist0 = 0;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        dist0 = cam.dist;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        cam.az -= dx * 0.009;
        cam.el = Math.max(-0.25, Math.min(1.0, cam.el + dy * 0.006));
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0) cam.dist = clampDist((dist0 * pinch0) / dd);
      }
      dirty = true;
      kick();
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      pinch0 = 0;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        cam.dist = clampDist(cam.dist * Math.pow(1.0015, e.deltaY));
        dirty = true;
        kick();
      },
      { passive: false }
    );
    canvas.addEventListener('dblclick', () => animateTo(0.35, 0.08, cam.defaultDist));
    canvas.style.touchAction = 'none';
  }
  const clampDist = (d) => Math.max(cam.defaultDist * 0.25, Math.min(cam.defaultDist * 1.8, d));

  function resize() {
    if (!renderer) return;
    const w = Math.max(10, container.clientWidth);
    const h = Math.max(10, container.clientHeight);
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    camera.aspect = w / h;
    fitCamera();
    camera.updateProjectionMatrix();
    dirty = true;
    render();
  }

  function fitCamera() {
    const vfov = (camera.fov * Math.PI) / 180;
    // on narrow screens the toolbar takes the top: leave room above the head
    const narrow = container.clientWidth < 560;
    const needH = H * (narrow ? 1.34 : 1.12);
    const needW = 110;
    const dH = needH / 2 / Math.tan(vfov / 2);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dW = needW / 2 / Math.tan(hfov / 2);
    const d = Math.max(dH, dW);
    if (Math.abs(cam.dist - cam.defaultDist) < 1 || !cam.target) cam.dist = d;
    cam.defaultDist = d;
    cam.target = new THREE.Vector3(0, H * (narrow ? 0.585 : 0.5), 0);
  }

  function kick() {
    if (rafId) return;
    const loop = () => {
      rafId = null;
      if (autoRotate) {
        cam.az += 0.006;
        dirty = true;
      }
      render();
      if (autoRotate) rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  function render() {
    if (!ready || !dirty) return;
    const t = cam.target;
    const ce = Math.cos(cam.el);
    camera.position.set(t.x + cam.dist * ce * Math.sin(cam.az), t.y + cam.dist * Math.sin(cam.el), t.z + cam.dist * ce * Math.cos(cam.az));
    camera.lookAt(t);
    renderer.render(scene, camera);
    dirty = false;
  }

  // ---------------------------------------------------------- textures
  /** Fine knit/weave normal map (procedural), repeated every 1.5 cm via uv1. */
  function makeWeaveTexture() {
    const n = 64;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(n, n);
    const h = (x, y) => 0.5 + 0.25 * Math.sin((x / n) * Math.PI * 8) * Math.cos((y / n) * Math.PI * 4) + 0.15 * Math.sin(((x + y) / n) * Math.PI * 8);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = h(x + 1, y) - h(x - 1, y);
        const dy = h(x, y + 1) - h(x, y - 1);
        const nz = 1;
        const l = Math.hypot(dx * 2, dy * 2, nz);
        const i = (y * n + x) * 4;
        img.data[i] = ((-dx * 2) / l * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((-dy * 2) / l * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / 1.2, 1 / 1.2);
    tex.channel = 1;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  /**
   * Garment photo → texture with a base-colour border; returns the texture and
   * UV mappers for the planar front projection used by FitModel3D.
   */
  function photoTexture(p) {
    const key = p.href + '|' + p.x + '|' + p.y + '|' + p.w + '|' + p.h;
    if (key === lastPhotoKey && photoTex) return photoTex;
    lastPhotoKey = key;
    const img = new Image();
    const pad = 6;
    const cv = document.createElement('canvas');
    const res = { tex: null, map: null, base: '#8a7f78', loaded: false };
    img.onload = () => {
      cv.width = img.width + pad * 2;
      cv.height = img.height + pad * 2;
      const ctx = cv.getContext('2d');
      // base colour = average of the solid garment pixels in the middle of the photo
      const tmp = document.createElement('canvas');
      tmp.width = img.width;
      tmp.height = img.height;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(img, 0, 0);
      const d = tctx.getImageData(Math.floor(img.width * 0.3), Math.floor(img.height * 0.35), Math.max(1, Math.floor(img.width * 0.4)), Math.max(1, Math.floor(img.height * 0.4))).data;
      let r = 0, g = 0, b = 0, c = 0;
      for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; c++; }
      if (c) res.base = `rgb(${Math.round(r / c)},${Math.round(g / c)},${Math.round(b / c)})`;
      ctx.fillStyle = res.base;
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, pad, pad);
      res.tex = new THREE.CanvasTexture(cv);
      res.tex.colorSpace = THREE.SRGBColorSpace;
      res.tex.anisotropy = 4;
      res.loaded = true;
      if (res.onload) res.onload();
    };
    img.src = p.href;
    res.map = (W, Hh) => ({
      u: (x) => (pad + ((x - p.x) / p.w) * W) / (W + pad * 2),
      v: (yy) => 1 - (pad + ((yy - p.y) / p.h) * Hh) / (Hh + pad * 2),
      padU: 2 / (W + pad * 2),
      padV: 1 - 2 / (Hh + pad * 2),
    });
    res.img = img;
    photoTex = res;
    return res;
  }

  // ------------------------------------------------------------ meshes
  function toGeometry(m, withExtras) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
    if (withExtras) {
      if (m.uvs.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
      if (m.uv1.length) g.setAttribute('uv1', new THREE.Float32BufferAttribute(m.uv1, 2));
      if (m.colors.length) g.setAttribute('color', new THREE.Float32BufferAttribute(m.colors, 3));
    }
    g.setIndex(m.indices);
    g.computeVertexNormals();
    return g;
  }

  function clearGroup(gr) {
    for (const o of [...gr.children]) {
      gr.remove(o);
      o.geometry && o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    }
  }

  const hexToRgb = (hex) => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
  };

  /**
   * params: { B, tone:{skin,hair,human}, look, geom (or null), garment, statusColor,
   *           photo:{href,x,y,w,h} | null, colour, fit:boolean }
   */
  function update(params) {
    if (!ready) return;
    H = params.B.H;
    fitCamera();
    camera.updateProjectionMatrix();
    const tone = params.tone;

    // body (rebuilt only when the body or its look changes)
    const human = tone.human;
    const bodyKey = JSON.stringify([params.B.m, params.B.figure, tone, params.look && params.look.features]);
    if (bodyKey !== lastBodyKey) {
      lastBodyKey = bodyKey;
      clearGroup(bodyGroup);
      const look = { features: params.look ? params.look.features !== false : true, hair: human ? tone.hair : null };
      const bm = M3.buildBody(params.B, human ? look : { features: false });
      const skinMat = new THREE.MeshPhysicalMaterial({
        color: tone.skin,
        roughness: human ? 0.58 : 0.32,
        metalness: 0,
        sheen: human ? 0.35 : 0,
        sheenColor: new THREE.Color('#ffe8d8'),
        sheenRoughness: 0.55,
        clearcoat: human ? 0 : 0.35,
        clearcoatRoughness: 0.45,
      });
      const skin = new THREE.Mesh(toGeometry(bm.skin), skinMat);
      skin.castShadow = skin.receiveShadow = true;
      bodyGroup.add(skin);
      if (bm.hair) {
        const hair = new THREE.Mesh(toGeometry(bm.hair), new THREE.MeshStandardMaterial({ color: tone.hair, roughness: 0.75, side: THREE.DoubleSide }));
        hair.castShadow = true;
        bodyGroup.add(hair);
      }
    }

    // garment
    clearGroup(garmentGroup);
    fitColours = !!params.fit;
    const fitBtn = ui.querySelector('[data-act=fit]');
    fitBtn.setAttribute('aria-pressed', fitColours);
    fitBtn.disabled = !params.geom;
    const colIn = ui.querySelector('[data-act=colour]');
    if (params.colour && colIn.value !== params.colour.toLowerCase()) colIn.value = params.colour.toLowerCase();
    if (params.geom) {
      const geom = params.geom;
      const stops = fitStops(params.B, geom, params.statusColor);
      let photo = null;
      let pt = null;
      if (params.photo && !fitColours) {
        pt = photoTexture(params.photo);
        if (pt.loaded) photo = pt.map(pt.tex.image.width - 12, pt.tex.image.height - 12);
        else pt.onload = () => update(params);
      }
      const opts = { ...stops, photo };
      const gm = M3.buildGarment(params.B, geom, opts);
      const d = geom.g3d.drape;
      const baseColour = new THREE.Color(params.colour || '#5B4F4B');
      const sheenCol = baseColour.clone().lerp(new THREE.Color('#ffffff'), 0.45);
      const mat = new THREE.MeshPhysicalMaterial({
        color: fitColours ? 0xffffff : photo ? 0xffffff : baseColour,
        map: photo && pt ? pt.tex : null,
        vertexColors: fitColours,
        roughness: 0.92 - d * 0.2,
        metalness: 0,
        sheen: 0.9 - d * 0.55,
        sheenRoughness: 0.55,
        sheenColor: sheenCol,
        normalMap: weaveTex,
        normalScale: new THREE.Vector2(0.35, 0.35),
        side: THREE.DoubleSide,
      });
      const fab = new THREE.Mesh(toGeometry(gm.fabric, true), mat);
      fab.castShadow = fab.receiveShadow = true;
      garmentGroup.add(fab);
      if (gm.band) {
        const waistCol = stops.seatStops && stops.seatStops.length ? new THREE.Color().setRGB(...stops.seatStops[0][1]) : baseColour;
        const bandMat = new THREE.MeshPhysicalMaterial({
          color: (fitColours ? waistCol : baseColour).clone().multiplyScalar(0.78),
          roughness: 0.8,
          sheen: 0.4,
          side: THREE.DoubleSide,
        });
        const band = new THREE.Mesh(toGeometry(gm.band), bandMat);
        band.castShadow = true;
        garmentGroup.add(band);
      }
    }
    dirty = true;
    render();
  }

  /** Fit-colour stops along the garment from its metric lines. */
  function fitStops(B, geom, statusColor) {
    const col = (key) => {
      const m = geom.metrics.find((x) => x.key === key);
      if (!m) return null;
      return hexToRgb(m.status === 'info' || m.status === 'warn' ? statusColor.info : statusColor[m.status]);
    };
    const line = (key) => geom.lines.find((l) => l.key === key);
    const stopsFrom = (pairs) => pairs.filter((p) => p[1]).sort((a, b) => a[0] - b[0]);
    if (geom.type === 'pants') {
      const g = geom.g3d;
      const seat = stopsFrom([[line('waist') ? line('waist').a.y : g.wbY, col('waist')], [line('hip') ? line('hip').a.y : g.hipYG, col('hip')]]);
      const om = geom.metrics.find((x) => x.key === 'opening');
      const hemCol = om && (om.status === 'tight' || om.status === 'snug') ? col('opening') : col('knee');
      const legs = stopsFrom([[g.crotchG - 3, col('hip')], [g.thighY, col('thigh')], [g.kneeY, col('knee')], [g.hemDraw, hemCol]]);
      return { seatStops: seat, legStops: legs };
    }
    const g = geom.g3d;
    const torso = stopsFrom([
      [B.y.hps, col('shoulder')],
      [line('chest') ? line('chest').a.y : g.gArmY, col('chest')],
      [line('waist') ? line('waist').a.y : null, col('waist')],
      [g.hemY, col('hem')],
    ].filter((p) => p[0] != null));
    let sleeve = null;
    if (g.sleeve) sleeve = stopsFrom([[g.sleeve.tP, col('shoulder')], [g.sleeve.tB, col('bicep')], [g.sleeve.tEnd, col('opening')]]);
    return { torsoStops: torso, sleeveStops: sleeve };
  }

  function toBlob(cb) {
    if (!ready) return cb(null);
    dirty = true;
    render();
    canvas.toBlob(cb, 'image/png');
  }

  function onShow() {
    if (!ready) return;
    resize();
  }

  root.FitViewer3D = { init, update, toBlob, onShow, isReady: () => ready };
})(typeof globalThis !== 'undefined' ? globalThis : this);
