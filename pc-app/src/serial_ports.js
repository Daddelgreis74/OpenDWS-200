const { execFile } = require('node:child_process');

const OPENDWS_VID_HEX = '2E3C';
const OPENDWS_PID_HEX = '5740';
const OPENDWS_VID_DEC = 0x2e3c;
const OPENDWS_PID_DEC = 0x5740;

let listInFlightPromise = null;

function extractComPort(value) {
  const m = /\b(COM\d+)\b/i.exec(String(value || ''));
  return m ? m[1].toUpperCase() : '';
}

function sortComPorts(ports) {
  const seen = new Set();
  for (const raw of ports || []) {
    const s = String(raw || '').trim().toUpperCase();
    if (/^COM\d+$/.test(s)) seen.add(s);
  }
  return [...seen].sort((a, b) => Number.parseInt(a.slice(3), 10) - Number.parseInt(b.slice(3), 10));
}

function parseSerialCommOutput(stdout) {
  const found = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = /REG_SZ\s+(COM\d+)\b/i.exec(line);
    if (m) found.push(m[1].toUpperCase());
  }
  return sortComPorts(found);
}

function parseServiceEnumInstances(stdout) {
  const instances = [];
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const m = /^\s*\d+\s+REG_SZ\s+(.+)$/i.exec(rawLine);
    if (m && m[1].trim()) {
      instances.push(m[1].trim());
    }
  }
  return [...new Set(instances)];
}

function isOpenDwsSerial(serialOrInstance) {
  return /OPENDWS|DWS200/i.test(String(serialOrInstance || ''));
}

function isOpenDwsInstanceId(instanceId) {
  const s = String(instanceId || '').toUpperCase();
  return s.includes(`VID_${OPENDWS_VID_HEX}`) && s.includes(`PID_${OPENDWS_PID_HEX}`) && isOpenDwsSerial(s);
}

function isIps3608InstanceId(instanceId) {
  const s = String(instanceId || '').toUpperCase();
  return s.includes(`VID_${OPENDWS_VID_HEX}`) && s.includes(`PID_${OPENDWS_PID_HEX}`) && !isOpenDwsSerial(s);
}

function is2c23tInstanceId(instanceId) {
  const s = String(instanceId || '').toUpperCase();
  return s.includes(`VID_${OPENDWS_VID_HEX}`) && s.includes('PID_5720');
}

function parseUsbEnumKeys(stdout, { pid = OPENDWS_PID_HEX } = {}) {
  const keys = [];
  const pidNeedle = String(pid || '').trim().toUpperCase();
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!/^HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\.*VID_2E3C/i.test(trimmed)) {
      continue;
    }
    if (pidNeedle) {
      const upper = trimmed.toUpperCase();
      if (upper.includes('PID_') && !upper.includes(`PID_${pidNeedle}`)) {
        continue;
      }
    }
    keys.push(trimmed);
  }
  return [...new Set(keys)];
}

function parsePortNamesFromReg(stdout) {
  const found = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = /PortName\s+REG_SZ\s+(COM\d+)\b/i.exec(line);
    if (m) found.push(m[1].toUpperCase());
  }
  return sortComPorts(found);
}

function normalizePreferredPort(port) {
  const s = String(port || '').trim().toUpperCase();
  if (!s || s === 'AUTO') return 'AUTO';
  if (/^COM\d+$/.test(s)) return s;
  return 'AUTO';
}

function pickTargetPort({ activePorts, vidPorts, preferredPort = 'AUTO' }) {
  const pref = normalizePreferredPort(preferredPort);
  if (pref !== 'AUTO') {
    if (Array.isArray(activePorts)) {
      return activePorts.includes(pref) ? pref : null;
    }
    return pref;
  }
  if (!Array.isArray(activePorts) || activePorts.length === 0) return null;
  const activeSet = new Set(activePorts);
  for (const port of sortComPorts(vidPorts)) {
    if (activeSet.has(port)) return port;
  }
  return null;
}

function matchesHexOrDec(raw, hexUpper, decValue) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return false;
  if (s === hexUpper.toLowerCase() || s === `0x${hexUpper.toLowerCase()}`) return true;
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10) === decValue;
  const hexParsed = Number.parseInt(s, 16);
  return Number.isFinite(hexParsed) && hexParsed === decValue;
}

function isOpenDwsPortEntry(port, vidPortSet = null, foreignPortSet = null) {
  if (!port) return false;
  const comPort = extractComPort(port.comPort || port.portName || port.displayName);
  if (vidPortSet && comPort && vidPortSet.has(comPort)) {
    return true;
  }
  if (foreignPortSet && comPort && foreignPortSet.has(comPort)) {
    return false;
  }
  const vidMatch = matchesHexOrDec(port.vendorId, OPENDWS_VID_HEX, OPENDWS_VID_DEC);
  if (!vidMatch) return false;
  const pidRaw = String(port.productId ?? '').trim();
  if (pidRaw && !matchesHexOrDec(pidRaw, OPENDWS_PID_HEX, OPENDWS_PID_DEC)) {
    return false;
  }
  const serial = String(port.serialNumber || '').trim();
  const display = String(port.displayName || '').trim();
  if (isOpenDwsSerial(`${serial} ${display}`)) return true;
  if (serial) return false;
  if (vidPortSet && vidPortSet.size > 0 && comPort) return false;
  return true;
}

function mapAndSortElectronPorts(portList, vidPorts = [], { ipsPorts = [], scope2c23tPorts = [] } = {}) {
  const vidSet = new Set(sortComPorts(vidPorts));
  const ipsSet = new Set(sortComPorts(ipsPorts));
  const scopeSet = new Set(sortComPorts(scope2c23tPorts));
  const foreignSet = new Set([...ipsSet, ...scopeSet]);
  return (portList || [])
    .map((p) => {
      const portName = p.portName || p.displayName || p.portId || '';
      const comPort = extractComPort(portName) || extractComPort(p.displayName);
      const openDws = isOpenDwsPortEntry(p, vidSet, foreignSet);
      const is2c23t =
        (comPort && scopeSet.has(comPort)) ||
        (matchesHexOrDec(p.vendorId, OPENDWS_VID_HEX, OPENDWS_VID_DEC) &&
          matchesHexOrDec(p.productId, '5720', 0x5720));
      const isIps3608 =
        !openDws &&
        !is2c23t &&
        ((comPort && ipsSet.has(comPort)) ||
          (matchesHexOrDec(p.vendorId, OPENDWS_VID_HEX, OPENDWS_VID_DEC) &&
            matchesHexOrDec(p.productId, OPENDWS_PID_HEX, OPENDWS_PID_DEC)));
      const displayName = openDws
        ? 'OpenDWS-200'
        : isIps3608
          ? 'IPS3608'
          : is2c23t
            ? '2C23T'
            : (p.displayName || portName || '');
      return {
        portId: p.portId,
        portName,
        comPort,
        displayName,
        vendorId: p.vendorId ?? '',
        productId: p.productId ?? '',
        serialNumber: p.serialNumber || '',
        isOpenDws: openDws,
        isIps3608,
        is2c23t,
      };
    })
    .sort((a, b) => {
      if (a.isOpenDws !== b.isOpenDws) return a.isOpenDws ? -1 : 1;
      if (a.comPort && b.comPort) {
        const diff = Number.parseInt(a.comPort.slice(3), 10) - Number.parseInt(b.comPort.slice(3), 10);
        if (diff !== 0) return diff;
      }
      return String(a.portName).localeCompare(String(b.portName));
    });
}

function pickElectronSerialPort(mappedPorts, { preferredPort = 'AUTO', autoSelect = false } = {}) {
  const list = Array.isArray(mappedPorts) ? mappedPorts : [];
  const pref = normalizePreferredPort(preferredPort);
  if (pref !== 'AUTO') {
    const match = list.find(
      (p) => p.comPort === pref || String(p.portName || '').trim().toUpperCase() === pref
    );
    return { mode: 'direct', port: match || null };
  }
  if (autoSelect) {
    const match = list.find((p) => p.isOpenDws);
    return { mode: 'direct', port: match || null };
  }
  return { mode: 'prompt', port: null };
}

function execReg(args, timeout = 3000) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, stdout: '', code: 'UNSUPPORTED' });
  }
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      args,
      { timeout, encoding: 'utf8', windowsHide: true },
      (err, stdout) => {
        if (err) {
          return resolve({ ok: false, stdout: stdout || '', code: err.code || 1 });
        }
        resolve({ ok: true, stdout: stdout || '', code: 0 });
      }
    );
  });
}

async function listActivePortsFromRegistry() {
  if (process.platform !== 'win32') return [];
  const res = await execReg(['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM']);
  if (!res.ok && res.code === 'ENOENT') return null;
  if (!res.ok) return [];
  return parseSerialCommOutput(res.stdout);
}

async function listFnirsiPortsFromRegistry() {
  if (process.platform !== 'win32') {
    return { dwsPorts: [], ipsPorts: [], scope2c23tPorts: [] };
  }
  const enumRes = await execReg(['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\usbser\\Enum']);
  if (!enumRes.ok) return { dwsPorts: [], ipsPorts: [], scope2c23tPorts: [] };
  const instances = parseServiceEnumInstances(enumRes.stdout).filter((inst) =>
    String(inst || '').toUpperCase().includes(`VID_${OPENDWS_VID_HEX}`)
  );
  if (instances.length === 0) return { dwsPorts: [], ipsPorts: [], scope2c23tPorts: [] };
  const subResults = await Promise.all(
    instances.map(async (inst) => {
      const sub = await execReg(['query', `HKLM\\SYSTEM\\CurrentControlSet\\Enum\\${inst}\\Device Parameters`, '/v', 'PortName']);
      return { inst, ports: sub.ok ? parsePortNamesFromReg(sub.stdout) : [] };
    })
  );
  const dwsPorts = [];
  const ipsPorts = [];
  const scope2c23tPorts = [];
  for (const { inst, ports } of subResults) {
    if (isOpenDwsInstanceId(inst)) dwsPorts.push(...ports);
    else if (isIps3608InstanceId(inst)) ipsPorts.push(...ports);
    else if (is2c23tInstanceId(inst)) scope2c23tPorts.push(...ports);
  }
  return {
    dwsPorts: sortComPorts(dwsPorts),
    ipsPorts: sortComPorts(ipsPorts),
    scope2c23tPorts: sortComPorts(scope2c23tPorts),
  };
}

async function listVid2e3cPortsFromRegistry() {
  const { dwsPorts } = await listFnirsiPortsFromRegistry();
  return dwsPorts;
}

function listPortsViaPowerShell(timeout = 10000) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ activePorts: [], vidPorts: [], ipsPorts: [], scope2c23tPorts: [] });
  }
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    '$active = @()',
    '$vid = @()',
    '$ips = @()',
    '$scope = @()',
    'try {',
    '  Get-PnpDevice -Class Ports -Status OK -ErrorAction Stop | ForEach-Object {',
    "    if ($_.FriendlyName -match '\\((COM\\d+)\\)') {",
    '      $p = $matches[1].ToUpper()',
    '      $active += $p',
    "      if ($_.InstanceId -match 'VID_2E3C' -and $_.InstanceId -match 'PID_5740' -and $_.InstanceId -match 'OPENDWS|DWS200') { $vid += $p }",
    "      elseif ($_.InstanceId -match 'VID_2E3C' -and $_.InstanceId -match 'PID_5740') { $ips += $p }",
    "      elseif ($_.InstanceId -match 'VID_2E3C' -and $_.InstanceId -match 'PID_5720') { $scope += $p }",
    '    }',
    '  }',
    '} catch {}',
    'if ($active.Count -eq 0) {',
    '  try {',
    '    Get-CimInstance Win32_SerialPort -ErrorAction SilentlyContinue | ForEach-Object {',
    '      if ($_.DeviceID) {',
    '        $p = $_.DeviceID.ToUpper()',
    '        $active += $p',
    "        if ($_.PNPDeviceID -match 'VID_2E3C' -and $_.PNPDeviceID -match 'PID_5740' -and $_.PNPDeviceID -match 'OPENDWS|DWS200') { $vid += $p }",
    "        elseif ($_.PNPDeviceID -match 'VID_2E3C' -and $_.PNPDeviceID -match 'PID_5740') { $ips += $p }",
    "        elseif ($_.PNPDeviceID -match 'VID_2E3C' -and $_.PNPDeviceID -match 'PID_5720') { $scope += $p }",
    '      }',
    '    }',
    '  } catch {}',
    '}',
    '[PSCustomObject]@{ activePorts = ($active | Select-Object -Unique); vidPorts = ($vid | Select-Object -Unique); ipsPorts = ($ips | Select-Object -Unique); scope2c23tPorts = ($scope | Select-Object -Unique) } | ConvertTo-Json -Compress',
  ].join('; ');

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout, encoding: 'utf8', windowsHide: true },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          return resolve({ activePorts: [], vidPorts: [], ipsPorts: [], scope2c23tPorts: [] });
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const toArr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
          resolve({
            activePorts: sortComPorts(toArr(parsed.activePorts)),
            vidPorts: sortComPorts(toArr(parsed.vidPorts)),
            ipsPorts: sortComPorts(toArr(parsed.ipsPorts)),
            scope2c23tPorts: sortComPorts(toArr(parsed.scope2c23tPorts)),
          });
        } catch {
          resolve({ activePorts: [], vidPorts: [], ipsPorts: [], scope2c23tPorts: [] });
        }
      }
    );
  });
}

async function listAllAvailablePorts() {
  if (listInFlightPromise) {
    return listInFlightPromise;
  }

  listInFlightPromise = (async () => {
    const [regActive, regFnirsi] = await Promise.all([
      listActivePortsFromRegistry(),
      listFnirsiPortsFromRegistry(),
    ]);

    let activePorts = Array.isArray(regActive) ? regActive : [];
    let vidPorts = Array.isArray(regFnirsi.dwsPorts) ? regFnirsi.dwsPorts : [];
    let ipsPorts = Array.isArray(regFnirsi.ipsPorts) ? regFnirsi.ipsPorts : [];
    let scope2c23tPorts = Array.isArray(regFnirsi.scope2c23tPorts) ? regFnirsi.scope2c23tPorts : [];

    if (
      regActive === null ||
      (activePorts.length > 0 && !pickTargetPort({ activePorts, vidPorts, preferredPort: 'AUTO' }) && ipsPorts.length === 0)
    ) {
      const ps = await listPortsViaPowerShell(10000);
      activePorts = sortComPorts([...activePorts, ...ps.activePorts]);
      vidPorts = sortComPorts([...vidPorts, ...ps.vidPorts]);
      ipsPorts = sortComPorts([...ipsPorts, ...(ps.ipsPorts || [])]);
      scope2c23tPorts = sortComPorts([...scope2c23tPorts, ...(ps.scope2c23tPorts || [])]);
    }

    const vidSet = new Set(vidPorts);
    const ipsSet = new Set(ipsPorts);
    const scopeSet = new Set(scope2c23tPorts);
    return {
      ports: activePorts.map((port) => ({
        port,
        isOpenDws: vidSet.has(port),
        isIps3608: !vidSet.has(port) && ipsSet.has(port),
        is2c23t: !vidSet.has(port) && !ipsSet.has(port) && scopeSet.has(port),
      })),
      autoPort: pickTargetPort({ activePorts, vidPorts, preferredPort: 'AUTO' }),
      vidPorts,
      ipsPorts,
      scope2c23tPorts,
    };
  })();

  try {
    return await listInFlightPromise;
  } finally {
    listInFlightPromise = null;
  }
}

module.exports = {
  OPENDWS_VID_HEX,
  OPENDWS_PID_HEX,
  extractComPort,
  sortComPorts,
  parseSerialCommOutput,
  parseServiceEnumInstances,
  isOpenDwsSerial,
  isOpenDwsInstanceId,
  isIps3608InstanceId,
  is2c23tInstanceId,
  parseUsbEnumKeys,
  parsePortNamesFromReg,
  normalizePreferredPort,
  pickTargetPort,
  isOpenDwsPortEntry,
  mapAndSortElectronPorts,
  pickElectronSerialPort,
  listActivePortsFromRegistry,
  listFnirsiPortsFromRegistry,
  listVid2e3cPortsFromRegistry,
  listPortsViaPowerShell,
  listAllAvailablePorts,
};
