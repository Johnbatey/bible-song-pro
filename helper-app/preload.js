const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('HelperBridge', {
  focusSelf: () => ipcRenderer.send('helper:focus'),
  getLocalServerInfo: () => ipcRenderer.invoke('helper:get-local-server-info'),
  getSettings: () => ipcRenderer.invoke('helper:get-settings'),
  saveSettings: (patch) => ipcRenderer.invoke('helper:save-settings', patch || {}),
  verseVectorsStatus: (versionId) => ipcRenderer.invoke('helper:verse-vectors-status', versionId),
  verseVectorsAppend: (payload) => ipcRenderer.invoke('helper:verse-vectors-append', payload || {}),
  verseVectorsFinalize: (payload) => ipcRenderer.invoke('helper:verse-vectors-finalize', payload || {}),
  verseVectorsReset: (versionId) => ipcRenderer.invoke('helper:verse-vectors-reset', versionId),
  checkForUpdates: () => ipcRenderer.invoke('helper:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('helper:update-download'),
  installUpdateNow: () => ipcRenderer.invoke('helper:update-install'),
  onAutoStartEngine: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('helper:auto-start-engine', handler);
    return () => ipcRenderer.removeListener('helper:auto-start-engine', handler);
  },
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload || {});
    ipcRenderer.on('helper:update-status', handler);
    return () => ipcRenderer.removeListener('helper:update-status', handler);
  }
});
