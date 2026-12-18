const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splatApp', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),

  openFileDialog: (opts) => ipcRenderer.invoke('dialog:open', opts),
  saveFileDialog: (opts) => ipcRenderer.invoke('dialog:save', opts),
  chooseFolder: () => ipcRenderer.invoke('dialog:chooseFolder'),

  statFile: (p) => ipcRenderer.invoke('file:stat', p),
  showInFolder: (p) => ipcRenderer.invoke('file:openInFolder', p),
  openExternal: (p) => ipcRenderer.invoke('file:openExternal', p),

  detectPostshot: () => ipcRenderer.invoke('postshot:detect'),
  openInPostshot: (p) => ipcRenderer.invoke('postshot:open', p),

  loadProject: (p, opts) => ipcRenderer.invoke('project:load', p, opts),
  exportProject: (payload) => ipcRenderer.invoke('project:export', payload),

  getInitialFile: () => ipcRenderer.invoke('app:getInitialFile'),
  registerFileAssociations: () => ipcRenderer.invoke('app:registerFileAssociations'),
  dataDir: () => ipcRenderer.invoke('app:dataDir'),
  exportDir: () => ipcRenderer.invoke('app:exportDir'),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),

  onProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('project:progress', handler);
    return () => ipcRenderer.removeListener('project:progress', handler);
  },
  onOpenFile: (cb) => {
    const handler = (_e, p) => cb(p);
    ipcRenderer.on('app:open-file', handler);
    return () => ipcRenderer.removeListener('app:open-file', handler);
  },
  onThemeChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('theme:system', handler);
    return () => ipcRenderer.removeListener('theme:system', handler);
  },
  onWindowState: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('window:state', handler);
    return () => ipcRenderer.removeListener('window:state', handler);
  },
});
