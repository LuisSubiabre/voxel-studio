import { Model, MAX_SIZE, MAX_LIGHTS } from './model.js';
import { View } from './view.js';
import { Editor, TOOLS } from './tools.js';
import * as io from './io.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import { renderThumbnail } from './thumbs.js';

// ---- icons --------------------------------------------------------------
const svg = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICONS = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  pencil: svg('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>'),
  erase: svg('<path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8z"/><path d="M9 11l5 5"/>'),
  paint: svg('<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 3-1 3s4 0 6-2c1.2-1.2 1.5-2.6 1.4-3.6"/>'),
  fill: svg('<path d="M5 11l6-6 8 8-6 6a2 2 0 0 1-2.8 0L5 13.8a2 2 0 0 1 0-2.8z"/><path d="M5 12h14"/><path d="M20 17c0 1.1-.6 2-1.5 2S17 18.1 17 17s1.5-3 1.5-3 1.5 1.9 1.5 3z"/>'),
  select: svg('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M11 4h2M11 20h2M4 11v2M20 11v2"/>'),
  wand: svg('<path d="M4 20L15 9"/><path d="M13.5 7.5l3 3"/><path d="M18 2v3M18 9v1M14 4h-1M22 6h-2M20.5 3.5l-1 1"/>'),
  rotate: svg('<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>'),
  flip: svg('<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7L4 17h5zM15 7l5 10h-5z"/>'),
  check: svg('<path d="M5 12l5 5L19 7"/>'),
  picker: svg('<path d="M14 6l4 4"/><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L18 9l-3-3z"/><path d="M15 7l-9 9-1 4 4-1 9-9"/>'),
  box: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>'),
  line: svg('<path d="M6 18L18 6"/><circle cx="5" cy="19" r="1.6"/><circle cx="19" cy="5" r="1.6"/>'),
  grid: svg('<path d="M3 9h18M3 15h18M9 3v18M15 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  target: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  shapes: svg('<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 13v8M13 17h8"/>'),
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
  m.on('env', renderEnv);
  m.on('lights', renderLights);
  savedTop = m.history.top();
  renderPalette();
  renderEnv();
  renderLights();
  renderLayers();
  onChange();
}

const isDirty = () => model && model.history.top() !== savedTop;

function onChange() {
  $('st-count').textContent = `${model.totalCount().toLocaleString('es')} vóxeles · ${model.size.join('×')}`;
  $('easy-undo').disabled = model.history.undoStack.length === 0;
  $('easy-redo').disabled = model.history.redoStack.length === 0;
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
  updateBrushBar();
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
  $('env-render').classList.toggle('active', view.renderMode);
}

// ---- selection bar ----------------------------------------------------------
for (const b of document.querySelectorAll('#sel-bar [data-rot]')) {
  const a = Number(b.dataset.rot);
  b.innerHTML = ICONS.rotate + 'XYZ'[a];
  b.onclick = () => editor.sel.rotate(a);
}
for (const b of document.querySelectorAll('#sel-bar [data-flip]')) {
  const a = Number(b.dataset.flip);
  b.innerHTML = ICONS.flip + 'XYZ'[a];
  b.onclick = () => editor.sel.flip(a);
}
$('sel-dup').innerHTML = ICONS.copy + 'Duplicar';
$('sel-del').innerHTML = ICONS.trash + 'Borrar';
$('sel-done').innerHTML = ICONS.check + 'Listo';
$('sel-dup').onclick = () => run('sel-duplicate');
$('sel-del').onclick = () => run('sel-delete');
$('sel-done').onclick = () => run('deselect');
editor.sel.onChange = (on) => document.body.classList.toggle('has-sel', on);

// Arrow keys move the selection relative to the camera (snapped to the grid axes).
function arrowDelta(key) {
  if (key === 'PageUp') return [0, 1, 0];
  if (key === 'PageDown') return [0, -1, 0];
  const f = view.camera.getWorldDirection(view.camera.position.clone());
  const fwd = Math.abs(f.x) > Math.abs(f.z) ? [Math.sign(f.x), 0, 0] : [0, 0, Math.sign(f.z)];
  const right = [-fwd[2], 0, fwd[0]];
  const neg = (v) => v.map((x) => -x);
  return { ArrowUp: fwd, ArrowDown: neg(fwd), ArrowRight: right, ArrowLeft: neg(right) }[key] || null;
}

// ---- easy mode --------------------------------------------------------------
// Beginner helpers: starter templates, 16³ canvas, X mirror on, brush size 1–3
// and large undo/redo buttons. The choice is remembered between sessions.
let easy = false;
const brushBtns = [1, 2, 3].map((n) => {
  const b = document.createElement('button');
  b.className = 'brush-btn';
  b.title = `Pincel ${n}×${n} (${n})`;
  b.innerHTML = `<i style="width:${3 + n * 4}px;height:${3 + n * 4}px"></i>`;
  b.onclick = () => setBrush(n);
  $('easy-brush').appendChild(b);
  return b;
});

function setBrush(n) {
  editor.brushSize = n;
  brushBtns.forEach((b, i) => b.classList.toggle('active', i + 1 === n));
  editor.refreshHover();
}

$('easy-undo').innerHTML = ICONS.undo + 'Deshacer';
$('easy-redo').innerHTML = ICONS.redo + 'Rehacer';
$('easy-templates').innerHTML = ICONS.shapes + 'Plantillas';
$('easy-undo').onclick = () => run('undo');
$('easy-redo').onclick = () => run('redo');
$('easy-templates').onclick = () => run('templates');
$('btn-easy').onclick = () => setEasy(!easy);

function setEasy(on) {
  easy = on;
  document.body.classList.toggle('easy', on);
  $('btn-easy').classList.toggle('active', on);
  localStorage.setItem('vs-easy', on ? '1' : '0');
  // Easy mode: the brush also applies to the paint tool.
  editor.brushTools = new Set(on ? ['pencil', 'erase', 'paint'] : ['pencil', 'erase']);
  updateBrushBar();
  if (on) {
    setBrush(editor.brushSize > 1 ? editor.brushSize : 2);
    if (!editor.mirror.x) toggleMirror('x');
    if (model.totalCount() === 0 && !isDirty()) {
      if (model.size.join() !== '16,16,16') setModel(buildTemplate('blank'));
      showTemplates();
    } else {
      message('Modo fácil activado', 2500);
    }
  } else {
    message('Modo avanzado', 2500);
  }
}

// In normal mode the bottom bar (brush + undo/redo) shows only for pencil and eraser.
function updateBrushBar() {
  document.body.classList.toggle('brush-tool', editor.tool === 'pencil' || editor.tool === 'erase');
}

const thumbCache = {};
async function showTemplates() {
  if (dlg.open || !confirmDiscard()) return;
  const cards = TEMPLATES.map((t) => {
    const thumb = t.id === 'blank'
      ? '<span class="blank-thumb">+</span>'
      : `<img src="${(thumbCache[t.id] ||= renderThumbnail(buildTemplate(t.id)))}" alt="">`;
    return `<button value="tpl:${t.id}">${thumb}<span>${t.name}</span></button>`;
  }).join('');
  dlgForm.innerHTML = `
    <h2>¿Qué quieres crear?</h2>
    <p class="sub">Elige una figura para empezar y cámbiala a tu gusto.</p>
    <div class="templates">${cards}</div>
    <div class="actions"><button value="cancel">Cancelar</button></div>`;
  dlg.returnValue = '';
  const value = await new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue);
    dlg.showModal();
  });
  if (!value.startsWith('tpl:')) return;
  const id = value.slice(4);
  setModel(buildTemplate(id));
  message(id === 'blank'
    ? 'Haz clic en el suelo para poner tu primer bloque'
    : 'Clic: añadir bloques · Shift + clic: quitar · Clic derecho: girar', 6000);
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
    const g = model.glow[i];
    s.className = 'swatch' + (i === editor.color ? ' selected' : '') + (g > 0 ? ' glow' : '');
    s.style.background = hex6(c);
    s.title = `${hex6(c)}${g > 0 ? ` · brillo ${Math.round(g * 100)}` : ''} · doble clic para editar`;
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
  if (!glowDrag) {
    const g = Math.round((model.glow[editor.color] || 0) * 100);
    glowRange.value = g;
    $('glow-val').textContent = g;
  }
  glowRange.style.setProperty('--glow-color', hex6(model.palette[editor.color] ?? 0xffffff));
}

// ---- glow (emissive colors) ---------------------------------------------------
const glowRange = $('glow-range');
let glowDrag = null; // { index, from } while the slider is held
let glowHinted = false;
glowRange.addEventListener('input', () => {
  const i = editor.color;
  if (!glowDrag || glowDrag.index !== i) glowDrag = { index: i, from: model.glow[i] };
  model.glow[i] = glowRange.value / 100;
  $('glow-val').textContent = glowRange.value;
  view.lightsDirty = true;
  model.markAllDirty();
  renderPalette();
});
glowRange.addEventListener('change', () => {
  if (!glowDrag) return;
  const { index, from } = glowDrag;
  glowDrag = null;
  model.setPaletteGlow(index, glowRange.value / 100, from);
  if (model.glow[index] > 0 && !view.renderMode && !glowHinted) {
    glowHinted = true;
    message('Este color ahora emite luz: pulsa «Ver luz» o R para verla', 5000);
  }
});

// ---- environment ----------------------------------------------------------------
const BG_BLACK = 0x0a0a0c, BG_WHITE = 0xf2f3f5;
let envDrag = null;
function renderEnv() {
  const e = model.env;
  for (const [id, key] of [['env-light', 'light'], ['env-bloom', 'bloom']]) {
    const v = Math.round(e[key] * 100);
    if (envDrag?.key !== key) $(id).value = v;
    $(id + '-val').textContent = v;
  }
  $('env-bg').value = hex6(e.bg);
  const kind = e.bg === BG_BLACK ? 'black' : e.bg === BG_WHITE ? 'white' : 'custom';
  for (const b of document.querySelectorAll('#env-bg-seg button')) b.classList.toggle('active', b.dataset.bg === kind);
  document.querySelector('#env-bg-custom .chip').style.background = kind === 'custom' ? hex6(e.bg) : 'transparent';
  $('env-render').classList.toggle('active', view.renderMode);
}
for (const b of document.querySelectorAll('#env-bg-seg button')) {
  b.onclick = () => {
    if (b.dataset.bg === 'black') model.setEnv({ bg: BG_BLACK });
    else if (b.dataset.bg === 'white') model.setEnv({ bg: BG_WHITE });
    else $('env-bg').click(); // custom: open the color picker
  };
}for (const [id, key] of [['env-light', 'light'], ['env-bloom', 'bloom']]) {
  const el = $(id);
  el.addEventListener('input', () => {
    if (!envDrag) envDrag = { key, from: { ...model.env } };
    model.env = { ...model.env, [key]: el.value / 100 };
    view.setEnv(model.env);
    renderEnv();
  });
  el.addEventListener('change', () => {
    const from = envDrag?.from;
    envDrag = null;
    model.setEnv({ [key]: el.value / 100 }, from);
  });
}
let bgFrom = null;
$('env-bg').addEventListener('input', (ev) => {
  bgFrom ||= { ...model.env };
  model.env = { ...model.env, bg: parseInt(ev.target.value.slice(1), 16) };
  view.setEnv(model.env);
});
$('env-bg').addEventListener('change', (ev) => {
  const from = bgFrom;
  bgFrom = null;
  model.setEnv({ bg: parseInt(ev.target.value.slice(1), 16) }, from || undefined);
});
$('env-render').onclick = () => toggleRender();

// ---- placed lights ----------------------------------------------------------------
const LIGHT_NAMES = { point: 'Punto', spot: 'Foco', area: 'Área', sun: 'Sol' };
const LIGHT_PRESETS = [0xffd9a8, 0xffffff, 0xff9a3c, 0x7ee6ff, 0x9dff7a, 0xff5cc8, 0x8f7bff];
let lightDrag = null; // { id, key, from } while a slider is held
$('light-add').innerHTML = ICONS.plus;
$('light-add').onclick = () => addLight();

// New light above the model with its gizmo (lights only show in render mode).
function addLight() {
  if (model.lights.length >= MAX_LIGHTS) return message(`Máximo ${MAX_LIGHTS} luces: elimina una para añadir otra`, 4000);
  if (!view.renderMode) toggleRender();
  if (editor.addLight()) message('Luz añadida: muévela con las flechas del gizmo · Supr la elimina', 4000);
}
view.onLightSelect = () => renderLights();

function renderLights() {
  const list = $('lights');
  list.innerHTML = '';
  const sel = view.selectedLight;
  model.lights.forEach((L, i) => {
    const li = document.createElement('li');
    li.className = L.id === sel ? 'active' : '';
    li.innerHTML = `<span class="lead"><i class="dot" style="background:${hex6(L.color)};box-shadow:0 0 6px ${hex6(L.color)}"></i></span>`
      + `<span class="name">Luz ${i + 1} <span class="muted">· ${LIGHT_NAMES[L.type]}</span></span>`;
    const del = document.createElement('button');
    del.className = 'icon-btn sm del';
    del.title = 'Eliminar luz (Supr)';
    del.innerHTML = ICONS.trash;
    del.onclick = (ev) => { ev.stopPropagation(); model.removeLight(L.id); };
    li.appendChild(del);
    li.onclick = () => {
      if (!view.renderMode) toggleRender();
      editor.sel.clear();
      view.selectLight(L.id);
    };
    list.appendChild(li);
  });
  $('light-count').textContent = `${model.lights.length}/${MAX_LIGHTS}`;
  $('light-add').disabled = model.lights.length >= MAX_LIGHTS;
  const L = sel != null ? model.getLight(sel) : null;
  document.body.classList.toggle('has-light', !!L);
  if (!L) return;
  if (lightDrag?.key !== 'power') $('light-power').value = Math.round(L.power * 100);
  for (const key of ['range', 'angle', 'size', 'pitch', 'yaw']) {
    if (lightDrag?.key !== key) $('light-' + key).value = L[key];
    $('light-' + key + '-val').textContent = Math.round(L[key]);
  }
  $('light-power-val').textContent = Math.round(L.power * 100);
  for (const b of document.querySelectorAll('#light-type button')) b.classList.toggle('active', b.dataset.type === L.type);
  for (const el of document.querySelectorAll('#light-props [data-for]')) el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(L.type));
  $('light-color').value = hex6(L.color);
  $('light-shadow').checked = L.shadow;
  const box = $('light-presets');
  box.innerHTML = '';
  for (const c of LIGHT_PRESETS) {
    const d = document.createElement('span');
    d.className = 'bg-dot' + (c === L.color ? ' selected' : '');
    d.style.background = hex6(c);
    d.onclick = () => model.updateLight(L.id, { color: c });
    box.appendChild(d);
  }
}

// sliders/color: live preview while dragging, one undo step on release
function lightControl(id, key, read) {
  const el = $(id);
  el.addEventListener('input', () => {
    const lid = view.selectedLight;
    const L = lid != null && model.getLight(lid);
    if (!L) return;
    if (!lightDrag || lightDrag.id !== lid || lightDrag.key !== key) lightDrag = { id: lid, key, from: { [key]: L[key] } };
    model.previewLight(lid, { [key]: read(el) });
  });
  el.addEventListener('change', () => {
    const d = lightDrag;
    lightDrag = null;
    const lid = view.selectedLight;
    if (lid == null) return;
    model.updateLight(lid, { [key]: read(el) }, d && d.id === lid && d.key === key ? d.from : null);
  });
}
lightControl('light-power', 'power', (el) => el.value / 100);
lightControl('light-range', 'range', (el) => Number(el.value));
for (const key of ['angle', 'size', 'pitch', 'yaw']) lightControl('light-' + key, key, (el) => Number(el.value));
for (const b of document.querySelectorAll('#light-type button')) {
  b.onclick = () => {
    const lid = view.selectedLight;
    if (lid != null) model.updateLight(lid, { type: b.dataset.type });
  };
}
lightControl('light-color', 'color', (el) => parseInt(el.value.slice(1), 16));
$('light-shadow').addEventListener('change', (ev) => {
  const lid = view.selectedLight;
  if (lid != null) model.updateLight(lid, { shadow: ev.target.checked });
});

function editColor(i) {
  editor.sel.commit();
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
  'layer-down': ['down', () => model.moveLayer(-1)]
};
for (const [id, [icon, fn]] of Object.entries(layerBtns)) {
  $(id).innerHTML = ICONS[icon];
  $(id).onclick = () => { editor.sel.clear(); fn(); };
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
    eye.onclick = (e) => { e.stopPropagation(); editor.sel.clear(); model.toggleVisible(i); };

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
    lock.onclick = (e) => { e.stopPropagation(); editor.sel.clear(); model.toggleLocked(i); };

    const del = document.createElement('button');
    del.className = 'icon-btn sm del';
    del.innerHTML = ICONS.trash;
    del.title = 'Eliminar capa';
    del.disabled = model.layers.length <= 1;
    del.onclick = (e) => { e.stopPropagation(); editor.sel.clear(); model.removeLayer(i); };

    li.append(eye, name, lock, del);
    li.onclick = () => { if (i !== model.active) editor.sel.clear(); model.setActive(i); };
    ul.appendChild(li);
  }
  $('layer-merge').disabled = model.active === 0;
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
  if (easy) return showTemplates();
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
      ${k(mod + '+A')}<span>Seleccionar toda la capa</span>
      ${k('Flechas')} ${k('RePág')} ${k('AvPág')}<span>Mover la selección</span>
      ${k(mod + '+D')} ${k('Supr')}<span>Duplicar / borrar la selección</span>
      ${k('Enter')} ${k('Esc')}<span>Fijar / quitar la selección</span>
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
  templates: showTemplates,
  'toggle-easy': () => setEasy(!easy),
  open: openProject,
  save: () => saveProject(false),
  saveAs: () => saveProject(true),
  'export-obj': () => exportMesh('obj'),
  'export-glb': () => exportMesh('glb'),
  'export-png': exportPNG,
  'export-sprites': exportSprites,
  undo: () => {
    editor.cancel();
    if (editor.sel.abort()) return; // undo while moving cancels the move
    editor.sel.reset();
    model.undo();
  },
  redo: () => { editor.cancel(); editor.sel.commit(); editor.sel.reset(); model.redo(); },
  'select-all': () => { view.selectLight(null); if (editor.tool !== 'select') editor.setTool('select'); editor.sel.selectAll(); },
  deselect: () => editor.sel.clear(),
  'sel-duplicate': () => editor.sel.duplicate(),
  'sel-delete': () => editor.sel.remove(),
  'clear-layer': () => model.clearLayer(),
  'toggle-grid': toggleGrid,
  'toggle-render': toggleRender,
  'reset-camera': () => view.resetCamera(),
  help: showHelp
};

// Actions that work on (or around) a floating selection; everything else fixes it first.
const SELECTION_SAFE = new Set(['undo', 'redo', 'select-all', 'deselect', 'sel-duplicate', 'sel-delete',
  'toggle-grid', 'toggle-render', 'reset-camera', 'help']);

function run(action) {
  if (dlg.open) return;
  if (!SELECTION_SAFE.has(action)) editor.sel.commit();
  if (action === 'clear-layer') editor.sel.clear();
  ACTIONS[action]?.();
}

if (io.isNative) window.api.onMenu(run);

// Browser fallback menu (the Electron build uses the native menu).
const FALLBACK_MENU = [
  ['Nuevo…', 'new'], ['Plantillas…', 'templates'], ['Abrir…', 'open'], ['Guardar', 'save'], null,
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
const MENU_COMBOS = { z: 'undo', y: 'redo', s: 'save', o: 'open', n: 'new', e: 'export-png', a: 'select-all', d: 'sel-duplicate' };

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

  if (k === 'escape') {
    if (editor.state) return editor.cancel();
    if (view.selectedLight != null) return view.selectLight(null);
    return editor.sel.clear();
  }
  if (view.selectedLight != null && !editor.state) {
    const d = arrowDelta(e.key);
    if (d) { e.preventDefault(); return editor.moveLightBy(d); }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); return editor.removeSelectedLight(); }
  }
  if (editor.sel.active && !editor.state) {
    const d = arrowDelta(e.key);
    if (d) { e.preventDefault(); return editor.sel.moveBy(d); }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); return editor.sel.remove(); }
    if (k === 'enter') return editor.sel.commit();
  }
  if (k === 't' || e.key === '+') { e.preventDefault(); return addLight(); }
  const tool = TOOLS.find((t) => t.key.toLowerCase() === k);
  if (tool) return editor.setTool(tool.id);
  if (k === 'x' || k === 'y' || k === 'z') return toggleMirror(k);
  if (k === 'g') return toggleGrid();
  if (k === 'r') return toggleRender();
  if (k === 'c') return view.resetCamera();
  const brushBarShown = easy || document.body.classList.contains('brush-tool');
  if (brushBarShown && (k === '1' || k === '2' || k === '3')) return setBrush(Number(k));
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
setBrush(1);
message('Clic izquierdo: dibujar · Clic derecho: orbitar · Rueda: zoom · F1: atajos', 6000);
if (localStorage.getItem('vs-easy') === '1') setEasy(true);
