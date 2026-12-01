const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sb', {
  get: () => ipcRenderer.invoke('board:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  add: () => ipcRenderer.invoke('sound:add'),
  replace: (id) => ipcRenderer.invoke('sound:replace', id),
  rename: (id, name) => ipcRenderer.invoke('sound:rename', id, name),
  setHotkey: (id, accel) => ipcRenderer.invoke('sound:hotkey', id, accel),
  remove: (id) => ipcRenderer.invoke('sound:remove', id),
  move: (id, to) => ipcRenderer.invoke('sound:move', id, to),
  pauseHotkeys: () => ipcRenderer.invoke('hotkeys:pause'),
  resumeHotkeys: () => ipcRenderer.invoke('hotkeys:resume'),
  onPlay: (fn) => ipcRenderer.on('play', (_e, id) => fn(id)),
});
