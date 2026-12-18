// The only thing the Windows app adds to the page: printing straight to the default printer,
// without Windows' print dialog. The page falls back to the browser's print when this is missing.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('counterShell', {
  print: () => ipcRenderer.invoke('counter:print'),
});
