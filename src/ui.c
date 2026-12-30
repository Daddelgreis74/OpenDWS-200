#include "ui.h"

#include "app_config.h"
#include "fmt.h"
#include "font_aa.h"
#include "gfx.h"
#include "icons_aa.h"

typedef struct {
    uint16_t bg;
    uint16_t card;
    uint16_t card2;
    uint16_t border;
    uint16_t text;
    uint16_t muted;
    uint16_t cyan;
    uint16_t cyan_bg;
    uint16_t emerald;
    uint16_t emerald_bg;
    uint16_t amber;
    uint16_t amber_bg;
    uint16_t orange;
    uint16_t orange_bg;
    uint16_t red;
    uint16_t red_bg;
    uint16_t well;
    uint16_t dim_seg;
    uint16_t btn_bg;
} ui_palette_t;

static const ui_palette_t g_palettes[UI_THEME_COUNT] = {
    /* UI_THEME_AURORA (default dark slate + cyan) */
    {
        .bg         = RGB565(11, 16, 27),
        .card       = RGB565(20, 29, 46),
        .card2      = RGB565(16, 24, 38),
        .border     = RGB565(35, 51, 78),
        .text       = RGB565(241, 245, 249),
        .muted      = RGB565(122, 140, 165),
        .cyan       = RGB565(0, 229, 255),
        .cyan_bg    = RGB565(10, 51, 66),
        .emerald    = RGB565(16, 185, 129),
        .emerald_bg = RGB565(12, 51, 38),
        .amber      = RGB565(245, 158, 11),
        .amber_bg   = RGB565(64, 41, 8),
        .orange     = RGB565(249, 115, 22),
        .orange_bg  = RGB565(68, 28, 10),
        .red        = RGB565(239, 68, 68),
        .red_bg     = RGB565(69, 20, 26),
        .well       = RGB565(12, 19, 32),
        .dim_seg    = RGB565(24, 35, 54),
        .btn_bg     = RGB565(22, 32, 50)
    },
    /* UI_THEME_OLED (pure black + max contrast) */
    {
        .bg         = RGB565(0, 0, 0),
        .card       = RGB565(14, 16, 22),
        .card2      = RGB565(10, 12, 16),
        .border     = RGB565(38, 44, 58),
        .text       = RGB565(255, 255, 255),
        .muted      = RGB565(132, 142, 160),
        .cyan       = RGB565(0, 238, 255),
        .cyan_bg    = RGB565(6, 44, 54),
        .emerald    = RGB565(22, 214, 146),
        .emerald_bg = RGB565(8, 46, 32),
        .amber      = RGB565(255, 176, 20),
        .amber_bg   = RGB565(56, 36, 6),
        .orange     = RGB565(255, 120, 24),
        .orange_bg  = RGB565(60, 24, 8),
        .red        = RGB565(255, 72, 72),
        .red_bg     = RGB565(62, 14, 18),
        .well       = RGB565(5, 7, 10),
        .dim_seg    = RGB565(22, 26, 34),
        .btn_bg     = RGB565(16, 19, 26)
    },
    /* UI_THEME_AMBER (classic warm lab instrument) */
    {
        .bg         = RGB565(18, 13, 8),
        .card       = RGB565(31, 23, 14),
        .card2      = RGB565(24, 18, 11),
        .border     = RGB565(68, 50, 28),
        .text       = RGB565(255, 236, 204),
        .muted      = RGB565(168, 136, 98),
        .cyan       = RGB565(255, 196, 64),
        .cyan_bg    = RGB565(62, 42, 10),
        .emerald    = RGB565(163, 230, 53),
        .emerald_bg = RGB565(38, 52, 12),
        .amber      = RGB565(255, 176, 0),
        .amber_bg   = RGB565(66, 44, 6),
        .orange     = RGB565(255, 118, 24),
        .orange_bg  = RGB565(72, 28, 8),
        .red        = RGB565(248, 82, 68),
        .red_bg     = RGB565(70, 20, 18),
        .well       = RGB565(14, 10, 6),
        .dim_seg    = RGB565(42, 31, 18),
        .btn_bg     = RGB565(34, 25, 15)
    },
    /* UI_THEME_NORDIC (bright daylight workbench) */
    {
        .bg         = RGB565(235, 240, 247),
        .card       = RGB565(252, 254, 255),
        .card2      = RGB565(243, 247, 252),
        .border     = RGB565(196, 209, 226),
        .text       = RGB565(18, 28, 45),
        .muted      = RGB565(96, 114, 138),
        .cyan       = RGB565(0, 136, 194),
        .cyan_bg    = RGB565(218, 242, 252),
        .emerald    = RGB565(10, 148, 96),
        .emerald_bg = RGB565(214, 247, 234),
        .amber      = RGB565(196, 114, 0),
        .amber_bg   = RGB565(254, 240, 210),
        .orange     = RGB565(218, 84, 12),
        .orange_bg  = RGB565(254, 232, 218),
        .red        = RGB565(208, 42, 42),
        .red_bg     = RGB565(254, 226, 226),
        .well       = RGB565(222, 230, 240),
        .dim_seg    = RGB565(204, 214, 228),
        .btn_bg     = RGB565(248, 251, 255)
    }
};

/* 0 = MAIN, 1 = MENU, 2 = GRAPH, 3 = NO TIP, 4 = STANDBY, 5 = BAD TIP */
static uint8_t g_rendered_screen_mode = 0xFFu;
static uint8_t g_rendered_theme = 0xFFu;
static uint8_t g_rendered_layout = 0xFFu;
static uint8_t g_rendered_lang = 0xFFu;
static uint8_t g_rendered_preset_idx = 0xFEu;
static uint16_t g_rendered_presets[3] = { 0u, 0u, 0u };

static const char *tr(uint8_t lang, const char *en, const char *de) {
    return (lang == (uint8_t)UI_LANG_DE) ? de : en;
}

/* Menu dirty-tracking: rows / header / scrollbar only re-blit when content changes */
static uint32_t g_menu_row_sig[MENU_VISIBLE_ROWS];
static uint32_t g_menu_hdr_sig = 0u;
static uint32_t g_menu_btn_sig = 0u;
static uint16_t g_menu_thumb_y = 0xFFFFu;

static uint32_t sig_mix(uint32_t h, uint32_t v) {
    h ^= v;
    h *= 16777619u;
    return h;
}

static uint32_t sig_str(uint32_t h, const char *s) {
    if (s == NULL) return sig_mix(h, 0u);
    while (*s != '\0') {
        h = sig_mix(h, (uint8_t)*s);
        s++;
    }
    return sig_mix(h, 0xFFu);
}

static void menu_invalidate_cache(void) {
    for (uint32_t i = 0u; i < MENU_VISIBLE_ROWS; ++i) {
        g_menu_row_sig[i] = 0u;
    }
    g_menu_hdr_sig = 0u;
    g_menu_btn_sig = 0u;
    g_menu_thumb_y = 0xFFFFu;
}

#define FAULT_BAD_TIP_MASK (FAULT_OVERCURRENT | FAULT_OVERLOAD | FAULT_OVERTEMP | FAULT_RUNAWAY)

static const ui_palette_t *pick_palette(uint8_t theme_id) {
    if (theme_id >= (uint8_t)UI_THEME_COUNT) {
        theme_id = (uint8_t)UI_THEME_AURORA;
    }
    return &g_palettes[theme_id];
}

static int32_t abs_i32(int32_t v) {
    return (v < 0) ? -v : v;
}

void ui_temp_filter_init(ui_temp_filter_t *f) {
    if (f == NULL) return;
    f->filtered_dc = 0;
    f->shown_c = 0;
    f->initialized = 0u;
}

int16_t ui_temp_filter_step(
    ui_temp_filter_t *f,
    int32_t raw_deci_c,
    uint16_t active_target_c,
    uint8_t settled_mode
) {
    if (raw_deci_c < 0) raw_deci_c = 0;
    int16_t rounded = (int16_t)((raw_deci_c + 5) / 10);
    if (f == NULL) return rounded;

    if (f->initialized == 0u) {
        f->filtered_dc = raw_deci_c;
        f->shown_c = rounded;
        f->initialized = 1u;
    } else if (abs_i32(raw_deci_c - f->filtered_dc) >= 30) {
        f->filtered_dc = (f->filtered_dc + raw_deci_c) / 2;
    } else {
        f->filtered_dc = (f->filtered_dc * 5 + raw_deci_c + 3) / 6;
    }

    if (settled_mode != 0u && active_target_c > 0u &&
        abs_i32(f->filtered_dc - (int32_t)active_target_c * 10) <= 10) {
        f->shown_c = (int16_t)active_target_c;
    } else if (abs_i32(f->filtered_dc - (int32_t)f->shown_c * 10) >= 7) {
        f->shown_c = (int16_t)((f->filtered_dc + 5) / 10);
    }

    if (f->shown_c < 0) {
        f->shown_c = 0;
    } else if (f->shown_c > 999) {
        f->shown_c = 999;
    }
    return f->shown_c;
}

static int16_t ui_display_temp_c(const ui_status_t *st) {
    if (st->display_temp_c > 0) {
        return st->display_temp_c;
    }
    int32_t dc = st->hst.tip_deci_c;
    if (dc < 0) dc = 0;
    int32_t c = (dc + 5) / 10;
    if (c > 999) c = 999;
    return (int16_t)c;
}

static uint16_t compute_watts(const heater_status_t *h) {
    int32_t ma = h->cur_ma;
    if (ma < 0) ma = 0;
    uint32_t w = ((uint32_t)h->rail_mv * (uint32_t)ma + 500000u) / 1000000u;
    if (w > 999u) w = 999u;
    return (uint16_t)w;
}

static size_t append_fixed_1(char *buf, size_t pos, size_t cap, int32_t deci, uint8_t whole_w) {
    if (deci < 0) deci = 0;
    uint32_t whole = (uint32_t)deci / 10u;
    uint32_t frac = (uint32_t)deci % 10u;
    char tmp[16];
    fmt_uint_pad(tmp, sizeof(tmp), whole, whole_w, ' ');
    pos = fmt_append_str(buf, pos, cap, tmp);
    pos = fmt_append_str(buf, pos, cap, ".");
    fmt_uint_pad(tmp, sizeof(tmp), frac, 1u, '0');
    return fmt_append_str(buf, pos, cap, tmp);
}

static size_t append_ma_as_amps(char *buf, size_t pos, size_t cap, int32_t ma, uint8_t show_sign) {
    char tmp[8];
    if (ma < 0) {
        pos = fmt_append_str(buf, pos, cap, "-");
        ma = -ma;
    } else if (show_sign != 0u) {
        pos = fmt_append_str(buf, pos, cap, "+");
    }
    uint32_t uma = (uint32_t)ma;
    uint32_t amps = uma / 1000u;
    uint32_t c_amps = (uma % 1000u) / 10u;
    fmt_uint_pad(tmp, sizeof(tmp), amps, 1u, '0');
    pos = fmt_append_str(buf, pos, cap, tmp);
    pos = fmt_append_str(buf, pos, cap, ".");
    fmt_uint_pad(tmp, sizeof(tmp), c_amps, 2u, '0');
    return fmt_append_str(buf, pos, cap, tmp);
}

static void pick_state_style(
    const ui_palette_t *p,
    const heater_status_t *h,
    uint8_t lang,
    const char **label,
    uint16_t *fg,
    uint16_t *bg,
    icon_id_t *icon
) {
    if (h->state == HEATER_FAULT || (h->fault_mask & (uint16_t)~FAULT_SETTLING) != 0u) {
        *label = heater_fault_name(h->fault_mask);
        *fg = p->red;
        *bg = p->red_bg;
        *icon = ICON_ALERT_12;
        return;
    }
    if (h->state == HEATER_HEATING) {
        int32_t diff = (int32_t)h->active_target_c * 10 - h->tip_deci_c;
        if (diff >= -30 && diff <= 30) {
            *label = tr(lang, "READY", "BEREIT");
            *fg = p->emerald;
            *bg = p->emerald_bg;
            *icon = ICON_CHECK_12;
        } else {
            *label = tr(lang, "HEATING", "HEIZEN");
            *fg = p->orange;
            *bg = p->orange_bg;
            *icon = ICON_FLAME_12;
        }
        return;
    }
    if (h->state == HEATER_SLEEP) {
        *label = tr(lang, "SLEEP", "SCHLAF");
        *fg = p->cyan;
        *bg = p->cyan_bg;
        *icon = ICON_NONE;
        return;
    }
    if (h->state == HEATER_PROBE) {
        *label = tr(lang, "PROBE", "PR" FONT_UE_UP "FEN");
        *fg = p->cyan;
        *bg = p->cyan_bg;
        *icon = ICON_NONE;
        return;
    }
    *label = "STANDBY";
    *fg = p->amber;
    *bg = p->amber_bg;
    *icon = ICON_NONE;
}

static uint16_t pick_temp_color(const ui_palette_t *p, const heater_status_t *h, uint16_t st_fg) {
    if (h->state == HEATER_FAULT || (h->fault_mask & FAULT_OVERTEMP) != 0u) {
        return p->red;
    }
    if (h->state == HEATER_HEATING) {
        return st_fg;
    }
    if (h->state == HEATER_SLEEP) {
        return p->cyan;
    }
    return p->text;
}

static void draw_header_bar_static(const ui_palette_t *p, const char *title, icon_id_t title_icon) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, 28u, p->card);
    gfx_draw_hline(0u, 28u, LCD_WIDTH, p->border);
    if (title_icon != ICON_NONE) {
        gfx_draw_icon(8u, 6u, title_icon, p->cyan, p->card);
        gfx_draw_text_box(28u, 6u, 68u, 16u, title, p->text, p->card, FONT_ID_UI, GFX_ALIGN_LEFT);
    } else {
        gfx_draw_text_box(8u, 6u, 62u, 16u, title, p->text, p->card, FONT_ID_UI, GFX_ALIGN_LEFT);
    }
}

static void draw_bottom_bar_static(const ui_palette_t *p) {
    gfx_draw_hline(0u, 212u, LCD_WIDTH, p->border);
    gfx_fill_rect(0u, 213u, LCD_WIDTH, 27u, p->bg);
}

static void draw_main_header_badges(
    const ui_palette_t *p,
    const ui_status_t *st,
    const char *st_label,
    uint16_t st_fg,
    uint16_t st_bg,
    icon_id_t st_icon
) {
    const heater_status_t *h = &st->hst;
    if (st->power_off_pending != 0u) {
        gfx_draw_pill(72u, 5u, 92u, 18u, 9u, ICON_ALERT_12, tr(st->settings.ui_lang, "POWER OFF", "AUSSCHALTEN"), p->red, p->red_bg, p->red, p->card, FONT_ID_TINY);
    } else {
        gfx_draw_pill(72u, 5u, 92u, 18u, 9u, st_icon, st_label, st_fg, st_bg, st_fg, p->card, FONT_ID_TINY);
    }

    if (st->usb_connected) {
        gfx_draw_pill(170u, 5u, 58u, 18u, 9u, ICON_USB_12, "USB", p->emerald, p->emerald_bg, p->emerald, p->card, FONT_ID_TINY);
    } else {
        gfx_draw_pill(170u, 5u, 58u, 18u, 9u, ICON_USB_12, "USB", p->muted, p->bg, p->border, p->card, FONT_ID_TINY);
    }

    uint16_t hc = h->is_f245 ? p->cyan : p->amber;
    uint16_t hbg = h->is_f245 ? p->cyan_bg : p->amber_bg;
    gfx_draw_pill(234u, 5u, 78u, 18u, 9u, ICON_IRON_12, h->is_f245 ? "F245" : "F210", hc, hbg, hc, p->card, FONT_ID_TINY);
}

static void draw_bottom_buttons(
    const ui_palette_t *p,
    const input_state_t *inp,
    const char *const lbls[5],
    uint8_t accent_idx,
    uint16_t acc_fg,
    uint16_t acc_bg
) {
    static const uint16_t btn_x[5] = { 5u, 68u, 131u, 194u, 257u };
    static const uint8_t  btn_bit[5] = { KEY_BIT_PC11, KEY_BIT_PC12, KEY_BIT_PD2, KEY_BIT_PB3, KEY_BIT_PB4 };

    for (uint32_t i = 0u; i < 5u; ++i) {
        uint8_t held = (inp->held_mask & btn_bit[i]) != 0u;
        uint16_t fg = held ? p->cyan : p->text;
        uint16_t bg = held ? p->cyan_bg : p->btn_bg;
        uint16_t bd = held ? p->cyan : p->border;
        if (!held && accent_idx == i) {
            fg = acc_fg;
            bg = acc_bg;
            bd = acc_fg;
        }
        gfx_draw_pill(btn_x[i], 216u, 58u, 21u, 5u, ICON_NONE, lbls[i], fg, bg, bd, p->bg, FONT_ID_TINY);
    }
}

/* ==================== STATIC SCREEN FRAMES ==================== */

static void ui_draw_main_clean_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, "OpenDWS", ICON_NONE);

    /* Hero Card */
    gfx_draw_round_rect(8u, 34u, 304u, 113u, 8u, p->card, p->border, p->bg, 1u);
    /* Right info wells inside Hero Card */
    gfx_draw_round_rect(186u, 42u, 118u, 31u, 6u, p->card2, p->border, p->card, 1u);
    gfx_draw_text_box(194u, 44u, 56u, 12u, tr(lang, "SETPOINT", "SOLLWERT"), p->muted, p->card2, FONT_ID_TINY, GFX_ALIGN_LEFT);

    gfx_draw_round_rect(186u, 77u, 118u, 31u, 6u, p->card2, p->border, p->card, 1u);
    gfx_draw_text_box(194u, 79u, 56u, 12u, tr(lang, "OUTPUT", "AUSGANG"), p->muted, p->card2, FONT_ID_TINY, GFX_ALIGN_LEFT);

    gfx_draw_text_box(25u, 114u, 60u, 12u, tr(lang, "POWER", "LEISTUNG"), p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    draw_bottom_bar_static(p);
    g_rendered_preset_idx = 0xFEu; /* Force preset cards render */
}

static void ui_draw_main_pro_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, "OpenDWS", ICON_NONE);

    /* Hero Card */
    gfx_draw_round_rect(8u, 34u, 304u, 99u, 8u, p->card, p->border, p->bg, 1u);
    gfx_draw_vline(184u, 42u, 82u, p->border);

    /* Bottom-left Sparkline Card */
    gfx_draw_round_rect(8u, 138u, 167u, 69u, 7u, p->card, p->border, p->bg, 1u);
    gfx_draw_text_box(16u, 141u, 92u, 12u, tr(lang, "TEMP CURVE", "TEMP-KURVE"), p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    gfx_draw_rect(14u, 155u, 154u, 46u, p->border);

    /* Bottom-right Presets Card */
    gfx_draw_round_rect(180u, 138u, 132u, 69u, 7u, p->card, p->border, p->bg, 1u);
    gfx_draw_text_box(188u, 141u, 68u, 12u, tr(lang, "PRESETS", "SPEICHER"), p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    draw_bottom_bar_static(p);
    g_rendered_preset_idx = 0xFEu;
}

static void ui_draw_menu_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, tr(lang, "SETTINGS", "MEN" FONT_UE_UP), ICON_GEAR_16);
    gfx_draw_round_rect(8u, 34u, 304u, 173u, 8u, p->card, p->border, p->bg, 1u);
    draw_bottom_bar_static(p);
    menu_invalidate_cache();
}

static void ui_draw_graph_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, "OpenDWS", ICON_NONE);

    /* Compact top telemetry card */
    gfx_draw_round_rect(8u, 33u, 304u, 34u, 7u, p->card, p->border, p->bg, 1u);

    /* Dual-Graph Card */
    gfx_draw_round_rect(8u, 71u, 304u, 137u, 8u, p->card, p->border, p->bg, 1u);
    gfx_draw_icon(15u, 75u, ICON_CHART_12, p->cyan, p->card);
    gfx_draw_text_box(31u, 75u, 54u, 12u, "TEMP " FONT_DEG_CHAR "C", p->cyan, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    gfx_draw_text_box(236u, 75u, 66u, 12u, tr(lang, "POWER %", "LEIST. %"), p->amber, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    /* Plot border (248x106 plot area inside) */
    gfx_draw_rect(34u, 91u, 250u, 108u, p->border);

    /* Y-Axis labels */
    gfx_draw_text_box(11u, 91u, 22u, 12u, "480", p->cyan, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);
    gfx_draw_text_box(11u, 140u, 22u, 12u, "240", p->cyan, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);
    gfx_draw_text_box(11u, 187u, 22u, 12u, "0", p->cyan, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    gfx_draw_text_box(286u, 91u, 23u, 12u, "100", p->amber, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    gfx_draw_text_box(286u, 140u, 23u, 12u, "50", p->amber, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    gfx_draw_text_box(286u, 187u, 23u, 12u, "0%", p->amber, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    draw_bottom_bar_static(p);
}

static void ui_draw_standby_static(const ui_palette_t *p) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    gfx_draw_round_rect(8u, 8u, 304u, 199u, 10u, p->card, p->cyan, p->bg, 2u);
    gfx_draw_hline(20u, 42u, 280u, p->border);
    draw_bottom_bar_static(p);
}

static void ui_draw_notip_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, "OpenDWS", ICON_NONE);

    gfx_draw_round_rect(8u, 34u, 304u, 173u, 10u, p->red_bg, p->red, p->bg, 2u);

    /* Left warning icon badge */
    gfx_draw_round_rect(22u, 46u, 46u, 46u, 10u, p->amber_bg, p->amber, p->red_bg, 1u);
    gfx_draw_icon(29u, 53u, ICON_ALERT_32, p->amber, p->amber_bg);

    /* Title */
    gfx_draw_text_box(78u, 46u, 158u, 28u, tr(lang, "NO TIP!", "KEIN TIP!"), p->red, p->red_bg, FONT_ID_TITLE, GFX_ALIGN_LEFT);
    gfx_draw_text_box(78u, 74u, 158u, 16u, tr(lang, "CARTRIDGE MISSING", "KEINE SPITZE!"), p->text, p->red_bg, FONT_ID_UI, GFX_ALIGN_LEFT);

    /* Right disconnected cartridge icon badge */
    gfx_draw_round_rect(244u, 46u, 54u, 46u, 10u, p->card, p->red, p->red_bg, 1u);
    gfx_draw_icon(253u, 53u, ICON_NO_TIP_36, p->amber, p->card);

    gfx_draw_hline(22u, 104u, 276u, p->red);

    /* Static diagnostic chip frames + captions (values updated flicker-free in dynamic) */
    static const uint16_t cx[3] = { 22u, 116u, 210u };
    const char *const titles_en[3] = { "RAIL", "TC ADC", "ALARM" };
    const char *const titles_de[3] = { "SPANNUNG", "TC ADC", "ALARM" };
    const char *const *titles = (lang == (uint8_t)UI_LANG_DE) ? titles_de : titles_en;
    for (uint32_t i = 0u; i < 3u; ++i) {
        gfx_draw_round_rect(cx[i], 114u, 88u, 38u, 6u, p->card, p->border, p->red_bg, 1u);
        gfx_draw_text_box(cx[i], 117u, 88u, 12u, titles[i], p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    }

    gfx_draw_pill(22u, 162u, 276u, 30u, 15u, ICON_ALERT_12, tr(lang, "INSERT CARTRIDGE INTO HANDLE", "SPITZE IN HANDST" FONT_UE_UP "CK EINSETZEN"), p->amber, p->amber_bg, p->amber, p->red_bg, FONT_ID_TINY);

    draw_bottom_bar_static(p);
}

static void ui_draw_badtip_static(const ui_palette_t *p, uint8_t lang) {
    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    draw_header_bar_static(p, "OpenDWS", ICON_NONE);

    gfx_draw_round_rect(8u, 34u, 304u, 173u, 10u, p->red_bg, p->red, p->bg, 2u);

    /* Left lightning bolt icon badge */
    gfx_draw_round_rect(22u, 46u, 46u, 46u, 10u, p->amber_bg, p->amber, p->red_bg, 1u);
    gfx_draw_icon(29u, 53u, ICON_BOLT_32, p->amber, p->amber_bg);

    /* Title */
    gfx_draw_text_box(78u, 46u, 158u, 28u, tr(lang, "BAD TIP!", "DEFEKT!"), p->red, p->red_bg, FONT_ID_TITLE, GFX_ALIGN_LEFT);

    /* Right broken soldering tip icon badge */
    gfx_draw_round_rect(244u, 46u, 54u, 46u, 10u, p->card, p->red, p->red_bg, 1u);
    gfx_draw_icon(253u, 53u, ICON_BROKEN_TIP_36, p->amber, p->card);

    gfx_draw_hline(22u, 104u, 276u, p->red);

    /* Static diagnostic chip frames + captions */
    static const uint16_t cx[3] = { 22u, 116u, 210u };
    const char *const titles_en[3] = { "TEMP", "PEAK", "RAIL" };
    const char *const titles_de[3] = { "TEMP", "SPITZE", "RAIL" };
    const char *const *titles = (lang == (uint8_t)UI_LANG_DE) ? titles_de : titles_en;
    for (uint32_t i = 0u; i < 3u; ++i) {
        gfx_draw_round_rect(cx[i], 114u, 88u, 38u, 6u, p->card, p->border, p->red_bg, 1u);
        gfx_draw_text_box(cx[i], 117u, 88u, 12u, titles[i], p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    }

    gfx_draw_pill(22u, 162u, 276u, 30u, 15u, ICON_ALERT_12, tr(lang, "REPLACE TIP TO RESET  |  OR CLR", "SPITZE TAUSCHEN  |  ODER CLR"), p->amber, p->amber_bg, p->amber, p->red_bg, FONT_ID_TINY);

    draw_bottom_bar_static(p);
}

void ui_draw_static(void) {
    const ui_palette_t *p = pick_palette((uint8_t)UI_THEME_AURORA);
    g_rendered_screen_mode = 0u;
    g_rendered_theme = (uint8_t)UI_THEME_AURORA;
    g_rendered_layout = (uint8_t)UI_LAYOUT_CLEAN;
    g_rendered_lang = (uint8_t)UI_LANG_EN;
    ui_draw_main_clean_static(p, (uint8_t)UI_LANG_EN);
}

/* ==================== DYNAMIC SCREEN UPDATERS ==================== */

static void ui_draw_menu_dynamic(const ui_palette_t *p, const input_state_t *inp, const ui_status_t *st) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[32];
    char num[16];

    const char *st_label;
    uint16_t st_fg, st_bg;
    icon_id_t st_icon;
    pick_state_style(p, h, lang, &st_label, &st_fg, &st_bg, &st_icon);
    (void)st_icon;

    int16_t disp_c = ui_display_temp_c(st);
    uint32_t hdr_sig = 2166136261u;
    hdr_sig = sig_mix(hdr_sig, lang);
    hdr_sig = sig_mix(hdr_sig, st->power_off_pending);
    hdr_sig = sig_mix(hdr_sig, (uint32_t)(h->fault_mask & FAULT_OPEN_TIP));
    hdr_sig = sig_mix(hdr_sig, (uint32_t)disp_c);
    hdr_sig = sig_mix(hdr_sig, st_fg);
    hdr_sig = sig_mix(hdr_sig, st->menu.cursor);
    hdr_sig = sig_mix(hdr_sig, h->is_f245);
    hdr_sig = sig_str(hdr_sig, st_label);
    if (hdr_sig == 0u) hdr_sig = 1u;

    if (hdr_sig != g_menu_hdr_sig) {
        g_menu_hdr_sig = hdr_sig;
        if (st->power_off_pending != 0u) {
            gfx_draw_pill(96u, 5u, 94u, 18u, 9u, ICON_ALERT_12, tr(lang, "POWER OFF", "AUSSCHALTEN"), p->red, p->red_bg, p->red, p->card, FONT_ID_TINY);
        } else if ((h->fault_mask & FAULT_OPEN_TIP) != 0u) {
            gfx_draw_pill(96u, 5u, 94u, 18u, 9u, ICON_ALERT_12, tr(lang, "NO TIP!", "KEIN TIP!"), p->red, p->red_bg, p->red, p->card, FONT_ID_TINY);
        } else {
            size_t pos = 0u;
            fmt_uint_pad(num, sizeof(num), (uint32_t)disp_c, 1u, '0');
            pos = fmt_append_str(line, pos, sizeof(line), num);
            pos = fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C ");
            (void)fmt_append_str(line, pos, sizeof(line), st_label);
            gfx_draw_pill(96u, 5u, 94u, 18u, 9u, ICON_NONE, line, st_fg, st_bg, st_fg, p->card, FONT_ID_TINY);
        }

        size_t cp = 0u;
        fmt_uint_pad(num, sizeof(num), (uint32_t)(st->menu.cursor + 1u), 2u, '0');
        cp = fmt_append_str(line, cp, sizeof(line), num);
        cp = fmt_append_str(line, cp, sizeof(line), "/");
        fmt_uint_pad(num, sizeof(num), MENU_ITEM_COUNT, 2u, '0');
        (void)fmt_append_str(line, cp, sizeof(line), num);
        gfx_draw_text_box(194u, 8u, 38u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);

        uint16_t hc = h->is_f245 ? p->cyan : p->amber;
        uint16_t hbg = h->is_f245 ? p->cyan_bg : p->amber_bg;
        gfx_draw_pill(238u, 5u, 74u, 18u, 9u, ICON_IRON_12, h->is_f245 ? "F245" : "F210", hc, hbg, hc, p->card, FONT_ID_TINY);
    }

    /* Visible 6 settings rows (single-pass atomic blit + dirty-tracked -> zero flicker) */
    for (uint32_t r = 0u; r < MENU_VISIBLE_ROWS; ++r) {
        uint8_t idx = (uint8_t)(st->menu.scroll_top + r);
        uint16_t row_y = (uint16_t)(40u + r * 27u);
        if (idx >= MENU_ITEM_COUNT) {
            if (g_menu_row_sig[r] != 0xFFFFFFFFu) {
                g_menu_row_sig[r] = 0xFFFFFFFFu;
                gfx_fill_rect(14u, row_y, 284u, 24u, p->card);
            }
            continue;
        }

        uint8_t selected = (idx == st->menu.cursor) ? 1u : 0u;
        uint8_t editing = (selected && st->menu.editing) ? 1u : 0u;
        uint16_t fg_lbl = selected ? p->text : p->muted;
        uint16_t fg_val = editing ? p->amber : (selected ? p->cyan : p->text);
        uint16_t bg = editing ? p->amber_bg : (selected ? p->cyan_bg : p->card2);
        uint16_t bd = editing ? p->amber : (selected ? p->cyan : p->border);

        if ((menu_item_t)idx == MENU_ITEM_SAVE && st->save_toast_active) {
            fg_val = p->emerald;
        }

        const char *lbl = menu_item_label((menu_item_t)idx, h->is_f245, lang);
        char raw_val[24];
        menu_format_value((menu_item_t)idx, &st->settings, h->is_f245, st->save_toast_active, raw_val, sizeof(raw_val));
        char disp_val[30];
        if (editing != 0u) {
            size_t vp = fmt_append_str(disp_val, 0u, sizeof(disp_val), "< ");
            vp = fmt_append_str(disp_val, vp, sizeof(disp_val), raw_val);
            (void)fmt_append_str(disp_val, vp, sizeof(disp_val), " >");
        } else {
            (void)fmt_append_str(disp_val, 0u, sizeof(disp_val), raw_val);
        }

        uint32_t row_sig = 2166136261u;
        row_sig = sig_mix(row_sig, lang);
        row_sig = sig_mix(row_sig, idx);
        row_sig = sig_mix(row_sig, (uint32_t)selected | ((uint32_t)editing << 1));
        row_sig = sig_mix(row_sig, fg_val);
        row_sig = sig_str(row_sig, lbl);
        row_sig = sig_str(row_sig, disp_val);
        if (row_sig == 0u || row_sig == 0xFFFFFFFFu) row_sig = 1u;

        if (row_sig != g_menu_row_sig[r]) {
            g_menu_row_sig[r] = row_sig;
            gfx_draw_row_box(
                14u, row_y, 284u, 23u, 6u, 8u,
                lbl, disp_val,
                fg_lbl, fg_val, bg, bd, p->card, 1u, FONT_ID_UI
            );
        }
    }

    /* Slim right scrollbar (single-pass atomic blit, only redrawn when scroll changes) */
    uint16_t track_y = 42u;
    uint16_t track_h = 156u;
    uint16_t thumb_h = (uint16_t)(((uint32_t)MENU_VISIBLE_ROWS * track_h) / MENU_ITEM_COUNT);
    if (thumb_h < 20u) thumb_h = 20u;
    uint16_t max_scroll = (uint16_t)(MENU_ITEM_COUNT - MENU_VISIBLE_ROWS);
    uint16_t thumb_y_rel = 0u;
    if (max_scroll > 0u) {
        thumb_y_rel = (uint16_t)(((uint32_t)st->menu.scroll_top * (uint32_t)(track_h - thumb_h)) / max_scroll);
    }
    if (thumb_y_rel != g_menu_thumb_y) {
        g_menu_thumb_y = thumb_y_rel;
        gfx_draw_vscrollbar(303u, track_y, 4u, track_h, thumb_y_rel, thumb_h, p->well, p->cyan, p->card);
    }

    uint32_t btn_sig = sig_mix(sig_mix(sig_mix(2166136261u, lang), st->menu.editing), inp->held_mask);
    if (btn_sig == 0u) btn_sig = 1u;
    if (btn_sig != g_menu_btn_sig) {
        g_menu_btn_sig = btn_sig;
        const char *const lbl_browse_en[5] = { "BACK", "UP", "OK", "DOWN", "EXIT" };
        const char *const lbl_edit_en[5]   = { "DONE", "-",  "OK", "+",    "EXIT" };
        const char *const lbl_browse_de[5] = { "ZUR.", "HOCH", "OK", "RUN.", "ENDE" };
        const char *const lbl_edit_de[5]   = { "FERT.", "-",  "OK", "+",    "ENDE" };
        const char *const *lbls = (lang == (uint8_t)UI_LANG_DE)
                                      ? (st->menu.editing ? lbl_edit_de : lbl_browse_de)
                                      : (st->menu.editing ? lbl_edit_en : lbl_browse_en);
        uint16_t acc_fg = st->menu.editing ? p->amber : p->emerald;
        uint16_t acc_bg = st->menu.editing ? p->amber_bg : p->emerald_bg;
        draw_bottom_buttons(p, inp, lbls, 2u, acc_fg, acc_bg);
    }
}

static void ui_draw_graph_dynamic(
    const ui_palette_t *p,
    const sensor_snapshot_t *snap,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[64];
    char num[16];

    const char *st_label;
    uint16_t st_fg, st_bg;
    icon_id_t st_icon;
    pick_state_style(p, h, lang, &st_label, &st_fg, &st_bg, &st_icon);
    draw_main_header_badges(p, st, st_label, st_fg, st_bg, st_icon);

    /* Top telemetry card left: live temp + setpoint */
    uint16_t temp_col = pick_temp_color(p, h, st_fg);
    if ((h->fault_mask & FAULT_OPEN_TIP) != 0u) {
        gfx_draw_text_box(16u, 36u, 62u, 18u, tr(lang, "OPEN!", "OFFEN!"), p->red, p->card, FONT_ID_MED, GFX_ALIGN_LEFT);
    } else {
        size_t pos = 0u;
        fmt_uint_pad(num, sizeof(num), (uint32_t)ui_display_temp_c(st), 1u, '0');
        pos = fmt_append_str(line, pos, sizeof(line), num);
        (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
        gfx_draw_text_box(16u, 35u, 62u, 19u, line, temp_col, p->card, FONT_ID_MED, GFX_ALIGN_LEFT);
    }

    size_t pos = 0u;
    pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "SET ", "ZIEL "));
    fmt_uint_pad(num, sizeof(num), h->active_target_c > 0u ? h->active_target_c : h->target_c, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
    gfx_draw_text_box(82u, 38u, 118u, 14u, line, p->text, p->card, FONT_ID_UI, GFX_ALIGN_LEFT);

    /* Subline: Handle mode + Rail + Current */
    pos = 0u;
    pos = fmt_append_str(line, pos, sizeof(line), h->is_f245 ? "F245 PID  " : "F210 CAP  ");
    pos = append_fixed_1(line, pos, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
    pos = fmt_append_str(line, pos, sizeof(line), "V  ");
    pos = append_ma_as_amps(line, pos, sizeof(line), h->cur_ma, 0u);
    (void)fmt_append_str(line, pos, sizeof(line), "A");
    gfx_draw_text_box(16u, 53u, 192u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    /* Right pill: live Watts + % */
    pos = 0u;
    fmt_uint_pad(num, sizeof(num), compute_watts(h), 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    pos = fmt_append_str(line, pos, sizeof(line), " W (");
    fmt_uint_pad(num, sizeof(num), h->duty_pct, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), "%)");
    gfx_draw_pill(212u, 39u, 92u, 20u, 10u, ICON_NONE, line, p->amber, p->amber_bg, p->amber, p->card, FONT_ID_TINY);

    /* Center legend setpoint or SAVED! toast */
    if (st->save_toast_active != 0u) {
        gfx_draw_text_box(100u, 75u, 120u, 12u, tr(lang, "SAVED TO FLASH!", "GESPEICHERT!"), p->emerald, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    } else {
        pos = 0u;
        pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "-- SET ", "-- ZIEL "));
        fmt_uint_pad(num, sizeof(num), h->active_target_c > 0u ? h->active_target_c : h->target_c, 1u, '0');
        pos = fmt_append_str(line, pos, sizeof(line), num);
        (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
        gfx_draw_text_box(100u, 75u, 120u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    }

    /* Dual-Curve Plot */
    gfx_draw_dual_graph(
        35u, 92u, 248u, 106u,
        snap->temp_hist, snap->pwr_hist,
        snap->hist_count, snap->hist_head,
        TEMP_HARD_CUTOFF_C, h->active_target_c,
        (h->state == HEATER_FAULT) ? p->red : p->cyan,
        p->amber, p->amber_bg, p->muted, p->border, p->well
    );

    uint16_t non_settle = h->fault_mask & (uint16_t)~FAULT_SETTLING;
    const char *const btn_lbl[5] = {
        non_settle ? "CLR" : "CH",
        "-5" FONT_DEG_CHAR,
        tr(lang, "MAIN", "HAUPT"),
        "+5" FONT_DEG_CHAR,
        tr(lang, "MENU", "MEN" FONT_UE_UP)
    };
    draw_bottom_buttons(p, inp, btn_lbl, 2u, p->cyan, p->cyan_bg);
}

static void ui_draw_notip_dynamic(
    const ui_palette_t *p,
    const sensor_snapshot_t *snap,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[32];
    char num[16];

    draw_main_header_badges(p, st, tr(lang, "NO TIP!", "KEIN TIP!"), p->red, p->red_bg, ICON_ALERT_12);

    /* 3 clean diagnostic chip values (frames & titles drawn once in static) */
    static const uint16_t cx[3] = { 22u, 116u, 210u };

    size_t pos = append_fixed_1(line, 0u, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
    (void)fmt_append_str(line, pos, sizeof(line), " V");
    gfx_draw_text_box((uint16_t)(cx[0] + 4u), 131u, 80u, 17u, line, p->emerald, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    fmt_uint_pad(num, sizeof(num), snap->tip_avg, 1u, '0');
    gfx_draw_text_box((uint16_t)(cx[1] + 4u), 131u, 80u, 17u, num, p->amber, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    const char *alarm_str = (lang == (uint8_t)UI_LANG_DE)
                                ? (st->settings.buzzer_en ? "EIN (0W)" : "AUS (0W)")
                                : (st->settings.buzzer_en ? "ON (0W)" : "OFF (0W)");
    gfx_draw_text_box((uint16_t)(cx[2] + 4u), 131u, 80u, 17u, alarm_str, p->text, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    const char *const btn_lbl[5] = { "CLR", "-5" FONT_DEG_CHAR, "GRAPH", "+5" FONT_DEG_CHAR, tr(lang, "MENU", "MEN" FONT_UE_UP) };
    draw_bottom_buttons(p, inp, btn_lbl, 0u, p->red, p->red_bg);
}

static void ui_draw_badtip_dynamic(
    const ui_palette_t *p,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[32];
    char num[16];

    draw_main_header_badges(p, st, heater_fault_name(h->fault_mask), p->red, p->red_bg, ICON_ALERT_12);

    const char *cause = tr(lang, "TIP FAULT DETECTED", "SPITZENFEHLER ERKANNT");
    if ((h->fault_mask & FAULT_OVERCURRENT) != 0u) {
        cause = tr(lang, "SHORT CIRCUIT DETECTED", "KURZSCHLUSS ERKANNT");
    } else if ((h->fault_mask & FAULT_OVERLOAD) != 0u) {
        cause = tr(lang, "TIP OVERLOAD DETECTED", "SPITZE " FONT_UE_UP "BERLASTET");
    } else if ((h->fault_mask & FAULT_OVERTEMP) != 0u) {
        cause = tr(lang, "OVERHEAT >480" FONT_DEG_CHAR "C", FONT_UE_UP "BERHITZT >480" FONT_DEG_CHAR "C");
    } else if ((h->fault_mask & FAULT_RUNAWAY) != 0u) {
        cause = tr(lang, "HEATER RUNAWAY FAULT", "HEIZFEHLER (RUNAWAY)");
    }
    gfx_draw_text_box(78u, 74u, 162u, 16u, cause, p->text, p->red_bg, FONT_ID_TINY, GFX_ALIGN_LEFT);

    /* 3 clean diagnostic chip values (frames & titles drawn once in static) */
    static const uint16_t cx[3] = { 22u, 116u, 210u };

    fmt_uint_pad(num, sizeof(num), (uint32_t)ui_display_temp_c(st), 1u, '0');
    size_t pos = fmt_append_str(line, 0u, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
    gfx_draw_text_box((uint16_t)(cx[0] + 4u), 131u, 80u, 17u, line, p->text, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    pos = append_ma_as_amps(line, 0u, sizeof(line), h->cur_peak_ma, 0u);
    (void)fmt_append_str(line, pos, sizeof(line), " A");
    gfx_draw_text_box((uint16_t)(cx[1] + 4u), 131u, 80u, 17u, line, p->amber, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    pos = append_fixed_1(line, 0u, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
    (void)fmt_append_str(line, pos, sizeof(line), " V");
    gfx_draw_text_box((uint16_t)(cx[2] + 4u), 131u, 80u, 17u, line, p->emerald, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    const char *const btn_lbl[5] = { "CLR", "-5" FONT_DEG_CHAR, "GRAPH", "+5" FONT_DEG_CHAR, tr(lang, "MENU", "MEN" FONT_UE_UP) };
    draw_bottom_buttons(p, inp, btn_lbl, 0u, p->red, p->red_bg);
}

static void ui_draw_standby_dynamic(
    const ui_palette_t *p,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[64];
    char num[16];

    /* Top bar inside Standby Card */
    uint16_t hc = h->is_f245 ? p->cyan : p->amber;
    uint16_t hbg = h->is_f245 ? p->cyan_bg : p->amber_bg;
    gfx_draw_pill(18u, 16u, 58u, 18u, 9u, ICON_IRON_12, h->is_f245 ? "F245" : "F210", hc, hbg, hc, p->card, FONT_ID_TINY);

    if (st->power_off_pending != 0u) {
        gfx_draw_text_box(92u, 15u, 136u, 22u, tr(lang, "POWER OFF!", "AUSSCHALTEN"), p->red, p->card, FONT_ID_MED, GFX_ALIGN_CENTER);
    } else {
        gfx_draw_icon(102u, 15u, ICON_MOON_20, p->cyan, p->card);
        gfx_draw_text_box(126u, 15u, 94u, 20u, "STANDBY", p->cyan, p->card, FONT_ID_MED, GFX_ALIGN_LEFT);
    }

    if (st->usb_connected) {
        gfx_draw_pill(244u, 16u, 58u, 18u, 9u, ICON_USB_12, "USB", p->emerald, p->emerald_bg, p->emerald, p->card, FONT_ID_TINY);
    } else {
        gfx_draw_pill(244u, 16u, 58u, 18u, 9u, ICON_USB_12, "USB", p->muted, p->bg, p->border, p->card, FONT_ID_TINY);
    }

    /* Big centerpiece temperature + HOT badge if >= 50 C */
    int16_t disp_c = ui_display_temp_c(st);
    uint16_t temp_col = (h->state == HEATER_SLEEP) ? p->cyan : p->text;
    fmt_uint_pad(num, sizeof(num), (uint32_t)disp_c, 3u, ' ');
    gfx_draw_text_box(82u, 52u, 96u, 48u, num, temp_col, p->card, FONT_ID_HERO, GFX_ALIGN_RIGHT);
    gfx_draw_text_box(180u, 57u, 38u, 26u, FONT_DEG_CHAR "C", temp_col, p->card, FONT_ID_TITLE, GFX_ALIGN_LEFT);

    if (disp_c >= 50) {
        gfx_draw_pill(224u, 67u, 56u, 18u, 9u, ICON_FLAME_12, tr(lang, "HOT!", "HEISS!"), p->amber, p->amber_bg, p->amber, p->card, FONT_ID_TINY);
    } else {
        gfx_fill_rect(224u, 67u, 56u, 18u, p->card);
    }

    /* Rounded preheat power bar */
    gfx_draw_power_bar(
        56u, 111u, 208u, 10u, h->duty_pct, 18u,
        p->cyan, p->emerald, p->amber, p->orange,
        p->well, p->dim_seg, p->border, p->card
    );

    /* Status & Auto-Off countdown */
    size_t pos = 0u;
    uint16_t status_col = p->text;
    if (h->auto_off_triggered != 0u) {
        pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "AUTO-OFF (0W)  |  NEXT ", "AUTO-AUS (0W) | ZIEL "));
        fmt_uint_pad(num, sizeof(num), h->target_c, 1u, '0');
        pos = fmt_append_str(line, pos, sizeof(line), num);
        (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
        status_col = p->amber;
    } else if (h->state == HEATER_SLEEP && h->active_target_c > 0u) {
        pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "PREHEAT ", "VORH. "));
        fmt_uint_pad(num, sizeof(num), h->active_target_c, 1u, '0');
        pos = fmt_append_str(line, pos, sizeof(line), num);
        if (h->auto_off_rem_s > 0u) {
            uint16_t mm = h->auto_off_rem_s / 60u;
            uint16_t ss = h->auto_off_rem_s % 60u;
            pos = fmt_append_str(line, pos, sizeof(line), tr(lang, FONT_DEG_CHAR "C  |  OFF IN ", FONT_DEG_CHAR "C  |  AUS IN "));
            fmt_uint_pad(num, sizeof(num), mm, 2u, '0');
            pos = fmt_append_str(line, pos, sizeof(line), num);
            pos = fmt_append_str(line, pos, sizeof(line), ":");
            fmt_uint_pad(num, sizeof(num), ss, 2u, '0');
            (void)fmt_append_str(line, pos, sizeof(line), num);
        } else {
            pos = fmt_append_str(line, pos, sizeof(line), tr(lang, FONT_DEG_CHAR "C  |  HOLDING", FONT_DEG_CHAR "C  |  H" FONT_AE_LO "LT"));
        }
    } else if (h->state == HEATER_SLEEP) {
        (void)fmt_append_str(line, pos, sizeof(line), tr(lang, "SLEEP 0W (COOLING)", "SCHLAF 0W (K" FONT_UE_LO "HLT)"));
    } else {
        (void)fmt_append_str(line, pos, sizeof(line), tr(lang, "IDLE / SAFE  (0W)", "RUHE / SICHER (0W)"));
    }
    gfx_draw_text_box(20u, 127u, 280u, 15u, line, status_col, p->card, FONT_ID_UI, GFX_ALIGN_CENTER);

    /* Telemetry subline or Saved Toast */
    if (st->save_toast_active != 0u) {
        gfx_draw_text_box(20u, 144u, 280u, 12u, tr(lang, "SAVED TO FLASH!", "GESPEICHERT!"), p->emerald, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    } else {
        pos = 0u;
        pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "NEXT TARGET: ", "ZIELTEMP.: "));
        fmt_uint_pad(num, sizeof(num), h->target_c, 1u, '0');
        pos = fmt_append_str(line, pos, sizeof(line), num);
        pos = fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C   |   RAIL: ");
        pos = append_fixed_1(line, pos, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
        (void)fmt_append_str(line, pos, sizeof(line), " V");
        gfx_draw_text_box(20u, 144u, 280u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_CENTER);
    }

    if (h->in_stand != 0u) {
        gfx_draw_pill(26u, 166u, 268u, 28u, 14u, ICON_LIFT_12, tr(lang, "LIFT IRON FROM STAND TO HEAT", "KOLBEN ABHEBEN ZUM HEIZEN"), p->cyan, p->cyan_bg, p->cyan, p->card, FONT_ID_UI);
    } else {
        gfx_draw_pill(26u, 166u, 268u, 28u, 14u, ICON_ALERT_12, tr(lang, "PLACE IRON IN STAND FIRST", "KOLBEN ZUERST ABLEGEN"), p->amber, p->amber_bg, p->amber, p->card, FONT_ID_UI);
    }

    uint16_t non_settle = h->fault_mask & (uint16_t)~FAULT_SETTLING;
    const char *const btn_lbl[5] = {
        non_settle ? "CLR" : "CH",
        "-5" FONT_DEG_CHAR,
        "GRAPH",
        "+5" FONT_DEG_CHAR,
        tr(lang, "MENU", "MEN" FONT_UE_UP)
    };
    draw_bottom_buttons(p, inp, btn_lbl, 0xFFu, p->text, p->btn_bg);
}

static void ui_draw_main_clean_dynamic(
    const ui_palette_t *p,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[32];
    char num[16];

    const char *st_label;
    uint16_t st_fg, st_bg;
    icon_id_t st_icon;
    pick_state_style(p, h, lang, &st_label, &st_fg, &st_bg, &st_icon);
    draw_main_header_badges(p, st, st_label, st_fg, st_bg, st_icon);

    /* Left glowing vertical status bar inside Hero Card */
    gfx_draw_round_rect(12u, 42u, 5u, 96u, 2u, st_fg, st_fg, p->card, 0u);

    /* Hero Caption & Big 52px Temperature */
    if ((h->fault_mask & FAULT_OPEN_TIP) != 0u) {
        gfx_draw_text_box(24u, 40u, 156u, 12u, tr(lang, "NO CARTRIDGE / OPEN", "KEINE SPITZE"), p->red, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
        gfx_draw_text_box(24u, 54u, 156u, 48u, tr(lang, "OPEN!", "OFFEN!"), p->red, p->card, FONT_ID_HERO, GFX_ALIGN_LEFT);
    } else {
        const char *cap = tr(lang, "TIP TEMPERATURE", "SPITZENTEMP.");
        uint16_t cap_col = p->muted;
        if (st->save_toast_active != 0u) {
            cap = tr(lang, "SAVED TO FLASH!", "GESPEICHERT!");
            cap_col = p->emerald;
        } else if ((h->fault_mask & FAULT_SETTLING) != 0u) {
            cap = tr(lang, "HANDLE SETTLING...", "GRIFF ERKENNEN...");
            cap_col = p->amber;
        } else if (h->armed == 0u && h->in_stand == 0u) {
            cap = tr(lang, "TOUCH STAND TO HEAT", "IN ST" FONT_AE_UP "NDER LEGEN");
            cap_col = p->amber;
        }
        gfx_draw_text_box(24u, 40u, 156u, 12u, cap, cap_col, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

        uint16_t temp_col = pick_temp_color(p, h, st_fg);
        fmt_uint_pad(num, sizeof(num), (uint32_t)ui_display_temp_c(st), 3u, ' ');
        gfx_draw_text_box(22u, 54u, 102u, 48u, num, temp_col, p->card, FONT_ID_HERO, GFX_ALIGN_LEFT);
        gfx_draw_text_box(126u, 58u, 44u, 26u, FONT_DEG_CHAR "C", temp_col, p->card, FONT_ID_TITLE, GFX_ALIGN_LEFT);
    }

    /* Right well 1: Setpoint + Active Channel Pill */
    uint16_t show_set = (h->state == HEATER_SLEEP && h->active_target_c > 0u) ? h->active_target_c : h->target_c;
    size_t pos = 0u;
    fmt_uint_pad(num, sizeof(num), show_set, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
    gfx_draw_text_box(194u, 54u, 60u, 17u, line, (h->state == HEATER_SLEEP) ? p->cyan : p->text, p->card2, FONT_ID_MED, GFX_ALIGN_LEFT);

    if (st->active_preset < 3u) {
        char ch_lbl[4] = { 'C', 'H', (char)('1' + st->active_preset), '\0' };
        gfx_draw_pill(256u, 49u, 41u, 17u, 8u, ICON_NONE, ch_lbl, p->cyan, p->cyan_bg, p->cyan, p->card2, FONT_ID_TINY);
    } else {
        gfx_draw_pill(256u, 49u, 41u, 17u, 8u, ICON_NONE, "MAN", p->muted, p->card, p->border, p->card2, FONT_ID_TINY);
    }

    /* Right well 2: Live Output Wattage + Duty % */
    pos = 0u;
    fmt_uint_pad(num, sizeof(num), compute_watts(h), 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), " W");
    gfx_draw_text_box(194u, 89u, 62u, 17u, line, p->amber, p->card2, FONT_ID_MED, GFX_ALIGN_LEFT);

    pos = 0u;
    fmt_uint_pad(num, sizeof(num), h->duty_pct, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), "%");
    gfx_draw_text_box(258u, 91u, 38u, 14u, line, p->muted, p->card2, FONT_ID_UI, GFX_ALIGN_RIGHT);

    /* Rail voltage label above power bar */
    uint16_t rail_col = (h->rail_mv >= RAIL_MIN_MV && h->rail_mv <= RAIL_MAX_MV) ? p->emerald : p->red;
    pos = append_fixed_1(line, 0u, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
    (void)fmt_append_str(line, pos, sizeof(line), " V");
    gfx_draw_text_box(240u, 114u, 61u, 12u, line, rail_col, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    /* Segmented Gradient Power Bar */
    gfx_draw_power_bar(
        25u, 127u, 276u, 12u, h->duty_pct, 22u,
        p->cyan, p->emerald, p->amber, p->orange,
        p->well, p->dim_seg, p->border, p->card
    );

    /* 3 Large Rounded Preset Cards (only redrawn when preset values or active index change) */
    uint8_t presets_dirty = (g_rendered_preset_idx != st->active_preset) ? 1u : 0u;
    for (uint32_t i = 0u; i < 3u; ++i) {
        if (g_rendered_presets[i] != st->presets_c[i]) {
            presets_dirty = 1u;
        }
    }
    if (presets_dirty != 0u) {
        static const uint16_t px[3] = { 8u, 111u, 214u };
        for (uint32_t i = 0u; i < 3u; ++i) {
            uint8_t active = (st->active_preset == i) ? 1u : 0u;
            uint16_t bg = active ? p->cyan_bg : p->card;
            uint16_t bd = active ? p->cyan : p->border;
            uint8_t bw = active ? 2u : 1u;
            gfx_draw_round_rect(px[i], 152u, 98u, 55u, 7u, bg, bd, p->bg, bw);

            char ch_lbl[4] = { 'C', 'H', (char)('1' + i), '\0' };
            gfx_draw_text_box((uint16_t)(px[i] + 10u), 158u, 36u, 12u, ch_lbl, active ? p->cyan : p->muted, bg, FONT_ID_TINY, GFX_ALIGN_LEFT);
            if (active != 0u) {
                gfx_draw_pill((uint16_t)(px[i] + 50u), 157u, 40u, 15u, 7u, ICON_NONE, tr(lang, "ACT", "AKT"), p->cyan, p->card, p->cyan, bg, FONT_ID_TINY);
            }

            pos = 0u;
            fmt_uint_pad(num, sizeof(num), st->presets_c[i], 1u, '0');
            pos = fmt_append_str(line, pos, sizeof(line), num);
            (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");
            gfx_draw_text_box((uint16_t)(px[i] + 10u), 176u, 78u, 20u, line, p->text, bg, FONT_ID_MED, GFX_ALIGN_LEFT);
            g_rendered_presets[i] = st->presets_c[i];
        }
        g_rendered_preset_idx = st->active_preset;
    }

    uint16_t non_settle = h->fault_mask & (uint16_t)~FAULT_SETTLING;
    const char *const btn_lbl[5] = {
        non_settle ? "CLR" : "CH",
        "-5" FONT_DEG_CHAR,
        "GRAPH",
        "+5" FONT_DEG_CHAR,
        tr(lang, "MENU", "MEN" FONT_UE_UP)
    };
    draw_bottom_buttons(p, inp, btn_lbl, non_settle ? 0u : 0xFFu, p->red, p->red_bg);
}

static void ui_draw_main_pro_dynamic(
    const ui_palette_t *p,
    const sensor_snapshot_t *snap,
    const input_state_t *inp,
    const ui_status_t *st
) {
    const heater_status_t *h = &st->hst;
    uint8_t lang = st->settings.ui_lang;
    char line[64];
    char num[16];

    const char *st_label;
    uint16_t st_fg, st_bg;
    icon_id_t st_icon;
    pick_state_style(p, h, lang, &st_label, &st_fg, &st_bg, &st_icon);
    draw_main_header_badges(p, st, st_label, st_fg, st_bg, st_icon);

    /* Left accent stripe */
    gfx_draw_round_rect(12u, 40u, 5u, 86u, 2u, st_fg, st_fg, p->card, 0u);

    /* Caption */
    const char *cap = st->save_toast_active
                          ? tr(lang, "SAVED TO FLASH!", "GESPEICHERT!")
                          : tr(lang, "TIP TEMP  |  PRO", "SPITZE  |  PRO");
    gfx_draw_text_box(23u, 38u, 156u, 12u, cap, st->save_toast_active ? p->emerald : p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    /* Big Temperature */
    uint16_t temp_col = pick_temp_color(p, h, st_fg);
    if ((h->fault_mask & FAULT_OPEN_TIP) != 0u) {
        gfx_draw_text_box(22u, 50u, 156u, 48u, tr(lang, "OPEN!", "OFFEN!"), p->red, p->card, FONT_ID_HERO, GFX_ALIGN_LEFT);
    } else {
        fmt_uint_pad(num, sizeof(num), (uint32_t)ui_display_temp_c(st), 3u, ' ');
        gfx_draw_text_box(20u, 50u, 102u, 48u, num, temp_col, p->card, FONT_ID_HERO, GFX_ALIGN_LEFT);
        gfx_draw_text_box(124u, 54u, 44u, 26u, FONT_DEG_CHAR "C", temp_col, p->card, FONT_ID_TITLE, GFX_ALIGN_LEFT);
    }

    /* Bottom telemetry strip inside left hero */
    size_t pos = 0u;
    pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "SET ", "ZIEL "));
    fmt_uint_pad(num, sizeof(num), h->target_c, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    pos = fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR " TC:");
    fmt_uint_pad(num, sizeof(num), snap->tip_avg, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    pos = fmt_append_str(line, pos, sizeof(line), " CAL:");
    fmt_int_pad(num, sizeof(num), st->cal_offset_c, 1u, '0', 1u);
    (void)fmt_append_str(line, pos, sizeof(line), num);
    gfx_draw_text_box(22u, 111u, 158u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    /* Right telemetry column */
    pos = 0u;
    pos = fmt_append_str(line, pos, sizeof(line), tr(lang, "PWR ", "LST "));
    fmt_uint_pad(num, sizeof(num), h->duty_pct, 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    pos = fmt_append_str(line, pos, sizeof(line), "% (");
    fmt_uint_pad(num, sizeof(num), compute_watts(h), 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), "W)");
    gfx_draw_text_box(192u, 39u, 112u, 12u, line, p->text, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);

    gfx_draw_power_bar(
        192u, 53u, 112u, 10u, h->duty_pct, 12u,
        p->cyan, p->emerald, p->amber, p->orange,
        p->well, p->dim_seg, p->border, p->card
    );

    uint16_t rail_col = (h->rail_mv >= RAIL_MIN_MV && h->rail_mv <= RAIL_MAX_MV) ? p->emerald : p->red;
    gfx_draw_text_box(192u, 68u, 38u, 12u, "RAIL", p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    pos = append_fixed_1(line, 0u, sizeof(line), (int32_t)((h->rail_mv + 50u) / 100u), 1u);
    (void)fmt_append_str(line, pos, sizeof(line), " V");
    gfx_draw_text_box(232u, 68u, 72u, 12u, line, rail_col, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    gfx_draw_text_box(192u, 82u, 38u, 12u, tr(lang, "CUR", "STR"), p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    pos = append_ma_as_amps(line, 0u, sizeof(line), h->cur_ma, 1u);
    (void)fmt_append_str(line, pos, sizeof(line), " A");
    gfx_draw_text_box(232u, 82u, 72u, 12u, line, p->text, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    gfx_draw_text_box(192u, 96u, 38u, 12u, tr(lang, "PEAK", "MAX"), p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    pos = append_ma_as_amps(line, 0u, sizeof(line), h->cur_peak_ma, 0u);
    (void)fmt_append_str(line, pos, sizeof(line), " A");
    gfx_draw_text_box(232u, 96u, 72u, 12u, line, p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    gfx_draw_text_box(192u, 110u, 38u, 12u, "STND", p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_LEFT);
    const char *stnd_str = h->in_stand
                               ? (h->sleep_en ? tr(lang, "IN(AUTO)", "DRIN(A)") : tr(lang, "IN(MAN)", "DRIN(M)"))
                               : (h->sleep_en ? tr(lang, "OUT(AUTO)", "RAUS(A)") : tr(lang, "OUT(MAN)", "RAUS(M)"));
    gfx_draw_text_box(232u, 110u, 72u, 12u, stnd_str, h->in_stand ? p->cyan : p->muted, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    /* Bottom-left Sparkline */
    pos = 0u;
    fmt_uint_pad(num, sizeof(num), (uint32_t)ui_display_temp_c(st), 1u, '0');
    pos = fmt_append_str(line, pos, sizeof(line), num);
    (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR);
    gfx_draw_text_box(122u, 141u, 45u, 12u, line, p->cyan, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);

    gfx_draw_sparkline(
        15u, 156u, 152u, 44u,
        snap->temp_hist, snap->hist_count, snap->hist_head, TEMP_HARD_CUTOFF_C,
        (h->state == HEATER_FAULT) ? p->red : p->cyan,
        p->cyan_bg, p->border, p->well
    );

    /* Bottom-right Compact Presets (single-pass atomic blit + dirty-tracked -> zero flicker) */
    gfx_draw_text_box(262u, 141u, 42u, 12u, h->is_f245 ? "F245" : "F210", h->is_f245 ? p->cyan : p->amber, p->card, FONT_ID_TINY, GFX_ALIGN_RIGHT);
    uint8_t presets_dirty = (g_rendered_preset_idx != st->active_preset) ? 1u : 0u;
    for (uint32_t i = 0u; i < 3u; ++i) {
        if (g_rendered_presets[i] != st->presets_c[i]) {
            presets_dirty = 1u;
        }
    }
    if (presets_dirty != 0u) {
        for (uint32_t i = 0u; i < 3u; ++i) {
            uint16_t ry = (uint16_t)(156u + i * 16u);
            uint8_t active = (st->active_preset == i) ? 1u : 0u;
            char ch_lbl[4] = { 'C', 'H', (char)('1' + i), '\0' };

            pos = 0u;
            fmt_uint_pad(num, sizeof(num), st->presets_c[i], 1u, '0');
            pos = fmt_append_str(line, pos, sizeof(line), num);
            (void)fmt_append_str(line, pos, sizeof(line), FONT_DEG_CHAR "C");

            gfx_draw_row_box(
                186u, ry, 120u, 15u, active ? 4u : 0u, 6u,
                ch_lbl, line,
                active ? p->cyan : p->muted, p->text,
                active ? p->cyan_bg : p->card,
                active ? p->cyan : p->card,
                p->card, active ? 1u : 0u, FONT_ID_TINY
            );
            g_rendered_presets[i] = st->presets_c[i];
        }
        g_rendered_preset_idx = st->active_preset;
    }

    uint16_t non_settle = h->fault_mask & (uint16_t)~FAULT_SETTLING;
    const char *const btn_lbl[5] = {
        non_settle ? "CLR" : "CH",
        "-5" FONT_DEG_CHAR,
        "GRAPH",
        "+5" FONT_DEG_CHAR,
        tr(lang, "MENU", "MEN" FONT_UE_UP)
    };
    draw_bottom_buttons(p, inp, btn_lbl, non_settle ? 0u : 0xFFu, p->red, p->red_bg);
}

void ui_draw_boot_progress(uint8_t theme_id, uint8_t pct) {
    if (theme_id >= (uint8_t)UI_THEME_COUNT) theme_id = 0u;
    if (pct > 100u) pct = 100u;
    const ui_palette_t *p = &g_palettes[theme_id];
    gfx_draw_power_bar(
        56u, 180u, 208u, 12u, pct, 16u,
        p->cyan, p->cyan, p->emerald, p->emerald,
        p->well, p->dim_seg, p->border, p->card
    );
}

void ui_draw_boot_splash(uint8_t theme_id, uint8_t lang, uint8_t is_f245) {
    if (theme_id >= (uint8_t)UI_THEME_COUNT) theme_id = 0u;
    const ui_palette_t *p = &g_palettes[theme_id];
    g_rendered_screen_mode = 0xFFu;

    gfx_fill_rect(0u, 0u, LCD_WIDTH, LCD_HEIGHT, p->bg);
    gfx_draw_round_rect(24u, 30u, 272u, 178u, 14u, p->card, p->border, p->bg, 1u);
    gfx_fill_rect(48u, 38u, 224u, 3u, p->cyan);
    gfx_draw_icon(144u, 52u, ICON_BOLT_32, p->cyan, p->card);
    gfx_draw_text_box(32u, 92u, 256u, 28u, "OpenDWS-200", p->text, p->card, FONT_ID_TITLE, GFX_ALIGN_CENTER);
    gfx_draw_text_box(
        32u, 122u, 256u, 18u,
        "OPEN FIRMWARE  " OPENDWS_VERSION_STR,
        p->cyan, p->card, FONT_ID_UI, GFX_ALIGN_CENTER
    );
    gfx_draw_pill(
        96u, 146u, 128u, 22u, 11u, ICON_IRON_12,
        is_f245 ? "DWS-200 F245" : "DWS-200 F210",
        p->text, p->card2, p->border, p->card, FONT_ID_TINY
    );
    ui_draw_boot_progress(theme_id, 10u);
    gfx_draw_text_box(
        0u, 216u, LCD_WIDTH, 16u,
        tr(lang, "INITIALIZING SENSORS...", "SENSORIK WIRD INITIALISIERT..."),
        p->muted, p->bg, FONT_ID_TINY, GFX_ALIGN_CENTER
    );
}

void ui_draw_dynamic(const sensor_snapshot_t *snap, const input_state_t *inp, const ui_status_t *st) {
    if (snap == NULL || inp == NULL || st == NULL) return;

    uint8_t active_faults = ((st->hst.fault_mask & (uint16_t)~FAULT_SETTLING) != 0u ||
                             st->hst.state == HEATER_FAULT) ? 1u : 0u;
    uint8_t want_mode = 0u;
    if (st->menu.open != 0u) {
        want_mode = 1u;
    } else if ((st->hst.fault_mask & FAULT_OPEN_TIP) != 0u) {
        want_mode = 3u;
    } else if ((st->hst.fault_mask & FAULT_BAD_TIP_MASK) != 0u) {
        want_mode = 5u;
    } else if (st->graph_mode != 0u) {
        want_mode = 2u;
    } else if (st->settings.standby_screen_en != 0u &&
               active_faults == 0u &&
               (st->hst.state == HEATER_SLEEP ||
                st->hst.state == HEATER_STANDBY ||
                (st->hst.state == HEATER_PROBE && st->hst.in_stand != 0u))) {
        want_mode = 4u;
    }

    uint8_t want_theme = (st->settings.ui_theme < (uint8_t)UI_THEME_COUNT) ? st->settings.ui_theme : (uint8_t)UI_THEME_AURORA;
    uint8_t want_layout = (st->settings.ui_layout < (uint8_t)UI_LAYOUT_COUNT) ? st->settings.ui_layout : (uint8_t)UI_LAYOUT_CLEAN;
    uint8_t want_lang = (st->settings.ui_lang < (uint8_t)UI_LANG_COUNT) ? st->settings.ui_lang : (uint8_t)UI_LANG_EN;
    const ui_palette_t *p = pick_palette(want_theme);

    if (want_mode != g_rendered_screen_mode ||
        want_theme != g_rendered_theme ||
        want_lang != g_rendered_lang ||
        (want_mode == 0u && want_layout != g_rendered_layout)) {
        g_rendered_screen_mode = want_mode;
        g_rendered_theme = want_theme;
        g_rendered_layout = want_layout;
        g_rendered_lang = want_lang;
        if (want_mode == 1u) {
            ui_draw_menu_static(p, want_lang);
        } else if (want_mode == 2u) {
            ui_draw_graph_static(p, want_lang);
        } else if (want_mode == 3u) {
            ui_draw_notip_static(p, want_lang);
        } else if (want_mode == 4u) {
            ui_draw_standby_static(p);
        } else if (want_mode == 5u) {
            ui_draw_badtip_static(p, want_lang);
        } else if (want_layout == (uint8_t)UI_LAYOUT_PRO) {
            ui_draw_main_pro_static(p, want_lang);
        } else {
            ui_draw_main_clean_static(p, want_lang);
        }
    }

    if (want_mode == 1u) {
        ui_draw_menu_dynamic(p, inp, st);
    } else if (want_mode == 2u) {
        ui_draw_graph_dynamic(p, snap, inp, st);
    } else if (want_mode == 3u) {
        ui_draw_notip_dynamic(p, snap, inp, st);
    } else if (want_mode == 4u) {
        ui_draw_standby_dynamic(p, inp, st);
    } else if (want_mode == 5u) {
        ui_draw_badtip_dynamic(p, inp, st);
    } else if (want_layout == (uint8_t)UI_LAYOUT_PRO) {
        ui_draw_main_pro_dynamic(p, snap, inp, st);
    } else {
        ui_draw_main_clean_dynamic(p, inp, st);
    }
}
