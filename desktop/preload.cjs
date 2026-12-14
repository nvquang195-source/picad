// Cầu nối an toàn giữa cửa sổ PiCAD và Electron: chỉ nhận file .dwg/.dxf được mở từ Explorer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picadDesktop', {
  onFile(cb) {
    ipcRenderer.on('picad:file', (_e, name, data) => cb(name, data));
    ipcRenderer.send('picad:ready');
  },
});
