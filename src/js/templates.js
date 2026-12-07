// Starter models for easy mode. Built procedurally on a 16³ canvas, symmetric on X
// (x ↔ 15 - x) so they work well with mirror editing. Colors are default palette indices.
import { Model } from './model.js';

export const EASY_SIZE = 16;

const C = {
  dark: 1, red: 3, orange: 4, yellow: 5, green: 7, blue: 10, sky: 11, cyan: 12,
  white: 13, slate: 16, wood: 17, brown: 18, skin: 19, cream: 20, leaf: 25
};

function box(L, x0, y0, z0, x1, y1, z1, c) {
  for (let z = z0; z <= z1; z++)
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) L.set(x, y, z, c);
}

const builders = {
  house(L) {
    box(L, 3, 0, 3, 12, 0, 12, C.brown); // floor
    box(L, 3, 1, 3, 12, 5, 12, C.cream); // walls
    box(L, 4, 1, 4, 11, 5, 11, 0); // hollow
    box(L, 7, 1, 12, 8, 3, 12, 0); // door
    box(L, 7, 1, 12, 8, 3, 12, C.wood);
    box(L, 4, 2, 12, 5, 3, 12, C.sky); // windows
    box(L, 10, 2, 12, 11, 3, 12, C.sky);
    box(L, 4, 2, 3, 5, 3, 3, C.sky);
    box(L, 10, 2, 3, 11, 3, 3, C.sky);
    for (let i = 0; i < 5; i++) box(L, 2 + i, 6 + i, 2, 13 - i, 6 + i, 13, C.red); // roof
  },

  tree(L) {
    box(L, 7, 0, 7, 8, 5, 8, C.wood);
    for (let z = 0; z < 16; z++)
      for (let y = 4; y < 15; y++)
        for (let x = 0; x < 16; x++) {
          const d = (x - 7.5) ** 2 + ((y - 9.5) * 1.15) ** 2 + (z - 7.5) ** 2;
          if (d <= 4.6 ** 2) L.set(x, y, z, (x + 2 * y + z) % 5 === 0 ? C.leaf : C.green);
        }
  },

  character(L) {
    box(L, 5, 0, 7, 6, 3, 8, C.blue); // legs
    box(L, 9, 0, 7, 10, 3, 8, C.blue);
    box(L, 5, 0, 7, 6, 0, 8, C.slate); // shoes
    box(L, 9, 0, 7, 10, 0, 8, C.slate);
    box(L, 5, 4, 6, 10, 8, 9, C.red); // body
    box(L, 3, 5, 7, 4, 8, 8, C.red); // arms
    box(L, 11, 5, 7, 12, 8, 8, C.red);
    box(L, 3, 4, 7, 4, 4, 8, C.skin); // hands
    box(L, 11, 4, 7, 12, 4, 8, C.skin);
    box(L, 5, 9, 5, 10, 14, 10, C.skin); // head
    box(L, 5, 14, 5, 10, 14, 10, C.wood); // hair
    box(L, 5, 11, 5, 10, 13, 5, C.wood);
    box(L, 6, 11, 10, 6, 12, 10, C.dark); // eyes
    box(L, 9, 11, 10, 9, 12, 10, C.dark);
    box(L, 7, 10, 10, 8, 10, 10, C.red); // mouth
  },

  car(L) {
    box(L, 4, 1, 1, 11, 3, 14, C.red); // body
    box(L, 5, 4, 4, 10, 6, 10, C.red); // cabin
    box(L, 5, 4, 4, 10, 5, 10, C.cyan); // glass
    box(L, 6, 4, 5, 9, 5, 9, C.red); // cabin core
    box(L, 4, 2, 14, 5, 2, 14, C.yellow); // headlights
    box(L, 10, 2, 14, 11, 2, 14, C.yellow);
    box(L, 4, 2, 1, 5, 2, 1, C.orange); // tail lights
    box(L, 10, 2, 1, 11, 2, 1, C.orange);
    for (const z of [2, 11]) { // wheels
      box(L, 3, 0, z, 4, 1, z + 2, C.dark);
      box(L, 11, 0, z, 12, 1, z + 2, C.dark);
    }
  },

  mushroom(L) {
    box(L, 6, 0, 6, 9, 5, 9, C.cream);
    const radii = [7.2, 7, 6.2, 5, 3.2];
    radii.forEach((r, i) => {
      const y = 6 + i;
      for (let z = 0; z < 16; z++)
        for (let x = 0; x < 16; x++) {
          if ((x - 7.5) ** 2 + (z - 7.5) ** 2 > r * r) continue;
          const edge = (x - 7.5) ** 2 + (z - 7.5) ** 2 > (r - 1.3) ** 2 || i === radii.length - 1;
          const spot = edge && (Math.abs(x - 7.5) * 3 + z * 5 + y * 7) % 11 < 2;
          L.set(x, y, z, spot ? C.white : C.red);
        }
    });
  },

  blank() {}
};

export const TEMPLATES = [
  { id: 'blank', name: 'En blanco' },
  { id: 'house', name: 'Casa' },
  { id: 'tree', name: 'Árbol' },
  { id: 'character', name: 'Personaje' },
  { id: 'car', name: 'Coche' },
  { id: 'mushroom', name: 'Seta' }
];

export function buildTemplate(id) {
  const m = new Model(EASY_SIZE, EASY_SIZE, EASY_SIZE);
  const L = m.layers[0];
  (builders[id] || builders.blank)(L);
  return m;
}
