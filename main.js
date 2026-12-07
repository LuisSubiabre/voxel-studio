const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');

let win = null;
const isMac = process.platform === 'darwin';

function send(action) {
  if (win) win.webContents.send('menu', action);
}

// Shortcuts are handled by the renderer; on Windows/Linux the accelerators are
// only displayed (the menu bar is hidden for a minimal look). macOS always
// registers them, and the renderer skips those combos there.
function item(label, action, accelerator) {
  return { label, accelerator, registerAccelerator: false, click: () => send(action) };
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Archivo',
      submenu: [
        item('Nuevo…', 'new', 'CmdOrCtrl+N'),
        item('Plantillas…', 'templates'),
        item('Abrir…', 'open', 'CmdOrCtrl+O'),
        { type: 'separator' },
        item('Guardar', 'save', 'CmdOrCtrl+S'),
        item('Guardar como…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        { type: 'separator' },
        {
          label: 'Exportar',
          submenu: [
            item('Malla OBJ…', 'export-obj'),
            item('Malla glTF (.glb)…', 'export-glb'),
            { type: 'separator' },
            item('Imagen PNG…', 'export-png', 'CmdOrCtrl+E'),
            item('Sprites isométricos…', 'export-sprites')
          ]
        },
        { type: 'separator' },
        isMac ? { role: 'close', label: 'Cerrar' } : { role: 'quit', label: 'Salir' }
      ]
    },
    {
      label: 'Editar',
      submenu: [
        item('Deshacer', 'undo', 'CmdOrCtrl+Z'),
        item('Rehacer', 'redo', 'CmdOrCtrl+Y'),
        { type: 'separator' },
        item('Seleccionar todo', 'select-all', 'CmdOrCtrl+A'),
        item('Duplicar selección', 'sel-duplicate', 'CmdOrCtrl+D'),
        item('Borrar selección', 'sel-delete'),
        item('Quitar selección', 'deselect'),
        { type: 'separator' },
        item('Limpiar capa', 'clear-layer'),
        { type: 'separator' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Pegar' }
      ]
    },
    {
      label: 'Ver',
      submenu: [
        item('Modo fácil', 'toggle-easy'),
        { type: 'separator' },
        item('Cuadrícula  (G)', 'toggle-grid'),
        item('Modo render  (R)', 'toggle-render'),
        item('Centrar cámara  (C)', 'reset-camera'),
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Pantalla completa' },
        { role: 'toggleDevTools', label: 'Herramientas de desarrollo' }
      ]
    },
    {
      label: 'Ayuda',
      submenu: [item('Atajos de teclado', 'help')]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#141518',
    autoHideMenuBar: false,
    title: 'Voxel Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Menu lives behind the ☰ button; Alt is used as a tool modifier.
  if (!isMac) win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  // The renderer cancels unload when there are unsaved changes; ask the user here.
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Salir sin guardar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      message: 'Hay cambios sin guardar',
      detail: '¿Quieres salir y perder los cambios?'
    });
    if (choice === 0) event.preventDefault();
  });

  win.on('closed', () => { win = null; });
}

ipcMain.handle('save-file', async (_e, { data, defaultPath, filters, filePath }) => {
  let target = filePath;
  if (!target) {
    const res = await dialog.showSaveDialog(win, { defaultPath, filters });
    if (res.canceled || !res.filePath) return null;
    target = res.filePath;
  }
  await fs.writeFile(target, Buffer.from(data));
  return target;
});

ipcMain.handle('open-file', async (_e, { filters }) => {
  const res = await dialog.showOpenDialog(win, { filters, properties: ['openFile'] });
  if (res.canceled || !res.filePaths.length) return null;
  const buf = await fs.readFile(res.filePaths[0]);
  return { path: res.filePaths[0], data: new Uint8Array(buf) };
});

ipcMain.on('show-menu', (_e, { x, y }) => {
  const menu = Menu.getApplicationMenu();
  if (menu && win) menu.popup({ window: win, x: Math.round(x), y: Math.round(y) });
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
