// Renders small preview images of models (used by the template picker).
import * as THREE from 'three';
import { buildChunk } from './mesher.js';

let renderer = null;

export function renderThumbnail(model, size = 112) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  }
  renderer.setSize(size, size, false);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x50505a, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(1, 2, 1.4);
  scene.add(sun);

  const lin = new Float32Array(256 * 3);
  const c = new THREE.Color();
  model.palette.forEach((hex, i) => {
    if (!i) return;
    c.setHex(hex);
    lin[i * 3] = c.r; lin[i * 3 + 1] = c.g; lin[i * 3 + 2] = c.b;
  });

  const [sx, sy, sz] = model.size;
  const group = new THREE.Group();
  group.position.set(-sx / 2, -sy / 2, -sz / 2);
  scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const geos = [];
  for (const key of model.layers[0].chunks.keys()) {
    const d = buildChunk(model, key, lin, true);
    if (!d) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.colors, 3));
    g.setIndex(new THREE.BufferAttribute(d.indices, 1));
    geos.push(g);
    group.add(new THREE.Mesh(g, mat));
  }

  const r = Math.max(sx, sy, sz) * 0.62;
  const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.1, r * 20);
  cam.position.set(r * 2.2, r * 1.7, r * 2.9);
  cam.lookAt(0, 0, 0);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');

  geos.forEach((g) => g.dispose());
  mat.dispose();
  return url;
}
