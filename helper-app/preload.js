const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('HelperBridge', {
  platform: process.platform,
  focusSelf: () => ipcRenderer.send('helper:focus'),
  getLocalServerInfo: () => ipcRenderer.invoke('helper:get-local-server-info'),
  getSettings: () => ipcRenderer.invoke('helper:get-settings'),
  getAppVersion: () => ipcRenderer.invoke('helper:get-version'),
  saveSettings: (patch) => ipcRenderer.invoke('helper:save-settings', patch || {}),
  windowClose: () => ipcRenderer.send('helper:window-close'),
  windowMinimize: () => ipcRenderer.send('helper:window-minimize'),
  windowZoom: () => ipcRenderer.invoke('helper:window-zoom'),
  windowSetShellVisible: (visible) => ipcRenderer.send('helper:window-set-shell-visible', !!visible),
  windowSetCollapsed: (collapsed) => ipcRenderer.invoke('helper:window-set-collapsed', !!collapsed),
  windowGetBounds: () => ipcRenderer.invoke('helper:window-get-bounds'),
  windowDragStart: (payload) => ipcRenderer.send('helper:window-drag-start', payload || {}),
  windowDragMove: (payload) => ipcRenderer.send('helper:window-drag-move', payload || {}),
  windowDragEnd: () => ipcRenderer.send('helper:window-drag-end'),
  verseVectorsStatus: (versionId) => ipcRenderer.invoke('helper:verse-vectors-status', versionId),
  verseVectorsAppend: (payload) => ipcRenderer.invoke('helper:verse-vectors-append', payload || {}),
  verseVectorsFinalize: (payload) => ipcRenderer.invoke('helper:verse-vectors-finalize', payload || {}),
  verseVectorsReset: (versionId) => ipcRenderer.invoke('helper:verse-vectors-reset', versionId),
  checkForUpdates: () => ipcRenderer.invoke('helper:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('helper:update-download'),
  installUpdateNow: () => ipcRenderer.invoke('helper:update-install'),
  /* Parakeet runs in the main process (native addon), so the window reaches it
     through these. The status is the same object the main process prints, so
     "chosen" and "open" cannot be confused. */
  parakeetStatus: () => ipcRenderer.invoke('helper:parakeet-status'),
  parakeetWarmup: () => ipcRenderer.invoke('helper:parakeet-warmup'),
  parakeetTranscribe: (payload) => ipcRenderer.invoke('helper:parakeet-transcribe', payload || {}),
  parakeetDownload: () => ipcRenderer.invoke('helper:parakeet-download'),
  parakeetCancelDownload: () => ipcRenderer.invoke('helper:parakeet-cancel'),
  onParakeetProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload || {});
    ipcRenderer.on('helper:parakeet-progress', handler);
    return () => ipcRenderer.removeListener('helper:parakeet-progress', handler);
  },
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
