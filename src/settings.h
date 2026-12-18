#pragma once

#include <stddef.h>
#include <stdint.h>

#define SETTINGS_MAGIC   0x5357444Fu /* "ODWS" */
#define SETTINGS_VERSION 6u

typedef enum {
    UI_THEME_AURORA = 0,
    UI_THEME_OLED   = 1,
    UI_THEME_AMBER  = 2,
    UI_THEME_NORDIC = 3,
    UI_THEME_COUNT  = 4
} ui_theme_t;

typedef enum {
    UI_LAYOUT_CLEAN = 0,
    UI_LAYOUT_PRO   = 1,
    UI_LAYOUT_COUNT = 2
} ui_layout_t;

typedef enum {
    UI_LANG_EN    = 0,
    UI_LANG_DE    = 1,
    UI_LANG_COUNT = 2
} ui_lang_t;

typedef struct {
    uint32_t magic;
    uint16_t version;
    uint16_t target_c;
    uint16_t presets_c[3];
    uint16_t sleep_temp_c;
    int16_t  cal_f245_dc[3]; /* 150 C, 250 C, 350 C offsets in deci-C */
    int16_t  cal_f210_dc[3]; /* 150 C, 250 C, 350 C offsets in deci-C */
    uint16_t stream_interval_ms;
    uint8_t  sleep_en;
    uint8_t  backlight_pct;
    uint8_t  buzzer_en;
    uint8_t  led_test_mask;
    uint8_t  stream_enabled;
    uint8_t  standby_screen_en;
    uint8_t  auto_off_min;
    uint8_t  ui_theme;
    uint8_t  ui_layout;
    uint8_t  ui_lang;
    uint32_t crc32;
} opendws_settings_t;

uint32_t settings_crc32(const void *data, size_t len);
void settings_defaults(opendws_settings_t *out);
void settings_finalize(opendws_settings_t *s);
int settings_validate(const opendws_settings_t *s);
int settings_load_from_buffer(const void *buf, size_t len, opendws_settings_t *out);
void settings_load_safe(opendws_settings_t *out);
int settings_matches_flash(const opendws_settings_t *s);
int settings_save_flash(const opendws_settings_t *s);
