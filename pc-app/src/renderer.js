(function () {
  'use strict';

  const { parseInfoLine, parseStatLine, formatCsvHeader, formatCsvRow, compareVersions } = window.OpenDwsProtocol;

  const MAX_HISTORY_SAMPLES = 3000;
  const CHART_TEMP_MAX = 480;
  const OPENDWS_VID = 0x2e3c;
  const OPENDWS_PID = 0x5740;
  const STORAGE_AUTO_CONNECT = 'opendws.autoConnect';
  const STORAGE_PREFERRED_PORT = 'opendws.preferredComPort';
  const STORAGE_PRESETS = 'opendws.presets';
  const STORAGE_LAST_FW = 'opendws_last_known_fw';
  const DEFAULT_PRESETS = [200, 300, 350];

  function clampPresetTemp(v, fallback) {
    const n = Number.parseInt(v, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(100, Math.min(450, n));
  }

  function loadStoredPresets() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_PRESETS) || 'null');
      if (Array.isArray(raw) && raw.length === 3) {
        return raw.map((v, i) => clampPresetTemp(v, DEFAULT_PRESETS[i]));
      }
    } catch {}
    return [...DEFAULT_PRESETS];
  }

  function saveStoredPresets(presets) {
    try {
      localStorage.setItem(STORAGE_PRESETS, JSON.stringify(presets));
    } catch {}
  }

  const state = {
    port: null,
    reader: null,
    writer: null,
    connected: false,
    connecting: false,
    manualDisconnect: false,
    autoConnect: localStorage.getItem(STORAGE_AUTO_CONNECT) !== '0',
    preferredPort: localStorage.getItem(STORAGE_PREFERRED_PORT) || 'AUTO',
    activeComPort: '',
    presets: loadStoredPresets(),
    stationHasPresets: false,
    chartPaused: false,
    windowSec: 180,
    samples: [],
    lastStat: null,
    lastInfo: null,
    lastKnownFw: localStorage.getItem(STORAGE_LAST_FW) || '',
    logging: false,
    logStartMs: 0,
    logRows: [],
    bootloader: { found: false, driveLetter: '' },
    githubRelease: null,
    localBin: null,
    appInfo: { version: '---', isPortable: false },
  };

  const tempFilter = {
    initialized: false,
    filteredC: 0,
    shownC: 0,
  };

  function resetTempDisplayFilter() {
    tempFilter.initialized = false;
    tempFilter.filteredC = 0;
    tempFilter.shownC = 0;
  }

  function smoothDisplayTempC(rawC, activeTargetC, settledMode) {
    const c = Math.max(0, Number(rawC) || 0);
    if (!tempFilter.initialized) {
      tempFilter.filteredC = c;
      tempFilter.shownC = Math.round(c);
      tempFilter.initialized = true;
    } else if (Math.abs(c - tempFilter.filteredC) >= 3.0) {
      tempFilter.filteredC = (tempFilter.filteredC + c) / 2;
    } else {
      tempFilter.filteredC = (tempFilter.filteredC * 5 + c) / 6;
    }

    if (settledMode && activeTargetC > 0 && Math.abs(tempFilter.filteredC - activeTargetC) <= 1.0) {
      tempFilter.shownC = Math.round(activeTargetC);
    } else if (Math.abs(tempFilter.filteredC - tempFilter.shownC) >= 0.7) {
      tempFilter.shownC = Math.round(tempFilter.filteredC);
    }
    return tempFilter.shownC;
  }

  const curFilter = {
    initialized: false,
    filteredMa: 0,
  };

  function resetCurrentDisplayFilter() {
    curFilter.initialized = false;
    curFilter.filteredMa = 0;
  }

  function smoothDisplayCurrentMa(rawMa, dutyPct) {
    const ma = Math.max(0, Number(rawMa) || 0);
    if (!curFilter.initialized) {
      curFilter.filteredMa = ma;
      curFilter.initialized = true;
    } else if (dutyPct === 0 && ma <= 30) {
      curFilter.filteredMa = curFilter.filteredMa * 0.4;
      if (curFilter.filteredMa < 30) curFilter.filteredMa = 0;
    } else {
      curFilter.filteredMa = curFilter.filteredMa * 0.75 + ma * 0.25;
    }
    return curFilter.filteredMa < 30 ? 0 : Math.round(curFilter.filteredMa);
  }

  const el = {
    connDot: document.getElementById('connDot'),
    mcuLabel: document.getElementById('mcuLabel'),
    badgeApp: document.getElementById('badgeApp'),
    badgeFw: document.getElementById('badgeFw'),
    badgeHandle: document.getElementById('badgeHandle'),
    badgeState: document.getElementById('badgeState'),
    badgeFault: document.getElementById('badgeFault'),
    faultBanner: document.getElementById('faultBanner'),
    faultBannerIcon: document.getElementById('faultBannerIcon'),
    faultBannerTitle: document.getElementById('faultBannerTitle'),
    faultBannerDesc: document.getElementById('faultBannerDesc'),
    btnBannerClearFault: document.getElementById('btnBannerClearFault'),
    selectComPort: document.getElementById('selectComPort'),
    selectLang: document.getElementById('selectLang'),
    btnOpenUpdater: document.getElementById('btnOpenUpdater'),
    updaterModal: document.getElementById('updaterModal'),
    btnCloseUpdater: document.getElementById('btnCloseUpdater'),
    chkAutoConnect: document.getElementById('chkAutoConnect'),
    btnConnect: document.getElementById('btnConnect'),

    kpiTemp: document.getElementById('kpiTemp'),
    kpiTarget: document.getElementById('kpiTarget'),
    kpiPower: document.getElementById('kpiPower'),
    dutyFill: document.getElementById('dutyFill'),
    kpiWatts: document.getElementById('kpiWatts'),
    kpiCurrent: document.getElementById('kpiCurrent'),
    kpiPeak: document.getElementById('kpiPeak'),
    kpiRail: document.getElementById('kpiRail'),
    kpiStand: document.getElementById('kpiStand'),

    selectWindow: document.getElementById('selectWindow'),
    btnChartPause: document.getElementById('btnChartPause'),
    btnChartClear: document.getElementById('btnChartClear'),
    chart: document.getElementById('telemetryChart'),

    ctrlTargetBadge: document.getElementById('ctrlTargetBadge'),
    sliderTemp: document.getElementById('sliderTemp'),
    btnTempMinus: document.getElementById('btnTempMinus'),
    btnTempPlus: document.getElementById('btnTempPlus'),
    btnHeatOn: document.getElementById('btnHeatOn'),
    btnHeatOff: document.getElementById('btnHeatOff'),
    btnClearFault: document.getElementById('btnClearFault'),
    btnSleepOn: document.getElementById('btnSleepOn'),
    btnSleepOff: document.getElementById('btnSleepOff'),
    inputSleepTemp: document.getElementById('inputSleepTemp'),
    btnSetSleepTemp: document.getElementById('btnSetSleepTemp'),
    calHandleBadge: document.getElementById('calHandleBadge'),
    inputCal150: document.getElementById('inputCal150'),
    inputCal250: document.getElementById('inputCal250'),
    inputCal350: document.getElementById('inputCal350'),
    btnSetCal150: document.getElementById('btnSetCal150'),
    btnSetCal250: document.getElementById('btnSetCal250'),
    btnSetCal350: document.getElementById('btnSetCal350'),
    sliderBl: document.getElementById('sliderBl'),
    valBl: document.getElementById('valBl'),
    selectStream: document.getElementById('selectStream'),
    btnBeep: document.getElementById('btnBeep'),
    btnLedAuto: document.getElementById('btnLedAuto'),
    btnSaveFlash: document.getElementById('btnSaveFlash'),
    btnReboot: document.getElementById('btnReboot'),

    statusToast: document.getElementById('statusToast'),
    btnLogStart: document.getElementById('btnLogStart'),
    btnLogStop: document.getElementById('btnLogStop'),
    btnLogExport: document.getElementById('btnLogExport'),
    btnLogClear: document.getElementById('btnLogClear'),
    logStatusBadge: document.getElementById('logStatusBadge'),
    logCount: document.getElementById('logCount'),
    logElapsed: document.getElementById('logElapsed'),

    chkHideStat: document.getElementById('chkHideStat'),
    btnConsoleClear: document.getElementById('btnConsoleClear'),
    consoleLog: document.getElementById('consoleLog'),
    consoleForm: document.getElementById('consoleForm'),
    consoleInput: document.getElementById('consoleInput'),

    bootloaderStatus: document.getElementById('bootloaderStatus'),
    btnDetectBootloader: document.getElementById('btnDetectBootloader'),
    inputGhToken: document.getElementById('inputGhToken'),
    btnCheckGithub: document.getElementById('btnCheckGithub'),
    githubReleaseInfo: document.getElementById('githubReleaseInfo'),
    btnDownloadFlash: document.getElementById('btnDownloadFlash'),
    btnDownloadBin: document.getElementById('btnDownloadBin'),
    appUpdateInfo: document.getElementById('appUpdateInfo'),
    appUpdateProgressWrap: document.getElementById('appUpdateProgressWrap'),
    appUpdateProgressFill: document.getElementById('appUpdateProgressFill'),
    appUpdateProgressText: document.getElementById('appUpdateProgressText'),
    btnUpdateApp: document.getElementById('btnUpdateApp'),
    linkGithubRelease: document.getElementById('linkGithubRelease'),
    localBinInfo: document.getElementById('localBinInfo'),
    btnPickLocalBin: document.getElementById('btnPickLocalBin'),
    btnFlashLocalBin: document.getElementById('btnFlashLocalBin'),

    portModal: document.getElementById('portModal'),
    portList: document.getElementById('portList'),
    btnCancelPort: document.getElementById('btnCancelPort'),
  };

  const i18n = window.OpenDwsI18n;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  const STORAGE_LANG = 'opendws_lang';

  function refreshDynamicI18n() {
    if (i18n) i18n.applyTranslations(document);
    if (el.btnConnect) {
      el.btnConnect.textContent = t(state.connected ? 'top.disconnect' : 'top.connect');
    }
    if (el.btnChartPause) {
      el.btnChartPause.textContent = t(state.chartPaused ? 'chart.resume' : 'chart.pause');
    }
    if (el.logStatusBadge) {
      el.logStatusBadge.textContent = t(state.logging ? 'logger.recording' : 'logger.stopped');
    }
    if (el.selectComPort && el.selectComPort.options[0]) {
      el.selectComPort.options[0].textContent = t('top.com_auto');
    }
    if (!state.connected && el.mcuLabel) {
      el.mcuLabel.textContent = t('top.not_connected');
    }
    if (state.appInfo && state.appInfo.version && el.appUpdateInfo && !state.githubRelease) {
      el.appUpdateInfo.textContent = t('updater.app_installed', {
        version: state.appInfo.version,
        mode: state.appInfo.isPortable ? 'Portable' : 'Setup',
      });
    }
    if (typeof refreshUpdaterStatusUI === 'function') {
      refreshUpdaterStatusUI();
    }
  }

  function initLanguage() {
    if (!i18n) return;
    const saved = localStorage.getItem(STORAGE_LANG);
    const lang = i18n.resolveLanguage(saved, navigator.language || 'en');
    i18n.setLang(lang);
    if (el.selectLang) {
      el.selectLang.value = lang;
      el.selectLang.addEventListener('change', () => {
        if (i18n.setLang(el.selectLang.value)) {
          localStorage.setItem(STORAGE_LANG, i18n.getLang());
          refreshDynamicI18n();
        }
      });
    }
    refreshDynamicI18n();
  }

  function setToast(msg) {
    el.statusToast.textContent = msg;
  }

  function appendConsole(text, prefix = '< ') {
    const line = `${prefix}${text}\n`;
    el.consoleLog.textContent += line;
    if (el.consoleLog.textContent.length > 32000) {
      el.consoleLog.textContent = el.consoleLog.textContent.slice(-24000);
    }
    el.consoleLog.scrollTop = el.consoleLog.scrollHeight;
  }

  const SVG_FAULT_BAD_TIP =
    '<svg viewBox="0 0 32 32" width="32" height="32" fill="none">' +
    '<rect x="2" y="13" width="9" height="6" rx="1.5" fill="#7a8ca5"/>' +
    '<rect x="11" y="14" width="12" height="4" fill="#f59e0b"/>' +
    '<polygon points="23,14 29,16 23,18" fill="#f59e0b"/>' +
    '<path d="M13 6L23 26M23 6L13 26" stroke="#ef4444" stroke-width="2.6" stroke-linecap="round"/>' +
    '<path d="M8 2L5 9H9L6 14" stroke="#facc15" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  const SVG_FAULT_OPEN_TIP =
    '<svg viewBox="0 0 32 32" width="32" height="32" fill="none">' +
    '<rect x="2" y="12" width="10" height="8" rx="1.5" fill="#7a8ca5"/>' +
    '<path d="M15 9V23M18 9V23" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>' +
    '<rect x="21" y="14" width="7" height="4" fill="#f59e0b"/>' +
    '<polygon points="28,14 31,16 28,18" fill="#f59e0b"/>' +
    '</svg>';

  const SVG_FAULT_POWER =
    '<svg viewBox="0 0 32 32" width="32" height="32" fill="none">' +
    '<path d="M16 4L30 27H2L16 4Z" fill="#402908" stroke="#ef4444" stroke-width="2"/>' +
    '<path d="M17 11L13 18H17L15 24" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  function updateFaultBanner(stat) {
    if (!el.faultBanner) return;
    const fn = stat && stat.faultName ? stat.faultName : 'NONE';
    if (fn === 'NONE' || fn === 'SETTLING') {
      el.faultBanner.classList.add('hidden');
      return;
    }

    const peakA = (stat.curPkMa / 1000).toFixed(2);
    const railV = (stat.railMv / 1000).toFixed(1);
    let icon = SVG_FAULT_BAD_TIP;
    let title = `SPITZEN-FEHLER (${fn})`;
    let desc = 'Heizung gesperrt (0 W) — Lötspitze prüfen/tauschen, dann CLEAR FAULT drücken.';
    let showClear = true;

    if (fn === 'OVERCUR') {
      title = 'DEFEKTE SPITZE / KURZSCHLUSS (OVERCUR)';
      desc = `364-µs-Überstrom erkannt (Peak: ${peakA} A). Bitte Lötspitze tauschen, danach CLEAR FAULT.`;
    } else if (fn === 'OVERLOAD') {
      title = 'SPITZEN-ÜBERLAST (OVERLOAD)';
      desc = `Anhaltender Überstrom > 5 A (Peak: ${peakA} A). Bitte Lötspitze prüfen/tauschen.`;
    } else if (fn === 'OVERTEMP') {
      title = 'ÜBERTEMPERATUR > 480 °C (OVERTEMP)';
      desc = `Gemessene Temperatur ${stat.tipC.toFixed(0)} °C — Thermoelement/Spitze prüfen.`;
    } else if (fn === 'RUNAWAY') {
      title = 'HEIZUNG / SENSOR-FEHLER (RUNAWAY)';
      desc = 'Kein Temperaturanstieg trotz Heizleistung — Lötspitze oder Griffkontakt prüfen.';
    } else if (fn === 'OPEN_TIP') {
      icon = SVG_FAULT_OPEN_TIP;
      title = 'KEINE SPITZE EINGESETZT (OPEN_TIP)';
      desc = 'Heizung gesperrt (0 W) — bitte Lötspitze in den Griff einsetzen.';
      showClear = false;
    } else if (fn === 'NO_24V' || fn === 'OVERVOLT') {
      icon = SVG_FAULT_POWER;
      title = fn === 'NO_24V' ? '24-V-VERSORGUNG FEHLT (NO_24V)' : 'ÜBERSPANNUNG > 30 V (OVERVOLT)';
      desc = `Gemessene Rail-Spannung: ${railV} V — Netzteil prüfen (erforderlich: 15–30 V).`;
      showClear = false;
    }

    el.faultBannerIcon.innerHTML = icon;
    el.faultBannerTitle.textContent = title;
    el.faultBannerDesc.textContent = desc;
    el.btnBannerClearFault.classList.toggle('hidden', !showClear);
    el.faultBanner.classList.remove('hidden');
  }

  function applyStateBadgeStyle(stName, hasFault) {
    el.badgeState.className = 'badge';
    if (hasFault || stName === 'FAULT') {
      el.badgeState.classList.add('badge-danger');
    } else if (stName === 'HEAT') {
      el.badgeState.classList.add('badge-warn');
    } else if (stName === 'SLEEP' || stName === 'PROBE') {
      el.badgeState.classList.add('badge-cyan');
    } else if (stName === 'STANDBY') {
      el.badgeState.classList.add('badge-ok');
    } else {
      el.badgeState.classList.add('badge-muted');
    }
    el.badgeState.textContent = stName;
  }

  function updateTelemetryUI(stat) {
    state.lastStat = stat;
    const activeFault = stat.faultName && stat.faultName !== 'NONE' && stat.faultName !== 'SETTLING';

    el.badgeHandle.textContent = `HDL:${stat.handle}`;
    el.badgeHandle.className = `badge ${stat.handle === 'F245' ? 'badge-cyan' : 'badge-warn'}`;

    const isReady = stat.state === 'HEAT' && Math.abs(stat.tipC - stat.actC) <= 3.0;
    if (isReady) {
      el.badgeState.className = 'badge badge-ok';
      el.badgeState.textContent = 'READY';
    } else {
      applyStateBadgeStyle(stat.state, activeFault);
    }

    if (activeFault) {
      el.badgeFault.classList.remove('hidden');
      el.badgeFault.className = 'badge badge-danger';
      el.badgeFault.textContent = `${stat.faultHex} ${stat.faultName}`;
    } else {
      el.badgeFault.classList.add('hidden');
    }
    updateFaultBanner(stat);

    if (stat.faultName === 'OPEN_TIP') {
      resetTempDisplayFilter();
      el.kpiTemp.textContent = 'OPEN!';
    } else {
      const settled = stat.state === 'HEAT' || stat.state === 'SLEEP';
      const dispC = smoothDisplayTempC(stat.tipC, stat.actC, settled);
      el.kpiTemp.textContent = `${dispC} °C`;
    }
    el.kpiTemp.className = `kpi-value ${
      stat.faultName === 'OPEN_TIP' || activeFault ? 'danger' : stat.state === 'SLEEP' ? 'cyan' : isReady ? 'ok' : 'amber'
    }`;
    el.kpiTarget.textContent = t('kpi.target_meta', { target: stat.targetC, active: stat.actC });

    if (el.calHandleBadge) {
      el.calHandleBadge.textContent = stat.handle;
      el.calHandleBadge.className = `badge ${stat.handle === 'F245' ? 'badge-cyan' : 'badge-warn'}`;
    }
    if (Array.isArray(stat.cal) && stat.cal.length === 3) {
      const calInputs = [el.inputCal150, el.inputCal250, el.inputCal350];
      calInputs.forEach((input, idx) => {
        if (input && document.activeElement !== input) {
          input.value = String(stat.cal[idx]);
        }
      });
    }

    const smoothMa = smoothDisplayCurrentMa(stat.curMa, stat.dutyPct);
    const smoothWatts = Math.max(0, (stat.railMv / 1000) * (smoothMa / 1000));

    el.kpiPower.textContent = `${stat.dutyPct} %`;
    el.dutyFill.style.width = `${Math.max(0, Math.min(100, stat.dutyPct))}%`;
    el.kpiWatts.textContent = t('kpi.watts_meta', { watts: smoothWatts.toFixed(0), ticks: stat.ticks });

    el.kpiCurrent.textContent = `${(smoothMa / 1000).toFixed(2)} A`;
    el.kpiPeak.textContent = t('kpi.peak_meta', { peak: (stat.curPkMa / 1000).toFixed(2), zero: stat.zeroMv });

    const railV = stat.railMv / 1000;
    el.kpiRail.textContent = `${railV.toFixed(1)} V`;
    el.kpiRail.className = `kpi-value ${railV >= 15 && railV <= 30 ? 'ok' : 'danger'}`;
    el.kpiStand.textContent = t('kpi.stand_meta', {
      stand: stat.stand ? t('kpi.stand_in') : t('kpi.stand_out'),
      fault: stat.faultName,
    });

    if (document.activeElement !== el.sliderTemp) {
      el.sliderTemp.value = String(stat.targetC);
      el.ctrlTargetBadge.textContent = `${stat.targetC} °C`;
    }
    if (document.activeElement !== el.sliderBl) {
      el.sliderBl.value = String(stat.bl);
      el.valBl.textContent = `${stat.bl}%`;
    }

    if (Array.isArray(stat.presets) && stat.presets.length === 3) {
      state.stationHasPresets = true;
      let changed = false;
      for (let i = 0; i < 3; i++) {
        const inp = document.querySelector(`[data-preset-input="${i + 1}"]`);
        const pVal = clampPresetTemp(stat.presets[i], DEFAULT_PRESETS[i]);
        if (document.activeElement !== inp && state.presets[i] !== pVal) {
          state.presets[i] = pVal;
          changed = true;
        }
      }
      if (changed) {
        saveStoredPresets(state.presets);
      }
      renderPresetButtons();
    }

    document.querySelectorAll('.btn-preset').forEach((btn) => {
      const idx = Number.parseInt(btn.dataset.preset, 10) - 1;
      const match = idx >= 0 && idx < 3 && stat.targetC === state.presets[idx];
      btn.classList.toggle('active', match);
    });
  }

  function updateInfoUI(info) {
    state.lastInfo = info;
    if (info && info.fw) {
      state.lastKnownFw = info.fw;
      try {
        localStorage.setItem(STORAGE_LAST_FW, info.fw);
      } catch {}
    }
    const portSuffix = state.activeComPort ? ` · ${state.activeComPort}` : '';
    el.mcuLabel.textContent = t('top.connected_info', { mcu: info.mcu, clk: info.clk, port: portSuffix });
    refreshUpdaterStatusUI();
  }

  function handleIncomingLine(rawLine) {
    const line = rawLine.trim();
    if (!line) return;

    const stat = parseStatLine(line);
    if (stat) {
      updateTelemetryUI(stat);
      if (!state.chartPaused) {
        state.samples.push({ t: Date.now(), stat });
        if (state.samples.length > MAX_HISTORY_SAMPLES) {
          state.samples.splice(0, state.samples.length - MAX_HISTORY_SAMPLES);
        }
        drawChart();
      }
      if (state.logging) {
        state.logRows.push(formatCsvRow(stat));
        el.logCount.textContent = String(state.logRows.length);
        updateLoggerElapsed();
      }
      if (!el.chkHideStat.checked) {
        appendConsole(line);
      }
      return;
    }

    const info = parseInfoLine(line);
    if (info) {
      updateInfoUI(info);
    }
    appendConsole(line);
  }

  async function sendCommand(cmd) {
    const clean = String(cmd || '').trim();
    if (!clean) return;
    if (!state.connected || !state.writer) {
      setToast('Nicht verbunden.');
      return;
    }
    try {
      const encoded = new TextEncoder().encode(`${clean}\n`);
      await state.writer.write(encoded);
      appendConsole(clean, '> ');
    } catch (err) {
      setToast(`Sende-Fehler: ${err.message}`);
    }
  }

  async function readLoop(readable) {
    const decoder = new TextDecoderStream();
    const pipeDone = readable.pipeTo(decoder.writable).catch(() => {});
    const reader = decoder.readable.getReader();
    state.reader = reader;

    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const l of lines) {
          handleIncomingLine(l);
        }
      }
    } catch (err) {
      if (state.connected) {
        appendConsole(`USB-Lesefehler: ${err.message}`, '! ');
      }
    } finally {
      reader.releaseLock();
      await pipeDone;
      if (state.connected) {
        await disconnectSerial('Verbindung getrennt.');
      }
    }
  }

  function isOpenDwsWebSerialPort(port) {
    if (!port || typeof port.getInfo !== 'function') return false;
    const info = port.getInfo() || {};
    return info.usbVendorId === OPENDWS_VID && info.usbProductId === OPENDWS_PID;
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function openSerialPort(port) {
    await port.open({ baudRate: 115200 });
    try {
      state.port = port;
      state.writer = port.writable.getWriter();
      state.connected = true;
      state.manualDisconnect = false;
      state.lastInfo = null;
    } catch (err) {
      state.port = null;
      state.writer = null;
      state.connected = false;
      await port.close().catch(() => {});
      throw err;
    }

    el.connDot.classList.add('online');
    el.btnConnect.textContent = t('top.disconnect');
    el.btnConnect.className = 'btn btn-danger';
    el.mcuLabel.textContent = t('top.connected_simple', {
      port: state.activeComPort ? ` (${state.activeComPort})` : '',
    });
    setToast(state.activeComPort
      ? t('toast.connected_port', { port: state.activeComPort })
      : t('toast.connected'));
    refreshComPortList();

    readLoop(port.readable);

    /* Give USB-CDC ACM DTR/RTS settle time before initial handshake */
    await delay(120);
    if (!state.connected) return;
    await sendCommand('INFO');
    await delay(60);
    if (!state.connected) return;
    await sendCommand('STAT');
    await delay(60);
    if (!state.connected) return;
    const interval = el.selectStream.value;
    await sendCommand(interval === 'OFF' ? 'STREAM OFF' : `STREAM ${interval}`);

    setTimeout(() => {
      if (state.connected && !state.lastInfo) {
        sendCommand('INFO');
      }
    }, 1200);
  }

  async function connectSerial() {
    if (!('serial' in navigator)) {
      setToast(t('toast.webserial_unsupported'));
      return;
    }
    if (state.connected || state.connecting) return;
    state.manualDisconnect = false;
    state.connecting = true;
    try {
      await window.opendws.setAutoSelect(false);
      const port = await navigator.serial.requestPort();
      await openSerialPort(port);
    } catch (err) {
      if (err && err.name === 'NotFoundError' && state.preferredPort && state.preferredPort !== 'AUTO') {
        setToast(t('toast.port_not_found', { port: state.preferredPort }));
      } else if (err && err.name !== 'NotFoundError') {
        setToast(t('toast.connect_failed', { msg: err.message }));
      }
    } finally {
      state.connecting = false;
    }
  }

  async function tryAutoConnect(force = false) {
    if (!('serial' in navigator)) return;
    if ((!force && !state.autoConnect) || state.connected || state.connecting || state.manualDisconnect) return;
    if (el.portModal && !el.portModal.classList.contains('hidden')) return;

    state.connecting = true;
    try {
      await window.opendws.setAutoSelect(true);
      const port = await navigator.serial.requestPort();
      await openSerialPort(port);
    } catch (_err) {
      // Ignored during background auto-connect (e.g. NotFoundError when unplugged)
    } finally {
      window.opendws.setAutoSelect(false).catch(() => {});
      state.connecting = false;
    }
  }

  async function disconnectSerial(message = t('toast.disconnected'), manual = false) {
    state.connected = false;
    if (manual) {
      state.manualDisconnect = true;
    }
    try {
      if (state.reader) {
        await state.reader.cancel().catch(() => {});
        state.reader = null;
      }
    } catch {}
    try {
      if (state.writer) {
        await state.writer.close().catch(() => {});
        state.writer.releaseLock();
        state.writer = null;
      }
    } catch {}
    try {
      if (state.port) {
        await state.port.close().catch(() => {});
        state.port = null;
      }
    } catch {}

    state.stationHasPresets = false;
    state.activeComPort = '';
    state.lastInfo = null;
    resetTempDisplayFilter();
    resetCurrentDisplayFilter();
    if (el.faultBanner) el.faultBanner.classList.add('hidden');
    if (el.badgeFw) {
      el.badgeFw.textContent = 'FW: ---';
      el.badgeFw.className = 'badge badge-muted';
    }
    refreshUpdaterStatusUI();
    el.kpiTemp.textContent = '--- °C';
    if (el.calHandleBadge) {
      el.calHandleBadge.textContent = '---';
      el.calHandleBadge.className = 'badge badge-muted';
    }
    el.connDot.classList.remove('online');
    el.btnConnect.textContent = t('top.connect');
    el.btnConnect.className = 'btn btn-primary';
    el.badgeState.className = 'badge badge-muted';
    el.badgeState.textContent = 'OFFLINE';
    el.mcuLabel.textContent = t('top.not_connected');
    setToast(message);
    refreshComPortList();
  }

  /* High-DPI Live Dual-Axis Chart */
  function drawChart() {
    const canvas = el.chart;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { left: 44, right: 44, top: 14, bottom: 22 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;
    if (pw <= 10 || ph <= 10) return;

    ctx.fillStyle = '#0d1421';
    ctx.fillRect(0, 0, w, h);

    /* Grid + Y-axis labels */
    ctx.strokeStyle = '#1c2a42';
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, Consolas, monospace';

    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (ph * i) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();

      const tempLabel = Math.round(CHART_TEMP_MAX * (1 - i / 4));
      ctx.fillStyle = '#00e5ff';
      ctx.textAlign = 'right';
      ctx.fillText(`${tempLabel}°`, pad.left - 6, y + 4);

      const pwrLabel = Math.round(100 * (1 - i / 4));
      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText(`${pwrLabel}%`, pad.left + pw + 6, y + 4);
    }

    const now = Date.now();
    const spanMs = state.windowSec * 1000;
    const tStart = now - spanMs;

    for (let i = 0; i <= 4; i++) {
      const x = pad.left + (pw * i) / 4;
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + ph);
      ctx.stroke();

      const secAgo = Math.round(state.windowSec * (1 - i / 4));
      ctx.fillStyle = '#7a8ca5';
      ctx.textAlign = 'center';
      ctx.fillText(secAgo === 0 ? 'Jetzt' : `-${secAgo}s`, x, h - 6);
    }

    const visible = state.samples.filter((s) => s.t >= tStart);
    if (visible.length === 0) {
      ctx.fillStyle = '#7a8ca5';
      ctx.textAlign = 'center';
      ctx.fillText('Warte auf Telemetrie...', pad.left + pw / 2, pad.top + ph / 2);
      return;
    }

    const xOf = (t) => pad.left + ((t - tStart) / spanMs) * pw;
    const yTemp = (c) => pad.top + ph * (1 - Math.max(0, Math.min(CHART_TEMP_MAX, c)) / CHART_TEMP_MAX);
    const yPwr = (p) => pad.top + ph * (1 - Math.max(0, Math.min(100, p)) / 100);

    /* Power filled area */
    ctx.beginPath();
    ctx.moveTo(xOf(visible[0].t), pad.top + ph);
    for (const s of visible) {
      ctx.lineTo(xOf(s.t), yPwr(s.stat.dutyPct));
    }
    ctx.lineTo(xOf(visible[visible.length - 1].t), pad.top + ph);
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.fill();

    /* Power curve */
    ctx.beginPath();
    visible.forEach((s, idx) => {
      const x = xOf(s.t);
      const y = yPwr(s.stat.dutyPct);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    /* Dashed Target curve */
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    visible.forEach((s, idx) => {
      const x = xOf(s.t);
      const y = yTemp(s.stat.actC || s.stat.targetC);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#7a8ca5';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    /* Temperature curve */
    ctx.beginPath();
    visible.forEach((s, idx) => {
      const x = xOf(s.t);
      const y = yTemp(s.stat.tipC);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  function updateLoggerElapsed() {
    if (!state.logging) return;
    const s = Math.floor((Date.now() - state.logStartMs) / 1000);
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    el.logElapsed.textContent = `${mm}:${ss}`;
  }

  let isRefreshingComPorts = false;
  let lastComRefreshAt = 0;

  async function refreshComPortList(force = false) {
    if (!el.selectComPort || !window.opendws || typeof window.opendws.listSerialPorts !== 'function') return;
    if (isRefreshingComPorts) return;
    const now = Date.now();
    if (!force && now - lastComRefreshAt < 300) return;
    isRefreshingComPorts = true;
    lastComRefreshAt = now;
    try {
      const info = await window.opendws.listSerialPorts();
      const ports = info && Array.isArray(info.ports) ? info.ports : [];
      const currentVal = state.preferredPort || 'AUTO';

      el.selectComPort.innerHTML = '';
      const autoOpt = document.createElement('option');
      autoOpt.value = 'AUTO';
      autoOpt.textContent = 'COM: Auto';
      el.selectComPort.appendChild(autoOpt);

      const seen = new Set(['AUTO']);
      for (const entry of ports) {
        if (!entry || !entry.port || seen.has(entry.port)) continue;
        seen.add(entry.port);
        const opt = document.createElement('option');
        opt.value = entry.port;
        if (entry.isOpenDws) {
          opt.textContent = `${entry.port} (DWS-200)`;
        } else if (entry.isIps3608) {
          opt.textContent = `${entry.port} (IPS3608)`;
        } else if (entry.is2c23t) {
          opt.textContent = `${entry.port} (2C23T)`;
        } else {
          opt.textContent = entry.port;
        }
        el.selectComPort.appendChild(opt);
      }

      if (currentVal !== 'AUTO' && !seen.has(currentVal)) {
        const savedOpt = document.createElement('option');
        savedOpt.value = currentVal;
        savedOpt.textContent = `${currentVal} (offline)`;
        el.selectComPort.appendChild(savedOpt);
      }
      el.selectComPort.value = currentVal;
    } catch {
      // Ignore transient enumeration errors
    } finally {
      isRefreshingComPorts = false;
    }
  }

  if (window.opendws && typeof window.opendws.onSelectedSerialPort === 'function') {
    window.opendws.onSelectedSerialPort((portName) => {
      state.activeComPort = portName || '';
      if (state.connected && state.lastInfo) {
        updateInfoUI(state.lastInfo);
      }
    });
  }

  /* COM Port Modal Handler */
  window.opendws.onSerialPortList((ports) => {
    el.portList.innerHTML = '';
    if (!ports || ports.length === 0) {
      el.portList.innerHTML = '<div class="muted">Keine seriellen Ports gefunden. Bitte Station anschließen.</div>';
    } else {
      for (const p of ports) {
        const div = document.createElement('div');
        div.className = `port-item ${p.isOpenDws ? 'opendws' : ''}`;
        const badge = p.isOpenDws
          ? '<span class="badge badge-cyan">OpenDWS-200</span>'
          : p.isIps3608
            ? '<span class="badge badge-muted">IPS3608</span>'
            : p.is2c23t
              ? '<span class="badge badge-muted">2C23T</span>'
              : '<span class="badge badge-muted">COM-Port</span>';
        const title = p.isOpenDws
          ? `OpenDWS-200 (${p.portName})`
          : p.isIps3608
            ? `IPS3608 (${p.portName})`
            : p.is2c23t
              ? `2C23T (${p.portName})`
              : p.portName;
        div.innerHTML = `
          <div>
            <div><strong>${title}</strong></div>
            <div class="muted" style="font-size:11px">${p.displayName || ''} ${p.vendorId ? `(VID:${p.vendorId})` : ''}</div>
          </div>
          ${badge}
        `;
        div.addEventListener('click', () => {
          el.portModal.classList.add('hidden');
          window.opendws.selectSerialPort(p.portId);
        });
        el.portList.appendChild(div);
      }
    }
    el.portModal.classList.remove('hidden');
  });

  el.btnCancelPort.addEventListener('click', () => {
    el.portModal.classList.add('hidden');
    window.opendws.selectSerialPort('');
  });

  /* Connect & Chart Controls */
  if (el.chkAutoConnect) {
    el.chkAutoConnect.checked = state.autoConnect;
    el.chkAutoConnect.addEventListener('change', () => {
      state.autoConnect = el.chkAutoConnect.checked;
      localStorage.setItem(STORAGE_AUTO_CONNECT, state.autoConnect ? '1' : '0');
      if (state.autoConnect) {
        state.manualDisconnect = false;
        tryAutoConnect();
      }
    });
  }

  el.btnConnect.addEventListener('click', () => {
    if (state.connected) disconnectSerial('Verbindung getrennt.', true);
    else connectSerial();
  });

  el.selectWindow.addEventListener('change', () => {
    state.windowSec = Number.parseInt(el.selectWindow.value, 10) || 180;
    drawChart();
  });

  el.btnChartPause.addEventListener('click', () => {
    state.chartPaused = !state.chartPaused;
    el.btnChartPause.textContent = state.chartPaused ? 'Fortsetzen' : 'Pause';
    el.btnChartPause.classList.toggle('btn-warn', state.chartPaused);
  });

  el.btnChartClear.addEventListener('click', () => {
    state.samples = [];
    drawChart();
  });

  /* Remote Control Events */
  el.sliderTemp.addEventListener('input', () => {
    el.ctrlTargetBadge.textContent = `${el.sliderTemp.value} °C`;
  });
  el.sliderTemp.addEventListener('change', () => {
    sendCommand(`TEMP ${el.sliderTemp.value}`);
  });
  el.btnTempMinus.addEventListener('click', () => {
    const v = Math.max(100, Number(el.sliderTemp.value) - 5);
    el.sliderTemp.value = String(v);
    el.ctrlTargetBadge.textContent = `${v} °C`;
    sendCommand(`TEMP ${v}`);
  });
  el.btnTempPlus.addEventListener('click', () => {
    const v = Math.min(450, Number(el.sliderTemp.value) + 5);
    el.sliderTemp.value = String(v);
    el.ctrlTargetBadge.textContent = `${v} °C`;
    sendCommand(`TEMP ${v}`);
  });

  function renderPresetButtons() {
    document.querySelectorAll('.btn-preset').forEach((btn) => {
      const n = Number.parseInt(btn.dataset.preset, 10);
      if (n >= 1 && n <= 3) {
        btn.textContent = `CH${n} · ${state.presets[n - 1]}°C`;
      }
    });
    document.querySelectorAll('.input-preset').forEach((inp) => {
      const n = Number.parseInt(inp.dataset.presetInput, 10);
      if (n >= 1 && n <= 3 && document.activeElement !== inp) {
        inp.value = String(state.presets[n - 1]);
      }
    });
  }

  function commitPresetInput(inp) {
    const n = Number.parseInt(inp.dataset.presetInput, 10);
    if (!(n >= 1 && n <= 3)) return;
    const idx = n - 1;
    const val = clampPresetTemp(inp.value, state.presets[idx]);
    inp.value = String(val);
    state.presets[idx] = val;
    saveStoredPresets(state.presets);
    renderPresetButtons();
    if (state.connected && state.stationHasPresets) {
      sendCommand(`PRESET ${n} ${val}`);
      setToast(`CH${n} auf ${val} °C gesetzt (SAVE FLASH zum Speichern).`);
    } else if (state.connected) {
      setToast(`CH${n} lokal auf ${val} °C gesetzt.`);
    }
  }

  document.querySelectorAll('.btn-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = Number.parseInt(btn.dataset.preset, 10);
      if (!(n >= 1 && n <= 3)) return;
      if (state.stationHasPresets) {
        sendCommand(`PRESET ${n}`);
      } else {
        const val = state.presets[n - 1];
        el.sliderTemp.value = String(val);
        el.ctrlTargetBadge.textContent = `${val} °C`;
        sendCommand(`TEMP ${val}`);
      }
    });
  });

  document.querySelectorAll('.input-preset').forEach((inp) => {
    inp.addEventListener('change', () => commitPresetInput(inp));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        inp.blur();
      }
    });
  });

  renderPresetButtons();

  el.btnHeatOn.addEventListener('click', () => sendCommand('HEAT ON'));
  el.btnHeatOff.addEventListener('click', () => sendCommand('HEAT OFF'));
  el.btnClearFault.addEventListener('click', () => sendCommand('CLEAR'));
  if (el.btnBannerClearFault) {
    el.btnBannerClearFault.addEventListener('click', () => sendCommand('CLEAR'));
  }
  el.btnSleepOn.addEventListener('click', () => sendCommand('SLEEP ON'));
  el.btnSleepOff.addEventListener('click', () => sendCommand('SLEEP OFF'));
  el.btnSetSleepTemp.addEventListener('click', () => sendCommand(`SLEEP ${el.inputSleepTemp.value}`));

  const calPoints = [
    { temp: 150, input: el.inputCal150, btn: el.btnSetCal150 },
    { temp: 250, input: el.inputCal250, btn: el.btnSetCal250 },
    { temp: 350, input: el.inputCal350, btn: el.btnSetCal350 },
  ];
  calPoints.forEach(({ temp, input, btn }) => {
    if (btn && input) {
      btn.addEventListener('click', () => sendCommand(`CAL ${temp} ${input.value}`));
    }
  });
  document.querySelectorAll('.btn-cal-temp').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = Number.parseInt(btn.dataset.calTemp, 10);
      if (Number.isFinite(t)) {
        el.sliderTemp.value = String(t);
        el.ctrlTargetBadge.textContent = `${t} °C`;
        sendCommand(`TEMP ${t}`);
      }
    });
  });

  el.sliderBl.addEventListener('input', () => {
    el.valBl.textContent = `${el.sliderBl.value}%`;
  });
  el.sliderBl.addEventListener('change', () => sendCommand(`BL ${el.sliderBl.value}`));
  el.selectStream.addEventListener('change', () => {
    const v = el.selectStream.value;
    sendCommand(v === 'OFF' ? 'STREAM OFF' : `STREAM ${v}`);
  });

  el.btnBeep.addEventListener('click', () => sendCommand('BEEP 80'));
  el.btnLedAuto.addEventListener('click', () => sendCommand('LED AUTO'));
  el.btnSaveFlash.addEventListener('click', () => sendCommand('SAVE'));
  el.btnReboot.addEventListener('click', () => sendCommand('REBOOT'));

  /* Bottom Drawer Tabs & Compact Updater Modal */
  function openTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
  }

  function openUpdaterModal() {
    if (!el.updaterModal) return;
    el.updaterModal.classList.remove('hidden');
    if (!(state.bootloader && state.bootloader.found)) {
      refreshBootloader();
    }
  }

  function closeUpdaterModal() {
    if (el.updaterModal) el.updaterModal.classList.add('hidden');
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => openTab(btn.dataset.tab));
  });

  if (el.badgeApp) {
    el.badgeApp.addEventListener('click', openUpdaterModal);
  }
  if (el.badgeFw) {
    el.badgeFw.addEventListener('click', openUpdaterModal);
  }
  if (el.btnOpenUpdater) {
    el.btnOpenUpdater.addEventListener('click', openUpdaterModal);
  }
  if (el.btnCloseUpdater) {
    el.btnCloseUpdater.addEventListener('click', closeUpdaterModal);
  }
  if (el.updaterModal) {
    el.updaterModal.addEventListener('click', (e) => {
      if (e.target === el.updaterModal) closeUpdaterModal();
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.updaterModal && !el.updaterModal.classList.contains('hidden')) {
      closeUpdaterModal();
    }
  });

  /* CSV Logger Events */
  el.btnLogStart.addEventListener('click', () => {
    state.logging = true;
    state.logStartMs = Date.now();
    el.btnLogStart.disabled = true;
    el.btnLogStop.disabled = false;
    el.logStatusBadge.textContent = t('logger.recording');
    el.logStatusBadge.className = 'badge badge-ok';
    setToast(t('toast.log_started'));
  });

  el.btnLogStop.addEventListener('click', () => {
    state.logging = false;
    el.btnLogStart.disabled = false;
    el.btnLogStop.disabled = true;
    el.btnLogExport.disabled = state.logRows.length === 0;
    el.logStatusBadge.textContent = t('logger.stopped');
    el.logStatusBadge.className = 'badge badge-muted';
    setToast(t('toast.log_stopped', { rows: state.logRows.length }));
  });

  el.btnLogClear.addEventListener('click', () => {
    state.logRows = [];
    el.logCount.textContent = '0';
    el.logElapsed.textContent = '00:00';
    el.btnLogExport.disabled = true;
  });

  el.btnLogExport.addEventListener('click', async () => {
    if (state.logRows.length === 0) return;
    const csv = [formatCsvHeader(), ...state.logRows].join('\n');
    const res = await window.opendws.saveCsv(csv);
    if (res && !res.canceled) {
      setToast(`CSV gespeichert: ${res.path}`);
    }
  });

  /* Console Events */
  el.consoleForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const cmd = el.consoleInput.value.trim();
    if (!cmd) return;
    el.consoleInput.value = '';
    sendCommand(cmd);
  });
  document.querySelectorAll('.quick-cmds .btn').forEach((b) => {
    b.addEventListener('click', () => sendCommand(b.dataset.cmd));
  });
  el.btnConsoleClear.addEventListener('click', () => {
    el.consoleLog.textContent = '';
  });

  /* Firmware & App Updater Events */
  el.inputGhToken.value = localStorage.getItem('opendws_gh_token') || '';
  el.inputGhToken.addEventListener('change', () => {
    localStorage.setItem('opendws_gh_token', el.inputGhToken.value.trim());
  });

  function pickAppAssetForCurrentMode(rel) {
    if (!rel) return null;
    if (state.appInfo && state.appInfo.isPortable) {
      return rel.portableAsset || rel.setupAsset || null;
    }
    return rel.setupAsset || rel.portableAsset || null;
  }

  function refreshUpdaterStatusUI() {
    const rel = state.githubRelease;
    const hasBl = Boolean(state.bootloader && state.bootloader.found);
    const hasBin = Boolean(rel && rel.binAsset);
    const appAsset = pickAppAssetForCurrentMode(rel);

    const appUpdateAvail = Boolean(rel && rel.appUpdateAvailable && appAsset);
    const appUpToDate = Boolean(rel && !rel.appUpdateAvailable);
    const curVer = (rel && rel.currentAppVersion) || (state.appInfo && state.appInfo.version) || '---';

    const stationFw = (state.lastInfo && state.lastInfo.fw) || state.lastKnownFw || '';
    const fwCmp = (rel && stationFw) ? compareVersions(rel.tag, stationFw) : null;
    const fwUpdateAvail = Boolean(fwCmp !== null && fwCmp > 0);
    const fwUpToDate = Boolean(fwCmp !== null && fwCmp <= 0);

    if (el.btnUpdateApp) {
      el.btnUpdateApp.disabled = !appUpdateAvail;
      el.btnUpdateApp.classList.toggle('btn-ok', appUpdateAvail);
      el.btnUpdateApp.classList.toggle('btn-uptodate', appUpToDate);
      el.btnUpdateApp.textContent = appUpToDate ? t('updater.app_btn_uptodate') : t('updater.app_btn_update');
    }
    if (el.btnDownloadFlash) {
      const canFlash = hasBl && hasBin && !fwUpToDate;
      el.btnDownloadFlash.disabled = !canFlash;
      el.btnDownloadFlash.classList.toggle('btn-primary', canFlash && fwUpdateAvail);
      el.btnDownloadFlash.classList.toggle('btn-uptodate', fwUpToDate);
      el.btnDownloadFlash.textContent = fwUpToDate ? t('updater.fw_btn_uptodate') : t('updater.btn_flash');
    }
    if (el.btnDownloadBin) {
      el.btnDownloadBin.disabled = !hasBin || fwUpToDate;
    }
    el.btnFlashLocalBin.disabled = !(hasBl && state.localBin && state.localBin.path);

    if (el.appUpdateInfo && rel) {
      el.appUpdateInfo.classList.toggle('updater-meta-ok', appUpToDate);
      el.appUpdateInfo.classList.toggle('updater-meta-warn', Boolean(rel.appUpdateAvailable));
      if (rel.appUpdateAvailable && appAsset) {
        el.appUpdateInfo.textContent = t('updater.app_available', {
          cur: curVer,
          tag: rel.tag,
          mb: (appAsset.size / (1024 * 1024)).toFixed(1),
        });
      } else if (rel.appUpdateAvailable) {
        el.appUpdateInfo.textContent = t('updater.app_available_browser', { cur: curVer, tag: rel.tag });
      } else {
        el.appUpdateInfo.textContent = t('updater.app_uptodate', { cur: curVer, tag: rel.tag });
      }
    }

    if (el.githubReleaseInfo && rel) {
      el.githubReleaseInfo.classList.toggle('updater-meta-ok', fwUpToDate);
      el.githubReleaseInfo.classList.toggle('updater-meta-warn', fwUpdateAvail);
      if (rel.binAsset) {
        if (fwUpToDate) {
          el.githubReleaseInfo.textContent = t('updater.fw_uptodate', { cur: stationFw, tag: rel.tag });
        } else if (fwUpdateAvail) {
          el.githubReleaseInfo.textContent = t('updater.fw_available', {
            cur: stationFw,
            tag: rel.tag,
            kb: (rel.binAsset.size / 1024).toFixed(1),
          });
        } else {
          el.githubReleaseInfo.textContent = `${rel.tag} · ${rel.binAsset.name} (${(rel.binAsset.size / 1024).toFixed(1)} KB)`;
        }
      } else {
        el.githubReleaseInfo.textContent = t('updater.gh_no_bin', { tag: rel.tag });
      }
    }

    if (el.badgeApp && rel) {
      if (rel.appUpdateAvailable) {
        el.badgeApp.textContent = `Update: ${rel.tag}`;
        el.badgeApp.className = 'badge badge-warn clickable';
      } else {
        el.badgeApp.textContent = `App: v${curVer}`;
        el.badgeApp.className = 'badge badge-ok clickable';
      }
    }

    if (el.badgeFw && state.lastInfo && state.lastInfo.fw) {
      if (fwUpdateAvail) {
        el.badgeFw.textContent = `FW: ${state.lastInfo.fw} ↑`;
        el.badgeFw.className = 'badge badge-warn clickable';
      } else if (fwUpToDate) {
        el.badgeFw.textContent = `FW: ${state.lastInfo.fw}`;
        el.badgeFw.className = 'badge badge-ok';
      } else {
        el.badgeFw.textContent = `FW: ${state.lastInfo.fw}`;
        el.badgeFw.className = 'badge badge-cyan';
      }
    }

    if (el.btnOpenUpdater) {
      el.btnOpenUpdater.classList.toggle('btn-warn', Boolean(appUpdateAvail || fwUpdateAvail));
    }
  }

  function updateFlashButtons() {
    refreshUpdaterStatusUI();
  }

  async function loadAppInfo() {
    try {
      const info = await window.opendws.getAppInfo();
      if (info && info.version) {
        state.appInfo = info;
        if (el.badgeApp) {
          el.badgeApp.textContent = `App: v${info.version}`;
        }
        if (el.appUpdateInfo) {
          el.appUpdateInfo.textContent = t('updater.app_installed', {
            version: info.version,
            mode: info.isPortable ? 'Portable' : 'Setup',
          });
        }
      }
    } catch {}
  }

  async function refreshBootloader() {
    el.bootloaderStatus.textContent = t('updater.bl_searching');
    el.bootloaderStatus.className = 'badge badge-muted';
    const res = await window.opendws.detectBootloader();
    state.bootloader = res || { found: false };
    if (state.bootloader.found) {
      el.bootloaderStatus.textContent = t('updater.bl_found', { path: state.bootloader.rootPath });
      el.bootloaderStatus.className = 'badge badge-ok';
      setToast(t('toast.bl_found', { path: state.bootloader.rootPath }));
    } else {
      el.bootloaderStatus.textContent = t('updater.bl_not_found');
      el.bootloaderStatus.className = 'badge badge-warn';
    }
    updateFlashButtons();
  }

  async function checkGithubUpdates(silent = false) {
    if (!silent) {
      el.githubReleaseInfo.textContent = t('updater.gh_checking');
      if (el.appUpdateInfo) el.appUpdateInfo.textContent = t('updater.app_checking');
    }
    el.btnDownloadFlash.disabled = true;
    if (el.btnDownloadBin) el.btnDownloadBin.disabled = true;
    if (el.btnUpdateApp) el.btnUpdateApp.disabled = true;
    try {
      const token = el.inputGhToken.value.trim();
      const rel = await window.opendws.checkGithubRelease(token);
      state.githubRelease = rel;
      if (rel.binAsset) {
        el.githubReleaseInfo.textContent = `${rel.tag} · ${rel.binAsset.name} (${(rel.binAsset.size / 1024).toFixed(1)} KB)`;
      } else {
        el.githubReleaseInfo.textContent = t('updater.gh_no_bin', { tag: rel.tag });
      }
      el.linkGithubRelease.classList.remove('hidden');
      el.linkGithubRelease.onclick = (e) => {
        e.preventDefault();
        window.opendws.openExternal(rel.htmlUrl);
      };

      refreshUpdaterStatusUI();
      if (!silent) {
        setToast(t('toast.gh_loaded', { tag: rel.tag }));
      }
    } catch (err) {
      if (!silent) {
        state.githubRelease = null;
        el.githubReleaseInfo.textContent = err.message;
        if (el.appUpdateInfo) el.appUpdateInfo.textContent = err.message;
        setToast(t('toast.gh_failed', { msg: err.message }));
      }
    }
    updateFlashButtons();
  }

  el.btnDetectBootloader.addEventListener('click', refreshBootloader);
  el.btnCheckGithub.addEventListener('click', () => checkGithubUpdates(false));

  el.btnDownloadFlash.addEventListener('click', async () => {
    if (!state.githubRelease || !state.githubRelease.binAsset || !state.bootloader.found) return;
    el.btnDownloadFlash.disabled = true;
    setToast(t('toast.fw_flashing'));
    try {
      const res = await window.opendws.downloadAndFlash({
        binAsset: state.githubRelease.binAsset,
        shaAsset: state.githubRelease.shaAsset,
        driveLetter: state.bootloader.driveLetter,
        token: el.inputGhToken.value.trim(),
      });
      state.lastKnownFw = state.githubRelease.tag;
      try {
        localStorage.setItem(STORAGE_LAST_FW, state.githubRelease.tag);
      } catch {}
      setToast(t('toast.fw_flashed', {
        bytes: res.bytesWritten,
        verified: res.verified ? ', SHA-256 OK' : '',
        path: res.destPath,
      }));
    } catch (err) {
      setToast(t('toast.flash_err', { msg: err.message }));
    }
    updateFlashButtons();
  });

  if (el.btnDownloadBin) {
    el.btnDownloadBin.addEventListener('click', async () => {
      if (!state.githubRelease || !state.githubRelease.binAsset) return;
      el.btnDownloadBin.disabled = true;
      setToast(t('toast.fw_downloading'));
      try {
        const res = await window.opendws.downloadBin({
          binAsset: state.githubRelease.binAsset,
          token: el.inputGhToken.value.trim(),
        });
        if (res && !res.canceled) {
          setToast(t('toast.fw_saved', { bytes: res.bytesWritten, path: res.path }));
        } else {
          setToast(t('toast.save_canceled'));
        }
      } catch (err) {
        setToast(t('toast.dl_err', { msg: err.message }));
      }
      updateFlashButtons();
    });
  }

  if (window.opendws && typeof window.opendws.onAppUpdateProgress === 'function') {
    window.opendws.onAppUpdateProgress((p) => {
      if (!p || !el.appUpdateProgressWrap || !el.appUpdateProgressFill || !el.appUpdateProgressText) return;
      el.appUpdateProgressWrap.classList.remove('hidden');
      const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
      el.appUpdateProgressFill.style.width = `${pct}%`;
      if (p.phase === 'installing') {
        el.appUpdateProgressText.textContent = t('updater.progress_installing');
      } else {
        const curMb = ((Number(p.receivedBytes) || 0) / (1024 * 1024)).toFixed(1);
        const totalMb = ((Number(p.totalBytes) || 0) / (1024 * 1024)).toFixed(1);
        el.appUpdateProgressText.textContent = t('updater.progress_dl', { pct, cur: curMb, total: totalMb });
      }
    });
  }

  if (el.btnUpdateApp) {
    el.btnUpdateApp.addEventListener('click', async () => {
      const asset = pickAppAssetForCurrentMode(state.githubRelease);
      if (!state.githubRelease || !state.githubRelease.appUpdateAvailable || !asset) return;
      el.btnUpdateApp.disabled = true;
      if (el.appUpdateProgressWrap && el.appUpdateProgressFill && el.appUpdateProgressText) {
        el.appUpdateProgressWrap.classList.remove('hidden');
        el.appUpdateProgressFill.style.width = '0%';
        el.appUpdateProgressText.textContent = t('updater.progress_dl', {
          pct: 0,
          cur: '0.0',
          total: (asset.size / (1024 * 1024)).toFixed(1),
        });
      }
      if (el.appUpdateInfo) {
        el.appUpdateInfo.textContent = t('updater.app_downloading', { name: asset.name });
      }
      setToast(t('toast.app_dl', { mb: (asset.size / (1024 * 1024)).toFixed(1) }));
      try {
        const res = await window.opendws.downloadAndInstallApp({
          asset,
          tag: state.githubRelease.tag,
          isPortable: Boolean(state.appInfo && state.appInfo.isPortable),
          token: el.inputGhToken.value.trim(),
          labels: {
            title: t('updater.win_title'),
            waiting: t('updater.win_waiting'),
            installing: t('updater.win_installing'),
            restarting: t('updater.win_restarting'),
            failed: t('updater.win_failed'),
          },
        });
        setToast(t('toast.app_started', { path: res.destPath }));
      } catch (err) {
        if (el.appUpdateProgressWrap) {
          el.appUpdateProgressWrap.classList.add('hidden');
        }
        if (el.appUpdateInfo) {
          el.appUpdateInfo.textContent = t('toast.app_err', { msg: err.message });
        }
        setToast(t('toast.app_err', { msg: err.message }));
        updateFlashButtons();
      }
    });
  }

  el.btnPickLocalBin.addEventListener('click', async () => {
    try {
      const res = await window.opendws.pickLocalBin();
      if (!res || res.canceled) return;
      state.localBin = res;
      el.localBinInfo.textContent = `${res.name} (${(res.size / 1024).toFixed(1)} KB) · ${res.sha256.slice(0, 12)}...`;
      updateFlashButtons();
    } catch (err) {
      setToast(t('toast.file_invalid', { msg: err.message }));
    }
  });

  el.btnFlashLocalBin.addEventListener('click', async () => {
    if (!state.localBin || !state.bootloader.found) return;
    try {
      const res = await window.opendws.flashLocal({
        sourcePath: state.localBin.path,
        driveLetter: state.bootloader.driveLetter,
      });
      setToast(t('toast.local_flashed', { bytes: res.bytesWritten, path: res.destPath }));
    } catch (err) {
      setToast(t('toast.flash_err', { msg: err.message }));
    }
  });

  if (el.selectComPort) {
    if (window.opendws && typeof window.opendws.setPreferredPort === 'function') {
      window.opendws.setPreferredPort(state.preferredPort).then((res) => {
        if (res && res.preferredPort) {
          state.preferredPort = res.preferredPort;
        }
      });
    }
    refreshComPortList(true);
    el.selectComPort.addEventListener('focus', () => refreshComPortList());
    el.selectComPort.addEventListener('mousedown', () => refreshComPortList());
    el.selectComPort.addEventListener('change', async () => {
      const val = el.selectComPort.value || 'AUTO';
      state.preferredPort = val;
      localStorage.setItem(STORAGE_PREFERRED_PORT, val);
      if (window.opendws && typeof window.opendws.setPreferredPort === 'function') {
        const res = await window.opendws.setPreferredPort(val);
        if (res && res.preferredPort) {
          state.preferredPort = res.preferredPort;
        }
      }
      if (state.connected) {
        await disconnectSerial(t('toast.com_switching'), false);
      }
      state.manualDisconnect = false;
      if (state.preferredPort === 'AUTO') {
        setToast(t('toast.com_auto'));
        await tryAutoConnect(true);
      } else {
        setToast(t('toast.com_selected', { port: state.preferredPort }));
        await connectSerial();
      }
    });
  }

  initLanguage();
  loadAppInfo();
  setTimeout(() => checkGithubUpdates(true), 2000);

  window.addEventListener('resize', drawChart);
  setInterval(() => {
    updateLoggerElapsed();
    if (!state.chartPaused && state.samples.length > 0) {
      drawChart();
    }
  }, 500);
  setInterval(() => {
    el.btnLogExport.disabled = !(state.logRows.length > 0);
  }, 400);

  if ('serial' in navigator) {
    navigator.serial.addEventListener('connect', (event) => {
      refreshComPortList(true);
      if (event && event.target && !isOpenDwsWebSerialPort(event.target) && state.preferredPort === 'AUTO') {
        return;
      }
      state.manualDisconnect = false;
      setTimeout(tryAutoConnect, 250);
    });
    navigator.serial.addEventListener('disconnect', (event) => {
      refreshComPortList(true);
      if (state.connected && event && event.target === state.port) {
        disconnectSerial('USB-Verbindung getrennt.');
      }
    });
  }
  setInterval(tryAutoConnect, 2500);
  setTimeout(tryAutoConnect, 300);

  drawChart();
})();
