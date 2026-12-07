import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildChunk } from './mesher.js';

const BG = 0x16171a;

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

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x50505a, 1.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });

    this.group = new THREE.Group(); // model space: voxel (x,y,z) occupies [x,x+1]
    this.scene.add(this.group);
    this.meshes = new Map();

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
    model.on('palette', () => this.updatePalette());
    model.on('remesh', () => this.invalidate());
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
    this.renderer.toneMapping = on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.invalidate();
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

  setHover(cell, erase = false) {
    if (!cell) { if (this.hover.visible) { this.hover.visible = false; this.invalidate(); } return; }
    this.hover.visible = true;
    this.hover.material.color.setHex(erase ? 0xff6b6b : 0xffffff);
    this.hover.position.set(cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5);
    this.invalidate();
  }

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
    this.previewMat.color.setHex(erase ? 0xff6b6b : 0x8fa8ff);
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
      const data = buildChunk(model, key, this.paletteLinear, ao);
      let mesh = this.meshes.get(key);
      if (!data) {
        if (mesh) { mesh.geometry.dispose(); this.group.remove(mesh); this.meshes.delete(key); }
      } else {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
        g.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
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
    if (changed || moved || this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
    }
  }

  flushDirty() {
    while (this.model.dirty.size) this.processDirty(1e9);
  }

  // ---- capture ---------------------------------------------------------
  _withCleanScene(fn) {
    const saved = {
      helpers: this.helpers.visible, hover: this.hover.visible, box: this.previewBox.visible,
      edges: this.previewEdges.visible, cells: this.previewCells.count,
      mirrors: this.mirrorPlanes.map((p) => p.visible), bg: this.scene.background
    };
    this.helpers.visible = this.hover.visible = this.previewBox.visible = this.previewEdges.visible = false;
    this.previewCells.count = 0;
    this.mirrorPlanes.forEach((p) => (p.visible = false));
    try { return fn(); } finally {
      this.helpers.visible = saved.helpers; this.hover.visible = saved.hover;
      this.previewBox.visible = saved.box; this.previewEdges.visible = saved.edges;
      this.previewCells.count = saved.cells;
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
      this.renderer.render(this.scene, this.camera);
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
