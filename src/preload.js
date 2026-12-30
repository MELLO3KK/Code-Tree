const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isWindows: process.platform === 'win32',
  previewTree: config => ipcRenderer.invoke('preview-tree', config),
  generateTree: config => ipcRenderer.invoke('generate-tree', config),
  revealTree: () => ipcRenderer.send('reveal-tree'),
  choosePaths: type => ipcRenderer.invoke('choose-paths', type),
  droppedPath: file => webUtils.getPathForFile(file),
  validatePaths: (paths, roots) => ipcRenderer.invoke('validate-paths', paths, roots),
  saveConfig: config => ipcRenderer.invoke('config:save', config),
  loadConfig: () => ipcRenderer.invoke('config:load'),
  clearExport: () => ipcRenderer.send('clear-export'),
  startWatching: () => ipcRenderer.invoke('start-watching'),
  stopWatching: () => ipcRenderer.send('stop-watching'),
  onMonitorUpdate: callback => ipcRenderer.on('monitor-update', (_, error) => callback(error)),
  getStoreData: () => ipcRenderer.invoke('get-store-data'),
  setStoreData: data => ipcRenderer.invoke('set-store-data', data),
});
