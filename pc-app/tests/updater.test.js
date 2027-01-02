const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseSemver,
  compareSemver,
  isValidFirmwareBuffer,
  isValidPeBuffer,
  pickReleaseInfo,
  buildAppUpdateSpawnArgs,
  escapePsSingleQuoted,
  buildSilentInstallHelperScript,
} = require('../src/updater_helpers');

test('parseSemver and compareSemver handle tags and prereleases', () => {
  assert.deepEqual(parseSemver('v1.1.0'), { major: 1, minor: 1, patch: 0, pre: '' });
  assert.deepEqual(parseSemver('0.2.7-phase2'), { major: 0, minor: 2, patch: 7, pre: 'phase2' });
  assert.equal(parseSemver('invalid'), null);

  assert.equal(compareSemver('v1.1.0', '1.0.2'), 1);
  assert.equal(compareSemver('1.0.2', 'v1.1.0'), -1);
  assert.equal(compareSemver('v1.1.0', '1.1.0'), 0);
  assert.equal(compareSemver('v1.1.0', 'v1.1.0-rc1'), 1);
  assert.equal(compareSemver('v1.1.0-rc1', 'v1.1.0'), -1);
});

test('isValidFirmwareBuffer and isValidPeBuffer validate binary payloads', () => {
  assert.equal(isValidFirmwareBuffer(Buffer.alloc(4095)), false);
  assert.equal(isValidFirmwareBuffer(Buffer.alloc(70262)), true);
  assert.equal(isValidFirmwareBuffer(Buffer.alloc(250000)), false);

  const validExe = Buffer.alloc(1200000);
  validExe[0] = 0x4d;
  validExe[1] = 0x5a;
  assert.equal(isValidPeBuffer(validExe), true);

  const badHeader = Buffer.alloc(1200000);
  assert.equal(isValidPeBuffer(badHeader), false);
  assert.equal(isValidPeBuffer(Buffer.from('MZshort')), false);
});

test('pickReleaseInfo extracts firmware .bin and studio .exe assets without requiring sha256', () => {
  const info = pickReleaseInfo([
    { draft: true, tag_name: 'v9.9.9', assets: [{ name: 'OpenDWS-200-Firmware-v9.9.9.bin', size: 70000 }] },
    {
      draft: false,
      tag_name: 'v1.1.0',
      name: 'OpenDWS-200 v1.1.0',
      published_at: '2026-12-01T17:00:00Z',
      html_url: 'https://github.com/Daddelgreis74/OpenDWS-200/releases/tag/v1.1.0',
      assets: [
        {
          name: 'OpenDWS-200-Firmware-v1.1.0.bin',
          size: 70262,
          url: 'https://api.github.com/repos/Daddelgreis74/OpenDWS-200/releases/assets/1',
          browser_download_url: 'https://github.com/Daddelgreis74/OpenDWS-200/releases/download/v1.1.0/OpenDWS-200-Firmware-v1.1.0.bin',
        },
        {
          name: 'OpenDWS-200-Studio-Setup-v1.1.0.exe',
          size: 122012883,
          url: 'https://api.github.com/repos/Daddelgreis74/OpenDWS-200/releases/assets/2',
          browser_download_url: 'https://github.com/Daddelgreis74/OpenDWS-200/releases/download/v1.1.0/OpenDWS-200-Studio-Setup-v1.1.0.exe',
        },
        {
          name: 'OpenDWS-200-Studio-Portable-v1.1.0.exe',
          size: 110820414,
          url: 'https://api.github.com/repos/Daddelgreis74/OpenDWS-200/releases/assets/3',
          browser_download_url: 'https://github.com/Daddelgreis74/OpenDWS-200/releases/download/v1.1.0/OpenDWS-200-Studio-Portable-v1.1.0.exe',
        },
      ],
    },
  ]);

  assert.equal(info.tag, 'v1.1.0');
  assert.equal(info.binAsset.name, 'OpenDWS-200-Firmware-v1.1.0.bin');
  assert.equal(info.shaAsset, null);
  assert.equal(info.setupAsset.name, 'OpenDWS-200-Studio-Setup-v1.1.0.exe');
  assert.equal(info.portableAsset.name, 'OpenDWS-200-Studio-Portable-v1.1.0.exe');
});

test('buildAppUpdateSpawnArgs returns silent NSIS flags for Setup and empty args for Portable', () => {
  assert.deepEqual(buildAppUpdateSpawnArgs(false), ['--updated', '/S', '--force-run']);
  assert.deepEqual(buildAppUpdateSpawnArgs(true), []);
});

test('buildSilentInstallHelperScript builds safe WinForms progress script with escaped quotes', () => {
  assert.equal(escapePsSingleQuoted("C:\\Users\\O'Brien\\setup.exe"), "C:\\Users\\O''Brien\\setup.exe");
  const script = buildSilentInstallHelperScript({
    installerPath: "C:\\Users\\O'Brien\\OpenDWS-200-Studio-Setup-v1.2.10.exe",
    spawnArgs: ['--updated', '/S', '--force-run'],
    parentPid: 12345,
    title: 'OpenDWS-200 Studio Update',
    statusWaiting: 'Closing OpenDWS-200 Studio...',
    statusInstalling: 'Installing update silently...',
    statusRestarting: 'Update complete — restarting Studio...',
    statusFailed: 'Failed ({code})',
  });
  assert.ok(script.includes("C:\\Users\\O''Brien\\OpenDWS-200-Studio-Setup-v1.2.10.exe"));
  assert.ok(script.includes("'--updated', '/S', '--force-run'"));
  assert.ok(script.includes('$parentPid = 12345'));
  assert.ok(script.includes('System.Windows.Forms.Form'));
  assert.ok(script.includes('Installing update silently...'));
  assert.ok(script.includes('Remove-Item -LiteralPath $PSCommandPath'));
});
