const { app, BrowserWindow, dialog, ipcMain, net, session, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  MIN_FW_BYTES,
  MAX_FW_BYTES,
  compareSemver,
  isValidFirmwareBuffer,
  isValidPeBuffer,
  pickReleaseInfo,
  buildAppUpdateSpawnArgs,
  buildSilentInstallHelperScript,
} = require('./updater_helpers');
const serialPorts = require('./serial_ports');

const REPO_API_RELEASES = 'https://api.github.com/repos/Daddelgreis74/OpenDWS-200/releases?per_page=20';

let mainWindow = null;
let pendingSerialCallback = null;
let autoSelectOpenDws = false;
let preferredSerialPort = 'AUTO';
let lastSelectedComPort = '';
let lastMappedPorts = [];
let serialSelectSeq = 0;
let bootloaderScanPromise = null;

function clearPendingSerialCallback() {
  if (typeof pendingSerialCallback === 'function') {
    const cb = pendingSerialCallback;
    pendingSerialCallback = null;
    try {
      cb('');
    } catch {
      // Ignore stale callback errors during shutdown
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 420,
    show: false,
    backgroundColor: '#0b101b',
    title: 'OpenDWS-200 Studio',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('closed', () => {
    clearPendingSerialCallback();
    mainWindow = null;
  });
}

function buildGithubHeaders(token, accept) {
  const headers = {
    Accept: accept || 'application/vnd.github+json',
    'User-Agent': `OpenDWS-200-Studio/${app.getVersion()}`,
  };
  const trimmed = String(token || '').trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

async function httpFetch(url, options = {}) {
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url, options);
  }
  return fetch(url, options);
}

async function readResponseBufferWithProgress(resp, fallbackTotal, onProgress) {
  const totalBytes = Number(resp.headers.get('content-length')) || Number(fallbackTotal || 0);
  if (typeof onProgress !== 'function' || !resp.body || typeof resp.body.getReader !== 'function') {
    const buf = Buffer.from(await resp.arrayBuffer());
    if (typeof onProgress === 'function') {
      onProgress({ receivedBytes: buf.length, totalBytes: totalBytes || buf.length, percent: 100 });
    }
    return buf;
  }

  const reader = resp.body.getReader();
  const chunks = [];
  let receivedBytes = 0;
  let lastEmitMs = 0;
  onProgress({ receivedBytes: 0, totalBytes, percent: 0 });

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(Buffer.from(value));
      receivedBytes += value.byteLength;
      const now = Date.now();
      if (now - lastEmitMs >= 80) {
        lastEmitMs = now;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes * 100) / totalBytes)) : 0;
        onProgress({ receivedBytes, totalBytes, percent: pct });
      }
    }
  }

  const buf = Buffer.concat(chunks, receivedBytes);
  onProgress({ receivedBytes: buf.length, totalBytes: totalBytes || buf.length, percent: 100 });
  return buf;
}

async function downloadGithubAssetBuffer(asset, token, onProgress) {
  const trimmedToken = String(token || '').trim();
  if (!trimmedToken && asset && asset.browserDownloadUrl) {
    const resp = await httpFetch(asset.browserDownloadUrl, {
      headers: {
        Accept: '*/*',
        'User-Agent': `OpenDWS-200-Studio/${app.getVersion()}`,
      },
    });
    if (!resp.ok) {
      throw new Error(`Download fehlgeschlagen (HTTP ${resp.status}).`);
    }
    return readResponseBufferWithProgress(resp, asset.size, onProgress);
  }

  if (!asset || !asset.url) {
    throw new Error('Ungültige Asset-URL.');
  }

  const resp = await httpFetch(asset.url, {
    headers: buildGithubHeaders(trimmedToken, 'application/octet-stream'),
    redirect: 'manual',
  });

  if (resp.status >= 300 && resp.status < 400) {
    const loc = resp.headers.get('location');
    if (!loc) {
      throw new Error(`Download-Redirect ohne Ziel (HTTP ${resp.status}).`);
    }
    const cdnResp = await httpFetch(loc, {
      headers: {
        Accept: '*/*',
        'User-Agent': `OpenDWS-200-Studio/${app.getVersion()}`,
      },
    });
    if (!cdnResp.ok) {
      throw new Error(`CDN-Download fehlgeschlagen (HTTP ${cdnResp.status}).`);
    }
    return readResponseBufferWithProgress(cdnResp, asset.size, onProgress);
  }

  if (!resp.ok) {
    throw new Error(`Download fehlgeschlagen (HTTP ${resp.status}).`);
  }
  return readResponseBufferWithProgress(resp, asset.size, onProgress);
}

async function writeFileFlushed(destPath, buf) {
  const fh = await fs.promises.open(destPath, 'w');
  try {
    await fh.writeFile(buf);
    await fh.sync();
  } finally {
    await fh.close();
  }
}

function detectBootloaderVolume() {
  if (bootloaderScanPromise) {
    return bootloaderScanPromise;
  }
  bootloaderScanPromise = new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ found: false, reason: 'Bootloader-Autoerkennung ist auf Windows verfügbar.' });
      return;
    }
    const ps = [
      'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2"',
      '| Select-Object DeviceID, VolumeName, Size, FreeSpace',
      '| ConvertTo-Json -Compress',
    ].join(' ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { timeout: 10000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({ found: false, reason: err.message });
          return;
        }
        const raw = String(stdout || '').trim();
        if (!raw) {
          resolve({ found: false });
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const valid = list.filter((d) => d && d.DeviceID);
          const vol =
            valid.find((d) => /^(BOOTLOADER|DWS[-_]?200|FNIRSI|AT32)/i.test(String(d.VolumeName || '').trim())) ||
            valid.find((d) => Number(d.Size || 0) > 0 && Number(d.Size || 0) <= 16 * 1024 * 1024);
          if (!vol || !vol.DeviceID) {
            resolve({ found: false });
            return;
          }
          const driveLetter = String(vol.DeviceID).replace(':', '').toUpperCase().slice(0, 1);
          const rootPath = `${driveLetter}:\\`;
          if (!fs.existsSync(rootPath)) {
            resolve({ found: false });
            return;
          }
          resolve({
            found: true,
            driveLetter,
            rootPath,
            label: String(vol.VolumeName || 'BOOTLOADER').trim() || 'BOOTLOADER',
            sizeBytes: Number(vol.Size || 0),
            freeBytes: Number(vol.FreeSpace || 0),
          });
        } catch (parseErr) {
          resolve({ found: false, reason: parseErr.message });
        }
      }
    );
  }).finally(() => {
    bootloaderScanPromise = null;
  });
  return bootloaderScanPromise;
}

function assertValidFirmwareBuffer(buf) {
  if (!isValidFirmwareBuffer(buf)) {
    throw new Error(`Ungültige Firmware-Größe (${buf ? buf.length : 0} Bytes, erwartet ${MIN_FW_BYTES}..${MAX_FW_BYTES}).`);
  }
}

function assertBootloaderRoot(driveLetter) {
  const letter = String(driveLetter || '').trim().toUpperCase();
  if (!/^[A-Z]$/.test(letter)) {
    throw new Error('Ungültiger Laufwerksbuchstabe für BOOTLOADER.');
  }
  const rootPath = `${letter}:\\`;
  if (!fs.existsSync(rootPath)) {
    throw new Error(`Laufwerk ${rootPath} nicht gefunden. Bitte Station im BOOTLOADER-Modus verbinden.`);
  }
  return rootPath;
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'serial');
  session.defaultSession.setDevicePermissionHandler((details) => details.deviceType === 'serial');

  session.defaultSession.on('select-serial-port', async (event, portList, _webContents, callback) => {
    event.preventDefault();
    clearPendingSerialCallback();
    const autoSelect = autoSelectOpenDws;
    autoSelectOpenDws = false;
    const reqSeq = ++serialSelectSeq;

    const rawPorts = Array.isArray(portList) ? portList : [];
    const regFnirsi = await serialPorts.listFnirsiPortsFromRegistry();
    let vidPorts = regFnirsi.dwsPorts || [];
    let ipsPorts = regFnirsi.ipsPorts || [];
    let scope2c23tPorts = regFnirsi.scope2c23tPorts || [];
    if (
      vidPorts.length === 0 &&
      ipsPorts.length === 0 &&
      rawPorts.length > 0 &&
      !rawPorts.some((p) => serialPorts.isOpenDwsPortEntry(p))
    ) {
      const ps = await serialPorts.listPortsViaPowerShell(10000);
      vidPorts = ps.vidPorts || [];
      ipsPorts = ps.ipsPorts || [];
      scope2c23tPorts = ps.scope2c23tPorts || [];
    }

    if (reqSeq !== serialSelectSeq) {
      try {
        callback('');
      } catch {}
      return;
    }

    const mapped = serialPorts.mapAndSortElectronPorts(rawPorts, vidPorts, { ipsPorts, scope2c23tPorts });
    lastMappedPorts = mapped;

    const decision = serialPorts.pickElectronSerialPort(mapped, {
      preferredPort: preferredSerialPort,
      autoSelect,
    });

    if (decision.mode === 'direct') {
      if (decision.port) {
        lastSelectedComPort = decision.port.comPort || decision.port.portName || '';
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('serial:selected-port', lastSelectedComPort);
        }
        callback(String(decision.port.portId));
      } else {
        callback('');
      }
      return;
    }

    pendingSerialCallback = callback;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('serial:port-list', mapped);
    } else {
      clearPendingSerialCallback();
    }
  });

  ipcMain.handle('serial:set-auto-select', (_event, enabled) => {
    autoSelectOpenDws = !!enabled;
    return autoSelectOpenDws;
  });

  ipcMain.handle('serial:list-ports', async () => serialPorts.listAllAvailablePorts());

  ipcMain.handle('serial:set-preferred-port', (_event, port) => {
    preferredSerialPort = serialPorts.normalizePreferredPort(port);
    return { preferredPort: preferredSerialPort };
  });

  ipcMain.handle('serial:get-preferred-port', () => ({
    preferredPort: preferredSerialPort,
    lastSelectedPort: lastSelectedComPort,
  }));

  ipcMain.handle('serial:select-port', (_event, portId) => {
    if (typeof pendingSerialCallback === 'function') {
      const cb = pendingSerialCallback;
      pendingSerialCallback = null;
      const chosenId = String(portId || '');
      if (chosenId) {
        const match = lastMappedPorts.find((p) => String(p.portId) === chosenId);
        if (match) {
          lastSelectedComPort = match.comPort || match.portName || '';
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('serial:selected-port', lastSelectedComPort);
          }
        }
      }
      cb(chosenId);
      return true;
    }
    return false;
  });

  ipcMain.handle('csv:save', async (_event, csvContent) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'OpenDWS-200 Telemetrie als CSV speichern',
      defaultPath: `opendws-log-${stamp}.csv`,
      filters: [{ name: 'CSV Dateien', extensions: ['csv'] }],
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    await fs.promises.writeFile(res.filePath, String(csvContent || ''), 'utf8');
    return { canceled: false, path: res.filePath };
  });

  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR),
  }));

  ipcMain.handle('fw:detect-bootloader', async () => detectBootloaderVolume());

  ipcMain.handle('fw:pick-local-bin', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Firmware-Binary (.bin) auswählen',
      filters: [{ name: 'Firmware Binary', extensions: ['bin'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const filePath = res.filePaths[0];
    const buf = await fs.promises.readFile(filePath);
    assertValidFirmwareBuffer(buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      canceled: false,
      path: filePath,
      name: path.basename(filePath),
      size: buf.length,
      sha256,
    };
  });

  ipcMain.handle('fw:flash-local', async (_event, { sourcePath, driveLetter }) => {
    const buf = await fs.promises.readFile(String(sourcePath || ''));
    assertValidFirmwareBuffer(buf);
    const rootPath = assertBootloaderRoot(driveLetter);
    const destPath = path.join(rootPath, path.basename(String(sourcePath)));
    await writeFileFlushed(destPath, buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return { ok: true, destPath, bytesWritten: buf.length, sha256 };
  });

  ipcMain.handle('fw:check-github', async (_event, { token }) => {
    const resp = await httpFetch(REPO_API_RELEASES, {
      headers: buildGithubHeaders(token, 'application/vnd.github+json'),
    });
    if (!resp.ok) {
      if (resp.status === 404 || resp.status === 401 || resp.status === 403) {
        throw new Error(`GitHub API HTTP ${resp.status} — ggf. Rate-Limit erreicht oder Token nötig.`);
      }
      throw new Error(`GitHub API HTTP ${resp.status}`);
    }
    const releases = await resp.json();
    const info = pickReleaseInfo(releases);
    const currentAppVersion = app.getVersion();
    const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR);
    return {
      ok: true,
      ...info,
      currentAppVersion,
      isPortable,
      appUpdateAvailable: compareSemver(info.tag, currentAppVersion) > 0,
    };
  });

  ipcMain.handle('fw:download-and-flash', async (_event, { binAsset, shaAsset, driveLetter, token }) => {
    if (!binAsset || !binAsset.name) {
      throw new Error('Ungültige Release-Asset-Daten.');
    }
    const rootPath = assertBootloaderRoot(driveLetter);
    const buf = await downloadGithubAssetBuffer(binAsset, token);
    assertValidFirmwareBuffer(buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    let verified = false;
    if (shaAsset && (shaAsset.url || shaAsset.browserDownloadUrl)) {
      const shaBuf = await downloadGithubAssetBuffer(shaAsset, token);
      const shaText = shaBuf.toString('utf8');
      const match = /([0-9a-fA-F]{64})/.exec(shaText);
      if (match && match[1].toLowerCase() !== sha256.toLowerCase()) {
        throw new Error(`SHA-256 stimmt nicht überein! Erwartet ${match[1]}, erhalten ${sha256}`);
      }
      if (match) {
        verified = true;
      }
    }

    const safeName = path.basename(String(binAsset.name));
    const destPath = path.join(rootPath, safeName);
    await writeFileFlushed(destPath, buf);
    return {
      ok: true,
      destPath,
      bytesWritten: buf.length,
      sha256,
      verified,
    };
  });

  ipcMain.handle('fw:download-bin', async (_event, { binAsset, token }) => {
    if (!binAsset || !binAsset.name) {
      throw new Error('Ungültige Release-Asset-Daten.');
    }
    const buf = await downloadGithubAssetBuffer(binAsset, token);
    assertValidFirmwareBuffer(buf);
    const safeName = path.basename(String(binAsset.name));
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Firmware-Binary (.bin) speichern',
      defaultPath: safeName,
      filters: [{ name: 'Firmware Binary', extensions: ['bin'] }],
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    await fs.promises.writeFile(res.filePath, buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return { canceled: false, path: res.filePath, bytesWritten: buf.length, sha256 };
  });

  ipcMain.handle('app:download-and-install', async (_event, { asset, tag, isPortable, token, labels }) => {
    if (!asset || !asset.name) {
      throw new Error('Kein passendes App-Update-Asset im Release gefunden.');
    }
    const currentVersion = app.getVersion();
    if (tag && compareSemver(tag, currentVersion) <= 0) {
      throw new Error(`Already up to date (v${currentVersion}).`);
    }

    const sendProgress = (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-progress', payload);
      }
    };

    const buf = await downloadGithubAssetBuffer(asset, token, (p) => {
      sendProgress({ phase: 'download', ...p });
    });
    if (!isValidPeBuffer(buf)) {
      throw new Error('Heruntergeladene Update-Datei ist keine gültige Windows-.exe.');
    }
    const safeName = path.basename(String(asset.name));
    let targetDir = isPortable && process.env.PORTABLE_EXECUTABLE_DIR
      ? process.env.PORTABLE_EXECUTABLE_DIR
      : app.getPath('temp');
    let destPath = path.join(targetDir, safeName);
    try {
      await fs.promises.writeFile(destPath, buf);
    } catch {
      targetDir = app.getPath('downloads');
      destPath = path.join(targetDir, safeName);
      await fs.promises.writeFile(destPath, buf);
    }

    sendProgress({
      phase: 'installing',
      percent: 100,
      receivedBytes: buf.length,
      totalBytes: buf.length,
    });

    const spawnArgs = buildAppUpdateSpawnArgs(Boolean(isPortable));
    if (!isPortable && process.platform === 'win32') {
      try {
        const helperScript = buildSilentInstallHelperScript({
          installerPath: destPath,
          spawnArgs,
          parentPid: process.pid,
          title: (labels && labels.title) || 'OpenDWS-200 Studio Update',
          statusWaiting: (labels && labels.waiting) || 'Closing OpenDWS-200 Studio...',
          statusInstalling: (labels && labels.installing) || 'Installing update silently in background...',
          statusRestarting: (labels && labels.restarting) || 'Update complete — restarting Studio...',
          statusFailed: (labels && labels.failed) || 'Silent installation failed (Exit Code {code}).',
        });
        const helperPath = path.join(app.getPath('temp'), 'opendws-updater-progress.ps1');
        await fs.promises.writeFile(helperPath, `\uFEFF${helperScript}`, 'utf8');
        const helperChild = spawn(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-WindowStyle', 'Hidden', '-File', helperPath],
          { detached: true, stdio: 'ignore', windowsHide: true }
        );
        helperChild.unref();
      } catch {
        const fallbackChild = spawn(destPath, spawnArgs, {
          detached: true,
          stdio: 'ignore',
        });
        fallbackChild.unref();
      }
    } else {
      const child = spawn(destPath, spawnArgs, {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    }

    setTimeout(() => {
      app.quit();
    }, 350);

    return { ok: true, destPath, bytesWritten: buf.length };
  });

  ipcMain.handle('app:open-external', async (_event, rawUrl) => {
    const u = String(rawUrl || '');
    if (u.startsWith('https://github.com/Daddelgreis74/OpenDWS-200')) {
      await shell.openExternal(u);
      return true;
    }
    return false;
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  clearPendingSerialCallback();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
