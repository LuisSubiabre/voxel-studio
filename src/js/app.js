import { Model, MAX_SIZE } from './model.js';
import { View } from './view.js';
import { Editor, TOOLS } from './tools.js';
import * as io from './io.js';

// ---- icons --------------------------------------------------------------
const svg = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICONS = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  pencil: svg('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>'),
  erase: svg('<path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8z"/><path d="M9 11l5 5"/>'),
  paint: svg('<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 3-1 3s4 0 6-2c1.2-1.2 1.5-2.6 1.4-3.6"/>'),
  fill: svg('<path d="M5 11l6-6 8 8-6 6a2 2 0 0 1-2.8 0L5 13.8a2 2 0 0 1 0-2.8z"/><path d="M5 12h14"/><path d="M20 17c0 1.1-.6 2-1.5 2S17 18.1 17 17s1.5-3 1.5-3 1.5 1.9 1.5 3z"/>'),
  picker: svg('<path d="M14 6l4 4"/><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L18 9l-3-3z"/><path d="M15 7l-9 9-1 4 4-1 9-9"/>'),
  box: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>'),
  line: svg('<path d="M6 18L18 6"/><circle cx="5" cy="19" r="1.6"/><circle cx="19" cy="5" r="1.6"/>'),
  grid: svg('<path d="M3 9h18M3 15h18M9 3v18M15 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  target: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  merge: svg('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>')
};

const $ = (id) => document.getElementById(id);
const isMac = io.isNative ? window.api.platform === 'darwin' : /Mac/.test(navigator.platform);

// ---- core objects ---------------------------------------------------------
const view = new View($('viewport'));
const editor = new Editor(view);
let model = null;
let filePath = null;
let savedTop = null;
let msgTimer = null;

function setModel(m, path = null) {
  model = m;
  filePath = path;
  view.setModel(m);
  editor.setModel(m);
  editor.color = Math.min(editor.color, m.palette.length - 1) || 1;
  view.setMirror(editor.mirror);
  m.on('change', onChange);
  m.on('layers', renderLayers);
  m.on('palette', renderPalette);
  savedTop = m.history.top();
  renderPalette();
  renderLayers();
  onChange();
}

const isDirty = () => model && model.history.top() !== savedTop;

function onChange() {
  $('st-count').textContent = `${model.totalCount().toLocaleString('es')} vóxeles · ${model.size.join('×')}`;
  updateTitle();
}

function updateTitle() {
  const name = filePath ? filePath.split(/[\\/]/).pop() : 'Sin título';
  document.title = `${name}${isDirty() ? ' •' : ''} — Voxel Studio`;
}

function message(text, ms = 3000) {
  $('st-msg').textContent = text;
  clearTimeout(msgTimer);
  if (text && ms) msgTimer = setTimeout(() => ($('st-msg').textContent = ''), ms);
}

// ---- toolbar ----------------------------------------------------------------
const toolbar = $('toolbar');
const toolButtons = {};
for (const t of TOOLS) {
  const b = document.createElement('button');
  b.className = 'icon-btn';
  b.innerHTML = ICONS[t.id];
  b.title = `${t.name} (${t.key})\n${t.hint}`;
  b.onclick = () => editor.setTool(t.id);
  toolbar.appendChild(b);
  toolButtons[t.id] = b;
}
toolbar.appendChild(Object.assign(document.createElement('div'), { className: 'sep' }));
const mirrorButtons = {};
for (const ax of ['x', 'y', 'z']) {
  const b = document.createElement('button');
  b.className = 'icon-btn axis';
  b.textContent = ax.toUpperCase();
  b.title = `Simetría en ${ax.toUpperCase()} (${ax.toUpperCase()})`;
  b.onclick = () => toggleMirror(ax);
  toolbar.appendChild(b);
  mirrorButtons[ax] = b;
}

function toggleMirror(ax) {
  editor.mirror[ax] = !editor.mirror[ax];
  mirrorButtons[ax].classList.toggle('active', editor.mirror[ax]);
  view.setMirror(editor.mirror);
}

editor.onToolChange = (id) => {
  for (const [k, b] of Object.entries(toolButtons)) b.classList.toggle('active', k === id);
  const t = TOOLS.find((x) => x.id === id);
  message(t.hint, 2500);
};
editor.onMessage = (m) => message(m, m ? 4000 : 0);
editor.onColorPicked = () => renderPalette();
editor.onHoverCell = (c) => { $('st-coords').textContent = c ? `x ${c[0]}  y ${c[1]}  z ${c[2]}` : '—'; };

$('menu-btn').innerHTML = ICONS.menu;
$('btn-grid').innerHTML = ICONS.grid;
$('btn-render').innerHTML = ICONS.sun;
$('btn-camera').innerHTML = ICONS.target;
$('btn-grid').classList.add('active');
$('btn-grid').onclick = toggleGrid;
$('btn-render').onclick = toggleRender;
$('btn-camera').onclick = () => view.resetCamera();

function toggleGrid() {
  view.setGridVisible(!view.gridVisible);
  $('btn-grid').classList.toggle('active', view.gridVisible);
}
function toggleRender() {
  view.setRenderMode(!view.renderMode);
  $('btn-render').classList.toggle('active', view.renderMode);
}

// ---- palette ----------------------------------------------------------------
const hex6 = (n) => '#' + n.toString(16).padStart(6, '0');
const colorInput = $('color-input');
let editing = null; // { index, old }

function renderPalette() {
  const el = $('palette');
  el.innerHTML = '';
  model.palette.forEach((c, i) => {
    if (i === 0) return;
    const s = document.createElement('div');
    s.className = 'swatch' + (i === editor.color ? ' selected' : '');
    s.style.background = hex6(c);
    s.title = `${hex6(c)} · doble clic para editar`;
    s.onclick = () => { editor.color = i; renderPalette(); };
    s.ondblclick = () => editColor(i);
    el.appendChild(s);
  });
  if (model.palette.length < 256) {
    const add = document.createElement('div');
    add.className = 'swatch add';
    add.textContent = '+';
    add.title = 'Añadir color';
    add.onclick = () => {
      const i = model.addPaletteColor(model.palette[editor.color] ?? 0xffffff);
      if (i > 0) { editor.color = i; renderPalette(); editColor(i); }
    };
    el.appendChild(add);
  }
  $('color-hex').textContent = hex6(model.palette[editor.color] ?? 0);
}

function editColor(i) {
  editing = { index: i, old: model.palette[i] };
  colorInput.value = hex6(model.palette[i]);
  colorInput.click();
}
colorInput.addEventListener('input', () => {
  if (!editing) return;
  model.palette[editing.index] = parseInt(colorInput.value.slice(1), 16);
  view.updatePalette();
  model.markAllDirty();
  renderPalette();
});
colorInput.addEventListener('change', () => {
  if (!editing) return;
  const nw = parseInt(colorInput.value.slice(1), 16);
  model.palette[editing.index] = editing.old;
  model.setPaletteColor(editing.index, nw);
  editing = null;
});

// ---- layers -----------------------------------------------------------------
const layerBtns = {
  'layer-add': ['plus', () => model.addLayer()],
  'layer-dup': ['copy', () => model.duplicateLayer()],
  'layer-merge': ['merge', () => model.mergeDown()],
  'layer-up': ['up', () => model.moveLayer(1)],
  'layer-down': ['down', () => model.moveLayer(-1)],
  'layer-del': ['trash', () => model.removeLayer()]
};
for (const [id, [icon, fn]] of Object.entries(layerBtns)) {
  $(id).innerHTML = ICONS[icon];
  $(id).onclick = fn;
}

function renderLayers() {
  const ul = $('layers');
  ul.innerHTML = '';
  for (let i = model.layers.length - 1; i >= 0; i--) {
    const L = model.layers[i];
    const li = document.createElement('li');
    li.className = (i === model.active ? 'active' : '') + (L.visible ? '' : ' hidden');

    const eye = document.createElement('button');
    eye.className = 'icon-btn sm' + (L.visible ? ' on' : '');
    eye.innerHTML = L.visible ? ICONS.eye : ICONS.eyeOff;
    eye.title = L.visible ? 'Ocultar' : 'Mostrar';
    eye.onclick = (e) => { e.stopPropagation(); model.toggleVisible(i); };

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = L.name;
    name.title = 'Doble clic para renombrar';
    name.ondblclick = (e) => {
      e.stopPropagation();
      const input = document.createElement('input');
      input.value = L.name;
      name.replaceWith(input);
      input.focus();
      input.select();
      const done = () => model.renameLayer(i, input.value.trim());
      input.onblur = done;
      input.onkeydown = (ev) => {
        if (ev.key === 'Enter') input.blur();
        if (ev.key === 'Escape') { input.value = L.name; input.blur(); }
      };
    };

    const lock = document.createElement('button');
    lock.className = 'icon-btn sm' + (L.locked ? ' on' : '');
    lock.innerHTML = L.locked ? ICONS.lock : ICONS.unlock;
    lock.title = L.locked ? 'Desbloquear' : 'Bloquear';
    lock.onclick = (e) => { e.stopPropagation(); model.toggleLocked(i); };

    li.append(eye, name, lock);
    li.onclick = () => model.setActive(i);
    ul.appendChild(li);
  }
  $('layer-merge').disabled = model.active === 0;
  $('layer-del').disabled = model.layers.length <= 1;
  $('layer-up').disabled = model.active === model.layers.length - 1;
  $('layer-down').disabled = model.active === 0;
}

// ---- dialogs ----------------------------------------------------------------
const dlg = $('dialog');
const dlgForm = $('dialog-form');

function openDialog(html) {
  dlgForm.innerHTML = html;
  return new Promise((resolve) => {
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      resolve(Object.fromEntries(new FormData(dlgForm)));
    };
    dlg.returnValue = '';
    dlg.showModal();
    const first = dlgForm.querySelector('input');
    if (first) first.select();
  });
}

const actions = (ok = 'Aceptar') =>
  `<div class="actions"><button value="cancel" formnovalidate>Cancelar</button><button value="ok" class="primary">${ok}</button></div>`;

function confirmDiscard() {
  return !isDirty() || confirm('Hay cambios sin guardar. ¿Quieres descartarlos?');
}

async function newProject() {
  if (!confirmDiscard()) return;
  const [sx, sy, sz] = model.size;
  const r = await openDialog(`
    <h2>Nuevo proyecto</h2>
    <label>Tamaño (X · Y · Z)
      <span class="dims">
        <input type="number" name="x" min="1" max="${MAX_SIZE}" value="${sx}" required>
        <input type="number" name="y" min="1" max="${MAX_SIZE}" value="${sy}" required>
        <input type="number" name="z" min="1" max="${MAX_SIZE}" value="${sz}" required>
      </span>
    </label>
    ${actions('Crear')}`);
  if (!r) return;
  const clamp = (v) => Math.max(1, Math.min(MAX_SIZE, parseInt(v, 10) || 32));
  setModel(new Model(clamp(r.x), clamp(r.y), clamp(r.z)));
}

async function openProject() {
  if (!confirmDiscard()) return;
  const f = await io.openBytes({ filters: io.FILTER_PROJECT });
  if (!f) return;
  try {
    setModel(await io.deserialize(f.data), io.isNative ? f.path : null);
    message('Proyecto abierto');
  } catch (err) {
    alert('No se pudo abrir el archivo:\n' + err.message);
  }
}

async function saveProject(as = false) {
  const bytes = await io.serialize(model);
  const p = await io.saveBytes(bytes, {
    defaultPath: filePath || 'modelo.vxs',
    filters: io.FILTER_PROJECT,
    filePath: as ? null : filePath
  });
  if (!p) return;
  if (io.isNative) filePath = p;
  savedTop = model.history.top();
  updateTitle();
  message('Guardado');
}

const baseName = () => (filePath ? filePath.split(/[\\/]/).pop().replace(/\.vxs$/i, '') : 'modelo');

async function exportMesh(kind) {
  view.flushDirty();
  const bytes = kind === 'obj' ? io.exportOBJ(model) : await io.exportGLB(model);
  if (!bytes) return message('No hay vóxeles que exportar');
  const ext = kind === 'obj' ? 'obj' : 'glb';
  const p = await io.saveBytes(bytes, {
    defaultPath: `${baseName()}.${ext}`,
    filters: [{ name: kind === 'obj' ? 'Wavefront OBJ' : 'glTF binario', extensions: [ext] }]
  });
  if (p) message('Exportado');
}

async function exportPNG() {
  const r = await openDialog(`
    <h2>Exportar imagen</h2>
    <label>Escala <select name="scale"><option value="1">1×</option><option value="2" selected>2×</option><option value="4">4×</option></select></label>
    <label>Fondo transparente <input type="checkbox" name="transparent" checked></label>
    ${actions('Exportar')}`);
  if (!r) return;
  const blob = await view.capturePNG({ scale: Number(r.scale), transparent: !!r.transparent });
  const p = await io.saveBytes(await io.blobToBytes(blob), {
    defaultPath: `${baseName()}.png`, filters: [{ name: 'Imagen PNG', extensions: ['png'] }]
  });
  if (p) message('Imagen exportada');
}

async function exportSprites() {
  const r = await openDialog(`
    <h2>Sprites isométricos</h2>
    <label>Tamaño de cuadro <select name="frame"><option>64</option><option selected>128</option><option>256</option><option>512</option></select></label>
    <label>Direcciones <select name="dirs"><option>1</option><option>4</option><option selected>8</option></select></label>
    <label>Elevación (°) <input type="number" name="el" min="0" max="90" value="30"></label>
    ${actions('Exportar')}`);
  if (!r) return;
  const blob = await view.captureSprites({ frame: Number(r.frame), dirs: Number(r.dirs), elevation: Number(r.el) });
  const p = await io.saveBytes(await io.blobToBytes(blob), {
    defaultPath: `${baseName()}_sprites.png`, filters: [{ name: 'Imagen PNG', extensions: ['png'] }]
  });
  if (p) message('Sprites exportados');
}

function showHelp() {
  const k = (s) => `<kbd>${s}</kbd>`;
  const mod = isMac ? '⌘' : 'Ctrl';
  openDialog(`
    <h2>Atajos</h2>
    <div class="help">
      ${TOOLS.map((t) => `${k(t.key)}<span>${t.name}</span>`).join('')}
      ${k('X')} ${k('Y')} ${k('Z')}<span>Simetría por eje</span>
      ${k('Shift')}<span>Borrar con lápiz, caja o línea</span>
      ${k('Alt')}<span>Cuentagotas rápido</span>
      ${k('[')} ${k(']')}<span>Color anterior / siguiente</span>
      ${k('G')}<span>Cuadrícula</span>
      ${k('R')}<span>Modo render</span>
      ${k('C')}<span>Centrar cámara</span>
      ${k(mod + '+Z')}<span>Deshacer</span>
      ${k(mod + '+Y')}<span>Rehacer</span>
      ${k('Clic der.')}<span>Orbitar</span>
      ${k('Shift + clic der.')}<span>Desplazar (o botón central)</span>
      ${k('Rueda')}<span>Zoom</span>
    </div>
    <div class="actions"><button value="ok" class="primary">Cerrar</button></div>`);
}

// ---- actions & menu ---------------------------------------------------------
const ACTIONS = {
  new: newProject,
  open: openProject,
  save: () => saveProject(false),
  saveAs: () => saveProject(true),
  'export-obj': () => exportMesh('obj'),
  'export-glb': () => exportMesh('glb'),
  'export-png': exportPNG,
  'export-sprites': exportSprites,
  undo: () => { editor.cancel(); model.undo(); },
  redo: () => { editor.cancel(); model.redo(); },
  'clear-layer': () => model.clearLayer(),
  'toggle-grid': toggleGrid,
  'toggle-render': toggleRender,
  'reset-camera': () => view.resetCamera(),
  help: showHelp
};

function run(action) {
  if (dlg.open) return;
  ACTIONS[action]?.();
}

if (io.isNative) window.api.onMenu(run);

// Browser fallback menu (the Electron build uses the native menu).
const FALLBACK_MENU = [
  ['Nuevo…', 'new'], ['Abrir…', 'open'], ['Guardar', 'save'], null,
  ['Exportar OBJ…', 'export-obj'], ['Exportar glTF…', 'export-glb'], ['Exportar PNG…', 'export-png'], ['Sprites isométricos…', 'export-sprites'], null,
  ['Deshacer', 'undo'], ['Rehacer', 'redo'], ['Limpiar capa', 'clear-layer'], null, ['Atajos', 'help']
];
$('menu-btn').onclick = () => {
  const r = $('menu-btn').getBoundingClientRect();
  if (io.isNative) return window.api.showMenu(r.left, r.bottom + 4);
  let m = document.getElementById('fallback-menu');
  if (m) return m.remove();
  m = document.createElement('div');
  m.id = 'fallback-menu';
  m.className = 'panel';
  Object.assign(m.style, { top: `${r.bottom + 6}px`, left: `${r.left}px`, padding: '4px', zIndex: 10, minWidth: '180px' });
  for (const it of FALLBACK_MENU) {
    if (!it) { m.appendChild(Object.assign(document.createElement('div'), { style: 'height:1px;background:var(--line);margin:4px' })); continue; }
    const b = document.createElement('div');
    b.textContent = it[0];
    Object.assign(b.style, { padding: '6px 10px', borderRadius: '6px', cursor: 'pointer' });
    b.onmouseenter = () => (b.style.background = 'var(--hover)');
    b.onmouseleave = () => (b.style.background = '');
    b.onclick = () => { m.remove(); run(it[1]); };
    m.appendChild(b);
  }
  document.body.appendChild(m);
  setTimeout(() => document.addEventListener('pointerdown', (e) => { if (!m.contains(e.target)) m.remove(); }, { once: true }));
};

// ---- keyboard ---------------------------------------------------------------
const MENU_COMBOS = { z: 'undo', y: 'redo', s: 'save', o: 'open', n: 'new', e: 'export-png' };

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') || dlg.open) return;
  if (e.key === 'Alt') e.preventDefault();
  editor.setMods(e);
  const k = e.key.toLowerCase();

  if (e.ctrlKey || e.metaKey) {
    if (k === 'z' && e.shiftKey) { e.preventDefault(); return run('redo'); }
    if (k === 's' && e.shiftKey) { if (!(isMac && io.isNative)) { e.preventDefault(); run('saveAs'); } return; }
    // On macOS the native menu already handles its accelerators.
    if (MENU_COMBOS[k] && !(isMac && io.isNative)) { e.preventDefault(); run(MENU_COMBOS[k]); }
    return;
  }
  if (e.altKey) return;

  if (k === 'escape') return editor.cancel();
  const tool = TOOLS.find((t) => t.key.toLowerCase() === k);
  if (tool) return editor.setTool(tool.id);
  if (k === 'x' || k === 'y' || k === 'z') return toggleMirror(k);
  if (k === 'g') return toggleGrid();
  if (k === 'r') return toggleRender();
  if (k === 'c') return view.resetCamera();
  if (k === '?' || k === 'f1') { e.preventDefault(); return showHelp(); }
  if (k === '[' || k === ']') {
    const n = model.palette.length - 1;
    editor.color = ((editor.color - 1 + (k === ']' ? 1 : n - 1)) % n) + 1;
    renderPalette();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Alt') e.preventDefault();
  editor.setMods(e);
});
window.addEventListener('blur', () => editor.setMods({ shiftKey: false, altKey: false }));

window.addEventListener('beforeunload', (e) => {
  if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
});

// ---- start ------------------------------------------------------------------
setModel(new Model(32, 32, 32));
editor.setTool('pencil');
message('Clic izquierdo: dibujar · Clic derecho: orbitar · Rueda: zoom · F1: atajos', 6000);
