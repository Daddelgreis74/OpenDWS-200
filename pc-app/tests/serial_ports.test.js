const test = require('node:test');
const assert = require('node:assert/strict');

const serialPorts = require('../src/serial_ports');

test('sortComPorts deduplicates, uppercases and sorts numerically', () => {
  assert.deepEqual(
    serialPorts.sortComPorts(['com10', 'COM4', 'com2', 'COM4', 'invalid', '']),
    ['COM2', 'COM4', 'COM10']
  );
});

test('extractComPort extracts normalized COM port names from strings', () => {
  assert.equal(serialPorts.extractComPort('COM4'), 'COM4');
  assert.equal(serialPorts.extractComPort('OpenDWS-200 (com12)'), 'COM12');
  assert.equal(serialPorts.extractComPort('\\\\.\\com3'), 'COM3');
  assert.equal(serialPorts.extractComPort('LPT1'), '');
  assert.equal(serialPorts.extractComPort(''), '');
});

test('parseSerialCommOutput extracts active COM ports from reg.exe SERIALCOMM output', () => {
  const sample = [
    '',
    'HKEY_LOCAL_MACHINE\\HARDWARE\\DEVICEMAP\\SERIALCOMM',
    '    \\Device\\USBSER000    REG_SZ    COM12',
    '    \\Device\\VCP0    REG_SZ    COM4',
    '',
  ].join('\r\n');
  assert.deepEqual(serialPorts.parseSerialCommOutput(sample), ['COM4', 'COM12']);
  assert.deepEqual(serialPorts.parseSerialCommOutput(''), []);
});

test('parseUsbEnumKeys and parsePortNamesFromReg extract VID_2E3C / PID_5740 ports', () => {
  const enumOut = [
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5740',
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5740&MI_00',
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5720',
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_0483&PID_5740',
  ].join('\r\n');
  assert.deepEqual(serialPorts.parseUsbEnumKeys(enumOut), [
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5740',
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5740&MI_00',
  ]);

  const portOut = [
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_2E3C&PID_5740\\DWS200\\Device Parameters',
    '    PortName    REG_SZ    COM4',
  ].join('\r\n');
  assert.deepEqual(serialPorts.parsePortNamesFromReg(portOut), ['COM4']);
});

test('parseServiceEnumInstances and isOpenDwsInstanceId isolate live 2E3C:5740 devices', () => {
  const svcEnum = [
    'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\usbser\\Enum',
    '    Count    REG_DWORD    0x2',
    '    NextInstance    REG_DWORD    0x2',
    '    0    REG_SZ    USB\\VID_2E3C&PID_5740\\DWS200',
    '    1    REG_SZ    USB\\VID_2E3C&PID_5720&MI_01\\6&34717737&0&0001',
  ].join('\r\n');
  const instances = serialPorts.parseServiceEnumInstances(svcEnum);
  assert.deepEqual(instances, [
    'USB\\VID_2E3C&PID_5740\\DWS200',
    'USB\\VID_2E3C&PID_5720&MI_01\\6&34717737&0&0001',
  ]);
  assert.equal(serialPorts.isOpenDwsInstanceId(instances[0]), true);
  assert.equal(serialPorts.isOpenDwsInstanceId(instances[1]), false);
  assert.equal(serialPorts.isOpenDwsInstanceId('USB\\VID_1A86&PID_7523\\5&1'), false);
});

test('normalizePreferredPort validates AUTO vs COMx cleanly', () => {
  assert.equal(serialPorts.normalizePreferredPort(null), 'AUTO');
  assert.equal(serialPorts.normalizePreferredPort(''), 'AUTO');
  assert.equal(serialPorts.normalizePreferredPort('auto'), 'AUTO');
  assert.equal(serialPorts.normalizePreferredPort(' com4 '), 'COM4');
  assert.equal(serialPorts.normalizePreferredPort('COM12'), 'COM12');
  assert.equal(serialPorts.normalizePreferredPort('LPT1'), 'AUTO');
});

test('pickTargetPort handles AUTO matching, manual override, unplugged and registry fallback', () => {
  assert.equal(
    serialPorts.pickTargetPort({
      activePorts: ['COM1', 'COM4', 'COM10'],
      vidPorts: ['COM3', 'COM10', 'COM4'],
      preferredPort: 'AUTO',
    }),
    'COM4'
  );
  assert.equal(
    serialPorts.pickTargetPort({
      activePorts: ['COM1'],
      vidPorts: ['COM4'],
      preferredPort: 'AUTO',
    }),
    null
  );
  assert.equal(
    serialPorts.pickTargetPort({
      activePorts: ['COM1', 'COM7'],
      vidPorts: ['COM4'],
      preferredPort: 'com7',
    }),
    'COM7'
  );
  assert.equal(
    serialPorts.pickTargetPort({
      activePorts: ['COM1'],
      vidPorts: [],
      preferredPort: 'COM7',
    }),
    null
  );
  assert.equal(
    serialPorts.pickTargetPort({
      activePorts: null,
      vidPorts: [],
      preferredPort: 'COM7',
    }),
    'COM7'
  );
});

test('isOpenDwsPortEntry, mapAndSortElectronPorts, and pickElectronSerialPort support decimal IDs and Registry fallback', () => {
  assert.equal(serialPorts.isOpenDwsPortEntry({ vendorId: '2e3c', productId: '5740' }), true);
  assert.equal(serialPorts.isOpenDwsPortEntry({ vendorId: '11836', productId: '22336' }), true);
  assert.equal(serialPorts.isOpenDwsPortEntry({ vendorId: '2e3c', productId: '5720' }), false);
  assert.equal(
    serialPorts.isOpenDwsPortEntry({ portName: 'COM6', vendorId: '', productId: '' }, new Set(['COM6'])),
    true
  );

  const mapped = serialPorts.mapAndSortElectronPorts(
    [
      { portId: 'p1', portName: 'COM10', displayName: 'USB Serial', vendorId: '', productId: '' },
      { portId: 'p2', portName: 'COM2', displayName: 'BT Port', vendorId: '0000', productId: '0000' },
      { portId: 'p3', portName: 'COM4', displayName: 'Serielles USB-Gerät', vendorId: '', productId: '' },
    ],
    ['COM4']
  );

  assert.equal(mapped[0].portId, 'p3');
  assert.equal(mapped[0].isOpenDws, true);
  assert.equal(mapped[0].displayName, 'OpenDWS-200');
  assert.equal(mapped[1].comPort, 'COM2');
  assert.equal(mapped[2].comPort, 'COM10');

  assert.deepEqual(
    serialPorts.pickElectronSerialPort(mapped, { preferredPort: 'AUTO', autoSelect: true }).port.portId,
    'p3'
  );
  assert.deepEqual(
    serialPorts.pickElectronSerialPort(mapped, { preferredPort: 'COM10', autoSelect: false }).port.portId,
    'p1'
  );
  assert.equal(
    serialPorts.pickElectronSerialPort(mapped, { preferredPort: 'AUTO', autoSelect: false }).mode,
    'prompt'
  );
});
