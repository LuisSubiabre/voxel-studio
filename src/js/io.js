import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { Model, Layer, MAX_SIZE, MAX_LIGHTS, LIGHT_TYPES } from './model.js';
import { buildChunk } from './mesher.js';

const native = window.api || null;
export const isNative = !!native;

export const FILTER_PROJECT = [{ name: 'Proyecto Voxel Studio', extensions: ['vxs'] }];

// ---- file access (Electron or browser fallback) -------------------------
export async function saveBytes(bytes, { defaultPath, filters, filePath } = {}) {
  if (native) return native.saveFile({ data: bytes, defaultPath, filters, filePath });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = defaultPath || 'archivo';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return defaultPath;
}

export async function openBytes({ filters } = {}) {
  if (native) return native.openFile({ filters });
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = (filters || []).flatMap((f) => f.extensions.map((e) => '.' + e)).join(',');
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return resolve(null);
      resolve({ path: f.name, data: new Uint8Array(await f.arrayBuffer()) });
    };
    input.click();
  });
}

// ---- compression helpers ---------------------------------------------
async function gzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function gunzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

// ---- project format (.vxs = gzipped JSON) ------------------------------
export async function serialize(model) {
  const doc = {
    format: 'voxel-studio',
    version: 1,
    size: model.size,
    palette: model.palette.slice(1).map((c) => '#' + c.toString(16).padStart(6, '0')),
    glow: Array.from(model.glow.subarray(1, model.palette.length), (g) => Math.round(g * 1000) / 1000),
    env: { ...model.env, bg: '#' + model.env.bg.toString(16).padStart(6, '0') },
    lights: model.lights.map((l) => ({
      type: l.type, pos: l.pos, color: '#' + l.color.toString(16).padStart(6, '0'), power: l.power, range: l.range,
      shadow: l.shadow, pitch: l.pitch, yaw: l.yaw, angle: l.angle, size: l.size
    })),
    active: model.active,
    layers: model.layers.map((L) => ({
      name: L.name,
      visible: L.visible,
      locked: L.locked,
      chunks: Object.fromEntries([...L.chunks].filter(([, c]) => c.some((v) => v)).map(([k, c]) => [k, toBase64(c)]))
    }))
  };
  return gzip(new TextEncoder().encode(JSON.stringify(doc)));
}

export async function deserialize(bytes) {
  let raw = bytes;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) raw = await gunzip(bytes);
  const doc = JSON.parse(new TextDecoder().decode(raw));
  if (doc.format !== 'voxel-studio') throw new Error('No es un proyecto de Voxel Studio');
  const size = doc.size.map((v) => Math.max(1, Math.min(MAX_SIZE, v | 0)));
  const m = new Model(...size);
  m.palette = [0, ...doc.palette.map((h) => parseInt(h.slice(1), 16))];
  (doc.glow || []).forEach((g, i) => { if (i + 1 < 256) m.glow[i + 1] = Math.max(0, Math.min(1, +g || 0)); });
  if (doc.env) {
    const e = doc.env;
    if (Number.isFinite(e.light)) m.env.light = Math.max(0, Math.min(1, e.light));
    if (Number.isFinite(e.bloom)) m.env.bloom = Math.max(0, Math.min(1, e.bloom));
    if (typeof e.bg === 'string' && /^#[0-9a-f]{6}$/i.test(e.bg)) m.env.bg = parseInt(e.bg.slice(1), 16);
  }
  for (const l of Array.isArray(doc.lights) ? doc.lights.slice(0, MAX_LIGHTS) : []) {
    if (!Array.isArray(l.pos) || l.pos.length !== 3 || !l.pos.every(Number.isFinite)) continue;
    const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    m.addLight({
      pos: l.pos,
      color: typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color) ? parseInt(l.color.slice(1), 16) : 0xffd9a8,
      power: num(l.power, 0, 1, 0.6),
      range: num(l.range, 2, 128, 16),
      shadow: l.shadow !== false,
      type: LIGHT_TYPES.includes(l.type) ? l.type : 'point',
      pitch: num(l.pitch, -90, 90, -60),
      yaw: num(l.yaw, -360, 360, 0),
      angle: num(l.angle, 5, 80, 35),
      size: num(l.size, 1, 32, 4)
    });
  }
  m.history.clear(); // loading is not an undoable step
  m.layers = doc.layers.map((l) => {
    const L = new Layer(l.name);
    L.visible = l.visible !== false;
    L.locked = !!l.locked;
    for (const [k, b64] of Object.entries(l.chunks || {})) L.chunks.set(Number(k), fromBase64(b64));
    L.recount();
    return L;
  });
  if (!m.layers.length) m.layers = [new Layer('Capa 1')];
  m.active = Math.min(doc.active || 0, m.layers.length - 1);
  return m;
}

// ---- mesh export ------------------------------------------------------
function exportMesh(model) {
  const lin = new Float32Array(256 * 3);
  const c = new THREE.Color();
  for (let i = 1; i < model.palette.length; i++) {
    c.setHex(model.palette[i]);
    lin[i * 3] = c.r; lin[i * 3 + 1] = c.g; lin[i * 3 + 2] = c.b;
  }
  const keys = new Set();
  for (const L of model.layers) if (L.visible) for (const k of L.chunks.keys()) keys.add(k);
  const parts = [];
  let nv = 0, ni = 0;
  for (const k of keys) {
    const d = buildChunk(model, k, lin, false);
    if (d) { parts.push(d); nv += d.positions.length; ni += d.indices.length; }
  }
  if (!parts.length) return null;
  const pos = new Float32Array(nv), nor = new Float32Array(nv), col = new Float32Array(nv), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  const [sx, , sz] = model.size;
  for (const d of parts) {
    for (let i = 0; i < d.positions.length; i += 3) {
      pos[vo + i] = d.positions[i] - sx / 2;
      pos[vo + i + 1] = d.positions[i + 1];
      pos[vo + i + 2] = d.positions[i + 2] - sz / 2;
    }
    nor.set(d.normals, vo);
    col.set(d.colors, vo);
    const base = vo / 3;
    for (let i = 0; i < d.indices.length; i++) idx[io + i] = d.indices[i] + base;
    vo += d.positions.length;
    io += d.indices.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.name = 'voxel_model';
  return mesh;
}

// OBJ with per-vertex sRGB colors ("v x y z r g b"), read by Blender, MeshLab, etc.
export function exportOBJ(model) {
  const mesh = exportMesh(model);
  if (!mesh) return null;
  const g = mesh.geometry;
  const pos = g.attributes.position.array, col = g.attributes.color.array, nor = g.attributes.normal.array;
  const idx = g.index.array;
  const c = new THREE.Color();
  const lines = ['# Voxel Studio', 'o voxel_model'];
  for (let i = 0; i < pos.length; i += 3) {
    c.setRGB(col[i], col[i + 1], col[i + 2]); // working (linear) space
    const hex = c.getHex(); // sRGB
    const [r, gg, b] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => v / 255);
    lines.push(`v ${pos[i]} ${pos[i + 1]} ${pos[i + 2]} ${r.toFixed(4)} ${gg.toFixed(4)} ${b.toFixed(4)}`);
  }
  // one normal per face direction
  const normals = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const n of normals) lines.push(`vn ${n[0]} ${n[1]} ${n[2]}`);
  const nIndex = (vi) => {
    const x = nor[vi * 3], y = nor[vi * 3 + 1];
    return x > 0.5 ? 1 : x < -0.5 ? 2 : y > 0.5 ? 3 : y < -0.5 ? 4 : nor[vi * 3 + 2] > 0.5 ? 5 : 6;
  };
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], d = idx[i + 2], n = nIndex(a);
    lines.push(`f ${a + 1}//${n} ${b + 1}//${n} ${d + 1}//${n}`);
  }
  return new TextEncoder().encode(lines.join('\n') + '\n');
}

export async function exportGLB(model) {
  const mesh = exportMesh(model);
  if (!mesh) return null;
  const buf = await new GLTFExporter().parseAsync(mesh, { binary: true });
  return new Uint8Array(buf);
}

export async function blobToBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}
