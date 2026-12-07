// Editing tools and pointer interaction.
import { SelectionManager, pack } from './selection.js';
import { MAX_LIGHTS, lightDir } from './model.js';

export const TOOLS = [
  { id: 'select', name: 'Seleccionar', key: 'S', hint: 'Arrastra un rectángulo o haz clic en un vóxel · Shift: añadir · Ctrl: quitar' },
  { id: 'wand', name: 'Varita mágica', key: 'W', hint: 'Clic: selecciona los vóxeles conectados del mismo color · Shift: añadir · Ctrl: quitar' },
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
    this.brushSize = 1; // footprint (n×n square on the working plane)
    this.brushTools = new Set(['pencil', 'erase']); // tools that use brushSize
    this.state = null;
    this.sel = new SelectionManager(this);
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
    if (this.sel && this.sel.float) this.sel.commit();
    this.model = model;
    if (this.sel) this.sel.reset();
  }

  setTool(id) {
    this.cancel();
    if (id === 'picker') this.sel.commit();
    else if (id !== 'select' && id !== 'wand') this.sel.clear();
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

  // Cells covered by the brush around c, on the plane perpendicular to `axis`.
  brushCells(c, axis, n = this.brushSize) {
    if (n <= 1) return [c];
    const lo = -Math.floor((n - 1) / 2);
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const out = [];
    for (let i = lo; i < lo + n; i++)
      for (let j = lo; j < lo + n; j++) {
        const q = [...c];
        q[u] += i;
        q[v] += j;
        out.push(q);
      }
    return out;
  }

  stroke(c, axis, v) {
    for (const q of this.brushCells(c, axis)) this.apply(...q, v);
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
    const brushed = this.brushTools.has(tool);
    this.view.canvas.style.cursor = tool === 'wand' && cell ? 'pointer' : '';
    this.view.setHover(cell, erase, brushed ? this.brushSize : 1, hit ? axisOf(hit.normal) : 1);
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

    if (!e.altKey && this.lightDown(e)) return;

    // transform gizmo handles take priority while there is a selection
    if (this.sel.active && !e.altKey) {
      const g = this.view.pickGizmo(e.clientX, e.clientY);
      if (g) return this.gizmoDown(e, g);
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
    if (tool === 'select' || tool === 'wand') return this.selectDown(e, ray, hit);
    this.sel.commit(); // any other edit fixes a floating selection first
    if (!this.canEdit()) return;
    this.view.canvas.setPointerCapture(e.pointerId);
    const M = this.model;

    if (tool === 'pencil') {
      const c = this.target(hit, true);
      if (!c) return;
      const axis = axisOf(hit.normal);
      M.begin();
      this.stroke(c, axis, this.color);
      this.state = { kind: 'pencil', axis, val: c[axis], last: c };
    } else if (tool === 'erase') {
      const c = this.target(hit, false);
      if (!c) return;
      const axis = axisOf(hit.normal);
      M.begin();
      this.stroke(c, axis, 0);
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

  // Select: drag a screen rectangle (or click a voxel). Wand: click a voxel.
  // Shift adds to the selection, Ctrl/Cmd removes from it.
  selectDown(e, ray, hit) {
    const mode = e.shiftKey ? 'add' : (e.ctrlKey || e.metaKey) ? 'sub' : 'replace';
    const onVoxel = hit && !hit.floor && this.model.layer.get(...hit.cell) ? hit.cell : null;
    if (this.tool === 'wand') {
      if (onVoxel) this.sel.wand(onVoxel, mode);
      else if (mode === 'replace') this.sel.clear();
      if (!onVoxel && hit && !hit.floor) this.onMessage('Ese vóxel no es de la capa activa');
      return;
    }
    this.view.canvas.setPointerCapture(e.pointerId);
    this.state = { kind: 'marquee', x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, mode, onVoxel };
    this.view.setHover(null);
  }

  finishMarquee(s) {
    this.state = null;
    this.view.showMarquee(null);
    const w = Math.abs(s.x1 - s.x0), h = Math.abs(s.y1 - s.y0);
    if (w < 4 && h < 4) { // a click
      if (s.onVoxel) this.sel.setCells([pack(...s.onVoxel)], s.mode);
      else if (s.mode === 'replace') this.sel.clear();
      return;
    }
    const rect = { left: Math.min(s.x0, s.x1), top: Math.min(s.y0, s.y1), right: Math.max(s.x0, s.x1), bottom: Math.max(s.y0, s.y1) };
    const n = this.sel.setCells(this.view.cellsInRect(this.model.layer, rect), s.mode);
    if (!n && s.mode === 'replace') this.onMessage('No hay vóxeles de la capa activa en ese rectángulo');
  }

  // ---- gizmo ------------------------------------------------------------
  // Parameter along the axis line through P closest to the mouse ray.
  axisParam({ o, d }, P, axis) {
    const w = [o[0] - P[0], o[1] - P[1], o[2] - P[2]];
    const b = d[axis], dd = d[0] * w[0] + d[1] * w[1] + d[2] * w[2];
    const denom = 1 - b * b;
    if (denom < 1e-4) return null;
    return (w[axis] - b * dd) / denom;
  }

  // Angle of the mouse on the plane through P perpendicular to the axis.
  ringAngle({ o, d }, P, axis) {
    if (Math.abs(d[axis]) < 1e-3) return null;
    const t = (P[axis] - o[axis]) / d[axis];
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    return Math.atan2(o[v] + d[v] * t - P[v], o[u] + d[u] * t - P[u]);
  }

  gizmoDown(e, g) {
    if (!this.sel.lift()) return;
    this.view.canvas.setPointerCapture(e.pointerId);
    const ray = this.view.getRay(e.clientX, e.clientY);
    const P = this.view.gizmoCenter();
    this.view.highlightGizmo(g);
    this.view.setHover(null);
    if (g.type === 'move') {
      const t0 = this.axisParam(ray, P, g.axis);
      this.state = { kind: 'gizmo-move', axis: g.axis, P, t0: t0 ?? 0, start: [...this.sel.float.origin] };
    } else {
      this.state = { kind: 'gizmo-rot', axis: g.axis, P, last: this.ringAngle(ray, P, g.axis), acc: 0, travel: 0, turns: 0 };
    }
  }

  gizmoMove(s, ray) {
    if (s.kind === 'gizmo-move') {
      const t = this.axisParam(ray, s.P, s.axis);
      if (t === null) return;
      const o = [...s.start];
      o[s.axis] += Math.round(t - s.t0);
      this.sel.moveTo(o);
      return;
    }
    const a = this.ringAngle(ray, s.P, s.axis);
    if (a === null) return;
    if (s.last === null) { s.last = a; return; }
    let d = a - s.last;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    s.last = a;
    s.acc += d;
    s.travel += Math.abs(d);
    while (s.acc > Math.PI / 4) { this.sel.rotate(s.axis, 1); s.acc -= Math.PI / 2; s.turns++; }
    while (s.acc < -Math.PI / 4) { this.sel.rotate(s.axis, -1); s.acc += Math.PI / 2; s.turns++; }
  }

  gizmoUp(s) {
    this.state = null;
    this.view.highlightGizmo(null);
  }

  // ---- lights ------------------------------------------------------------
  // In render mode, with any tool: the selected light's gizmo arrows move it, a
  // marker selects its light, and a click elsewhere drops the light selection.
  // Returns true when the click was used here.
  lightDown(e) {
    const V = this.view, M = this.model;
    if (!V.renderMode) return false;
    const id = V.selectedLight;
    if (id != null) {
      const g = V.pickGizmo(e.clientX, e.clientY);
      if (g && g.type === 'move') {
        const L = M.getLight(id);
        const ray = V.getRay(e.clientX, e.clientY);
        const P = [...L.pos];
        V.canvas.setPointerCapture(e.pointerId);
        V.highlightGizmo(g);
        V.setHover(null);
        this.state = { kind: 'light-move', id, axis: g.axis, P, t0: this.axisParam(ray, P, g.axis) ?? 0, start: [...L.pos] };
        return true;
      }
      if (g && g.type === 'rotate') {
        const L = M.getLight(id);
        const ray = V.getRay(e.clientX, e.clientY);
        const P = [...L.pos];
        V.canvas.setPointerCapture(e.pointerId);
        V.highlightGizmo(g);
        V.setHover(null);
        this.state = {
          kind: 'light-rot', id, axis: g.axis, P, last: this.ringAngle(ray, P, g.axis), acc: 0,
          dir0: lightDir(L.pitch, L.yaw), from: { pitch: L.pitch, yaw: L.yaw }
        };
        return true;
      }
    }
    const picked = V.pickLight(e.clientX, e.clientY);
    if (picked != null) {
      this.sel.clear();
      V.selectLight(picked);
      return true;
    }
    if (id != null) { V.selectLight(null); return true; }
    return false;
  }

  // New light above the model, aimed at its center, selected with its gizmo.
  addLight(type = 'point') {
    const M = this.model, V = this.view;
    if (M.lights.length >= MAX_LIGHTS) {
      this.onMessage(`Máximo ${MAX_LIGHTS} luces: elimina una para añadir otra`);
      return null;
    }
    const b = M.bounds() || { min: [0, 0, 0], max: M.size.map((s) => s - 1) };
    const c = [0, 1, 2].map((a) => (b.min[a] + b.max[a] + 1) / 2);
    const ext = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) + 1;
    // spread successive lights around the model
    const n = M.lights.length;
    const ang = (n * 2 * Math.PI) / MAX_LIGHTS + Math.PI / 4;
    const r = Math.max(3, ext * 0.45);
    const pos = [Math.round(c[0] + r * Math.sin(ang)) + 0.5, b.max[1] + 4.5, Math.round(c[2] + r * Math.cos(ang)) + 0.5];
    const to = c.map((v, a) => v - pos[a]);
    const pitch = Math.round((Math.atan2(to[1], Math.hypot(to[0], to[2])) * 180) / Math.PI);
    const yaw = Math.round((Math.atan2(to[0], to[2]) * 180) / Math.PI);
    const range = Math.max(16, Math.round(ext * 1.5));
    this.cancel();
    this.sel.clear();
    const L = M.addLight({ type, pos, pitch, yaw, range });
    if (L) V.selectLight(L.id);
    return L;
  }
  // Move the selected light by a whole number of voxels (undoable).
  moveLightBy(d) {
    const id = this.view.selectedLight;
    const L = id != null && this.model.getLight(id);
    if (!L) return false;
    this.model.updateLight(id, { pos: L.pos.map((v, a) => v + d[a]) });
    return true;
  }

  removeSelectedLight() {
    const id = this.view.selectedLight;
    if (id == null) return false;
    this.model.removeLight(id);
    return true;
  }

  move(e) {
    this.lastPointer = e;
    if (!this.model) return;
    const s = this.state;
    if (!s) {
      if (this.view.renderMode && this.view.userLights.size) {
        const g = this.view.selectedLight != null ? this.view.pickGizmo(e.clientX, e.clientY) : null;
        this.view.highlightGizmo(g);
        const overLight = !g && this.view.pickLight(e.clientX, e.clientY) != null;
        if (g || overLight) {
          this.view.canvas.style.cursor = g ? 'grab' : 'pointer';
          this.view.setHover(null);
          this.onHoverCell(null);
          return;
        }
      }
      if (this.sel.active) {
        const g = this.view.pickGizmo(e.clientX, e.clientY);
        this.view.highlightGizmo(g);
        if (g) {
          this.view.canvas.style.cursor = 'grab';
          this.view.setHover(null);
          this.onHoverCell(null);
          return;
        }
      }
      this.hoverAt(e);
      return;
    }
    const ray = this.view.getRay(e.clientX, e.clientY);

    if (s.kind === 'gizmo-move' || s.kind === 'gizmo-rot') {
      this.gizmoMove(s, ray);
    } else if (s.kind === 'light-move') {
      const t = this.axisParam(ray, s.P, s.axis);
      if (t === null) return;
      const p = [...s.start];
      p[s.axis] += Math.round(t - s.t0);
      const L = this.model.getLight(s.id);
      if (L && p.some((v, a) => v !== L.pos[a])) this.model.previewLight(s.id, { pos: p });
    } else if (s.kind === 'light-rot') {
      const a = this.ringAngle(ray, s.P, s.axis);
      if (a === null) return;
      if (s.last === null) { s.last = a; return; }
      let d = a - s.last;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      s.last = a;
      s.acc += d;
      // turn the starting direction around the world axis (right-handed)
      const u = (s.axis + 1) % 3, v = (s.axis + 2) % 3;
      const c = Math.cos(s.acc), sn = Math.sin(s.acc);
      const dir = [...s.dir0];
      dir[u] = s.dir0[u] * c - s.dir0[v] * sn;
      dir[v] = s.dir0[u] * sn + s.dir0[v] * c;
      const pitch = Math.round((Math.asin(Math.max(-1, Math.min(1, dir[1]))) * 180) / Math.PI);
      const L = this.model.getLight(s.id);
      const yaw = Math.abs(pitch) >= 89 && L ? L.yaw : Math.round((Math.atan2(dir[0], dir[2]) * 180) / Math.PI);
      if (L && (L.pitch !== pitch || L.yaw !== yaw)) this.model.previewLight(s.id, { pitch, yaw });
    } else if (s.kind === 'marquee') {
      s.x1 = e.clientX;
      s.y1 = e.clientY;
      this.view.showMarquee(s);
    } else if (s.kind === 'pencil' || s.kind === 'erase') {
      const c = this.planeCell(ray, s.axis, s.val);
      if (!c || same(c, s.last)) return;
      const v = s.kind === 'pencil' ? this.color : 0;
      for (const p of line3d(s.last, c)) this.stroke(p, s.axis, v);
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
    if (s.kind === 'gizmo-move' || s.kind === 'gizmo-rot') {
      this.gizmoUp(s);
    } else if (s.kind === 'light-move') {
      this.state = null;
      this.view.highlightGizmo(null);
      const L = this.model.getLight(s.id);
      if (L) this.model.updateLight(s.id, { pos: [...L.pos] }, { pos: s.start });
    } else if (s.kind === 'light-rot') {
      this.state = null;
      this.view.highlightGizmo(null);
      const L = this.model.getLight(s.id);
      if (L) this.model.updateLight(s.id, { pitch: L.pitch, yaw: L.yaw }, s.from);
    } else if (s.kind === 'marquee') {
      this.finishMarquee(s);
    } else if (s.kind === 'pencil' || s.kind === 'erase' || s.kind === 'paint') {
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
    if (s.kind === 'gizmo-move' || s.kind === 'gizmo-rot') this.view.highlightGizmo(null);
    if (s.kind === 'light-move') {
      this.view.highlightGizmo(null);
      this.model.previewLight(s.id, { pos: s.start }); // back where it was
    }
    if (s.kind === 'light-rot') {
      this.view.highlightGizmo(null);
      this.model.previewLight(s.id, s.from);
    }
    if (s.kind === 'marquee') this.view.showMarquee(null);
    this.state = null;
    this.view.showBox(null);
    this.view.showCells(null);
    this.onMessage('');
  }

  // ---- tool actions ---------------------------------------------------
  paintAt(hit) {
    if (!hit || hit.floor) return;
    const L = this.model.layer;
    const n = this.brushTools.has('paint') ? this.brushSize : 1;
    for (const q of this.brushCells(hit.cell, axisOf(hit.normal), n)) {
      if (this.model.inBounds(...q) && L.get(...q)) this.apply(...q, this.color);
    }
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
