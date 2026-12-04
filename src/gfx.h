#pragma once

#include "icons_aa.h"

#include <stddef.h>
#include <stdint.h>

#define RGB565(r, g, b) ((uint16_t)((((r) & 0xF8u) << 8) | (((g) & 0xFCu) << 3) | (((b) & 0xF8u) >> 3)))

typedef enum {
    GFX_ALIGN_LEFT   = 0,
    GFX_ALIGN_CENTER = 1,
    GFX_ALIGN_RIGHT  = 2
} gfx_align_t;

void gfx_fill_rect(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t color);
void gfx_draw_hline(uint16_t x, uint16_t y, uint16_t w, uint16_t color);
void gfx_draw_vline(uint16_t x, uint16_t y, uint16_t h, uint16_t color);
void gfx_draw_rect(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t color);

void gfx_draw_round_rect(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    uint8_t radius,
    uint16_t fill,
    uint16_t border,
    uint16_t outer_bg,
    uint8_t border_w
);

void gfx_draw_icon(uint16_t x, uint16_t y, icon_id_t icon, uint16_t fg, uint16_t bg);

void gfx_draw_text(uint16_t x, uint16_t y, const char *str, uint16_t fg, uint16_t bg, uint8_t font_id);

void gfx_draw_text_box(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    const char *str,
    uint16_t fg,
    uint16_t bg,
    uint8_t font_id,
    gfx_align_t align
);

void gfx_draw_pill(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    uint8_t radius,
    icon_id_t icon,
    const char *label,
    uint16_t fg,
    uint16_t bg,
    uint16_t border,
    uint16_t outer_bg,
    uint8_t font_id
);

void gfx_draw_row_box(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    uint8_t radius,
    uint8_t pad_x,
    const char *left_text,
    const char *right_text,
    uint16_t fg_left,
    uint16_t fg_right,
    uint16_t bg,
    uint16_t border,
    uint16_t outer_bg,
    uint8_t border_w,
    uint8_t font_id
);

void gfx_draw_vscrollbar(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    uint16_t thumb_y_rel,
    uint16_t thumb_h,
    uint16_t track_col,
    uint16_t thumb_col,
    uint16_t outer_bg
);

void gfx_draw_power_bar(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    uint8_t pct,
    uint8_t segments,
    uint16_t c0,
    uint16_t c1,
    uint16_t c2,
    uint16_t c3,
    uint16_t well_bg,
    uint16_t dim_seg,
    uint16_t border,
    uint16_t outer_bg
);

void gfx_draw_sparkline(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    const uint16_t *samples,
    uint8_t count,
    uint8_t head,
    uint16_t max_val,
    uint16_t fg,
    uint16_t fill_col,
    uint16_t grid_col,
    uint16_t bg
);

void gfx_draw_dual_graph(
    uint16_t x,
    uint16_t y,
    uint16_t w,
    uint16_t h,
    const uint16_t *temp_samples,
    const uint8_t *pwr_samples,
    uint8_t count,
    uint8_t head,
    uint16_t temp_max,
    uint16_t target_c,
    uint16_t temp_col,
    uint16_t pwr_col,
    uint16_t pwr_fill_col,
    uint16_t target_col,
    uint16_t grid_col,
    uint16_t bg
);
