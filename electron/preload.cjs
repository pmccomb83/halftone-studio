'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('halftoneDesktop', {
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: (url) => ipcRenderer.invoke('updates:download', url),
  onUpdateProgress: (callback) => {
    const listener = (_event, progress) => {
      callback(progress);
    };
    ipcRenderer.on('updates:progress', listener);
    return () => ipcRenderer.removeListener('updates:progress', listener);
  },
});
