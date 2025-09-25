const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openJson: () => ipcRenderer.invoke('dialog:open-json'),
  translateRun: (jsonData, targetLangs, provider) => ipcRenderer.invoke('translate:run', { jsonData, targetLangs, provider }),
  saveJson: (defaultFileName, content) => ipcRenderer.invoke('dialog:save-json', { defaultFileName, content }),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  testTranslate: (provider, text, target) => ipcRenderer.invoke('translate:test', { provider, text, target }),
});


