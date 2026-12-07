// Voxel data: layers stored as sparse 16³ chunks of palette indices (0 = empty).

export const CS = 16;
export const MAX_SIZE = 256;

export const ckey = (cx, cy, cz) => cx | (cy << 5) | (cz << 10);
export const ckeyDecode = (k) => [k & 31, (k >> 5) & 31, (k >> 10) & 31];
const vidx = (x, y, z) => (x & 15) | ((y & 15) << 4) | ((z & 15) << 8);

export const DEFAULT_PALETTE = [
  0x1a1c2c, 0x5d275d, 0xb13e53, 0xef7d57, 0xffcd75, 0xa7f070, 0x38b764, 0x257179,
  0x29366f, 0x3b5dc9, 0x41a6f6, 0x73eff7, 0xf4f4f4, 0x94b0c2, 0x566c86, 0x333c57,
  0x6b3e2e, 0x9a6348, 0xd79b7d, 0xf5e0c3, 0x8c3f5d, 0xe15b8c, 0xf2a7c3, 0x5a3a8c,
  0x2e6b3a, 0x7a9b3c, 0xc8d45e, 0xe8a33d, 0xb35a2b, 0x7d7d7d, 0xbdbdbd, 0x000000
];

// Render-mode environment: light = sky/sun strength (0..1), bloom = halo
// strength around glowing voxels (0..1), bg = background color.
export const DEFAULT_ENV = { light: 1, bloom: 0.6, bg: 0x0a0a0c };

let nextLayerId = 1;
let nextLightId = 1;

export const MAX_LIGHTS = 5;
export const LIGHT_TYPES = ['point', 'spot', 'area', 'sun'];
export const LIGHT_DEFAULTS = {
  type: 'point', color: 0xffd9a8, power: 0.5, range: 16, shadow: true,
  pitch: -60, yaw: 0, angle: 35, size: 4
};

// Unit direction for a light's pitch/yaw (degrees).
export function lightDir(pitch, yaw) {
  const p = (pitch * Math.PI) / 180, y = (yaw * Math.PI) / 180;
  return [Math.cos(p) * Math.sin(y), Math.sin(p), Math.cos(p) * Math.cos(y)];
}

export class Layer {
  constructor(name) {
    this.id = nextLayerId++;
    this.name = name;
    this.visible = true;
    this.locked = false;
    this.chunks = new Map();
    this.count = 0;
  }

  get(x, y, z) {
    const c = this.chunks.get(ckey(x >> 4, y >> 4, z >> 4));
    return c ? c[vidx(x, y, z)] : 0;
  }

  set(x, y, z, v) {
    const k = ckey(x >> 4, y >> 4, z >> 4);
    let c = this.chunks.get(k);
    if (!c) {
      if (!v) return 0;
      c = new Uint8Array(4096);
      this.chunks.set(k, c);
    }
    const i = vidx(x, y, z);
    const old = c[i];
    if (old === v) return old;
    c[i] = v;
    if (!old) this.count++;
    else if (!v) this.count--;
    return old;
  }

  cloneChunks() {
    const m = new Map();
    for (const [k, c] of this.chunks) m.set(k, c.slice());
    return m;
  }

  setChunks(chunks) {
    this.chunks = chunks;
    this.recount();
  }

  recount() {
    let n = 0;
    for (const c of this.chunks.values()) for (let i = 0; i < 4096; i++) if (c[i]) n++;
    this.count = n;
  }

  // cb(x, y, z, value) for every filled voxel
  forEach(cb) {
    for (const [k, c] of this.chunks) {
      const [cx, cy, cz] = ckeyDecode(k);
      const bx = cx * CS, by = cy * CS, bz = cz * CS;
      for (let i = 0; i < 4096; i++) {
        const v = c[i];
        if (v) cb(bx + (i & 15), by + ((i >> 4) & 15), bz + (i >> 8), v);
      }
    }
  }
}

// Growable packed change buffer for undo of large edits.
class ChangeBuf {
  constructor() {
    this.n = 0;
    this.pos = new Int32Array(256);
    this.old = new Uint8Array(256);
    this.nw = new Uint8Array(256);
  }
  push(x, y, z, o, v) {
    if (this.n === this.pos.length) {
      const cap = this.n * 2;
      const p = new Int32Array(cap); p.set(this.pos); this.pos = p;
      const a = new Uint8Array(cap); a.set(this.old); this.old = a;
      const b = new Uint8Array(cap); b.set(this.nw); this.nw = b;
    }
    this.pos[this.n] = x | (y << 9) | (z << 18);
    this.old[this.n] = o;
    this.nw[this.n] = v;
    this.n++;
  }
}

export class History {
  constructor(limit = 200) {
    this.undoStack = [];
    this.redoStack = [];
    this.limit = limit;
  }
  push(entry) {
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo() {
    const e = this.undoStack.pop();
    if (!e) return false;
    e.undo();
    this.redoStack.push(e);
    return true;
  }
  redo() {
    const e = this.redoStack.pop();
    if (!e) return false;
    e.redo();
    this.undoStack.push(e);
    return true;
  }
  top() {
    return this.undoStack[this.undoStack.length - 1] || null;
  }
  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

export class Model {
  constructor(sx = 32, sy = 32, sz = 32) {
    this.size = [sx, sy, sz];
    this.palette = [0, ...DEFAULT_PALETTE];
    this.layers = [new Layer('Capa 1')];
    this.active = 0;
    this.history = new History();
    this.dirty = new Set(); // chunk keys needing remesh
    this.listeners = {};
    this._rec = null;
    this._recLayer = null;
    this.floating = null; // Layer holding a lifted selection while it is moved
    this.glow = new Float32Array(256); // light emitted per palette color, 0..1
    this.env = { ...DEFAULT_ENV };     // render-mode lighting
    this.lights = [];                  // placed point lights (see addLight)
  }

  on(evt, cb) { (this.listeners[evt] ||= []).push(cb); }
  emit(evt, data) { for (const cb of this.listeners[evt] || []) cb(data); }

  get layer() { return this.layers[this.active]; }

  get chunkDims() { return this.size.map((s) => Math.ceil(s / CS)); }

  inBounds(x, y, z) {
    const [sx, sy, sz] = this.size;
    return x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
  }

  // All layers that render, including the floating selection on top.
  get renderLayers() {
    return this.floating ? [...this.layers, this.floating] : this.layers;
  }

  getComposite(x, y, z) {
    if (this.floating) {
      const f = this.floating.get(x, y, z);
      if (f) return f;
    }
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const L = this.layers[i];
      if (!L.visible) continue;
      const v = L.get(x, y, z);
      if (v) return v;
    }
    return 0;
  }

  // Bounding box of visible voxels: {min:[x,y,z], max:[x,y,z]} (inclusive) or null.
  bounds() {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const L of this.layers) {
      if (!L.visible) continue;
      L.forEach((x, y, z) => {
        if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
      });
    }
    return min[0] === Infinity ? null : { min, max };
  }

  totalCount() {
    let n = 0;
    for (const L of this.layers) n += L.count;
    return n;
  }

  // ---- dirty tracking -------------------------------------------------
  markDirty(x, y, z) {
    const cxs = [x >> 4], cys = [y >> 4], czs = [z >> 4];
    const lx = x & 15, ly = y & 15, lz = z & 15;
    if (lx === 0) cxs.push((x >> 4) - 1); else if (lx === 15) cxs.push((x >> 4) + 1);
    if (ly === 0) cys.push((y >> 4) - 1); else if (ly === 15) cys.push((y >> 4) + 1);
    if (lz === 0) czs.push((z >> 4) - 1); else if (lz === 15) czs.push((z >> 4) + 1);
    const [nx, ny, nz] = this.chunkDims;
    for (const cx of cxs) {
      if (cx < 0 || cx >= nx) continue;
      for (const cy of cys) {
        if (cy < 0 || cy >= ny) continue;
        for (const cz of czs) {
          if (cz < 0 || cz >= nz) continue;
          this.dirty.add(ckey(cx, cy, cz));
        }
      }
    }
  }

  markAllDirty(extraKeys) {
    for (const L of this.renderLayers) for (const k of L.chunks.keys()) this.dirty.add(k);
    if (extraKeys) for (const k of extraKeys) this.dirty.add(k);
    this.emit('remesh');
  }

  // ---- voxel edits (recorded) -------------------------------------------
  begin(layer = this.layer) {
    this._rec = new ChangeBuf();
    this._recLayer = layer;
  }

  setVoxel(x, y, z, v) {
    if (!this.inBounds(x, y, z)) return;
    const L = this._recLayer || this.layer;
    const old = L.set(x, y, z, v);
    if (old === v) return;
    if (this._rec) this._rec.push(x, y, z, old, v);
    this.markDirty(x, y, z);
  }

  end() {
    const rec = this._rec, L = this._recLayer;
    this._rec = null;
    this._recLayer = null;
    if (!rec || rec.n === 0) return false;
    const apply = (useNew) => {
      const arr = useNew ? rec.nw : rec.old;
      const order = useNew ? 1 : -1;
      const start = useNew ? 0 : rec.n - 1;
      for (let j = 0, i = start; j < rec.n; j++, i += order) {
        const p = rec.pos[i];
        const x = p & 511, y = (p >> 9) & 511, z = (p >> 18) & 511;
        L.set(x, y, z, arr[i]);
        this.markDirty(x, y, z);
      }
      this.emit('change');
    };
    this.history.push({ undo: () => apply(false), redo: () => apply(true) });
    this.emit('change');
    return true;
  }

  // Revert the open recording without adding a history entry.
  abort() {
    const rec = this._rec, L = this._recLayer;
    this._rec = null;
    this._recLayer = null;
    if (!rec) return;
    for (let i = rec.n - 1; i >= 0; i--) {
      const p = rec.pos[i];
      const x = p & 511, y = (p >> 9) & 511, z = (p >> 18) & 511;
      L.set(x, y, z, rec.old[i]);
      this.markDirty(x, y, z);
    }
    this.emit('change');
  }

  get recording() { return !!this._rec; }

  undo() { if (this.history.undo()) this.emit('change'); }
  redo() { if (this.history.redo()) this.emit('change'); }

  // ---- palette ---------------------------------------------------------
  setPaletteColor(i, hex) {
    const old = this.palette[i];
    if (old === hex) return;
    const apply = (h) => { this.palette[i] = h; this.emit('palette'); this.markAllDirty(); this.emit('change'); };
    apply(hex);
    this.history.push({ undo: () => apply(old), redo: () => apply(hex) });
  }

  // Light emitted by a palette color. `from` is the value before a live slider drag.
  setPaletteGlow(i, v, from = this.glow[i]) {
    v = Math.max(0, Math.min(1, v));
    const apply = (g) => { this.glow[i] = g; this.emit('palette'); this.markAllDirty(); this.emit('change'); };
    apply(v);
    if (from !== v) this.history.push({ undo: () => apply(from), redo: () => apply(v) });
  }

  // Change render environment settings; `from` is the state before a live drag.
  setEnv(patch, from = { ...this.env }) {
    const to = { ...this.env, ...patch };
    const apply = (e) => { this.env = { ...e }; this.emit('env'); this.emit('change'); };
    apply(to);
    if (Object.keys(to).some((k) => to[k] !== from[k])) this.history.push({ undo: () => apply(from), redo: () => apply(to) });
  }

  // ---- placed lights ---------------------------------------------------
  // A light: { id, type, pos:[x,y,z] (model units, voxel centers at .5), color,
  // power 0..1, range (voxels), shadow, pitch/yaw (degrees; where spot, area and
  // sun lights point), angle (spot cone, degrees), size (area side, voxels) }.
  // All changes are undoable.
  _lightsChanged() { this.emit('lights'); this.emit('change'); }

  getLight(id) { return this.lights.find((l) => l.id === id) || null; }

  clampLightPos(p) {
    return p.map((v, a) => Math.max(-8, Math.min(this.size[a] + 8, v)));
  }

  // Returns the new light, or null when the scene already has MAX_LIGHTS.
  addLight(props) {
    if (this.lights.length >= MAX_LIGHTS) return null;
    const L = { id: nextLightId++, ...LIGHT_DEFAULTS, ...props };
    L.pos = this.clampLightPos(L.pos);
    const doIt = () => { this.lights.push(L); this._lightsChanged(); };
    const undo = () => { this.lights = this.lights.filter((l) => l !== L); this._lightsChanged(); };
    doIt();
    this.history.push({ undo, redo: doIt });
    return L;
  }

  removeLight(id) {
    const L = this.getLight(id);
    if (!L) return;
    const at = this.lights.indexOf(L);
    const doIt = () => { this.lights = this.lights.filter((l) => l !== L); this._lightsChanged(); };
    const undo = () => { this.lights.splice(at, 0, L); this._lightsChanged(); };
    doIt();
    this.history.push({ undo, redo: doIt });
  }

  // Live change without history (while dragging); follow with updateLight(..., from).
  previewLight(id, patch) {
    const L = this.getLight(id);
    if (!L) return;
    Object.assign(L, patch);
    if (patch.pos) L.pos = this.clampLightPos(patch.pos);
    this._lightsChanged();
  }

  // `from` holds the values before a live drag (defaults to the current ones).
  updateLight(id, patch, from = null) {
    const L = this.getLight(id);
    if (!L) return;
    if (patch.pos) patch = { ...patch, pos: this.clampLightPos(patch.pos) };
    const before = {};
    for (const k of Object.keys(patch)) before[k] = from && k in from ? from[k] : L[k];
    const apply = (p) => { Object.assign(L, p, p.pos ? { pos: [...p.pos] } : {}); this._lightsChanged(); };
    apply(patch);
    const changed = Object.keys(patch).some((k) => JSON.stringify(patch[k]) !== JSON.stringify(before[k]));
    if (changed) this.history.push({ undo: () => apply(before), redo: () => apply(patch) });
  }

  addPaletteColor(hex) {
    if (this.palette.length >= 256) return -1;
    this.glow[this.palette.length] = 0;
    this.palette.push(hex);
    this.emit('palette');
    return this.palette.length - 1;
  }

  // ---- layers ----------------------------------------------------------
  _layersChanged() {
    this.active = Math.max(0, Math.min(this.active, this.layers.length - 1));
    this.emit('layers');
    this.markAllDirty();
    this.emit('change');
  }

  addLayer() {
    const L = new Layer(`Capa ${this.layers.length + 1}`);
    const at = this.active + 1;
    const doIt = () => { this.layers.splice(at, 0, L); this.active = at; this._layersChanged(); };
    const undo = () => {
      const i = this.layers.indexOf(L);
      if (i >= 0) this.layers.splice(i, 1);
      this.active = at - 1;
      this._layersChanged();
    };
    doIt();
    this.history.push({ undo, redo: doIt });
  }

  duplicateLayer() {
    const src = this.layer;
    const L = new Layer(`${src.name} copia`);
    L.setChunks(src.cloneChunks());
    const at = this.active + 1;
    const doIt = () => { this.layers.splice(at, 0, L); this.active = at; this._layersChanged(); };
    const undo = () => {
      const i = this.layers.indexOf(L);
      if (i >= 0) this.layers.splice(i, 1);
      this.active = at - 1;
      this._layersChanged();
    };
    doIt();
    this.history.push({ undo, redo: doIt });
  }

  removeLayer(at = this.active) {
    if (this.layers.length <= 1 || !this.layers[at]) return false;
    const L = this.layers[at];
    const keys = [...L.chunks.keys()];
    const doIt = () => { this.layers.splice(at, 1); this.active = Math.max(0, at - 1); this._layersChanged(); this.markAllDirty(keys); };
    const undo = () => { this.layers.splice(at, 0, L); this.active = at; this._layersChanged(); };
    doIt();
    this.history.push({ undo, redo: doIt });
    return true;
  }

  mergeDown() {
    const at = this.active;
    if (at === 0) return false;
    const upper = this.layers[at], lower = this.layers[at - 1];
    const before = lower.cloneChunks();
    const merged = lower.cloneChunks();
    const tmp = new Layer('tmp');
    tmp.chunks = merged;
    upper.forEach((x, y, z, v) => tmp.set(x, y, z, v));
    const doIt = () => {
      lower.setChunks(new Map([...merged].map(([k, c]) => [k, c.slice()])));
      const i = this.layers.indexOf(upper);
      if (i >= 0) this.layers.splice(i, 1);
      this.active = this.layers.indexOf(lower);
      this._layersChanged();
    };
    const undo = () => {
      lower.setChunks(new Map([...before].map(([k, c]) => [k, c.slice()])));
      const i = this.layers.indexOf(lower);
      this.layers.splice(i + 1, 0, upper);
      this.active = i + 1;
      this._layersChanged();
    };
    doIt();
    this.history.push({ undo, redo: doIt });
    return true;
  }

  moveLayer(dir) {
    const from = this.active, to = from + dir;
    if (to < 0 || to >= this.layers.length) return;
    const swap = (a, b) => {
      [this.layers[a], this.layers[b]] = [this.layers[b], this.layers[a]];
      this.active = b;
      this._layersChanged();
    };
    swap(from, to);
    this.history.push({ undo: () => swap(to, from), redo: () => swap(from, to) });
  }

  setActive(i) {
    this.active = i;
    this.emit('layers');
  }

  toggleVisible(i) {
    this.layers[i].visible = !this.layers[i].visible;
    this.emit('layers');
    this.markAllDirty();
  }

  toggleLocked(i) {
    this.layers[i].locked = !this.layers[i].locked;
    this.emit('layers');
  }

  renameLayer(i, name) {
    this.layers[i].name = name || this.layers[i].name;
    this.emit('layers');
  }

  clearLayer() {
    const L = this.layer;
    this.begin(L);
    const cells = [];
    L.forEach((x, y, z) => cells.push(x, y, z));
    for (let i = 0; i < cells.length; i += 3) this.setVoxel(cells[i], cells[i + 1], cells[i + 2], 0);
    this.end();
  }
}
