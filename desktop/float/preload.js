'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('FL', {
  send: (ch, a) => ipcRenderer.send('fl:' + ch, a),
  invoke: (ch, a) => ipcRenderer.invoke('fl:' + ch, a),
  on: (ch, fn) => { ipcRenderer.on('fl:' + ch, (_e, p) => fn(p)); },
});
