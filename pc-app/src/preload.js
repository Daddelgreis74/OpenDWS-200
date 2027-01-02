const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('opendws', {
  onSerialPortList(handler) {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, ports) => handler(ports);
    ipcRenderer.on('serial:port-list', listener);
    return () => ipcRenderer.removeListener('serial:port-list', listener);
  },
  onSelectedSerialPort(handler) {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, portName) => handler(portName);
    ipcRenderer.on('serial:selected-port', listener);
    return () => ipcRenderer.removeListener('serial:selected-port', listener);
  },
  onAppUpdateProgress(handler) {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('app:update-progress', listener);
    return () => ipcRenderer.removeListener('app:update-progress', listener);
  },
  listSerialPorts() {
    return ipcRenderer.invoke('serial:list-ports');
  },
  setPreferredPort(port) {
    return ipcRenderer.invoke('serial:set-preferred-port', port);
  },
  getPreferredPort() {
    return ipcRenderer.invoke('serial:get-preferred-port');
  },
  setAutoSelect(enabled) {
    return ipcRenderer.invoke('serial:set-auto-select', !!enabled);
  },
  selectSerialPort(portId) {
    return ipcRenderer.invoke('serial:select-port', portId);
  },
  saveCsv(csvContent) {
    return ipcRenderer.invoke('csv:save', csvContent);
  },
  getAppInfo() {
    return ipcRenderer.invoke('app:get-info');
  },
  detectBootloader() {
    return ipcRenderer.invoke('fw:detect-bootloader');
  },
  pickLocalBin() {
    return ipcRenderer.invoke('fw:pick-local-bin');
  },
  flashLocal(payload) {
    return ipcRenderer.invoke('fw:flash-local', payload);
  },
  checkGithubRelease(token) {
    return ipcRenderer.invoke('fw:check-github', { token });
  },
  downloadAndFlash(payload) {
    return ipcRenderer.invoke('fw:download-and-flash', payload);
  },
  downloadBin(payload) {
    return ipcRenderer.invoke('fw:download-bin', payload);
  },
  downloadAndInstallApp(payload) {
    return ipcRenderer.invoke('app:download-and-install', payload);
  },
  openExternal(url) {
    return ipcRenderer.invoke('app:open-external', url);
  },
});
