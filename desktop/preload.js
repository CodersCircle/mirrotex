'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const handlers = {};
ipcRenderer.on('mx-event', (_e, name, payload) => { (handlers[name] || []).forEach((f) => f(payload)); });
contextBridge.exposeInMainWorld('MX', {
  host: 'desktop',
  version: (() => { try { return ipcRenderer.sendSync('mx-version'); } catch (_) { return ''; } })(),
  caps: { webview: true, remote: true },
  assets: '',
  invoke: (method, args) => ipcRenderer.invoke('mx', method, args),
  on: (name, fn) => { (handlers[name] = handlers[name] || []).push(fn); },
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } },
});
