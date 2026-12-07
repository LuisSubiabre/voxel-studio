// Selection of voxels in the active layer, kept as a set of cells. The first
// move/rotate "lifts" them into a floating layer so they can pass over other voxels;
// committing stamps them back. Lift → transforms → commit is a single undo step.
import { Layer } from './model.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const pack = (x, y, z) => x | (y << 9) | (z << 18);
export const unpack = (k) => [k & 511, (k >> 9) & 511, (k >> 18) & 511];
const NEIGHBORS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export class SelectionManager {
  constructor(editor) {
    this.editor = editor;
    this.cells = null; // Set of packed cells, when not floating
    this.float = null; // {cells:[[x,y,z,v]], size, origin, from:Set}
    this.written = []; // cells currently drawn in the floating layer
    this._bounds = null;
    this.onChange = () => {};
  }

  get model() { return this.editor.model; }
  get active() { return !!(this.float || (this.cells && this.cells.size)); }

  bounds() {
    if (this.float) {
      const { origin: o, size: s } = this.float;
      return { min: [...o], max: [o[0] + s[0] - 1, o[1] + s[1] - 1, o[2] + s[2] - 1] };
    }
    if (!this.cells || !this.cells.size) return null;
    if (!this._bounds) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const k of this.cells) {
        const p = unpack(k);
        for (let a = 0; a < 3; a++) {
          if (p[a] < min[a]) min[a] = p[a];
          if (p[a] > max[a]) max[a] = p[a];
        }
      }
      this._bounds = { min, max };
    }
    return this._bounds;
  }

  update() {
    this._bounds = null;
    const b = this.bounds();
    const view = this.editor.view;
    view.showSelection(b ? b.min : null, b ? b.max : null);
    view.showSelectedCells(this.float ? this.written : this.cells ? [...this.cells].map(unpack) : null);
    this.onChange(this.active);
  }

  reset() {
    this.cells = null;
    this.float = null;
    this.written = [];
    this.update();
  }

  // ---- selecting ------------------------------------------------------------
  // mode: 'replace' | 'add' | 'sub'
  setCells(keys, mode = 'replace') {
    this.commit();
    const s = mode === 'replace' ? new Set() : new Set(this.cells || []);
    for (const k of keys) {
      if (mode === 'sub') s.delete(k);
      else s.add(k);
    }
    this.cells = s.size ? s : null;
    this.update();
    return s.size;
  }

  selectAll() {
    const keys = [];
    this.commit();
    this.model.layer.forEach((x, y, z) => keys.push(pack(x, y, z)));
    if (!keys.length) this.editor.onMessage('La capa activa está vacía');
    this.setCells(keys);
  }

  // Magic wand: voxels connected to `start` with the same color (active layer).
  wand(start, mode = 'replace') {
    this.commit();
    const M = this.model, L = M.layer;
    const color = L.get(...start);
    if (!color) return 0;
    const seen = new Set([pack(...start)]);
    const stack = [start];
    while (stack.length) {
      const [x, y, z] = stack.pop();
      for (const [dx, dy, dz] of NEIGHBORS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!M.inBounds(nx, ny, nz)) continue;
        const k = pack(nx, ny, nz);
        if (seen.has(k) || L.get(nx, ny, nz) !== color) continue;
        seen.add(k);
        stack.push([nx, ny, nz]);
      }
    }
    return this.setCells(seen, mode);
  }

  clear() {
    this.commit();
    this.cells = null;
    this.update();
  }

  // ---- floating ---------------------------------------------------------------
  lift() {
    if (this.float) return true;
    if (!this.active || !this.editor.canEdit()) return false;
    const M = this.model, L = M.layer;
    const { min, max } = this.bounds();
    const cells = [];
    for (const k of this.cells) {
      const [x, y, z] = unpack(k);
      const v = L.get(x, y, z);
      if (v) cells.push([x - min[0], y - min[1], z - min[2], v]);
    }
    if (!cells.length) return false;
    M.begin(L);
    for (const [x, y, z] of cells) M.setVoxel(x + min[0], y + min[1], z + min[2], 0);
    const size = [max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1];
    this.float = {
      cells,
      size,
      origin: [...min],
      // rotation pivot, as twice the center (integer). Rotations place the piece
      // around it, so repeated turns never drift; only moves change it.
      pivot2: min.map((v, a) => 2 * v + size[a]),
      from: new Set(this.cells)
    };
    this.cells = null;
    M.floating = new Layer('selección');
    this.redraw();
    return true;
  }

  redraw() {
    const M = this.model, F = M.floating;
    if (F) {
      for (const [x, y, z] of this.written) { F.set(x, y, z, 0); M.markDirty(x, y, z); }
    }
    this.written = [];
    if (F && this.float) {
      const o = this.float.origin;
      for (const [x, y, z, v] of this.float.cells) {
        const p = [x + o[0], y + o[1], z + o[2]];
        if (!M.inBounds(...p)) continue;
        F.set(...p, v);
        M.markDirty(...p);
        this.written.push(p);
      }
    }
    this.update();
  }

  clampOrigin(o, size) {
    return o.map((v, a) => {
      const g = this.model.size[a];
      return clamp(v, Math.min(0, g - size[a]), Math.max(0, g - size[a]));
    });
  }

  moveTo(origin) {
    if (!this.lift()) return;
    const o = this.clampOrigin(origin, this.float.size);
    if (o.every((v, a) => v === this.float.origin[a])) return;
    this.float.origin = o;
    this.float.pivot2 = o.map((v, a) => 2 * v + this.float.size[a]);
    this.redraw();
  }

  moveBy(d) {
    if (!this.lift()) return;
    const o = this.float.origin;
    this.moveTo([o[0] + d[0], o[1] + d[1], o[2] + d[2]]);
  }

  // dir: +1 = 90° one way, -1 = the other (three quarter turns).
  rotate(axis, dir = 1) {
    if (!this.lift()) return;
    const turns = dir > 0 ? 1 : 3;
    for (let i = 0; i < turns; i++) this.rotateOnce(axis);
    this.redraw();
  }

  rotateOnce(axis) {
    const f = this.float;
    const [w, h, d] = f.size;
    let size;
    if (axis === 1) {
      f.cells = f.cells.map(([x, y, z, v]) => [z, y, w - 1 - x, v]);
      size = [d, h, w];
    } else if (axis === 0) {
      f.cells = f.cells.map(([x, y, z, v]) => [x, d - 1 - z, y, v]);
      size = [w, d, h];
    } else {
      f.cells = f.cells.map(([x, y, z, v]) => [h - 1 - y, x, z, v]);
      size = [h, w, d];
    }
    // place around the fixed pivot (clamping to the canvas does not move the pivot)
    const origin = f.pivot2.map((c, a) => Math.floor((c - size[a]) / 2));
    f.size = size;
    f.origin = this.clampOrigin(origin, size);
  }

  flip(axis) {
    if (!this.lift()) return;
    const n = this.float.size[axis];
    for (const c of this.float.cells) c[axis] = n - 1 - c[axis];
    this.redraw();
  }

  // Leave a copy where the selection is; the floating copy stays selected.
  duplicate() {
    if (!this.lift()) return;
    this.stamp();
    this.editor.onMessage('Copia creada: muévela con las flechas del gizmo');
  }

  remove() {
    if (!this.float && !this.lift()) return;
    this.float = null;
    this.redraw();
    this.model.floating = null;
    this.model.end();
    this.cells = null;
    this.update();
  }

  stamp() {
    const M = this.model, o = this.float.origin;
    for (const [x, y, z, v] of this.float.cells) M.setVoxel(x + o[0], y + o[1], z + o[2], v);
  }

  // Fix the floating voxels into the layer; they stay selected.
  commit() {
    if (!this.float) return;
    this.stamp();
    const keys = this.written.map((p) => pack(...p));
    this.float = null;
    this.redraw();
    this.model.floating = null;
    this.model.end();
    this.cells = keys.length ? new Set(keys) : null;
    this.update();
  }

  // Cancel a floating selection: put everything back as it was.
  abort() {
    if (!this.float) return false;
    const from = this.float.from;
    this.float = null;
    this.redraw();
    this.model.floating = null;
    this.model.abort();
    this.cells = from;
    this.update();
    return true;
  }
}
