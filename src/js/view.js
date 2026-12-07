import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { buildChunk } from './mesher.js';
import { DEFAULT_ENV, lightDir } from './model.js';

const BG = 0x16171a;
const MAX_GLOW_LIGHTS = 8; // point lights placed on clusters of glowing voxels
const HEMI = 1.9, SUN = 1.6;
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export class View {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BG);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.15;
    this.controls.mouseButtons = { LEFT: -1, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.invalidate());

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x50505a, HEMI);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, SUN);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Voxel material: vertex colors plus a per-vertex "glow" that makes a color
    // emit light (its own color, unaffected by shading).
    this.glowScale = { value: 1 };
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uGlowScale = this.glowScale;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
        .replace('#include <color_vertex>', '#include <color_vertex>\nvGlow = glow;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uGlowScale;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowScale;
          diffuseColor.rgb *= 1.0 - 0.75 * clamp(vGlow * 2.0, 0.0, 1.0);`);
    };

    this.group = new THREE.Group(); // model space: voxel (x,y,z) occupies [x,x+1]
    this.scene.add(this.group);
    this.meshes = new Map();

    this.glowLights = [];
    for (let i = 0; i < MAX_GLOW_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 0, 2);
      this.glowLights.push(l);
      this.group.add(l);
    }
    this.lightsDirty = true;
    this.lightsAt = 0;

    // placed lights: id → { light, marker, dot, ring, pick }
    this.userLights = new Map();
    this.selectedLight = null;
    this.onLightSelect = () => {};
    this.markers = new THREE.Group();
    this.markers.visible = false;
    this.group.add(this.markers);
    this.markerGeo = new THREE.SphereGeometry(0.32, 16, 10);
    this.markerRingGeo = new THREE.TorusGeometry(0.62, 0.05, 6, 32);
    this.markerPickGeo = new THREE.SphereGeometry(0.9, 8, 6);
    this.env = { ...DEFAULT_ENV };

    // render mode post-processing (bloom); antialiased HDR target
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.55, 1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // helpers live in model space too
    this.helpers = new THREE.Group();
    this.group.add(this.helpers);

    this.hover = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false })
    );
    this.hover.renderOrder = 10;
    this.hover.visible = false;
    this.group.add(this.hover);

    this.previewMat = new THREE.MeshBasicMaterial({ color: 0x8fa8ff, transparent: true, opacity: 0.35, depthWrite: false });
    this.previewBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.previewMat);
    this.previewBox.visible = false;
    this.previewBox.renderOrder = 9;
    this.group.add(this.previewBox);
    this.previewEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xc9d4ff, transparent: true, opacity: 0.9, depthTest: false })
    );
    this.previewEdges.visible = false;
    this.previewEdges.renderOrder = 11;
    this.group.add(this.previewEdges);

    this.selectionBox = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.35, depthTest: false })
    );
    this.selectionBox.visible = false;
    this.selectionBox.renderOrder = 12;
    this.group.add(this.selectionBox);

    this.buildGizmo();

    this.marquee = document.createElement('div');
    this.marquee.className = 'marquee';
    document.body.appendChild(this.marquee);

    this.maxSel = 60000;
    this.selCells = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.04, 1.04, 1.04),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.22, depthWrite: false }),
      this.maxSel
    );
    this.selCells.count = 0;
    this.selCells.frustumCulled = false;
    this.selCells.renderOrder = 8;
    this.group.add(this.selCells);

    this.maxCells = 2048;
    this.previewCells = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.previewMat, this.maxCells);
    this.previewCells.count = 0;
    this.previewCells.renderOrder = 9;
    this.previewCells.frustumCulled = false;
    this.group.add(this.previewCells);

    this.shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.receiveShadow = true;
    this.shadowFloor.visible = false;
    this.group.add(this.shadowFloor);

    this.paletteLinear = new Float32Array(256 * 3);
    this.renderMode = false;
    this.gridVisible = true;
    this.needsRender = true;
    this.model = null;
    this.mirrorPlanes = [];

    this.raycaster = new THREE.Raycaster();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  invalidate() { this.needsRender = true; }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  setModel(model) {
    this.model = model;
    for (const m of this.meshes.values()) { m.geometry.dispose(); this.group.remove(m); }
    this.meshes.clear();
    const [sx, sy, sz] = model.size;
    this.group.position.set(-sx / 2, 0, -sz / 2);
    this.buildGrid();
    this.updatePalette();
    this.setMirror({ x: false, y: false, z: false });
    this.fitShadow();
    this.resetCamera();
    model.markAllDirty();
    model.on('palette', () => { this.updatePalette(); this.lightsDirty = true; });
    model.on('remesh', () => this.invalidate());
    model.on('change', () => { this.lightsDirty = true; });
    model.on('env', () => this.setEnv(model.env));
    model.on('lights', () => this.syncLights());
    this.setEnv(model.env);
    this.syncLights(); // also drops the selected light of the previous model
  }

  // ---- lighting environment --------------------------------------------
  setEnv(env) {
    this.env = { ...env };
    this.applyLighting();
  }

  // Edit mode keeps the usual bright lighting; render mode uses the environment.
  applyLighting() {
    const r = this.renderMode, e = this.env;
    const light = r ? 0.03 + 0.97 * e.light : 1;
    this.hemi.intensity = HEMI * light;
    this.sun.intensity = SUN * light;
    this.scene.background = new THREE.Color(r ? e.bg : BG);
    // emission stays bright relative to the scene light, so it always blooms
    this.glowScale.value = r ? 2.6 + 4.4 * light : 1;
    this.bloom.strength = e.bloom * 1.6;
    this.bloom.threshold = Math.max(0.85, (HEMI + SUN) * light * 0.95);
    this.lightsDirty = true;
    this.invalidate();
  }

  // Group glowing voxels into a few clusters and put a point light on each.
  updateGlowLights() {
    this.lightsDirty = false;
    this.lightsAt = performance.now();
    const M = this.model;
    const lights = this.glowLights;
    const on = this.renderMode && M;
    const buckets = new Map();
    if (on) {
      const glow = M.glow;
      let any = false;
      for (let i = 1; i < M.palette.length; i++) if (glow[i] > 0) { any = true; break; }
      if (any) {
        const B = 6;
        for (const L of M.renderLayers) {
          if (!L.visible) continue;
          L.forEach((x, y, z, v) => {
            const g = glow[v];
            if (!g || M.getComposite(x, y, z) !== v) return;
            // open faces: the light goes out that way (hidden voxels emit nothing)
            let nx = 0, ny = 0, nz = 0, open = 0;
            for (const [dx, dy, dz] of DIRS) {
              if (M.inBounds(x + dx, y + dy, z + dz) && M.getComposite(x + dx, y + dy, z + dz)) continue;
              nx += dx; ny += dy; nz += dz; open++;
            }
            if (!open) return;
            const k = ((x / B) | 0) | (((y / B) | 0) << 7) | (((z / B) | 0) << 14);
            let b = buckets.get(k);
            if (!b) buckets.set(k, (b = { w: 0, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, nx: 0, ny: 0, nz: 0 }));
            const c = this.paletteLinear;
            b.w += g; b.x += (x + 0.5) * g; b.y += (y + 0.5) * g; b.z += (z + 0.5) * g;
            b.nx += nx * g; b.ny += ny * g; b.nz += nz * g;
            b.r += c[v * 3] * g; b.g += c[v * 3 + 1] * g; b.b += c[v * 3 + 2] * g;
          });
        }
      }
    }
    // merge buckets into at most MAX_GLOW_LIGHTS clusters, biggest first
    const clusters = [];
    const R2 = 10 * 10;
    for (const b of [...buckets.values()].sort((a, c) => c.w - a.w)) {
      const p = [b.x / b.w, b.y / b.w, b.z / b.w];
      let best = null, bd = Infinity;
      for (const c of clusters) {
        const d = (c.x / c.w - p[0]) ** 2 + (c.y / c.w - p[1]) ** 2 + (c.z / c.w - p[2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      if (best && (bd < R2 || clusters.length >= MAX_GLOW_LIGHTS)) {
        for (const k of Object.keys(b)) best[k] += b[k];
      } else clusters.push({ ...b });
    }
    lights.forEach((l, i) => {
      const c = clusters[i];
      if (!c) { l.intensity = 0; return; } // kept in the scene: no shader recompiles
      // a little off the glowing surface, so it lights what is in front of it
      const n = Math.hypot(c.nx, c.ny, c.nz);
      const off = n > 1e-6 ? 1.2 / n : 0;
      l.position.set(c.x / c.w + c.nx * off, c.y / c.w + c.ny * off, c.z / c.w + c.nz * off);
      const m = Math.max(c.r, c.g, c.b) || 1;
      l.color.setRGB(c.r / m, c.g / m, c.b / m);
      l.intensity = 5 * Math.pow(c.w, 0.65);
      l.distance = 6 + 5 * Math.sqrt(c.w);
    });
    this.invalidate();
  }

  updatePalette() {
    const c = new THREE.Color();
    const pal = this.model.palette;
    for (let i = 1; i < pal.length; i++) {
      c.setHex(pal[i]);
      this.paletteLinear[i * 3] = c.r;
      this.paletteLinear[i * 3 + 1] = c.g;
      this.paletteLinear[i * 3 + 2] = c.b;
    }
  }

  buildGrid() {
    this.helpers.clear();
    const [sx, sy, sz] = this.model.size;
    const pts = [];
    for (let x = 0; x <= sx; x++) pts.push(x, 0, 0, x, 0, sz);
    for (let z = 0; z <= sz; z++) pts.push(0, 0, z, sx, 0, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2c2f36 }));
    this.helpers.add(grid);

    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz)),
      new THREE.LineBasicMaterial({ color: 0x3a3e47, transparent: true, opacity: 0.6 })
    );
    box.position.set(sx / 2, sy / 2, sz / 2);
    this.helpers.add(box);
    this.helpers.visible = this.gridVisible;

    const m = Math.max(sx, sz) * 4;
    this.shadowFloor.scale.set(m, m, 1);
    this.shadowFloor.position.set(sx / 2, -0.001, sz / 2);
  }

  fitShadow() {
    const [sx, sy, sz] = this.model.size;
    const r = Math.max(sx, sy, sz) * 1.2;
    const cam = this.sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 0.5; cam.far = r * 6;
    cam.updateProjectionMatrix();
    this.sun.position.set(r * 0.8, r * 2, r * 1.2);
    this.sun.target.position.set(0, sy * 0.3, 0);
  }

  resetCamera() {
    const [sx, sy, sz] = this.model.size;
    const d = Math.max(sx, sy, sz) * 1.9;
    this.controls.target.set(0, sy * 0.3, 0);
    this.camera.position.set(d * 0.75, d * 0.65, d);
    this.camera.far = d * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }

  setGridVisible(v) {
    this.gridVisible = v;
    this.helpers.visible = v;
    this.invalidate();
  }

  setRenderMode(on) {
    this.renderMode = on;
    this.renderer.shadowMap.enabled = on;
    this.sun.castShadow = on;
    this.shadowFloor.visible = on;
    for (const m of this.meshes.values()) { m.castShadow = on; m.receiveShadow = on; }
    this.material.needsUpdate = true;
    this.shadowFloor.material.needsUpdate = true;
    this.renderer.toneMapping = on ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.syncLights();
    this.applyLighting();
  }

  setMirror(m) {
    for (const p of this.mirrorPlanes) { p.geometry.dispose(); this.group.remove(p); }
    this.mirrorPlanes = [];
    if (!this.model) return;
    const [sx, sy, sz] = this.model.size;
    const mat = new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    const add = (w, h, pos, rot) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      p.position.set(...pos);
      p.rotation.set(...rot);
      this.group.add(p);
      this.mirrorPlanes.push(p);
    };
    if (m.x) add(sz, sy, [sx / 2, sy / 2, sz / 2], [0, Math.PI / 2, 0]);
    if (m.y) add(sx, sz, [sx / 2, sy / 2, sz / 2], [-Math.PI / 2, 0, 0]);
    if (m.z) add(sx, sy, [sx / 2, sy / 2, sz / 2], [0, 0, 0]);
    this.invalidate();
  }

  // ---- picking ---------------------------------------------------------
  getRay(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    const o = this.raycaster.ray.origin.clone().sub(this.group.position);
    const d = this.raycaster.ray.direction.clone();
    return { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] };
  }

  // size: brush width (n×n on the plane perpendicular to axis)
  setHover(cell, erase = false, size = 1, axis = 1) {
    if (!cell) { if (this.hover.visible) { this.hover.visible = false; this.invalidate(); } return; }
    this.hover.visible = true;
    this.hover.material.color.setHex(erase ? 0xff6b6b : 0xffffff);
    const scale = [size, size, size];
    scale[axis] = 1;
    const shift = size > 1 ? (-Math.floor((size - 1) / 2) + (size - 1) / 2) : 0;
    const pos = cell.map((v, a) => v + 0.5 + (a === axis ? 0 : shift));
    this.hover.scale.set(...scale);
    this.hover.position.set(...pos);
    this.invalidate();
  }

  showSelection(min, max) {
    const s = this.selectionBox;
    s.visible = !!min;
    if (!min && this.gizmoOwner !== 'sel') { this.invalidate(); return; } // gizmo belongs to a light
    this.gizmo.visible = !!min;
    this.gizmoOwner = min ? 'sel' : null;
    this.setGizmoRotate(true);
    if (min) {
      const sz = [0, 1, 2].map((a) => max[a] - min[a] + 1);
      s.scale.set(sz[0] + 0.06, sz[1] + 0.06, sz[2] + 0.06);
      s.position.set(min[0] + sz[0] / 2, min[1] + sz[1] / 2, min[2] + sz[2] / 2);
      this.gizmo.position.copy(s.position);
    }
    this.invalidate();
  }

  // cells: array of [x,y,z] to tint as selected (or null)
  showSelectedCells(cells) {
    const m = new THREE.Matrix4();
    const n = Math.min(cells ? cells.length : 0, this.maxSel);
    for (let i = 0; i < n; i++) {
      const c = cells[i];
      m.makeTranslation(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5);
      this.selCells.setMatrixAt(i, m);
    }
    this.selCells.count = n;
    this.selCells.instanceMatrix.needsUpdate = true;
    this.invalidate();
  }

  // s: {x0,y0,x1,y1} in client pixels, or null to hide
  showMarquee(s) {
    const el = this.marquee;
    if (!s) { el.style.display = 'none'; return; }
    Object.assign(el.style, {
      display: 'block',
      left: Math.min(s.x0, s.x1) + 'px',
      top: Math.min(s.y0, s.y1) + 'px',
      width: Math.abs(s.x1 - s.x0) + 'px',
      height: Math.abs(s.y1 - s.y0) + 'px'
    });
  }

  // Packed cells of `layer` whose centers project inside rect (client pixels).
  // Selects through the model, like an x-ray box select.
  cellsInRect(layer, rect) {
    this.camera.updateMatrixWorld();
    this.group.updateMatrixWorld();
    const m = new THREE.Matrix4()
      .multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
      .multiply(this.group.matrixWorld);
    const e = m.elements;
    const r = this.canvas.getBoundingClientRect();
    const out = [];
    layer.forEach((x, y, z) => {
      const px = x + 0.5, py = y + 0.5, pz = z + 0.5;
      const w = e[3] * px + e[7] * py + e[11] * pz + e[15];
      if (w <= 0) return;
      const nx = (e[0] * px + e[4] * py + e[8] * pz + e[12]) / w;
      const ny = (e[1] * px + e[5] * py + e[9] * pz + e[13]) / w;
      const sx = r.left + ((nx + 1) / 2) * r.width;
      const sy = r.top + ((1 - ny) / 2) * r.height;
      if (sx >= rect.left && sx <= rect.right && sy >= rect.top && sy <= rect.bottom) out.push(x | (y << 9) | (z << 18));
    });
    return out;
  }

  // ---- transform gizmo: arrows move along an axis, rings rotate around it ------
  buildGizmo() {
    const COLORS = [0xff5c6c, 0x7ee081, 0x6fa8ff];
    this.gizmo = new THREE.Group();
    this.gizmo.visible = false;
    this.gizmoParts = []; // {mesh, handle:{type, axis}, mat, color}
    this.gizmoPick = [];
    this.gizmoRings = []; // hidden when the gizmo moves a light (move only)
    this.gizmoRotate = true;
    this.gizmoOwner = null; // 'sel' | 'light' | null
    const mat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    // orient a +Y-built object along axis a
    const orient = (obj, a) => {
      if (a === 0) obj.rotation.z = -Math.PI / 2;
      if (a === 2) obj.rotation.x = Math.PI / 2;
    };

    for (let a = 0; a < 3; a++) {
      // arrow (built along +Y, then oriented)
      const arrow = new THREE.Group();
      const m = mat(COLORS[a]);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.86, 8), m);
      shaft.position.y = 0.55;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 14), m);
      head.position.y = 1.06;
      // pick area starts away from the center so clicks there reach the model
      const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 8), pickMat);
      pick.position.y = 0.72;
      arrow.add(shaft, head, pick);
      orient(arrow, a);
      this.gizmo.add(arrow);
      const handle = { type: 'move', axis: a };
      pick.userData.handle = handle;
      this.gizmoPick.push(pick);
      this.gizmoParts.push({ handle, mat: m, color: COLORS[a] });

      // ring (torus lies in XY, i.e. around Z; rotate to the axis)
      const rm = mat(COLORS[a]);
      rm.opacity = 0.6;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.006, 6, 96), rm);
      const ringPick = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 6, 48), pickMat);
      this.gizmoRings.push(ring);
      for (const r of [ring, ringPick]) {
        if (a === 0) r.rotation.y = Math.PI / 2;
        if (a === 1) r.rotation.x = Math.PI / 2;
        this.gizmo.add(r);
      }
      const rhandle = { type: 'rotate', axis: a };
      ringPick.userData.handle = rhandle;
      this.gizmoPick.push(ringPick);
      this.gizmoParts.push({ handle: rhandle, mat: rm, color: COLORS[a] });
    }
    const center = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), mat(0xffd166));
    this.gizmo.add(center);
    this.gizmo.traverse((o) => { o.renderOrder = 30; });
    this.group.add(this.gizmo);
  }

  // Keep the gizmo the same size on screen.
  sizeGizmo() {
    if (!this.gizmo.visible) return;
    const p = new THREE.Vector3();
    this.gizmo.parent.updateMatrixWorld();
    this.gizmo.getWorldPosition(p);
    this.gizmo.scale.setScalar(p.distanceTo(this.camera.position) * 0.11);
    this.gizmo.updateMatrixWorld(true);
  }

  // Returns {type:'move'|'rotate', axis} under the pointer, or null.
  pickGizmo(clientX, clientY) {
    if (!this.gizmo.visible) return null;
    this.getRay(clientX, clientY); // sets up this.raycaster
    this.sizeGizmo();
    // rings seen edge-on cross the center and are hard to use: ignore them
    const center = new THREE.Vector3();
    this.gizmo.getWorldPosition(center);
    const view = center.sub(this.camera.position).normalize().toArray();
    const hits = this.raycaster.intersectObjects(this.gizmoPick, false).filter((h) => {
      const g = h.object.userData.handle;
      if (g.type === 'rotate' && !this.gizmoRotate) return false;
      return g.type !== 'rotate' || Math.abs(view[g.axis]) > 0.3;
    });
    if (!hits.length) return null;
    // prefer arrows over rings when both are hit
    const arrow = hits.find((h) => h.object.userData.handle.type === 'move');
    return (arrow || hits[0]).object.userData.handle;
  }

  highlightGizmo(handle) {
    for (const p of this.gizmoParts) {
      const on = handle && p.handle.type === handle.type && p.handle.axis === handle.axis;
      p.mat.color.setHex(on ? 0xffffff : p.color);
    }
    this.invalidate();
  }

  setGizmoRotate(on) {
    this.gizmoRotate = on;
    for (const r of this.gizmoRings) r.visible = on;
  }

  // ---- placed lights ----------------------------------------------------
  // Each model light gets a three.js light of its type plus a marker (always on
  // top, render mode only) with a line showing where it points.
  makeLight(type) {
    let light;
    if (type === 'spot') {
      light = new THREE.SpotLight(0xffffff, 1, 16, Math.PI / 6, 0.45, 2);
    } else if (type === 'area') {
      if (!this.areaReady) { RectAreaLightUniformsLib.init(); this.areaReady = true; }
      light = new THREE.RectAreaLight(0xffffff, 1, 4, 4); // no shadows
    } else if (type === 'sun') {
      light = new THREE.DirectionalLight(0xffffff, 1);
      light.shadow.mapSize.set(1024, 1024);
    } else {
      light = new THREE.PointLight(0xffffff, 1, 16, 2);
    }
    if (light.shadow) {
      if (type !== 'sun') light.shadow.mapSize.set(512, 512);
      light.shadow.bias = type === 'sun' ? -0.0005 : -0.004;
      light.shadow.normalBias = type === 'sun' ? 0.02 : 0.03;
      light.shadow.camera.near = 0.1;
    }
    if (light.target) this.group.add(light.target);
    this.group.add(light);
    return light;
  }

  disposeLight(light) {
    this.group.remove(light);
    if (light.target) this.group.remove(light.target);
    light.dispose();
  }

  syncLights() {
    const M = this.model;
    const seen = new Set();
    const v = new THREE.Vector3();
    for (const L of M ? M.lights : []) {
      seen.add(L.id);
      let u = this.userLights.get(L.id);
      if (!u) {
        const marker = new THREE.Group();
        const dot = new THREE.Mesh(this.markerGeo, new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true }));
        const ring = new THREE.Mesh(this.markerRingGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 }));
        const pick = new THREE.Mesh(this.markerPickGeo, new THREE.MeshBasicMaterial({ visible: false }));
        const aim = new THREE.Line(
          new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 5], 3)),
          new THREE.LineDashedMaterial({ depthTest: false, depthWrite: false, transparent: true, opacity: 0.8, dashSize: 0.5, gapSize: 0.35 })
        );
        pick.userData.lightId = L.id;
        marker.add(dot, ring, pick, aim);
        marker.traverse((o) => { o.renderOrder = 25; });
        this.markers.add(marker);
        u = { light: null, type: null, marker, dot, ring, pick, aim };
        this.userLights.set(L.id, u);
      }
      if (u.type !== L.type) {
        if (u.light) this.disposeLight(u.light);
        u.light = this.makeLight(L.type);
        u.type = L.type;
      }
      const light = u.light;
      const p = L.pos;
      const d = lightDir(L.pitch, L.yaw);
      const pw = L.power * L.power; // squared so the slider feels even
      light.color.setHex(L.color);
      u.marker.position.set(p[0], p[1], p[2]);
      if (L.type === 'sun') {
        // parallel light from that direction over the whole model
        const [sx, sy, sz] = M.size;
        const r = Math.max(sx, sy, sz) * 1.2;
        light.target.position.set(sx / 2, sy * 0.3, sz / 2);
        light.position.set(sx / 2 - d[0] * r * 2, sy * 0.3 - d[1] * r * 2, sz / 2 - d[2] * r * 2);
        const cam = light.shadow.camera;
        cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.5; cam.far = r * 5;
        cam.updateProjectionMatrix();
        light.intensity = 0.1 + 4.5 * pw;
      } else {
        light.position.set(p[0], p[1], p[2]);
        if (L.type === 'area') {
          light.width = light.height = L.size;
          light.quaternion.setFromUnitVectors(v.set(0, 0, -1), new THREE.Vector3(...d));
          light.intensity = (0.3 + 12 * pw) * (16 / (L.size * L.size)) ** 0.5;
        } else {
          light.distance = L.range;
          light.shadow.camera.far = L.range;
          if (L.type === 'spot') {
            light.angle = (L.angle * Math.PI) / 180;
            light.target.position.set(p[0] + d[0], p[1] + d[1], p[2] + d[2]);
            light.intensity = 0.5 + 60 * pw;
          } else {
            light.intensity = 0.5 + 40 * pw;
          }
        }
      }
      light.castShadow = this.renderMode && L.shadow && L.type !== 'area';
      light.visible = this.renderMode;
      u.dot.material.color.setHex(L.color);
      u.ring.visible = L.id === this.selectedLight;
      // aim line (not for point lights)
      u.aim.visible = L.type !== 'point';
      u.aim.material.color.setHex(L.color);
      u.aim.quaternion.setFromUnitVectors(v.set(0, 0, 1), new THREE.Vector3(...d));
      u.aim.computeLineDistances();
    }
    for (const [id, u] of this.userLights) {
      if (seen.has(id)) continue;
      if (u.light) this.disposeLight(u.light);
      this.markers.remove(u.marker);
      u.dot.material.dispose();
      u.ring.material.dispose();
      u.aim.geometry.dispose();
      u.aim.material.dispose();
      this.userLights.delete(id);
    }
    if (this.selectedLight != null && !seen.has(this.selectedLight)) this.selectLight(null);
    else if (this.gizmoOwner === 'light') this.placeLightGizmo();
    this.markers.visible = this.renderMode;
    this.invalidate();
  }
  selectLight(id) {
    const changed = this.selectedLight !== id;
    this.selectedLight = id;
    if (changed) this.onLightSelect(id);
    for (const [lid, u] of this.userLights) u.ring.visible = lid === id;
    if (id != null) {
      this.gizmoOwner = 'light';
      this.placeLightGizmo();
    } else if (this.gizmoOwner === 'light') {
      this.gizmoOwner = null;
      this.gizmo.visible = false;
      this.setGizmoRotate(true);
    }
    this.invalidate();
  }

  placeLightGizmo() {
    const L = this.model && this.model.getLight(this.selectedLight);
    this.gizmo.visible = !!L && this.renderMode;
    if (!L) return;
    this.gizmo.position.set(...L.pos);
    this.setGizmoRotate(L.type !== 'point'); // rings turn lights that point somewhere
  }

  // Light id under the pointer, or null.
  pickLight(clientX, clientY) {
    if (!this.renderMode || !this.userLights.size) return null;
    this.getRay(clientX, clientY);
    this.sizeMarkers();
    const hits = this.raycaster.intersectObjects([...this.userLights.values()].map((u) => u.pick), false);
    return hits.length ? hits[0].object.userData.lightId : null;
  }

  // Markers keep the same size on screen.
  sizeMarkers() {
    if (!this.markers.visible) return;
    const p = new THREE.Vector3();
    this.group.updateMatrixWorld();
    for (const u of this.userLights.values()) {
      u.marker.getWorldPosition(p);
      u.marker.scale.setScalar(Math.max(0.3, p.distanceTo(this.camera.position) * 0.02));
      u.marker.updateMatrixWorld(true);
    }
  }

  gizmoCenter() {
    const p = this.gizmo.position;
    return [p.x, p.y, p.z];
  }

  // erase: false (add, blue) · true (remove, red) · 'select' (yellow)
  showBox(min, max, erase = false) {
    if (!min) {
      this.previewBox.visible = this.previewEdges.visible = false;
      this.invalidate();
      return;
    }
    const sx = max[0] - min[0] + 1, sy = max[1] - min[1] + 1, sz = max[2] - min[2] + 1;
    for (const o of [this.previewBox, this.previewEdges]) {
      o.visible = true;
      o.scale.set(sx + 0.02, sy + 0.02, sz + 0.02);
      o.position.set(min[0] + sx / 2, min[1] + sy / 2, min[2] + sz / 2);
    }
    this.previewMat.color.setHex(erase === 'select' ? 0xffd166 : erase ? 0xff6b6b : 0x8fa8ff);
    this.invalidate();
  }

  showCells(cells, erase = false) {
    const m = new THREE.Matrix4();
    const n = Math.min(cells ? cells.length : 0, this.maxCells);
    for (let i = 0; i < n; i++) {
      const c = cells[i];
      m.makeTranslation(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5);
      this.previewCells.setMatrixAt(i, m);
    }
    this.previewCells.count = n;
    this.previewCells.instanceMatrix.needsUpdate = true;
    this.previewMat.color.setHex(erase ? 0xff6b6b : 0x8fa8ff);
    this.invalidate();
  }

  // ---- meshing ---------------------------------------------------------
  processDirty(budgetMs = 10) {
    const model = this.model;
    if (!model || model.dirty.size === 0) return false;
    const t0 = performance.now();
    const ao = true;
    for (const key of model.dirty) {
      model.dirty.delete(key);
      const data = buildChunk(model, key, this.paletteLinear, ao, model.glow);
      let mesh = this.meshes.get(key);
      if (!data) {
        if (mesh) { mesh.geometry.dispose(); this.group.remove(mesh); this.meshes.delete(key); }
      } else {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
        g.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
        g.setAttribute('glow', new THREE.BufferAttribute(data.glow || new Float32Array(data.positions.length / 3), 1));
        g.setIndex(new THREE.BufferAttribute(data.indices, 1));
        g.computeBoundingSphere();
        if (mesh) { mesh.geometry.dispose(); mesh.geometry = g; }
        else {
          mesh = new THREE.Mesh(g, this.material);
          mesh.castShadow = mesh.receiveShadow = this.renderMode;
          this.meshes.set(key, mesh);
          this.group.add(mesh);
        }
      }
      if (performance.now() - t0 > budgetMs) break;
    }
    return true;
  }

  loop() {
    requestAnimationFrame(this.loop);
    const changed = this.processDirty();
    const moved = this.controls.update();
    if (this.lightsDirty && performance.now() - this.lightsAt > 150) this.updateGlowLights();
    if (changed || moved || this.needsRender) {
      this.needsRender = false;
      this.sizeGizmo();
      this.sizeMarkers();
      this.draw();
    }
  }

  // Render mode with bloom goes through the composer; otherwise a plain render.
  draw() {
    if (this.renderMode && this.env.bloom > 0) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  flushDirty() {
    while (this.model.dirty.size) this.processDirty(1e9);
  }

  // ---- capture ---------------------------------------------------------
  _withCleanScene(fn) {
    const saved = {
      helpers: this.helpers.visible, hover: this.hover.visible, box: this.previewBox.visible,
      edges: this.previewEdges.visible, cells: this.previewCells.count, sel: this.selectionBox.visible,
      mirrors: this.mirrorPlanes.map((p) => p.visible), bg: this.scene.background
    };
    this.helpers.visible = this.hover.visible = this.previewBox.visible = this.previewEdges.visible = false;
    this.selectionBox.visible = false;
    const selCount = this.selCells.count;
    this.selCells.count = 0;
    const gizmoWas = this.gizmo.visible;
    this.gizmo.visible = false;
    const markersWere = this.markers.visible;
    this.markers.visible = false;
    this.previewCells.count = 0;
    this.mirrorPlanes.forEach((p) => (p.visible = false));
    try { return fn(); } finally {
      this.helpers.visible = saved.helpers; this.hover.visible = saved.hover;
      this.previewBox.visible = saved.box; this.previewEdges.visible = saved.edges;
      this.previewCells.count = saved.cells;
      this.selectionBox.visible = saved.sel;
      this.gizmo.visible = gizmoWas;
      this.markers.visible = markersWere;
      this.selCells.count = selCount;
      this.mirrorPlanes.forEach((p, i) => (p.visible = saved.mirrors[i]));
      this.scene.background = saved.bg;
      this.invalidate();
    }
  }

  capturePNG({ scale = 2, transparent = false } = {}) {
    this.flushDirty();
    const canvas = this._withCleanScene(() => {
      if (transparent) this.scene.background = null;
      const pr = this.renderer.getPixelRatio();
      this.renderer.setPixelRatio(pr * scale);
      this.resize();
      if (this.lightsDirty) this.updateGlowLights();
      this.draw();
      const out = document.createElement('canvas');
      out.width = this.canvas.width; out.height = this.canvas.height;
      out.getContext('2d').drawImage(this.canvas, 0, 0);
      this.renderer.setPixelRatio(pr);
      this.resize();
      return out;
    });
    return new Promise((res) => canvas.toBlob(res, 'image/png'));
  }

  captureSprites({ frame = 128, dirs = 8, elevation = 30 } = {}) {
    this.flushDirty();
    const [sx, , sz] = this.model.size;
    const b = this.model.bounds() || { min: [0, 0, 0], max: this.model.size.map((s) => s - 1) };
    const ext = [0, 1, 2].map((a) => b.max[a] - b.min[a] + 1);
    const radius = Math.max(1, Math.sqrt(ext[0] ** 2 + ext[1] ** 2 + ext[2] ** 2) / 2) * 1.05;
    const cam = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.1, radius * 10);
    const center = new THREE.Vector3(
      (b.min[0] + b.max[0] + 1) / 2 - sx / 2,
      (b.min[1] + b.max[1] + 1) / 2,
      (b.min[2] + b.max[2] + 1) / 2 - sz / 2
    );
    const sheet = document.createElement('canvas');
    sheet.width = frame * dirs; sheet.height = frame;
    const ctx = sheet.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    this._withCleanScene(() => {
      this.scene.background = null;
      const pr = this.renderer.getPixelRatio();
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(frame, frame, false);
      const el = THREE.MathUtils.degToRad(elevation);
      for (let i = 0; i < dirs; i++) {
        const az = (i / dirs) * Math.PI * 2 + Math.PI / 4;
        const d = radius * 4;
        cam.position.set(center.x + Math.sin(az) * Math.cos(el) * d, center.y + Math.sin(el) * d, center.z + Math.cos(az) * Math.cos(el) * d);
        cam.lookAt(center);
        this.renderer.render(this.scene, cam);
        ctx.drawImage(this.canvas, i * frame, 0, frame, frame);
      }
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h, false);
      this.resize();
    });
    return new Promise((res) => sheet.toBlob(res, 'image/png'));
  }
}
