const MIN_FW_BYTES = 4096;
const MAX_FW_BYTES = 245760;
const MIN_EXE_BYTES = 1000000;

function parseSemver(tag) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(tag || '').trim());
  if (!m) return null;
  return {
    major: Number.parseInt(m[1], 10),
    minor: Number.parseInt(m[2], 10),
    patch: Number.parseInt(m[3], 10),
    pre: m[4] || '',
  };
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

function isValidFirmwareBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= MIN_FW_BYTES && buf.length <= MAX_FW_BYTES;
}

function isValidPeBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= MIN_EXE_BYTES && buf[0] === 0x4d && buf[1] === 0x5a;
}

function mapAsset(a) {
  if (!a) return null;
  return {
    name: a.name,
    size: Number(a.size || 0),
    url: a.url || '',
    browserDownloadUrl: a.browser_download_url || '',
  };
}

function pickReleaseInfo(releases) {
  if (!Array.isArray(releases)) {
    throw new Error('Unerwartete Antwort der GitHub API.');
  }

  for (const rel of releases) {
    if (!rel || rel.draft) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];

    const binAsset =
      assets.find((a) => /^OpenDWS-200-Firmware.*\.bin$/i.test(a.name)) ||
      assets.find((a) => /^APP_DWS_200_.*\.bin$/i.test(a.name)) ||
      assets.find((a) => /\.bin$/i.test(a.name)) ||
      null;

    const shaAsset = binAsset
      ? assets.find((a) => a.name === `${binAsset.name}.sha256`) || null
      : null;

    const setupAsset =
      assets.find((a) => /^OpenDWS-200-Studio-Setup.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /Setup.*\.exe$/i.test(a.name)) ||
      null;

    const portableAsset =
      assets.find((a) => /^OpenDWS-200-Studio-Portable.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /Portable.*\.exe$/i.test(a.name)) ||
      null;

    if (!binAsset && !setupAsset && !portableAsset) continue;

    return {
      tag: rel.tag_name,
      name: rel.name || rel.tag_name,
      publishedAt: rel.published_at || '',
      htmlUrl: rel.html_url || '',
      binAsset: mapAsset(binAsset),
      shaAsset: mapAsset(shaAsset),
      setupAsset: mapAsset(setupAsset),
      portableAsset: mapAsset(portableAsset),
    };
  }

  throw new Error('Kein Release mit Firmware (.bin) oder Studio (.exe) gefunden.');
}

function buildAppUpdateSpawnArgs(isPortable) {
  return isPortable ? [] : ['--updated', '/S', '--force-run'];
}

module.exports = {
  MIN_FW_BYTES,
  MAX_FW_BYTES,
  MIN_EXE_BYTES,
  parseSemver,
  compareSemver,
  isValidFirmwareBuffer,
  isValidPeBuffer,
  pickReleaseInfo,
  buildAppUpdateSpawnArgs,
};
