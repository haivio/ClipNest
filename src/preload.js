'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(ch, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

contextBridge.exposeInMainWorld('cn', {
  state: () => ipcRenderer.invoke('state'),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),
  saveItems: (items) => ipcRenderer.invoke('items:save', items),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  pickDir: (site) => call('dir:pick', site),
  testDir: (site, dir) => call('dir:test', site, dir),
  info: (url) => call('info', url),
  download: (o) => call('download', o),
  stop: (id) => ipcRenderer.invoke('download:stop', id),
  updateYtdlp: () => call('ytdlp:update'),
  ytdlpVersion: () => call('ytdlp:version'),
  showInFolder: (file) => ipcRenderer.invoke('shell:show', file),
  openFile: (file) => ipcRenderer.invoke('shell:open', file),
  openDir: (site) => ipcRenderer.invoke('shell:openDir', site),
  buy: () => ipcRenderer.invoke('shell:buy'),
  web: {
    layout: (b) => ipcRenderer.send('web:layout', b),
    tab: (k) => ipcRenderer.invoke('web:tab', k),
    nav: (act) => ipcRenderer.invoke('web:nav', act),
  },
  on: (channel, cb) => {
    if (!['menu:update', 'dl:progress', 'clipboard:url', 'web:state', 'web:add'].includes(channel)) return;
    ipcRenderer.on(channel, (_, ...args) => cb(...args));
  },
});
