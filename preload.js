const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  openFile: (opts) => ipcRenderer.invoke('open-file', opts),
  showMenu: (x, y) => ipcRenderer.send('show-menu', { x, y }),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, action) => cb(action))
});
