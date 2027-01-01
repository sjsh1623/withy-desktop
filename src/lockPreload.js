'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/** 잠금 화면(lock.html)만 쓰는 다리. 웹에는 없다. */
const ask = name => (...args) => ipcRenderer.invoke(`lock:${name}`, ...args);
contextBridge.exposeInMainWorld('lock', {
  state: ask('state'), pin: ask('pin'), touch: ask('touch'), create: ask('new'), bio: ask('bio'),
  weak: ask('weak'), close: ask('close'), forgot: ask('forgot'),
  onState(cb) { ipcRenderer.on('lock:state', (_e, s) => cb(s)); },
});
