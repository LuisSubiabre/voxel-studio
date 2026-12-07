// Editing tools and pointer interaction.

export const TOOLS = [
  { id: 'pencil', name: 'Lápiz', key: 'B', hint: 'Clic: añadir · Shift: borrar · Alt: cuentagotas' },
  { id: 'erase', name: 'Borrar', key: 'E', hint: 'Clic y arrastra para borrar en un plano' },
  { id: 'paint', name: 'Pintar', key: 'P', hint: 'Recolorea vóxeles de la capa activa' },
  { id: 'fill', name: 'Relleno', key: 'F', hint: 'Recolorea vóxeles conectados del mismo color' },
  { id: 'picker', name: 'Cuentagotas', key: 'I', hint: 'Toma el color de un vóxel' },
  { id: 'box', name: 'Caja', key: 'U', hint: 'Arrastra la base, suelta, mueve para la altura y haz clic · Shift: borrar' },
  { id: 'line', name: 'Línea', key: 'L', hint: 'Arrastra para trazar una línea · Shift: borrar' }
];

/** Voxel DDA raycast against the composite model. Returns {cell, normal, floor} or null. */
export function raycast(model, o, d) {
  const size = model.size;
  let tmin = 0, tmax = Infinity, entryAxis = -1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < 0 || o[a] > size[a]) return null;
      continue;
    }
    let t1 = (0 - o[a]) / d[a], t2 = (size[a] - o[a]) / d[a];
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; entryAxis = a; }
    if (t2 < tmax) tmax = t2;
  }
  if (tmin > tmax) return null;

  const p = [0, 1, 2].map((a) => o[a] + d[a] * (tmin + 1e-5));
  const cell = p.map((v, a) => Math.min(size[a] - 1, Math.max(0, Math.floor(v))));
  const step = d.map((v) => (v > 0 ? 1 : -1));
  const tDelta = d.map((v) => (Math.abs(v) < 1e-9 ? Infinity : Math.abs(1 / v)));
  const tNext = d.map((v, a) => {
    if (Math.abs(v) < 1e-9) return Infinity;
    const boundary = v > 0 ? cell[a] + 1 : cell[a];
    return tmin + (boundary - p[a]) / v + 1e-5;
  });
  let normal = [0, 0, 0];
  if (entryAxis >= 0) normal[entryAxis] = -step[entryAxis];
  else {
    const a = [0, 1, 2].reduce((m, i) => (Math.abs(d[i]) > Math.abs(d[m]) ? i : m), 0);
    normal[a] = -step[a];
  }

  for (let guard = 0; guard < 2000; guard++) {
    if (model.getComposite(cell[0], cell[1], cell[2])) return { cell: [...cell], normal, floor: false };
    let a = 0;
    if (tNext[1] < tNext[a]) a = 1;
    if (tNext[2] < tNext[a]) a = 2;
    cell[a] += step[a];
    tNext[a] += tDelta[a];
    normal = [0, 0, 0];
    normal[a] = -step[a];
    if (cell[a] < 0 || cell[a] >= size[a]) {
      if (a === 1 && cell[1] < 0) return { cell: [...cell], normal: [0, 1, 0], floor: true };
      return null;
    }
  }
  return null;
}

export function line3d(a, b) {
  const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = n === 0 ? 0 : i / n;
    out.push([0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)));
  }
  return out;
}

const axisOf = (n) => (n[0] ? 0 : n[1] ? 1 : 2);
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export class Editor {
  constructor(view) {
    this.view = view;
    this.model = null;
    this.tool = 'pencil';
    this.prevTool = 'pencil';
    this.color = 11;
    this.mirror = { x: false, y: false, z: false };
    this.state = null;
    this.mods = { shift: false, alt: false };
    this.lastPointer = null;
    this.onColorPicked = () => {};
    this.onToolChange = () => {};
    this.onMessage = () => {};
    this.onHoverCell = () => {};

    const c = view.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointerleave', () => { if (!this.state) { view.setHover(null); this.onHoverCell(null); } });
    c.addEventListener('contextmenu', (e) => { if (this.state) { e.preventDefault(); this.cancel(); } });
  }

  setModel(model) {
    this.cancel();
    this.model = model;
  }

  setTool(id) {
    this.cancel();
    if (id === 'picker' && this.tool !== 'picker') this.prevTool = this.tool;
    this.tool = id;
    this.onToolChange(id);
    this.refreshHover();
  }

  setMods(e) {
    this.mods = { shift: e.shiftKey, alt: e.altKey };
    this.refreshHover();
  }

  effective() {
    if (this.mods.alt) return { tool: 'picker', erase: false };
    const t = this.tool;
    if (this.mods.shift && t === 'pencil') return { tool: 'erase', erase: true };
    if (this.mods.shift && (t === 'box' || t === 'line')) return { tool: t, erase: true };
    return { tool: t, erase: t === 'erase' };
  }

  canEdit() {
    const L = this.model.layer;
    if (L.locked) { this.onMessage('La capa activa está bloqueada'); return false; }
    if (!L.visible) { this.onMessage('La capa activa está oculta'); return false; }
    return true;
  }

  apply(x, y, z, v) {
    const [sx, sy, sz] = this.model.size;
    const xs = this.mirror.x && sx - 1 - x !== x ? [x, sx - 1 - x] : [x];
    const ys = this.mirror.y && sy - 1 - y !== y ? [y, sy - 1 - y] : [y];
    const zs = this.mirror.z && sz - 1 - z !== z ? [z, sz - 1 - z] : [z];
    for (const a of xs) for (const b of ys) for (const c of zs) this.model.setVoxel(a, b, c, v);
  }

  clampCell(c) {
    return c.map((v, a) => Math.min(this.model.size[a] - 1, Math.max(0, v)));
  }

  planeCell(ray, axis, val) {
    const { o, d } = ray;
    if (Math.abs(d[axis]) < 1e-6) return null;
    const t = (val + 0.5 - o[axis]) / d[axis];
    if (t < 0) return null;
    const c = [0, 1, 2].map((a) => (a === axis ? val : Math.floor(o[a] + d[a] * t)));
    return this.clampCell(c);
  }

  // Target cell for add-like actions (adjacent to hit face) or the hit voxel itself.
  target(hit, adjacent) {
    if (!hit) return null;
    if (adjacent) {
      const c = add3(hit.cell, hit.normal);
      return this.model.inBounds(...c) ? c : null;
    }
    if (hit.floor) return null;
    return hit.cell;
  }

  refreshHover() {
    if (!this.lastPointer || this.state || !this.model) return;
    this.hoverAt(this.lastPointer);
  }

  hoverAt(e) {
    const ray = this.view.getRay(e.clientX, e.clientY);
    const hit = raycast(this.model, ray.o, ray.d);
    const { tool, erase } = this.effective();
    const adjacent = (tool === 'pencil' || tool === 'box' || tool === 'line') && !erase;
    let cell = this.target(hit, adjacent);
    if (!cell && erase && hit && hit.floor && tool !== 'erase') cell = [hit.cell[0], 0, hit.cell[2]];
    this.view.setHover(cell, erase);
    this.onHoverCell(cell);
    return { ray, hit };
  }

  // ---- pointer --------------------------------------------------------
  down(e) {
    this.lastPointer = e;
    this.mods = { shift: e.shiftKey, alt: e.altKey };
    if (e.button !== 0 || !this.model) return;

    // second click of the box tool confirms the height
    if (this.state && this.state.kind === 'box-height') {
      this.commitBox();
      return;
    }

    const ray = this.view.getRay(e.clientX, e.clientY);
    const hit = raycast(this.model, ray.o, ray.d);
    const { tool, erase } = this.effective();

    if (tool === 'picker') {
      if (hit && !hit.floor) {
        const v = this.model.getComposite(...hit.cell);
        if (v) { this.color = v; this.onColorPicked(v); }
        if (this.tool === 'picker') this.setTool(this.prevTool);
      }
      return;
    }
    if (!this.canEdit()) return;
    this.view.canvas.setPointerCapture(e.pointerId);
    const M = this.model;

    if (tool === 'pencil') {
      const c = this.target(hit, true);
      if (!c) return;
      M.begin();
      this.apply(...c, this.color);
      this.state = { kind: 'pencil', axis: axisOf(hit.normal), val: c[axisOf(hit.normal)], last: c };
    } else if (tool === 'erase') {
      const c = this.target(hit, false);
      if (!c) return;
      M.begin();
      this.apply(...c, 0);
      const axis = axisOf(hit.normal);
      this.state = { kind: 'erase', axis, val: c[axis], last: c };
    } else if (tool === 'paint') {
      M.begin();
      this.state = { kind: 'paint' };
      this.paintAt(hit);
    } else if (tool === 'fill') {
      const c = this.target(hit, false);
      if (c) this.floodFill(c);
    } else if (tool === 'box' || tool === 'line') {
      let start;
      let axis;
      if (erase) {
        if (!hit) return;
        start = hit.floor ? [hit.cell[0], 0, hit.cell[2]] : hit.cell;
        axis = hit.floor ? 1 : axisOf(hit.normal);
      } else {
        start = this.target(hit, true);
        if (!start) return;
        axis = axisOf(hit.normal);
      }
      this.state = { kind: tool === 'box' ? 'box-rect' : 'line', axis, val: start[axis], start, end: start, erase, h: 0 };
      this.updateShapePreview();
    }
    this.view.setHover(null);
  }

  move(e) {
    this.lastPointer = e;
    if (!this.model) return;
    const s = this.state;
    if (!s) { this.hoverAt(e); return; }
    const ray = this.view.getRay(e.clientX, e.clientY);

    if (s.kind === 'pencil' || s.kind === 'erase') {
      const c = this.planeCell(ray, s.axis, s.val);
      if (!c || same(c, s.last)) return;
      const v = s.kind === 'pencil' ? this.color : 0;
      for (const p of line3d(s.last, c)) this.apply(...p, v);
      s.last = c;
      this.onHoverCell(c);
    } else if (s.kind === 'paint') {
      this.paintAt(raycast(this.model, ray.o, ray.d));
    } else if (s.kind === 'box-rect' || s.kind === 'line') {
      const c = this.planeCell(ray, s.axis, s.val);
      if (c && !same(c, s.end)) { s.end = c; this.updateShapePreview(); this.onHoverCell(c); }
    } else if (s.kind === 'box-height') {
      // closest point between mouse ray and the axis line through the rect corner
      const P = s.end.map((v) => v + 0.5);
      const A = [0, 0, 0]; A[s.axis] = 1;
      const { o, d } = ray;
      const w = [o[0] - P[0], o[1] - P[1], o[2] - P[2]];
      const b = d[s.axis], dd = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], ee = w[s.axis];
      const denom = 1 - b * b;
      if (denom < 1e-6) return;
      const t = (ee - b * dd) / denom;
      const max = this.model.size[s.axis] - 1 - s.val;
      const h = Math.max(-s.val, Math.min(max, Math.round(t)));
      if (h !== s.h) { s.h = h; this.updateShapePreview(); }
    }
  }

  up(e) {
    if (e.button !== 0) return;
    const s = this.state;
    if (!s) return;
    if (s.kind === 'pencil' || s.kind === 'erase' || s.kind === 'paint') {
      this.model.end();
      this.state = null;
    } else if (s.kind === 'box-rect') {
      s.kind = 'box-height';
      this.onMessage('Mueve el ratón para la altura y haz clic para confirmar · Esc cancela');
    } else if (s.kind === 'line') {
      const cells = line3d(s.start, s.end);
      this.model.begin();
      for (const c of cells) this.apply(...c, s.erase ? 0 : this.color);
      this.model.end();
      this.state = null;
      this.view.showCells(null);
    }
  }

  cancel() {
    const s = this.state;
    if (!s) return;
    if (s.kind === 'pencil' || s.kind === 'erase' || s.kind === 'paint') this.model.end();
    this.state = null;
    this.view.showBox(null);
    this.view.showCells(null);
    this.onMessage('');
  }

  // ---- tool actions ---------------------------------------------------
  paintAt(hit) {
    if (!hit || hit.floor) return;
    const L = this.model.layer;
    if (L.get(...hit.cell)) this.apply(...hit.cell, this.color);
  }

  boxBounds() {
    const s = this.state;
    const min = [0, 1, 2].map((a) => Math.min(s.start[a], s.end[a]));
    const max = [0, 1, 2].map((a) => Math.max(s.start[a], s.end[a]));
    if (s.kind === 'box-height') {
      min[s.axis] = Math.min(s.val, s.val + s.h);
      max[s.axis] = Math.max(s.val, s.val + s.h);
    }
    return { min, max };
  }

  updateShapePreview() {
    const s = this.state;
    if (s.kind === 'line') {
      this.view.showCells(line3d(s.start, s.end), s.erase);
    } else {
      const { min, max } = this.boxBounds();
      this.view.showBox(min, max, s.erase);
    }
  }

  commitBox() {
    const s = this.state;
    const { min, max } = this.boxBounds();
    const v = s.erase ? 0 : this.color;
    this.model.begin();
    for (let z = min[2]; z <= max[2]; z++)
      for (let y = min[1]; y <= max[1]; y++)
        for (let x = min[0]; x <= max[0]; x++) this.apply(x, y, z, v);
    this.model.end();
    this.state = null;
    this.view.showBox(null);
    this.onMessage('');
  }

  floodFill(start) {
    const M = this.model, L = M.layer;
    const from = L.get(...start);
    if (!from || from === this.color) return;
    const [sx, sy, sz] = M.size;
    const visited = new Uint8Array(sx * sy * sz);
    const id = (x, y, z) => x + y * sx + z * sx * sy;
    const stack = [start];
    visited[id(...start)] = 1;
    M.begin();
    while (stack.length) {
      const [x, y, z] = stack.pop();
      M.setVoxel(x, y, z, this.color);
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!M.inBounds(nx, ny, nz)) continue;
        const k = id(nx, ny, nz);
        if (visited[k]) continue;
        visited[k] = 1;
        if (L.get(nx, ny, nz) === from) stack.push([nx, ny, nz]);
      }
    }
    M.end();
  }
}
