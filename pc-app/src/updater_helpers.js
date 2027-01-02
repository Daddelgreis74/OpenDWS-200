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

function escapePsSingleQuoted(str) {
  return String(str || '').replace(/'/g, "''");
}

function buildSilentInstallHelperScript(opts = {}) {
  const installerPath = escapePsSingleQuoted(opts.installerPath || '');
  const args = Array.isArray(opts.spawnArgs) && opts.spawnArgs.length > 0
    ? opts.spawnArgs
    : buildAppUpdateSpawnArgs(false);
  const argsLiteral = args.map((a) => `'${escapePsSingleQuoted(a)}'`).join(', ');
  const parentPid = Number.isInteger(opts.parentPid) && opts.parentPid > 0 ? opts.parentPid : 0;

  const title = escapePsSingleQuoted(opts.title || 'OpenDWS-200 Studio Update');
  const statusWaiting = escapePsSingleQuoted(opts.statusWaiting || 'Closing OpenDWS-200 Studio...');
  const statusInstalling = escapePsSingleQuoted(opts.statusInstalling || 'Installing update silently in background...');
  const statusRestarting = escapePsSingleQuoted(opts.statusRestarting || 'Update complete — restarting Studio...');
  const statusFailed = escapePsSingleQuoted(opts.statusFailed || 'Silent installation failed (Exit Code {code}).');

  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '',
    `$installerPath = '${installerPath}'`,
    `$installerArgs = @(${argsLiteral})`,
    `$parentPid = ${parentPid}`,
    `$statusWaiting = '${statusWaiting}'`,
    `$statusInstalling = '${statusInstalling}'`,
    `$statusRestarting = '${statusRestarting}'`,
    `$statusFailedTpl = '${statusFailed}'`,
    '',
    '$bgColor = [System.Drawing.Color]::FromArgb(11, 16, 27)',
    '$trackColor = [System.Drawing.Color]::FromArgb(20, 29, 46)',
    '$borderColor = [System.Drawing.Color]::FromArgb(35, 51, 78)',
    '$textColor = [System.Drawing.Color]::FromArgb(241, 245, 249)',
    '$mutedColor = [System.Drawing.Color]::FromArgb(138, 154, 178)',
    '$cyanColor = [System.Drawing.Color]::FromArgb(0, 229, 255)',
    '$okColor = [System.Drawing.Color]::FromArgb(16, 185, 129)',
    '$errColor = [System.Drawing.Color]::FromArgb(239, 68, 68)',
    '',
    '$form = New-Object System.Windows.Forms.Form',
    `$form.Text = '${title}'`,
    '$form.Size = New-Object System.Drawing.Size(430, 132)',
    '$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
    '$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog',
    '$form.ControlBox = $false',
    '$form.MaximizeBox = $false',
    '$form.MinimizeBox = $false',
    '$form.TopMost = $true',
    '$form.BackColor = $bgColor',
    '$form.ForeColor = $textColor',
    '',
    '$accent = New-Object System.Windows.Forms.Panel',
    '$accent.Location = New-Object System.Drawing.Point(0, 0)',
    '$accent.Size = New-Object System.Drawing.Size(430, 3)',
    '$accent.BackColor = $cyanColor',
    '$form.Controls.Add($accent)',
    '',
    '$lblTitle = New-Object System.Windows.Forms.Label',
    `$lblTitle.Text = '${title}'`,
    '$lblTitle.Font = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Bold)',
    '$lblTitle.ForeColor = $textColor',
    '$lblTitle.Location = New-Object System.Drawing.Point(18, 16)',
    '$lblTitle.Size = New-Object System.Drawing.Size(320, 24)',
    '$form.Controls.Add($lblTitle)',
    '',
    '$lblPct = New-Object System.Windows.Forms.Label',
    '$lblPct.Text = "5%"',
    '$lblPct.Font = New-Object System.Drawing.Font("Consolas", 10, [System.Drawing.FontStyle]::Bold)',
    '$lblPct.ForeColor = $cyanColor',
    '$lblPct.TextAlign = [System.Drawing.ContentAlignment]::MiddleRight',
    '$lblPct.Location = New-Object System.Drawing.Point(342, 16)',
    '$lblPct.Size = New-Object System.Drawing.Size(60, 24)',
    '$form.Controls.Add($lblPct)',
    '',
    '$lblStatus = New-Object System.Windows.Forms.Label',
    '$lblStatus.Text = $statusWaiting',
    '$lblStatus.Font = New-Object System.Drawing.Font("Segoe UI", 9)',
    '$lblStatus.ForeColor = $mutedColor',
    '$lblStatus.Location = New-Object System.Drawing.Point(18, 44)',
    '$lblStatus.Size = New-Object System.Drawing.Size(384, 20)',
    '$form.Controls.Add($lblStatus)',
    '',
    '$trackBorder = New-Object System.Windows.Forms.Panel',
    '$trackBorder.Location = New-Object System.Drawing.Point(18, 70)',
    '$trackBorder.Size = New-Object System.Drawing.Size(384, 12)',
    '$trackBorder.BackColor = $borderColor',
    '$form.Controls.Add($trackBorder)',
    '',
    '$track = New-Object System.Windows.Forms.Panel',
    '$track.Location = New-Object System.Drawing.Point(1, 1)',
    '$track.Size = New-Object System.Drawing.Size(382, 10)',
    '$track.BackColor = $trackColor',
    '$trackBorder.Controls.Add($track)',
    '',
    '$fill = New-Object System.Windows.Forms.Panel',
    '$fill.Location = New-Object System.Drawing.Point(0, 0)',
    '$fill.Size = New-Object System.Drawing.Size(19, 10)',
    '$fill.BackColor = $cyanColor',
    '$track.Controls.Add($fill)',
    '',
    '$script:phase = "wait_parent"',
    '$script:startUtc = [DateTime]::UtcNow',
    '$script:proc = $null',
    '$script:doneUtc = $null',
    '$script:pct = 5',
    '',
    'function Set-BarProgress([int]$percent, $color) {',
    '  if ($percent -lt 0) { $percent = 0 }',
    '  if ($percent -gt 100) { $percent = 100 }',
    '  $script:pct = $percent',
    '  $w = [Math]::Max(2, [int]([Math]::Round((382.0 * $percent) / 100.0)))',
    '  $fill.Size = New-Object System.Drawing.Size($w, 10)',
    '  $fill.BackColor = $color',
    '  $lblPct.Text = "$percent%"',
    '  $lblPct.ForeColor = $color',
    '}',
    '',
    '$timer = New-Object System.Windows.Forms.Timer',
    '$timer.Interval = 100',
    '$timer.Add_Tick({',
    '  $now = [DateTime]::UtcNow',
    '  if ($script:phase -eq "wait_parent") {',
    '    $elapsed = ($now - $script:startUtc).TotalSeconds',
    '    $alive = $false',
    '    if ($parentPid -gt 0) {',
    '      $p = Get-Process -Id $parentPid -ErrorAction SilentlyContinue',
    '      if ($null -ne $p) { $alive = $true }',
    '    }',
    '    $pVal = [int]([Math]::Min(15, 5 + ($elapsed * 3.0)))',
    '    Set-BarProgress $pVal $cyanColor',
    '    if (-not $alive -or $elapsed -ge 3.5) {',
    '      try {',
    '        $lblStatus.Text = $statusInstalling',
    '        $script:proc = Start-Process -FilePath $installerPath -ArgumentList $installerArgs -PassThru -ErrorAction Stop',
    '        $script:startUtc = $now',
    '        $script:phase = "install"',
    '        Set-BarProgress 15 $cyanColor',
    '      } catch {',
    '        $timer.Stop()',
    '        $errMsg = $statusFailedTpl.Replace("{code}", $_.Exception.Message)',
    '        $lblStatus.Text = $errMsg',
    '        Set-BarProgress 100 $errColor',
    '        [System.Windows.Forms.MessageBox]::Show($errMsg, $form.Text, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null',
    '        if ($PSCommandPath) { Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue }',
    '        $form.Close()',
    '      }',
    '    }',
    '    return',
    '  }',
    '',
    '  if ($script:phase -eq "install") {',
    '    if ($null -ne $script:proc -and -not $script:proc.HasExited) {',
    '      $elapsed = ($now - $script:startUtc).TotalSeconds',
    '      $nextPct = [int](15 + 77 * (1.0 - [Math]::Exp(-$elapsed / 5.5)))',
    '      if ($nextPct -lt $script:pct) { $nextPct = $script:pct }',
    '      Set-BarProgress $nextPct $cyanColor',
    '      return',
    '    }',
    '    $exitCode = if ($null -ne $script:proc) { $script:proc.ExitCode } else { 1 }',
    '    if ($exitCode -eq 0) {',
    '      $lblStatus.Text = $statusRestarting',
    '      Set-BarProgress 100 $okColor',
    '      $script:doneUtc = $now',
    '      $script:phase = "done"',
    '    } else {',
    '      $timer.Stop()',
    '      $errMsg = $statusFailedTpl.Replace("{code}", [string]$exitCode)',
    '      $lblStatus.Text = $errMsg',
    '      Set-BarProgress 100 $errColor',
    '      [System.Windows.Forms.MessageBox]::Show($errMsg, $form.Text, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null',
    '      if ($PSCommandPath) { Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue }',
    '      $form.Close()',
    '    }',
    '    return',
    '  }',
    '',
    '  if ($script:phase -eq "done") {',
    '    if (($now - $script:doneUtc).TotalSeconds -ge 1.8) {',
    '      $timer.Stop()',
    '      if ($PSCommandPath) { Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue }',
    '      $form.Close()',
    '    }',
    '  }',
    '})',
    '',
    '$form.Add_Shown({',
    '  $form.Activate()',
    '  $timer.Start()',
    '})',
    '[void]$form.ShowDialog()',
    '',
  ].join('\r\n');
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
  escapePsSingleQuoted,
  buildSilentInstallHelperScript,
};
