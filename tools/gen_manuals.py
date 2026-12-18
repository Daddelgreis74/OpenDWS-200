#!/usr/bin/env python3
"""Generate English and German 2-page A4 PDF User Manuals + Page-1 preview PNGs for OpenDWS-200."""

from __future__ import annotations

import base64
import html
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = ROOT / "docs"
SCREENSHOTS_DIR = DOCS_DIR / "screenshots"
IMAGES_DIR = DOCS_DIR / "images"

CHROME_CANDIDATES = [
    Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
]

VERSION_BADGE = "Firmware v1.2.5"


def find_browser() -> Path:
    for p in CHROME_CANDIDATES:
        if p.exists():
            return p
    raise FileNotFoundError("Neither Chrome nor Edge found for headless PDF rendering.")


def load_b64_png(name: str) -> str:
    data = (SCREENSHOTS_DIR / name).read_bytes()
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def e(text: str) -> str:
    return html.escape(text, quote=True)


def k(text: str) -> str:
    return f'<span class="key">{e(text)}</span>'


def c(text: str) -> str:
    return f"<code>{e(text)}</code>"


CONTENT = {
    "en": {
        "lang": "en",
        "title": "OpenDWS-200 User Manual (v1.2.5)",
        "out_pdf": "OpenDWS-200_User_Manual.pdf",
        "out_preview": "manual_preview_en.png",
        "subtitle": "User Manual & Button Reference for FNIRSI DWS-200 Custom Firmware",
        "strip_captions": [
            "1. Standby (100 °C)",
            "2. Heating (Clean)",
            "3. Pro Telemetry",
            "4. Live Graph",
        ],
        "s1_title": "1. Station Front-Panel Button Layout",
        "buttons": [
            ("CH / CLR", "PC11", "Preset / Clear / Back", False),
            ("(−) / <", "PC12", "Temp −5° / Up / −", False),
            ("MODE / OK", "PD2", "Graph / Save / OK", True),
            ("(+) / >", "PB3", "Temp +5° / Down / +", False),
            ("MENU", "PB4", "Open / Close Menu", False),
        ],
        "s1_callout": (
            f"<strong>Auto-Stand ({c('PB5')}) &amp; Soft-Power ({c('PB0')}/{c('PB1')}):</strong> "
            f"Powering on with the iron resting in the stand starts safe <strong>100 °C</strong> Standby preheat "
            f"with an Auto-Off countdown; lifting the handle heats to target. Booting outside the stand keeps power at "
            f"<strong>0 W</strong> until stand touch. Pressing the power button auto-saves settings to Flash before shutdown."
        ),
        "s2_title": "2. Complete Button Controls by Mode",
        "s2_headers": ["Mode", "Button Action", "Function"],
        "s2_rows": [
            ("Main / Standby", f"{k('CH / CLR')} short", f"Cycles through the 3 presets {c('CH1 → CH2 → CH3')} or clears a latched fault."),
            ("Main / Standby", f"{k('−')} or {k('+')} short", f"Decreases or increases target temperature by <strong>5 °C</strong> ({c('100–450 °C')})."),
            ("Main / Standby", f"{k('−')} or {k('+')} long", "Rapidly adjusts target temperature by <strong>25 °C</strong> per step."),
            ("Main / Standby", f"{k('MODE / OK')} short", f"Toggles between Main dashboard and Live Temp/Power {c('GRAPH')} view."),
            ("Main / Standby", f"{k('MODE / OK')} long", "Saves current settings to Flash (does <strong>not</strong> toggle heater power)."),
            ("Main / Standby", f"{k('MENU')} short", "Opens the on-screen <strong>Settings Menu</strong>."),
            (f"Stand ({c('PB5')})", "Place / Lift handle", f"Place ({c('500 ms')}): Sleep / Standby preheat + Auto-Off timer. Lift ({c('80 ms')}): Wake &amp; heat."),
            ("Settings Menu", f"{k('−')} / {k('+')} short", "Scrolls through the 17 menu items or adjusts the active value."),
            ("Settings Menu", f"{k('MODE / OK')} short", f"Toggles switches directly, enters/confirms edit mode, or runs {c('Save to Flash')}."),
            ("Settings Menu", f"{k('CH / CLR')} short", "Exits edit mode (cancels editing) or closes the Settings Menu."),
            ("Settings Menu", f"{k('MENU')} short", "Closes the Settings Menu immediately from any item."),
            ("Fault Screen", f"{k('CH / CLR')} short", f"Acknowledges fault ({c('NO TIP!')}, {c('BAD TIP!')}); replacing a bad tip also auto-clears tip faults → {c('0 W')} Standby."),
        ],
        "s3_title": f"3. Settings Menu (17 Options — Saved in Flash {c('0x0803F800')})",
        "s3_captions": [
            "Settings Menu (6-row scrollable list)",
            "Theme Example: Nordic Ice",
        ],
        "s3_headers": ["Menu Item", "Values / Range", "Default", "Description"],
        "s3_rows": [
            ("Sleep Temp", "OFF (0W), 50 .. 250 °C", "100 °C", "Standby/rest temperature while iron is in the stand."),
            ("Auto Stand", "ON / OFF", "ON", f"Automatic Sleep/Standby detection via stand sensor ({c('PB5')})."),
            ("Standby Screen", "ON / OFF", "ON", "Dedicated full-screen Standby view during Sleep/Standby."),
            ("Auto Off", "OFF, 5, 10, 15, 30, 60 min", "10 min", "Cuts tip power to 0 W when idle in stand (lift wakes)."),
            ("Preset CH1 / 2 / 3", "100 .. 450 °C", "200/300/350 °C", "The 3 quick-select target temperature presets."),
            ("Cal 150 / 250 / 350", "-50 .. +50 °C", "+0 °C", f"3-point calibration offsets stored separately per {c('F245')} / {c('F210')}."),
            ("Backlight", "10 .. 100 %", "80 %", "Display backlight brightness (10 % steps)."),
            ("UI Layout", "CLEAN / PRO", "CLEAN", f"{c('CLEAN')} (large presets &amp; watts) or {c('PRO')} (full telemetry + sparkline)."),
            ("Color Theme", "AURORA DARK, OLED BLACK, AMBER LAB, NORDIC ICE", "AURORA DARK", "Live-previewed color palette persisted to Flash."),
            ("Language", "ENGLISH / DEUTSCH", "ENGLISH", "Live-switched firmware UI language (persisted to Flash)."),
            ("Buzzer", "ON / OFF", "ON", "Button feedback, Ready chime (100 ms), and fault alarms."),
            ("USB Stream", "ON / OFF", "OFF", f"Periodic USB-CDC {c('STAT')} telemetry streaming (100 ms)."),
            ("Save to Flash", "[PRESS OK]", "—", f"Persists all settings &amp; calibration to Flash ({c('0x0803F800')})."),
        ],
        "s4_title": "4. Safety Protections, Handles & Flashing",
        "s4_safety_title": "Automatic Safety Cutoffs:",
        "s4_safety_items": [
            f"<strong>NO TIP!:</strong> Open thermocouple ({c('ADC > 4000')}) + repeating 1.5 s alarm.",
            f"<strong>BAD TIP! ({c('OVERCUR')}):</strong> 364 µs cycle trip ({c('10 A')} F245 / {c('15 A')} F210).",
            f"<strong>OVERLOAD / OVERTEMP:</strong> {c('> 5 A')} for 30 s or tip {c('> 480 °C')} hard cutoff.",
            f"<strong>RUNAWAY / RAIL / WDT:</strong> 8 s runaway trip, {c('15–30 V')} rail guard, 2 s IWDG.",
        ],
        "s4_handle_title": "Handles & Tip-Swap Safety:",
        "s4_handle_items": [
            f"Auto-detects <strong>F245</strong> (200 W) and <strong>F210</strong> (capped 2.73 ms) via {c('PB6')} (1 s settling).",
            f"Removing a tip disarms heating to <strong>0 W</strong>; stand touch is required to re-arm.",
        ],
        "s4_img_caption": "Fault Screens: NO TIP! &amp; BAD TIP! (CH/CLR resets)",
        "s4_flash": (
            f"<strong>Flashing Firmware, OpenDWS-200 Studio &amp; Reverting to Stock:</strong> "
            f"1. Turn off the rear mains switch. 2. Hold {k('MODE / OK')} ({c('PD2')}) and connect to PC via a USB-C data cable "
            f"({c('BOOTLOADER')} drive mounts). 3. Copy {c('OpenDWS-200-Firmware-v*.bin')} (or stock {c('APP_DWS_200_V1.5_250922.bin')}) "
            f"to {c('BOOTLOADER')} and power-cycle. The stock bootloader ({c('0x08000000')}) stays untouched. "
            f"Optional: use <strong>OpenDWS-200 Studio</strong> (EN/DE/FR) via USB-CDC for live plots, calibration &amp; 1-click flashing."
        ),
    },
    "de": {
        "lang": "de",
        "title": "OpenDWS-200 Bedienungsanleitung (v1.2.5)",
        "out_pdf": "OpenDWS-200_Bedienungsanleitung.pdf",
        "out_preview": "manual_preview_de.png",
        "subtitle": "Bedienungsanleitung & Tastenübersicht für FNIRSI DWS-200 Custom Firmware",
        "strip_captions": [
            "1. Standby (100 °C)",
            "2. Heizen (Clean)",
            "3. Pro-Telemetrie",
            "4. Live-Verlauf",
        ],
        "s1_title": "1. Tastenbelegung an der Station (Vorderseite)",
        "buttons": [
            ("CH / CLR", "PC11", "Preset / Reset / Zurück", False),
            ("(−) / <", "PC12", "Temp −5° / Hoch / −", False),
            ("MODE / OK", "PD2", "Graph / Save / OK", True),
            ("(+) / >", "PB3", "Temp +5° / Runter / +", False),
            ("MENU", "PB4", "Menü Auf / Zu", False),
        ],
        "s1_callout": (
            f"<strong>Auto-Stand ({c('PB5')}) &amp; Soft-Power ({c('PB0')}/{c('PB1')}):</strong> "
            f"Beim Einschalten mit dem Kolben im Ständer startet sicher das <strong>100 °C</strong>-Standby-Vorheizen "
            f"inkl. Auto-Off-Countdown; beim Abheben wird auf Zieltemperatur geheizt. Start außerhalb des Ständers bleibt auf "
            f"<strong>0 W</strong> bis zum Ablegen. Ein Druck auf Power speichert geänderte Einstellungen automatisch im Flash."
        ),
        "s2_title": "2. Alle Tastenfunktionen nach Betriebsmodus",
        "s2_headers": ["Modus", "Tastenaktion", "Funktion"],
        "s2_rows": [
            ("Haupt / Standby", f"{k('CH / CLR')} kurz", f"Wechselt die 3 Presets {c('CH1 → CH2 → CH3')} oder quittiert einen Fehler."),
            ("Haupt / Standby", f"{k('−')} / {k('+')} kurz", f"Senkt oder erhöht die Zieltemperatur um <strong>5 °C</strong> ({c('100–450 °C')})."),
            ("Haupt / Standby", f"{k('−')} / {k('+')} lang", "Verstellt die Zieltemperatur schnell in <strong>25 °C</strong>-Schritten."),
            ("Haupt / Standby", f"{k('MODE / OK')} kurz", f"Schaltet zwischen Hauptansicht und Live-Temp/Power-{c('GRAPH')} um."),
            ("Haupt / Standby", f"{k('MODE / OK')} lang", "Speichert Einstellungen im Flash (schaltet Heizung <strong>nicht</strong> ab)."),
            ("Haupt / Standby", f"{k('MENU')} kurz", "Öffnet das <strong>Einstellungsmenü</strong> auf dem Display."),
            (f"Ständer ({c('PB5')})", "Ablegen / Abheben", f"Ablegen ({c('500 ms')}): Sleep / Standby + Auto-Off. Abheben ({c('80 ms')}): Aufheizen."),
            ("Einstellungsmenü", f"{k('−')} / {k('+')} kurz", "Scrollt durch die 17 Menüpunkte oder ändert den aktiven Wert."),
            ("Einstellungsmenü", f"{k('MODE / OK')} kurz", f"Schaltet Optionen um, öffnet/bestätigt Bearbeitung oder startet {c('Save to Flash')}."),
            ("Einstellungsmenü", f"{k('CH / CLR')} kurz", "Verlässt den Bearbeitungsmodus oder schließt das Einstellungsmenü."),
            ("Einstellungsmenü", f"{k('MENU')} kurz", "Schließt das Einstellungsmenü sofort von jedem Punkt aus."),
            ("Fehlerbildschirm", f"{k('CH / CLR')} kurz", f"Quittiert Fehler ({c('NO TIP!')}, {c('BAD TIP!')}); Spitzentausch löscht Spitzenfehler → {c('0 W')} Standby."),
        ],
        "s3_title": f"3. Einstellungsmenü (17 Optionen — Flash {c('0x0803F800')})",
        "s3_captions": [
            "Einstellungsmenü (6-zeilige Liste)",
            "Theme-Beispiel: Nordic Ice",
        ],
        "s3_headers": ["Menüpunkt", "Werte / Bereich", "Standard", "Beschreibung"],
        "s3_rows": [
            ("Sleep Temp", "OFF (0W), 50 .. 250 °C", "100 °C", "Ruhe-/Vorheiztemperatur, solange der Kolben im Ständer liegt."),
            ("Auto Stand", "ON / OFF", "ON", f"Automatische Ständererkennung via {c('PB5')} für Sleep/Standby."),
            ("Standby Screen", "ON / OFF", "ON", "Große Standby-Vollbildansicht im Sleep-/Standby-Modus."),
            ("Auto Off", "OFF, 5, 10, 15, 30, 60 min", "10 min", "Schaltet Leistung im Ständer komplett auf 0 W (Abheben weckt)."),
            ("Preset CH1 / 2 / 3", "100 .. 450 °C", "200/300/350 °C", "Die 3 Schnellwahl-Zieltemperaturen für die Hauptansicht."),
            ("Cal 150 / 250 / 350", "-50 .. +50 °C", "+0 °C", f"3-Punkt-Kalibrierung, getrennt für {c('F245')} und {c('F210')} gespeichert."),
            ("Backlight", "10 .. 100 %", "80 %", "Display-Hintergrundbeleuchtung in 10 %-Schritten."),
            ("UI Layout", "CLEAN / PRO", "CLEAN", f"{c('CLEAN')} (große Presets &amp; Watt) oder {c('PRO')} (Telemetrie + Kurve)."),
            ("Color Theme", "AURORA DARK, OLED BLACK, AMBER LAB, NORDIC ICE", "AURORA DARK", "Farbschema mit Live-Vorschau, dauerhaft im Flash gespeichert."),
            ("Sprache", "ENGLISH / DEUTSCH", "ENGLISH", "Display-Sprache mit Live-Umschaltung (im Flash gespeichert)."),
            ("Buzzer", "ON / OFF", "ON", "Tastentöne, Ready-Signal (100 ms) und Fehleralarme."),
            ("USB Stream", "ON / OFF", "OFF", f"Zyklischer USB-CDC {c('STAT')}-Telemetriestream (100 ms)."),
            ("Save to Flash", "[PRESS OK]", "—", f"Speichert alle Werte &amp; Kalibrierung dauerhaft in {c('0x0803F800')}."),
        ],
        "s4_title": "4. Sicherheitsfunktionen, Handstücke & Flashen",
        "s4_safety_title": "Automatische Schutzabschaltungen:",
        "s4_safety_items": [
            f"<strong>NO TIP!:</strong> Offenes Thermoelement ({c('ADC > 4000')}) + 1,5 s Alarmton.",
            f"<strong>BAD TIP! ({c('OVERCUR')}):</strong> 364 µs Überstromschutz ({c('10 A')} F245 / {c('15 A')} F210).",
            f"<strong>OVERLOAD / OVERTEMP:</strong> {c('> 5 A')} über 30 s oder Spitze {c('> 480 °C')} Abschaltung.",
            f"<strong>RUNAWAY / RAIL / WDT:</strong> 8 s Runaway-Schutz, {c('15–30 V')} Rail, 2 s Watchdog.",
        ],
        "s4_handle_title": "Handstücke & Spitzenwechsel-Sicherheit:",
        "s4_handle_items": [
            f"Erkennt <strong>F245</strong> (200 W) &amp; <strong>F210</strong> (max. 2,73 ms) per {c('PB6')} (1 s Beruhigung).",
            f"Spitze ziehen deaktiviert Heizung (<strong>0 W</strong>); Aktivierung erst nach Ständerkontakt.",
        ],
        "s4_img_caption": "Fehlerscreens: NO TIP! &amp; BAD TIP! (CH/CLR setzt zurück)",
        "s4_flash": (
            f"<strong>Firmware flashen, OpenDWS-200 Studio &amp; Zurück zur Stock-FW:</strong> "
            f"1. Netzschalter hinten ausschalten. 2. {k('MODE / OK')} ({c('PD2')}) gedrückt halten und per USB-C-Datenkabel mit dem PC "
            f"verbinden ({c('BOOTLOADER')}-Laufwerk erscheint). 3. {c('OpenDWS-200-Firmware-v*.bin')} (oder Stock {c('APP_DWS_200_V1.5_250922.bin')}) "
            f"auf {c('BOOTLOADER')} kopieren und neu starten. Der Stock-Bootloader ({c('0x08000000')}) bleibt unberührt. "
            f"Optional: <strong>OpenDWS-200 Studio</strong> (EN/DE/FR) per USB-CDC für Live-Plot, Kalibrierung &amp; 1-Klick-Flash."
        ),
    },
}


CSS = """
@page {
  size: A4;
  margin: 10mm 11mm;
}
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
body {
  font-family: "Segoe UI", Inter, Arial, sans-serif;
  color: #1e293b;
  font-size: 9pt;
  line-height: 1.32;
  background: #ffffff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
code {
  font-family: Consolas, "Courier New", monospace;
  font-size: 0.92em;
  background: #f1f5f9;
  border: 1px solid #cbd5e1;
  border-radius: 3px;
  padding: 0.5px 3.5px;
  color: #0f172a;
}
.hero-banner {
  background: linear-gradient(135deg, #0b1526 0%, #13233d 100%);
  border-radius: 10px;
  padding: 11px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 9px;
}
.hero-title {
  color: #38bdf8;
  font-size: 19pt;
  font-weight: 800;
  letter-spacing: -0.3px;
  line-height: 1.1;
}
.hero-sub {
  color: #cbd5e1;
  font-size: 8.8pt;
  margin-top: 3px;
}
.version-pill {
  background: #0284c7;
  color: #ffffff;
  font-size: 8.5pt;
  font-weight: 700;
  padding: 5px 12px;
  border-radius: 999px;
  white-space: nowrap;
}
.strip-4 {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 9px;
}
.shot-card {
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  padding: 4px;
  background: #f8fafc;
  text-align: center;
}
.shot-card img {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 4px;
  border: 1px solid #1e293b;
}
.shot-cap {
  font-size: 7.5pt;
  color: #334155;
  margin-top: 3px;
  font-weight: 600;
}
h2.sec {
  font-size: 11.2pt;
  font-weight: 700;
  color: #0f172a;
  border-bottom: 2px solid #0284c7;
  padding-bottom: 3px;
  margin: 0 0 8px 0;
}
.btn-panel {
  background: #0f1c30;
  border-radius: 8px;
  padding: 9px 10px;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 7px;
  margin-bottom: 8px;
}
.btn-box {
  background: #172742;
  border: 1px solid #334155;
  border-radius: 6px;
  padding: 6px 4px;
  text-align: center;
}
.btn-box.accent {
  background: #0c4a6e;
  border: 1.5px solid #38bdf8;
}
.btn-name {
  color: #38bdf8;
  font-size: 8.8pt;
  font-weight: 700;
}
.btn-box.accent .btn-name {
  color: #ffffff;
}
.btn-pin {
  color: #94a3b8;
  font-family: Consolas, monospace;
  font-size: 6.8pt;
  margin-top: 1px;
}
.btn-desc {
  color: #e2e8f0;
  font-size: 7.1pt;
  margin-top: 2px;
}
.callout-blue {
  background: #eff6ff;
  border-left: 3.5px solid #0284c7;
  border-radius: 4px;
  padding: 6px 9px;
  font-size: 7.9pt;
  color: #1e293b;
  margin-bottom: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 8px;
  font-size: 7.9pt;
}
th {
  background: #f1f5f9;
  color: #0f172a;
  font-weight: 700;
  text-align: left;
  padding: 4.5px 6px;
  border: 1px solid #cbd5e1;
}
td {
  padding: 3.1px 6px;
  border: 1px solid #cbd5e1;
  vertical-align: middle;
}
tr:nth-child(even) td {
  background: #f8fafc;
}
td.col-mode, td.col-item {
  font-weight: 700;
  color: #0f172a;
  white-space: nowrap;
}
td.col-def {
  font-family: Consolas, monospace;
  font-weight: 600;
  white-space: nowrap;
}
.key {
  display: inline-block;
  background: #0284c7;
  color: #ffffff;
  font-weight: 700;
  font-size: 7.4pt;
  padding: 1px 5px;
  border-radius: 4px;
  white-space: nowrap;
}
.page-break {
  page-break-before: always;
  break-before: page;
}
.strip-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  width: 62%;
  margin: 0 auto 7px auto;
}
.safety-grid {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 10px;
  margin-bottom: 9px;
}
.card-red {
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-left: 3.5px solid #dc2626;
  border-radius: 6px;
  padding: 7px 10px;
  margin-bottom: 7px;
}
.card-red h3 {
  color: #991b1b;
  font-size: 8.6pt;
  margin-bottom: 4px;
}
.card-blue {
  background: #f0f9ff;
  border: 1px solid #bae6fd;
  border-left: 3.5px solid #0284c7;
  border-radius: 6px;
  padding: 7px 10px;
}
.card-blue h3 {
  color: #075985;
  font-size: 8.6pt;
  margin-bottom: 4px;
}
.card-red ul, .card-blue ul {
  padding-left: 14px;
  font-size: 7.8pt;
  line-height: 1.32;
}
.card-red li, .card-blue li {
  margin-bottom: 2px;
}
.fault-shots {
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  padding: 6px;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.fault-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.fault-pair img {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 4px;
  border: 1px solid #1e293b;
}
.fault-cap {
  text-align: center;
  font-size: 7.5pt;
  font-weight: 600;
  color: #334155;
  margin-top: 5px;
}
"""


def build_html(cfg: dict, preview_only: bool = False) -> str:
    imgs = {
        "standby": load_b64_png("01_standby_f245.png"),
        "heating": load_b64_png("02_heating_f245.png"),
        "notip": load_b64_png("03_fault_protection.png"),
        "menu": load_b64_png("04_settings_menu.png"),
        "graph": load_b64_png("05_graph_temp_power.png"),
        "badtip": load_b64_png("06_bad_tip_fault.png"),
        "pro": load_b64_png("07_pro_layout_f245.png"),
        "nordic": load_b64_png("08_nordic_ice_theme.png"),
    }

    strip4_imgs = [imgs["standby"], imgs["heating"], imgs["pro"], imgs["graph"]]
    strip4_html = "\n".join(
        f'<div class="shot-card"><img src="{img}" alt=""><div class="shot-cap">{e(cap)}</div></div>'
        for img, cap in zip(strip4_imgs, cfg["strip_captions"])
    )

    btn_html = "\n".join(
        f'<div class="btn-box{" accent" if acc else ""}">'
        f'<div class="btn-name">{e(name)}</div>'
        f'<div class="btn-pin">{e(pin)}</div>'
        f'<div class="btn-desc">{e(desc)}</div>'
        f"</div>"
        for name, pin, desc, acc in cfg["buttons"]
    )

    s2_rows_html = "\n".join(
        f'<tr><td class="col-mode">{m}</td><td>{a}</td><td>{f}</td></tr>'
        for m, a, f in cfg["s2_rows"]
    )

    s3_rows_html = "\n".join(
        f'<tr><td class="col-item">{e(item)}</td><td><code>{e(rng)}</code></td>'
        f'<td class="col-def">{e(df)}</td><td>{desc}</td></tr>'
        for item, rng, df, desc in cfg["s3_rows"]
    )

    safety_lis = "\n".join(f"<li>{item}</li>" for item in cfg["s4_safety_items"])
    handle_lis = "\n".join(f"<li>{item}</li>" for item in cfg["s4_handle_items"])

    preview_css = ""
    if preview_only:
        preview_css = """
        body { padding: 20px 24px; width: 800px; height: 1100px; overflow: hidden; }
        .page-2 { display: none; }
        """

    return f"""<!DOCTYPE html>
<html lang="{e(cfg['lang'])}">
<head>
<meta charset="utf-8">
<title>{e(cfg['title'])}</title>
<style>
{CSS}
{preview_css}
</style>
</head>
<body>
  <div class="page-1">
    <div class="hero-banner">
      <div>
        <div class="hero-title">OpenDWS-200</div>
        <div class="hero-sub">{e(cfg['subtitle'])}</div>
      </div>
      <div class="version-pill">{e(VERSION_BADGE)}</div>
    </div>

    <div class="strip-4">
      {strip4_html}
    </div>

    <h2 class="sec">{e(cfg['s1_title'])}</h2>
    <div class="btn-panel">
      {btn_html}
    </div>
    <div class="callout-blue">{cfg['s1_callout']}</div>

    <h2 class="sec">{e(cfg['s2_title'])}</h2>
    <table>
      <thead>
        <tr>
          <th style="width:17%;">{e(cfg['s2_headers'][0])}</th>
          <th style="width:23%;">{e(cfg['s2_headers'][1])}</th>
          <th>{e(cfg['s2_headers'][2])}</th>
        </tr>
      </thead>
      <tbody>
        {s2_rows_html}
      </tbody>
    </table>
  </div>

  <div class="page-2 page-break">
    <h2 class="sec">{cfg['s3_title']}</h2>
    <div class="strip-2">
      <div class="shot-card"><img src="{imgs['menu']}" alt=""><div class="shot-cap">{e(cfg['s3_captions'][0])}</div></div>
      <div class="shot-card"><img src="{imgs['nordic']}" alt=""><div class="shot-cap">{e(cfg['s3_captions'][1])}</div></div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:20%;">{e(cfg['s3_headers'][0])}</th>
          <th style="width:28%;">{e(cfg['s3_headers'][1])}</th>
          <th style="width:15%;">{e(cfg['s3_headers'][2])}</th>
          <th>{e(cfg['s3_headers'][3])}</th>
        </tr>
      </thead>
      <tbody>
        {s3_rows_html}
      </tbody>
    </table>

    <h2 class="sec">{e(cfg['s4_title'])}</h2>
    <div class="safety-grid">
      <div>
        <div class="card-red">
          <h3>{e(cfg['s4_safety_title'])}</h3>
          <ul>{safety_lis}</ul>
        </div>
        <div class="card-blue">
          <h3>{e(cfg['s4_handle_title'])}</h3>
          <ul>{handle_lis}</ul>
        </div>
      </div>
      <div class="fault-shots">
        <div class="fault-pair">
          <img src="{imgs['notip']}" alt="">
          <img src="{imgs['badtip']}" alt="">
        </div>
        <div class="fault-cap">{cfg['s4_img_caption']}</div>
      </div>
    </div>

    <div class="callout-blue" style="margin-bottom:0;">{cfg['s4_flash']}</div>
  </div>
</body>
</html>
"""


def run_chrome(browser: Path, args: list[str]) -> None:
    cmd = [str(browser), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Browser failed ({res.returncode}): {res.stderr}\n{res.stdout}")


def main() -> int:
    browser = find_browser()
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for key, cfg in CONTENT.items():
            pdf_html = tmp_dir / f"manual_{key}.html"
            pdf_html.write_text(build_html(cfg, preview_only=False), encoding="utf-8")
            out_pdf = DOCS_DIR / cfg["out_pdf"]
            run_chrome(
                browser,
                [
                    "--no-pdf-header-footer",
                    f"--print-to-pdf={out_pdf}",
                    pdf_html.as_uri(),
                ],
            )
            print(f"Generated PDF: {out_pdf} ({out_pdf.stat().st_size} bytes)")

            prev_html = tmp_dir / f"preview_{key}.html"
            prev_html.write_text(build_html(cfg, preview_only=True), encoding="utf-8")
            raw_png = tmp_dir / f"raw_{key}.png"
            out_png = IMAGES_DIR / cfg["out_preview"]
            run_chrome(
                browser,
                [
                    "--window-size=800,1100",
                    "--hide-scrollbars",
                    f"--screenshot={raw_png}",
                    prev_html.as_uri(),
                ],
            )
            im = Image.open(raw_png).convert("RGB")
            if im.size != (800, 1100):
                im = im.resize((800, 1100), Image.Resampling.LANCZOS)
            im.save(out_png, optimize=True)
            print(f"Generated Preview: {out_png} ({im.size[0]}x{im.size[1]})")

    return 0


if __name__ == "__main__":
    sys.exit(main())
