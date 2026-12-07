// Builds face-culled chunk geometry with per-vertex ambient occlusion.
import { CS, ckeyDecode } from './model.js';

const P = CS + 2; // padded size
const buf = new Uint8Array(P * P * P);
const AO_LEVELS = [0.42, 0.62, 0.82, 1.0];

const strides = [1, P, P * P];
const FACES = [];
for (let a = 0; a < 3; a++) {
  for (const s of [1, -1]) {
    const u = (a + 1) % 3, v = (a + 2) % 3;
    const corners = s > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
    const normal = [0, 0, 0]; normal[a] = s;
    FACES.push({ a, s, u, v, corners, normal, offN: s * strides[a], offU: strides[u], offV: strides[v] });
  }
}

/**
 * @param model Model
 * @param key chunk key
 * @param colors Float32Array of linear rgb per palette index (3 * 256)
 * @param ao boolean
 * @param glow optional Float32Array of emission (0..1) per palette index
 * @returns {{positions:Float32Array, normals:Float32Array, colors:Float32Array, glow:Float32Array|null, indices:Uint32Array}|null}
 */
export function buildChunk(model, key, colors, ao = true, glow = null) {
  const all = model.renderLayers;
  const visible = all.filter((L) => L.visible && L.chunks.has(key));
  if (visible.length === 0) return null;

  const [cx, cy, cz] = ckeyDecode(key);
  const ox = cx * CS - 1, oy = cy * CS - 1, oz = cz * CS - 1;
  const layers = all.filter((L) => L.visible);

  // Fill padded composite buffer.
  let i = 0;
  for (let z = 0; z < P; z++) {
    for (let y = 0; y < P; y++) {
      for (let x = 0; x < P; x++, i++) {
        const wx = ox + x, wy = oy + y, wz = oz + z;
        let v = 0;
        if (model.inBounds(wx, wy, wz)) {
          for (let l = layers.length - 1; l >= 0; l--) {
            v = layers[l].get(wx, wy, wz);
            if (v) break;
          }
        }
        buf[i] = v;
      }
    }
  }

  const pos = [], nor = [], col = [], idx = [], glw = [];
  let anyGlow = false;
  const p = [0, 0, 0];
  const aoV = [0, 0, 0, 0];
  let vert = 0;

  for (let z = 1; z <= CS; z++) {
    for (let y = 1; y <= CS; y++) {
      for (let x = 1; x <= CS; x++) {
        const bi = x + y * P + z * P * P;
        const v = buf[bi];
        if (!v) continue;
        const r = colors[v * 3], g = colors[v * 3 + 1], b = colors[v * 3 + 2];
        const e = glow ? glow[v] : 0;
        if (e > 0) anyGlow = true;
        p[0] = ox + x; p[1] = oy + y; p[2] = oz + z;

        for (let f = 0; f < 6; f++) {
          const F = FACES[f];
          const n = bi + F.offN;
          if (buf[n]) continue;

          for (let c = 0; c < 4; c++) {
            const [cu, cv] = F.corners[c];
            const du = cu ? F.offU : -F.offU;
            const dv = cv ? F.offV : -F.offV;
            let level = 3;
            if (ao) {
              const s1 = buf[n + du] ? 1 : 0;
              const s2 = buf[n + dv] ? 1 : 0;
              const cr = buf[n + du + dv] ? 1 : 0;
              level = s1 && s2 ? 0 : 3 - (s1 + s2 + cr);
            }
            aoV[c] = level;
            const q = [p[0], p[1], p[2]];
            if (F.s > 0) q[F.a] += 1;
            q[F.u] += cu;
            q[F.v] += cv;
            pos.push(q[0], q[1], q[2]);
            nor.push(F.normal[0], F.normal[1], F.normal[2]);
            // glowing voxels are lit from within: no ambient occlusion
            const k = e > 0 ? 1 : AO_LEVELS[level];
            col.push(r * k, g * k, b * k);
            glw.push(e);
          }
          if (aoV[0] + aoV[2] < aoV[1] + aoV[3]) {
            idx.push(vert, vert + 1, vert + 3, vert + 1, vert + 2, vert + 3);
          } else {
            idx.push(vert, vert + 1, vert + 2, vert, vert + 2, vert + 3);
          }
          vert += 4;
        }
      }
    }
  }

  if (vert === 0) return null;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    colors: new Float32Array(col),
    glow: anyGlow ? new Float32Array(glw) : null,
    indices: new Uint32Array(idx)
  };
}
