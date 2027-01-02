# Changelog

All notable releases of **OpenDWS-200** (Firmware + **OpenDWS-200 Studio**).

## [v1.2.10] — Clear Up-To-Date Updater Status & Visible Silent-Install Progress Bar
- **Unmistakable Up-To-Date State & Redundant Download Guard (`pc-app/src/renderer.js`, `pc-app/src/main.js`, `pc-app/src/styles.css`, `pc-app/src/i18n/locales/{en,de,fr}.js`):** Up-to-date Studio and station firmware versions now render with a clear green `✓` status and `✓ App up to date` / `✓ Firmware up to date` buttons, disable redundant `.bin` downloads when the station is already on the latest version, persist `opendws_last_known_fw` across restarts, and enforce a main-process semver check in `app:download-and-install` to prevent re-downloading the installed release.
- **In-App Download Progress Bar (`pc-app/src/index.html`, `pc-app/src/main.js`, `pc-app/src/preload.js`, `pc-app/src/renderer.js`):** Streamed GitHub release downloads now emit throttled `app:update-progress` IPC updates displayed in a sleek live progress bar inside the Updates modal (`% · downloaded / total MB`).
- **Visible Dark-Themed Silent-Install Progress Window (`pc-app/src/updater_helpers.js`, `pc-app/src/main.js`, `pc-app/tests/updater.test.js`):** Installed NSIS updates now run silently (`/S --force-run`) behind a compact Aurora-themed floating progress window (WinForms helper script auto-deleted after completion) with localized status messages, automatic restart, and direct-spawn fallback if PowerShell cannot launch.

## [v1.2.9] — Reliable ST7789V Display Startup & OpenDWS-200 Boot Splash Screen
- **ST7789V & SPI2 Power-On Reliability (`src/display.c`, `docs/hardware-map.md`):** Fixed intermittent black-and-white/diagonal-line cold-boot display corruption by lowering `SPI2` from `18 MHz` (`APB1 / 4`, above the ST7789V `15.15 MHz` write limit) to `9 MHz` (`APB1 / 8`), adding a clean `SPI2` peripheral reset (`CRM_APB1RST`), pre-driving `CS`/`DC`/`RST` `HIGH` before enabling GPIO outputs (eliminating LOW boot glitches), draining `RDBF`/`ROERR` after command bytes with `~85 ns` `CS`/`DC` setup/hold/idle delays, keeping `CS` active across command + parameter frames, and performing a full `50 ms` rail settle → `25 ms` HW reset → `SWRESET (0x01)` → `SLPOUT (0x11)` → `IDMOFF`/`NORON`/`INVOFF`/`MADCTL`/`COLMOD` → black GRAM clear → `DISPON (0x29)` sequence.
- **Glitch-Free Backlight Startup (`src/board.c`, `src/main.c`):** Backlight now starts at `0%` in `board_init()` and turns on only after the ST7789V is initialized and the first clean frame is drawn.
- **Themed `OpenDWS-200` Boot Splash Screen (`src/ui.h`, `src/ui.c`, `src/main.c`, `tests/test_ui.c`):** Added a centered, theme-aware and bilingual (`EN`/`DE`) `OpenDWS-200` startup card with version label, handle badge (`F245`/`F210`), and live progress bar (~650 ms sensor-settling window). Added boot splash pixel verification in `tests/test_ui.c`.

## [v1.2.8] — Predictive Anti-Overshoot Heater Control & Silent 1-Click Studio Updates
- **Predictive Anti-Overshoot Braking (`src/heater.h`, `src/heater.c`):** Eliminated `+34..+50 °C` heat-up overshoots (measured on real `F245` hardware across `25→100 °C`, `100→250 °C`, `100→300 °C`, and `100→350 °C`) by tracking the rising tip heating rate (`tip_rate_dc_x16`), predicting thermal-lag momentum (`0.45 s` lead on `F245` / `0.35 s` on `F210`), lowering `F245` integral gain (`ki_m: 920 → 90`) to stop windup, tapering duty only while rising rapidly (never limiting recovery power under soldering load), and cutting early at `+1.5 °C` overshoot.
- **Anti-Overshoot Regression Test (`tests/test_heater.c`):** Added `#17` verifying a 2-node thermal-lag cartridge model stays within `+8 °C` peak overshoot and settles within `±5 °C` for `25→100 °C` and `100→300 °C`.
- **Silent 1-Click NSIS Studio Updates (`pc-app/src/updater_helpers.js`, `pc-app/src/main.js`):** Clicking `Update App Now` in an installed Studio version now launches NSIS silently (`--updated /S --force-run`) with zero wizard clicks and automatically relaunches the updated app (Portable `.exe` launches directly).

## [v1.2.7] — Reliable Station FW Detection & Smart Updater Gating
- **Reliable `FW:` Version Detection on Connect (`pc-app/src/renderer.js`):** Added a `120 ms` USB-CDC settle delay before the initial `INFO` handshake, staggered `STAT` / `STREAM` commands (`60 ms` apart), and an automatic `1.2 s` one-shot `INFO` retry if the station has not responded yet.
- **Firmware & App Update Comparison (`pc-app/src/protocol.js`, `pc-app/src/renderer.js`, `pc-app/src/index.html`):** Added `compareVersions(a, b)` to compare the connected station's firmware against the latest GitHub Release (`Up to date` vs. `Update available` in `EN/DE/FR`), dynamically color the `FW:` badge (`green` = current, `amber ↑` = update available), and disable/un-highlight both `Update App Now` and `Flash Firmware` when already up to date.
- **Unit Tests (`pc-app/tests/protocol.test.js`):** Added `compareVersions` tests (`22/22` Studio tests passing).

## [v1.2.6] — Smooth PWM-Averaged Heater Current Telemetry
- **Alias-Free Heater Current in Firmware (`src/heater.h`, `src/heater.c`):** Eliminated 100 Hz ON/OFF-slot aliasing on `cur_ma` by tracking resting zero-offset (`cur_zero_mv`) in OFF slots without overwriting live current, smoothing active pulse current (`pulse_cur_ma`), and computing PWM time-averaged current via a 100 Hz EMA (`cur_avg_ma`). All safety trips (`364 µs` short-circuit, overload counter, `cur_peak_ma`) remain raw and unfiltered.
- **Calm Current & Wattage Filter in PC Studio (`pc-app/src/renderer.js`):** Added `smoothDisplayCurrentMa()` (EMA + `< 30 mA` deadband) for steady `A` and `W` readouts.
- **Host Regression Test (`tests/test_heater.c`):** Added `#16` verifying smooth, alias-free current telemetry across interleaved ON/OFF slots.

## [v1.2.5] — Bilingual Firmware UI (English / German) & Printable PDF Manuals
- **Bilingual Firmware UI (`EN / DE`) with 4bpp German Umlauts (`tools/gen_fonts.py`, `src/font_aa.c`, `src/ui.c`):** Added German umlaut glyphs (`Ä Ö Ü ä ö ü ß`, mapped to `0x80..0x86`) across all proportional 4bpp UI fonts (`28.8 KB` total font data, `0 B` extra SRAM) and localized all station screens (`MAIN Clean/Pro`, `STANDBY`, `GRAPH`, `SETTINGS/MENÜ`, `NO TIP!/KEIN TIP!`, `BAD TIP!/DEFEKT!`, status pills, and bottom button labels).
- **Backwards-Compatible `ui_lang` Setting & Live Menu Switcher (`src/settings.h`, `src/menu.c`):** Repurposed the unused `reserved` byte in `opendws_settings_t` (`SETTINGS_VERSION = 6`) as `ui_lang` (`UI_LANG_EN = 0`, `UI_LANG_DE = 1`), preserving existing Flash calibration and presets, and added a 1-click **`Language` / `Sprache`** (`ENGLISH` ↔ `DEUTSCH`) item to the 17-item Settings Menu.
- **Updated 2-Page A4 PDF User Manuals (`docs/OpenDWS-200_User_Manual.pdf`, `docs/OpenDWS-200_Bedienungsanleitung.pdf`):** Updated both English and German manuals and README previews to cover all 17 menu items including `Language / Sprache`.

## [v1.2.1] — Flicker-Free Settings Menu & Single-Pass Atomic UI Rendering
- **Single-Pass Atomic Menu Rows & Scrollbar (`src/gfx.c`, `src/gfx.h`):** Added `gfx_draw_row_box()` and `gfx_draw_vscrollbar()`, which composite the rounded card background, border, anti-aliased left label, and right value (or scrollbar track + thumb) into the 2.5 KB SRAM strip buffer before each SPI blit — completely eliminating the 10 Hz erase-then-draw flash on the ST7789V TFT.
- **Dirty-Tracked Settings Menu Updates (`src/ui.c`):** Added per-row, header, scrollbar, and button FNV-1a dirty tracking in `ui_draw_menu_dynamic()`. Idle frames in the Settings menu now perform zero row/scrollbar/button SPI writes, and scrolling or editing only re-blits the changed row(s) atomically.
- **Eliminated 2-Pass Flicker on Fault & Pro Screens (`src/ui.c`):** Moved the static diagnostic chip frames and captions on `NO TIP!` and `BAD TIP!` into their `*_static()` functions, and switched the `PRO` layout's compact preset rows to dirty-tracked `gfx_draw_row_box()` rendering.
- **Host UI Regression Test (`tests/test_ui.c`):** Added pixel-hash verification for idle Settings menu refreshes, scrolling, and live in-menu theme switching.

## [v1.2.0] — Modern Rounded Firmware UI, Vector Icons, Clean/Pro Layouts & 4 Color Themes
- **4bpp Proportional Anti-Aliased Fonts & 13 Vector Icons (`src/font_aa.c`, `src/icons_aa.c`, `tools/gen_fonts.py`):** Replaced fixed-cell fonts and blocky rectangle icons with 5 tight-packed proportional 4bpp fonts (`10 px`, `12 px`, `16 px`, `23 px`, `52 px` hero digits with uniform digit advance) and 13 Lucide-style anti-aliased icons (`Flame`, `Check`, `USB`, `Iron`, `Moon`, `Bolt`, `Broken Tip`, `No Tip`, `Alert`, `Lift`, `Gear`, `Chart`).
- **Anti-Aliased Rounded Chrome & Segmented Gradient Power Bar (`src/gfx.c`):** Added 4×4 subpixel-antialiased rounded cards, pill badges with icons, flicker-free aligned text boxes, a segmented multi-color gradient power bar with live Wattage readout, and refined sparkline/dual-graph curves — all streamed through the existing 2.5 KB SRAM tile buffer.
- **Switchable `CLEAN` / `PRO` Main Layouts & 4 Persistent Color Themes (`src/ui.c`, `src/menu.c`, `src/settings.c`):** Added `UI Layout` (`CLEAN` large preset cards + wattage focus vs. `PRO` full telemetry + live sparkline) and `Color Theme` (`AURORA DARK`, `OLED BLACK`, `AMBER LAB`, `NORDIC ICE`) with live menu preview and backwards-compatible Flash persistence (preserves existing v1.1.x calibration & presets).

## [v1.1.3] — Fast Windows Registry COM Port Detection & Header Port Selector
- **Fast Windows Registry COM Detection (`pc-app/src/serial_ports.js`):** Queries `HKLM\HARDWARE\DEVICEMAP\SERIALCOMM` and `HKLM\SYSTEM\CurrentControlSet\Enum\USB` (`VID_2E3C` / `PID_5740`) via `reg.exe` (~50–75 ms) with numerical port sorting (`COM2`, `COM4`, `COM10`) and a `10 s` PowerShell fallback for slower PCs and Windows tablets.
- **Reliable Tablet/Hub Matching & Bootloader Guard (`pc-app/src/main.js`):** Matches OpenDWS-200 ports in `select-serial-port` using both hex/decimal VID/PID and Registry `PortName` lookup, supports direct `preferredPort` selection (`AUTO` or `COMx`), and guards `detectBootloaderVolume()` against concurrent scans (`10 s` timeout).
- **Topbar COM Port Selector (`pc-app/src/index.html`, `pc-app/src/renderer.js`):** Added a compact `COM: Auto` / `COMx (DWS-200)` dropdown in the header, persisted in `localStorage` (`opendws.preferredComPort`), with automatic reconnect on selection change.

## [v1.1.2] — USB Device & Port Naming (`OpenDWS-200`)
- **Firmware USB CDC Descriptors (`src/usb_cdc.c`):** Updated the USB product string, serial string, and CDC interface string indices (`iInterface = 2`) to `OpenDWS-200` (replacing `OpenDWS-200 Phase-2 CDC` / `DWS200-P1`).
- **OpenDWS-200 Studio Port Picker:** Displays detected station ports as `OpenDWS-200 (COMx)` instead of Windows' generic `Serielles USB-Gerät`.

## [v1.1.1] — Station Firmware & Studio App Updater Fixes
- **Reliable GitHub Downloads (`net.fetch`):** Switched release checks and asset downloads in **OpenDWS-200 Studio** to Electron's `net.fetch` (honors Windows system proxy & root certificate store), using direct `browserDownloadUrl` for public releases and stripping `Authorization` headers on CDN redirects.
- **Improved `BOOTLOADER` Detection & Flushing:** Replaced `Get-Volume` with `Win32_LogicalDisk` (`DriveType=2`) detection + `<= 16 MB` removable-drive fallback for tiny MCU FAT12/FAT16 bootloader drives, added explicit `fsync` flushing on write, and added a `.bin speichern` button to save firmware files locally.
- **Built-In Studio App Updater:** Added an `Updates & Flash` tab and clickable `App: v...` topbar badge with automatic background update checks and one-click Setup / Portable `.exe` download, PE validation, and launch.

## [v1.1.0] — Anti-Aliased Sans-Serif UI & Automatic Bad-Tip Recovery
- **4bpp Anti-Aliased Sans-Serif Display Fonts:** Replaced the blocky 5×7 bitmap font with 4 dedicated 4-bit anti-aliased Sans-Serif sizes (`6×10` UI/badges, `11×16` setpoint/subtitles, `16×22` titles & `°C`, `24×34` hero temperature) with a real `°C` degree symbol, rendered through the existing RGB565 tile buffer with zero extra SRAM.
- **Automatic Bad-Tip Fault Recovery on Tip Replacement:** Pulling out a defective cartridge (`FAULT_OPEN_TIP`) or swapping handles now automatically clears latched tip-specific faults (`OVERCUR`, `OVERLOAD`, `OVERTEMP`, `RUNAWAY`) while preserving rail faults (`NO_24V` / `OVERVOLT`). Inserting a good tip returns cleanly to safe `0 W` `STANDBY` (requiring stand touch + lift to re-arm) without rebooting the station.
- **Updated UI Previews:** Refreshed all 6 station screenshots (`docs/screenshots/*.png`).

## [v1.0.2] — Graphical Bad-Tip Warning (Station + PC Studio)
- **Station TFT (`BAD TIP!` Full-Screen Alert):** Added a dedicated high-contrast red fault screen (`FAULT_OVERCURRENT`, `FAULT_OVERLOAD`, `FAULT_OVERTEMP`, `FAULT_RUNAWAY`) with a lightning bolt icon, crossed-out soldering tip graphic, specific fault cause (`SHORT CIRCUIT!`, `TIP OVERLOAD!`, `OVERHEAT >480C!`, `HEATER RUNAWAY!`), peak current, and reset guidance.
- **PC Studio Graphical Fault Banner:** Added an alert banner with dedicated SVG icons (crossed-out defective tip with lightning bolt, disconnected tip, and power warning) plus a direct `CLEAR FAULT` button.

## [v1.0.1] — Tip-Swap Safety Fix
- **Safe Cartridge Swap Lockout (`FAULT_OPEN_TIP`):** Removing a soldering cartridge now immediately disarms the heater (`armed = 0`). Inserting a new tip keeps power strictly at `0 W` (`STANDBY`) instead of auto-heating in your fingers.
- **Stand-Touch Confirmation:** Touching and lifting from the stand (`PB5`, `80 ms` tap) is required to re-arm heating, regardless of whether `Auto Stand` sleep is enabled.
- **Clear On-Screen Prompt:** Main UI displays `"TOUCH STAND TO HEAT"` in amber whenever heating is held in standby out of the stand.

## [v1.0.0] — Final Combined Release
- **Clean release filenames (without extra `.sha256` files):**
  - `OpenDWS-200-Firmware-v1.0.0.bin`
  - `OpenDWS-200-Studio-Setup-v1.0.0.exe` (Windows NSIS Installer)
  - `OpenDWS-200-Studio-Portable-v1.0.0.exe`
- **Documentation & Previews:** Updated `README.md`, `docs/usb-protocol.md`, `Makefile` default version, and all UI preview screenshots (`docs/screenshots/*.png`) for the final release.
- **PC Studio Updater:** Prioritizes `OpenDWS-200-Firmware-*.bin` assets while staying backwards-compatible with `APP_DWS_200_*.bin`.

## [v0.3.1] — Editable Presets (`CH1–CH3`)
- **PC Studio:** Made `CH1`, `CH2`, and `CH3` editable directly beneath the preset buttons (`100..450 °C`, saved locally in `localStorage` and synchronized bidirectionally with the station).
- **Firmware USB Protocol:** Extended `PRESET <1..3> [100..450]` to query or update preset channels over USB and added `presets=p1,p2,p3` to `STAT` telemetry.

## [v0.3.0] — Stock Cold-Junction Baseline (`+25 °C`), 3-Point Calibration & Calm Display
- **Stock V1.5 Cold-Junction Offset:** Added the stock-verified `+25.0 °C` cold-junction baseline (`TIP_COLD_JUNCTION_DECI_C = 250`) after the 5-segment thermocouple LUT.
- **3-Point Tip Calibration (`150 °C`, `250 °C`, `350 °C`):** Stored per handle (`F245` and `F210`) in Flash settings (`SETTINGS_VERSION = 6`), exposed in the station menu (`Cal 150 / 250 / 350`), USB protocol (`CAL [150|250|350] <-50..50>`), and PC Studio.
- **Calm Whole-Degree Readout:** Adaptive smoothing + `±0.7 °C` hysteresis rounded to steady whole `°C` on the station TFT and PC Studio hero KPI (while PID control, live chart, and CSV logging retain full `0.1 °C` resolution).

## [v0.2.7-phase2] — Phase-2 PID, Auto-Stand, Auto-Off & PC Studio Foundation
- Closed-loop `100 Hz` / `91 µs` incremental PID control, automatic `F245`/`F210` detection (`PB6` + `PC13..PC15`), full-screen standby preheat, configurable auto-off timer, live `GRAPH` mode, and Flash settings.
- **OpenDWS-200 Studio:** Live plotter, automatic USB-CDC connect/reconnect (`Auto-USB`), custom 3D icon, Windows setup installer, CSV logger, and built-in `BOOTLOADER` firmware updater.
