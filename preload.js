const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('keyflow', {
  networkStatus: () => ipcRenderer.invoke('network:status'),
  retryNetwork: () => ipcRenderer.invoke('network:retry'),
  onNetworkStatus: fn => { ipcRenderer.on('network:status', (_event, value) => fn(value)); },
  openExternal: url => ipcRenderer.invoke('links:open', url),
  loadBinds: () => ipcRenderer.invoke('binds:load'),
  saveBinds: binds => ipcRenderer.invoke('binds:save', binds),
  copy: text => ipcRenderer.invoke('clipboard:copy', text)
});
