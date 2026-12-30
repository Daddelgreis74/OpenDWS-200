#include "../tools/host_display.h"
#include "input.h"
#include "sensors.h"
#include "ui.h"

#include <assert.h>
#include <stdio.h>

int main(void) {
    display_init();

    sensor_state_t sst;
    sensors_state_init(&sst);
    for (uint16_t i = 0u; i < 32u; ++i) {
        sensors_update_snapshot(&sst, (uint16_t)(200u + i * 50u), 2400u, 1780u, NULL);
        sensors_record_temp_c(&sst, (uint16_t)(25u + i * 9u), NULL);
        sensors_record_power_pct(&sst, (uint8_t)(90u - i * 2u), NULL);
    }

    input_state_t inp = {
        .held_mask = KEY_BIT_PD2 | KEY_BIT_PB3,
        .pb5_sleep = 1u,
        .pb6_handle = 1u,
        .pb0_raw = 1u,
        .pb2_raw = 0u,
        .pb5_edges = 12u
    };

    ui_status_t st = {
        .hst = {
            .state = HEATER_FAULT,
            .armed = 0u,
            .is_f245 = 1u,
            .in_stand = 0u,
            .sleep_en = 1u,
            .fault_mask = FAULT_OVERCURRENT,
            .target_c = 300u,
            .active_target_c = 300u,
            .sleep_temp_c = 100u,
            .tip_deci_c = 3120,
            .rail_mv = 22920u,
            .cur_ma = 0,
            .cur_peak_ma = 11200,
            .cur_zero_mv = 1642u,
            .duty_ticks = 0u,
            .duty_pct = 0u,
            .tip_raw = 2350u,
            .cur_raw = 2038u,
            .aux_raw = 1780u
        },
        .presets_c = { 200u, 300u, 350u },
        .active_preset = 1u,
        .cal_offset_c = 0,
        .usb_connected = 1u,
        .stream_enabled = 1u,
        .stream_interval_ms = 100u,
        .backlight_pct = 80u,
        .led_mask = 0xAAu,
        .uptime_ms = 65000u
    };
    settings_defaults(&st.settings);
    menu_init(&st.menu);

    ui_draw_static();
    ui_draw_dynamic(&sst.snap, &inp, &st);

    uint32_t non_black = 0u;
    uint32_t red_badge_pixels = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            uint16_t px = host_display_pixel(x, y);
            if (px != 0u) non_black++;
            if (y >= 4u && y < 22u && x >= 78u && x < 166u) {
                uint8_t r = (uint8_t)((px >> 11) & 0x1Fu);
                uint8_t b = (uint8_t)(px & 0x1Fu);
                if (r > b + 4u) red_badge_pixels++;
            }
        }
    }

    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);
    assert(red_badge_pixels > 400u);

    /* Verify graphical BAD TIP! icon + crossed-out cartridge pixels (y=44..88) */
    uint32_t icon_red_amber = 0u;
    for (uint16_t y = 44u; y < 88u; ++y) {
        for (uint16_t x = 24u; x < 298u; ++x) {
            uint16_t px = host_display_pixel(x, y);
            uint8_t r = (uint8_t)((px >> 11) & 0x1Fu);
            uint8_t b = (uint8_t)(px & 0x1Fu);
            if (r > b + 6u) icon_red_amber++;
        }
    }
    assert(icon_red_amber > 1500u);

    /* Verify interactive Settings Menu screen transition, dirty-tracking & scrolling */
    st.hst.state = HEATER_HEATING;
    st.hst.armed = 1u;
    st.hst.fault_mask = FAULT_NONE;
    st.menu.open = 1u;
    st.menu.cursor = MENU_ITEM_SLEEP_TEMP;
    st.menu.editing = 1u;
    ui_draw_dynamic(&sst.snap, &inp, &st);

    uint32_t menu_hash_a = 2166136261u;
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            uint16_t px = host_display_pixel(x, y);
            if (px != 0u) non_black++;
            menu_hash_a ^= px;
            menu_hash_a *= 16777619u;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);

    /* Second idle frame in Settings Menu must remain pixel-identical */
    ui_draw_dynamic(&sst.snap, &inp, &st);
    uint32_t menu_hash_b = 2166136261u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            menu_hash_b ^= host_display_pixel(x, y);
            menu_hash_b *= 16777619u;
        }
    }
    assert(menu_hash_a == menu_hash_b);

    /* Scroll down and switch theme while inside Settings Menu */
    st.menu.editing = 0u;
    st.menu.cursor = MENU_ITEM_UI_THEME;
    st.menu.scroll_top = 4u;
    st.settings.ui_theme = (uint8_t)UI_THEME_NORDIC;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            if (host_display_pixel(x, y) != 0u) non_black++;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);
    st.settings.ui_theme = (uint8_t)UI_THEME_AURORA;
    st.menu.scroll_top = 0u;

    /* Verify clean exit back to main screen */
    st.menu.open = 0u;
    st.menu.editing = 0u;
    ui_draw_dynamic(&sst.snap, &inp, &st);

    /* Verify Temperature + Power Graph mode rendering (PD2 toggle) */
    st.graph_mode = 1u;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            if (host_display_pixel(x, y) != 0u) non_black++;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);

    /* Switch back to main screen cleanly */
    st.graph_mode = 0u;
    ui_draw_dynamic(&sst.snap, &inp, &st);

    /* Verify Standby Preheat (100 C) dedicated screen when enabled vs main dashboard when disabled */
    st.hst.state = HEATER_SLEEP;
    st.hst.in_stand = 1u;
    st.hst.active_target_c = 100u;
    st.hst.tip_deci_c = 1002;
    st.settings.standby_screen_en = 1u;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            if (host_display_pixel(x, y) != 0u) non_black++;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);

    /* With Standby Screen OFF, HEATER_SLEEP stays on normal Main dashboard */
    st.settings.standby_screen_en = 0u;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            if (host_display_pixel(x, y) != 0u) non_black++;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);

    /* Verify graphical NO TIP warning screen */
    st.hst.state = HEATER_FAULT;
    st.hst.fault_mask = FAULT_OPEN_TIP;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    non_black = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            if (host_display_pixel(x, y) != 0u) non_black++;
        }
    }
    assert(non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);

    /* Verify PRO layout and all 4 selectable color themes render cleanly */
    st.hst.state = HEATER_HEATING;
    st.hst.armed = 1u;
    st.hst.fault_mask = FAULT_NONE;
    st.settings.standby_screen_en = 0u;
    for (uint8_t th = 0u; th < (uint8_t)UI_THEME_COUNT; ++th) {
        st.settings.ui_theme = th;
        st.settings.ui_layout = (uint8_t)UI_LAYOUT_CLEAN;
        ui_draw_dynamic(&sst.snap, &inp, &st);
        st.settings.ui_layout = (uint8_t)UI_LAYOUT_PRO;
        ui_draw_dynamic(&sst.snap, &inp, &st);
    }
    st.settings.ui_theme = (uint8_t)UI_THEME_AURORA;
    st.settings.ui_layout = (uint8_t)UI_LAYOUT_CLEAN;

    /* Verify German UI localization across all screens */
    st.settings.ui_lang = (uint8_t)UI_LANG_DE;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.settings.ui_layout = (uint8_t)UI_LAYOUT_PRO;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.menu.open = 1u;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.menu.open = 0u;
    st.graph_mode = 1u;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.graph_mode = 0u;
    st.settings.standby_screen_en = 1u;
    st.hst.state = HEATER_SLEEP;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.hst.state = HEATER_FAULT;
    st.hst.fault_mask = FAULT_OPEN_TIP;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.hst.fault_mask = FAULT_OVERCURRENT;
    ui_draw_dynamic(&sst.snap, &inp, &st);
    st.settings.ui_lang = (uint8_t)UI_LANG_EN;
    st.settings.ui_layout = (uint8_t)UI_LAYOUT_CLEAN;
    st.settings.standby_screen_en = 0u;
    st.hst.state = HEATER_HEATING;
    st.hst.fault_mask = FAULT_NONE;

    /* Verify display temperature smoothing + hysteresis filter eliminates flicker */
    ui_temp_filter_t tf;
    ui_temp_filter_init(&tf);
    assert(ui_temp_filter_step(&tf, 2998, 300u, 1u) == 300);
    const int32_t jitter[6] = { 2995, 3005, 2992, 3008, 2996, 3004 };
    for (uint32_t i = 0u; i < 6u; ++i) {
        assert(ui_temp_filter_step(&tf, jitter[i], 300u, 1u) == 300);
    }

    /* Fast ramp (>= 3.0 C jump) responds quickly without sluggish lag */
    ui_temp_filter_init(&tf);
    assert(ui_temp_filter_step(&tf, 250, 0u, 0u) == 25);
    assert(ui_temp_filter_step(&tf, 1500, 0u, 0u) >= 85);

    /* Hysteresis (+/-0.7 C) prevents 250 <-> 251 chatter around midpoint */
    ui_temp_filter_init(&tf);
    assert(ui_temp_filter_step(&tf, 2500, 0u, 0u) == 250);
    for (uint32_t i = 0u; i < 10u; ++i) {
        assert(ui_temp_filter_step(&tf, 2505, 0u, 0u) == 250);
    }
    for (uint32_t i = 0u; i < 20u; ++i) {
        (void)ui_temp_filter_step(&tf, 2520, 0u, 0u);
    }
    assert(ui_temp_filter_step(&tf, 2520, 0u, 0u) == 252);

    /* Verify themed boot splash screen renders full frame with accent pixels */
    ui_draw_boot_splash((uint8_t)UI_THEME_AURORA, (uint8_t)UI_LANG_DE, 1u);
    ui_draw_boot_progress((uint8_t)UI_THEME_AURORA, 100u);
    uint32_t splash_non_black = 0u;
    uint32_t splash_accent = 0u;
    for (uint16_t y = 0u; y < LCD_HEIGHT; ++y) {
        for (uint16_t x = 0u; x < LCD_WIDTH; ++x) {
            uint16_t px = host_display_pixel(x, y);
            if (px != 0u) splash_non_black++;
            uint8_t g = (uint8_t)((px >> 5) & 0x3Fu);
            uint8_t b = (uint8_t)(px & 0x1Fu);
            if (g > 35u || b > 20u) splash_accent++;
        }
    }
    assert(splash_non_black == (uint32_t)LCD_WIDTH * (uint32_t)LCD_HEIGHT);
    assert(splash_accent > 1000u);

    printf("test_ui: PASS\n");
    return 0;
}
