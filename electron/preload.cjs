// Lumen – trygg bro mellom kontrollvinduet og Electron.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lumen', {
  platform: process.platform,
  displays: () => ipcRenderer.invoke('displays'),
  openOutput: (id) => ipcRenderer.invoke('output:open', id),
  closeOutput: () => ipcRenderer.invoke('output:close'),
  toggleFullscreen: () => ipcRenderer.invoke('output:fullscreen'),
  outputInfo: () => ipcRenderer.invoke('output:info'),
  onDisplays: (cb) => ipcRenderer.on('displays-changed', (e, list) => cb(list)),
  appInfo: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update', (e, u) => cb(u)),
});
