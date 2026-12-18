#include "settings.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    opendws_settings_t s;
    settings_defaults(&s);
    assert(s.magic == SETTINGS_MAGIC);
    assert(s.version == SETTINGS_VERSION);
    assert(s.target_c == 300u);
    assert(s.presets_c[0] == 200u && s.presets_c[1] == 300u && s.presets_c[2] == 350u);
    assert(s.sleep_temp_c == 100u);
    assert(s.sleep_en == 1u);
    assert(s.standby_screen_en == 1u);
    assert(s.auto_off_min == 10u);
    assert(s.ui_theme == (uint8_t)UI_THEME_AURORA);
    assert(s.ui_layout == (uint8_t)UI_LAYOUT_CLEAN);
    assert(s.ui_lang == (uint8_t)UI_LANG_EN);
    assert(s.backlight_pct == 80u);
    assert(settings_validate(&s) == 1);

    /* Valid round-trip through raw buffer & simulated Flash save/load */
    s.target_c = 365u;
    s.sleep_en = 0u;
    s.sleep_temp_c = 180u;
    s.cal_f245_dc[0] = -150;
    s.cal_f245_dc[1] = -30;
    s.cal_f245_dc[2] = 90;
    s.cal_f210_dc[1] = 40;
    s.backlight_pct = 45u;
    s.stream_enabled = 1u;
    s.stream_interval_ms = 250u;
    s.standby_screen_en = 0u;
    s.auto_off_min = 15u;
    s.ui_theme = (uint8_t)UI_THEME_AMBER;
    s.ui_layout = (uint8_t)UI_LAYOUT_PRO;
    s.ui_lang = (uint8_t)UI_LANG_DE;
    settings_finalize(&s);
    assert(settings_validate(&s) == 1);

    opendws_settings_t loaded;
    assert(settings_load_from_buffer(&s, sizeof(s), &loaded) == 1);
    assert(loaded.target_c == 365u);
    assert(loaded.sleep_en == 0u);
    assert(loaded.sleep_temp_c == 180u);
    assert(loaded.cal_f245_dc[0] == -150 && loaded.cal_f245_dc[1] == -30 && loaded.cal_f245_dc[2] == 90);
    assert(loaded.cal_f210_dc[1] == 40);
    assert(loaded.backlight_pct == 45u);
    assert(loaded.stream_enabled == 1u);
    assert(loaded.stream_interval_ms == 250u);
    assert(loaded.standby_screen_en == 0u);
    assert(loaded.auto_off_min == 15u);
    assert(loaded.ui_theme == (uint8_t)UI_THEME_AMBER);
    assert(loaded.ui_layout == (uint8_t)UI_LAYOUT_PRO);
    assert(loaded.ui_lang == (uint8_t)UI_LANG_DE);

    assert(settings_save_flash(&s) == 1);
    assert(settings_matches_flash(&s) == 1);
    memset(&loaded, 0, sizeof(loaded));
    settings_load_safe(&loaded);
    assert(loaded.target_c == 365u);
    assert(loaded.cal_f245_dc[0] == -150 && loaded.cal_f245_dc[1] == -30 && loaded.cal_f245_dc[2] == 90);

    /* 0W sleep mode (sleep_temp_c == 0) must validate cleanly */
    s.sleep_temp_c = 0u;
    settings_finalize(&s);
    assert(settings_validate(&s) == 1 && s.sleep_temp_c == 0u);
    assert(settings_matches_flash(&s) == 0);

    /* Corrupted CRC must fall back to defaults */
    uint8_t raw[sizeof(s)];
    memcpy(raw, &s, sizeof(s));
    raw[6] ^= 0x55u;
    assert(settings_load_from_buffer(raw, sizeof(raw), &loaded) == 0);
    assert(loaded.target_c == 300u);
    assert(loaded.backlight_pct == 80u);
    assert(loaded.ui_lang == (uint8_t)UI_LANG_EN);

    /* Out-of-range ui_lang must fail validation */
    s.ui_lang = (uint8_t)UI_LANG_COUNT;
    s.crc32 = settings_crc32(&s, offsetof(opendws_settings_t, crc32));
    assert(settings_validate(&s) == 0);
    settings_finalize(&s);
    assert(s.ui_lang == (uint8_t)UI_LANG_EN);

    /* Foreign stock firmware data (0xFF / arbitrary bytes) must fall back to defaults */
    uint8_t stock_garbage[200];
    memset(stock_garbage, 0xFF, sizeof(stock_garbage));
    assert(settings_load_from_buffer(stock_garbage, sizeof(stock_garbage), &loaded) == 0);
    assert(settings_validate(&loaded) == 1);

    printf("test_settings: PASS\n");
    return 0;
}
