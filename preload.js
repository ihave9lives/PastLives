const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('powerampAPI', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  scanFolder: (folderPath) => ipcRenderer.invoke('scan-folder', folderPath),
  rescanFolder: (folderPath) => ipcRenderer.invoke('rescan-folder', folderPath),
  clearCache: () => ipcRenderer.invoke('clear-cache'),
  getCover: (filePath) => ipcRenderer.invoke('get-cover', filePath),
  getLyrics: (trackInfo) => ipcRenderer.invoke('get-lyrics', trackInfo),
  updateDiscordRPC: (info) => ipcRenderer.send('update-discord-rpc', info),
  searchAutoEq: (q) => ipcRenderer.invoke('search-autoeq', q),
  fetchAutoEqPreset: (p) => ipcRenderer.invoke('fetch-autoeq-preset', p),
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  toggleMiniMode: () => ipcRenderer.invoke('toggle-mini-mode'),
  onMediaAction: (cb) => ipcRenderer.on('media-action', (_e, action) => cb(action))
});
