#include "gfx.h"

#include "app_config.h"
#include "display.h"
#include "font_aa.h"

/* Small shared blit tile buffer (2.5 KB in BSS, safe within 32 KB SRAM) */
static uint16_t g_tile_buf[1280];

static uint16_t rgb565_blend4(uint16_t fg, uint16_t bg, uint8_t a) {
    if (a == 0u) return bg;
    if (a >= 15u) return fg;
    uint32_t inv = 15u - (uint32_t)a;
    uint32_t r = ((((uint32_t)(fg >> 11) & 0x1Fu) * a) + (((uint32_t)(bg >> 11) & 0x1Fu) * inv) + 7u) / 15u;
    uint32_t g = ((((uint32_t)(fg >> 5) & 0x3Fu) * a) + (((uint32_t)(bg >> 5) & 0x3Fu) * inv) + 7u) / 15u;
    uint32_t b = (((uint32_t)(fg & 0x1Fu) * a) + ((uint32_t)(bg & 0x1Fu) * inv) + 7u) / 15u;
    return (uint16_t)((r << 11) | (g << 5) | b);
}

static uint16_t rgb565_lerp(uint16_t c0, uint16_t c1, uint32_t num, uint32_t den) {
    if (den == 0u || num == 0u) return c0;
    if (num >= den) return c1;
    uint32_t inv = den - num;
    uint32_t r = ((((uint32_t)(c0 >> 11) & 0x1Fu) * inv) + (((uint32_t)(c1 >> 11) & 0x1Fu) * num) + den / 2u) / den;
    uint32_t g = ((((uint32_t)(c0 >> 5) & 0x3Fu) * inv) + (((uint32_t)(c1 >> 5) & 0x3Fu) * num) + den / 2u) / den;
    uint32_t b = (((uint32_t)(c0 & 0x1Fu) * inv) + ((uint32_t)(c1 & 0x1Fu) * num) + den / 2u) / den;
    return (uint16_t)((r << 11) | (g << 5) | b);
}

/* 4x4 subpixel AA rounded-corner pixel evaluator (integer-only, Cortex-M4 fast) */
static uint16_t eval_round_rect_px(
    uint16_t px,
    uint16_t py,
    uint16_t w,
    uint16_t h,
    uint8_t r,
    uint8_t bw,
    uint16_t fill,
    uint16_t border,
    uint16_t outer_bg
) {
    if (r == 0u) {
        if (bw > 0u && (px < bw || px >= (uint16_t)(w - bw) || py < bw || py >= (uint16_t)(h - bw))) {
            return border;
        }
        return fill;
    }

    uint16_t cx_dist = 0u;
    uint16_t cy_dist = 0u;
    uint8_t in_corner_x = 0u;
    uint8_t in_corner_y = 0u;

    if (px < r) {
        cx_dist = px;
        in_corner_x = 1u;
    } else if (px >= (uint16_t)(w - r)) {
        cx_dist = (uint16_t)((w - 1u) - px);
        in_corner_x = 1u;
    }

    if (py < r) {
        cy_dist = py;
        in_corner_y = 1u;
    } else if (py >= (uint16_t)(h - r)) {
        cy_dist = (uint16_t)((h - 1u) - py);
        in_corner_y = 1u;
    }

    if (in_corner_x == 0u || in_corner_y == 0u) {
        if (bw > 0u && (px < bw || px >= (uint16_t)(w - bw) || py < bw || py >= (uint16_t)(h - bw))) {
            return border;
        }
        return fill;
    }

    int32_t r8 = (int32_t)r * 8;
    int32_t ri8 = (bw < r) ? ((int32_t)(r - bw) * 8) : 0;
    int32_t r2 = r8 * r8;
    int32_t ri2 = ri8 * ri8;

    uint32_t out_cov = 0u;
    uint32_t in_cov = 0u;
    int32_t base_x = (int32_t)cx_dist * 8;
    int32_t base_y = (int32_t)cy_dist * 8;

    for (int32_t sy = 1; sy <= 7; sy += 2) {
        int32_t dy = r8 - (base_y + sy);
        int32_t dy2 = dy * dy;
        for (int32_t sx = 1; sx <= 7; sx += 2) {
            int32_t dx = r8 - (base_x + sx);
            int32_t d2 = dx * dx + dy2;
            if (d2 <= r2) {
                out_cov++;
                if (bw == 0u || d2 <= ri2) {
                    in_cov++;
                }
            }
        }
    }

    if (out_cov == 0u) return outer_bg;
    if (out_cov == 16u && in_cov == 16u) return fill;
    if (out_cov == 16u && in_cov == 0u) return border;

    uint8_t a_out = (uint8_t)((out_cov * 15u + 8u) >> 4);
    uint16_t inner_col;
    if (bw == 0u || in_cov == out_cov) {
        inner_col = fill;
    } else if (in_cov == 0u) {
        inner_col = border;
    } else {
        uint8_t a_in = (uint8_t)((in_cov * 15u + (out_cov / 2u)) / out_cov);
        inner_col = rgb565_blend4(fill, border, a_in);
    }
    return rgb565_blend4(inner_col, outer_bg, a_out);
}

/* Blend a 4bpp alpha bitmap (glyph or icon) into the current strip of g_tile_buf */
static void blend_bitmap_into_strip(
    uint16_t buf_w,
    uint16_t strip_y0,
    uint16_t strip_h,
    int32_t dst_x,
    int32_t dst_y,
    uint8_t bm_w,
    uint8_t bm_h,
    const uint8_t *bm,
    uint16_t fg
) {
    if (bm == NULL || bm_w == 0u || bm_h == 0u) return;

    int32_t y_start = (dst_y < (int32_t)strip_y0) ? ((int32_t)strip_y0 - dst_y) : 0;
    int32_t y_end = ((int32_t)(strip_y0 + strip_h) - dst_y);
    if (y_end > (int32_t)bm_h) y_end = (int32_t)bm_h;
    if (y_start >= y_end) return;

    int32_t x_start = (dst_x < 0) ? -dst_x : 0;
    int32_t x_end = (int32_t)buf_w - dst_x;
    if (x_end > (int32_t)bm_w) x_end = (int32_t)bm_w;
    if (x_start >= x_end) return;

    for (int32_t sy = y_start; sy < y_end; ++sy) {
        uint32_t row_off = (uint32_t)((dst_y + sy) - (int32_t)strip_y0) * (uint32_t)buf_w;
        uint32_t bm_row = (uint32_t)sy * (uint32_t)bm_w;
        for (int32_t sx = x_start; sx < x_end; ++sx) {
            uint32_t idx = bm_row + (uint32_t)sx;
            uint8_t packed = bm[idx >> 1];
            uint8_t alpha = ((idx & 1u) == 0u) ? (uint8_t)(packed >> 4) : (uint8_t)(packed & 0x0Fu);
            if (alpha > 0u) {
                uint32_t px_idx = row_off + (uint32_t)(dst_x + sx);
                g_tile_buf[px_idx] = rgb565_blend4(fg, g_tile_buf[px_idx], alpha);
            }
        }
    }
}

static void blend_text_into_strip(
    uint16_t buf_w,
    uint16_t strip_y0,
    uint16_t strip_h,
    int32_t tx,
    int32_t ty,
    const char *str,
    uint16_t fg,
    uint8_t font_id
) {
    if (str == NULL) return;
    int32_t cur_x = tx;
    while (*str != '\0') {
        font_aa_glyph_t g;
        const uint8_t *bm = font_aa_get_glyph(font_id, *str, &g);
        if (bm != NULL) {
            blend_bitmap_into_strip(
                buf_w, strip_y0, strip_h,
                cur_x + (int32_t)g.x_off,
                ty + (int32_t)g.y_off,
                g.w, g.h, bm, fg
            );
        }
        cur_x += (int32_t)g.advance;
        if (cur_x >= (int32_t)buf_w) break;
        str++;
    }
}

void gfx_fill_rect(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t color) {
    display_fill_rect(x, y, w, h, color);
}

void gfx_draw_hline(uint16_t x, uint16_t y, uint16_t w, uint16_t color) {
    display_fill_rect(x, y, w, 1u, color);
}

void gfx_draw_vline(uint16_t x, uint16_t y, uint16_t h, uint16_t color) {
    display_fill_rect(x, y, 1u, h, color);
}

void gfx_draw_rect(uint16_t x, uint16_t y, uint16_t w, uint16_t h, uint16_t color) {
    if (w == 0u || h == 0u) return;
    gfx_draw_hline(x, y, w, color);
    gfx_draw_hline(x, (uint16_t)(y + h - 1u), w, color);
    gfx_draw_vline(x, y, h, color);
    gfx_draw_vline((uint16_t)(x + w - 1u), y, h, color);
}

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
) {
    if (w == 0u || h == 0u) return;
    if (w > LCD_WIDTH) w = LCD_WIDTH;
    if (radius > (uint8_t)(w / 2u)) radius = (uint8_t)(w / 2u);
    if (radius > (uint8_t)(h / 2u)) radius = (uint8_t)(h / 2u);
    if (radius > 14u) radius = 14u;

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    /* Fast path: draw top rounded cap, middle solid fill + borders, bottom rounded cap */
    uint16_t cap_h = (uint16_t)radius;
    if (cap_h == 0u) {
        if (border_w == 0u) {
            display_fill_rect(x, y, w, h, fill);
        } else {
            display_fill_rect(x, y, w, h, fill);
            for (uint8_t b = 0u; b < border_w; ++b) {
                gfx_draw_rect((uint16_t)(x + b), (uint16_t)(y + b),
                              (uint16_t)(w - 2u * b), (uint16_t)(h - 2u * b), border);
            }
        }
        return;
    }

    /* Top cap [0 .. cap_h) */
    for (uint16_t row0 = 0u; row0 < cap_h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(cap_h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = eval_round_rect_px(c, gy, w, h, radius, border_w, fill, border, outer_bg);
            }
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }

    /* Middle straight body [cap_h .. h - cap_h) */
    if (h > (uint16_t)(2u * cap_h)) {
        uint16_t mid_y = (uint16_t)(y + cap_h);
        uint16_t mid_h = (uint16_t)(h - 2u * cap_h);
        if (border_w == 0u) {
            display_fill_rect(x, mid_y, w, mid_h, fill);
        } else {
            display_fill_rect(x, mid_y, border_w, mid_h, border);
            if (w > (uint16_t)(2u * border_w)) {
                display_fill_rect((uint16_t)(x + border_w), mid_y, (uint16_t)(w - 2u * border_w), mid_h, fill);
            }
            display_fill_rect((uint16_t)(x + w - border_w), mid_y, border_w, mid_h, border);
        }
    }

    /* Bottom cap [h - cap_h .. h) */
    uint16_t bot_start = (uint16_t)(h - cap_h);
    for (uint16_t row0 = bot_start; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = eval_round_rect_px(c, gy, w, h, radius, border_w, fill, border, outer_bg);
            }
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

void gfx_draw_icon(uint16_t x, uint16_t y, icon_id_t icon, uint16_t fg, uint16_t bg) {
    uint8_t iw = 0u;
    uint8_t ih = 0u;
    const uint8_t *bm = icons_aa_get(icon, &iw, &ih);
    if (bm == NULL || iw == 0u || ih == 0u) return;

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * iw));
    if (strip_rows == 0u) return;

    for (uint16_t row0 = 0u; row0 < ih; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(ih - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        uint32_t total = (uint32_t)iw * chunk_h;
        for (uint32_t i = 0u; i < total; ++i) {
            g_tile_buf[i] = bg;
        }
        blend_bitmap_into_strip(iw, row0, chunk_h, 0, 0, iw, ih, bm, fg);
        display_blit_rgb565(x, (uint16_t)(y + row0), iw, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w == 0u || h == 0u) return;
    if (w > LCD_WIDTH) w = LCD_WIDTH;
    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    uint16_t tw = font_aa_measure_text(font_id, str);
    uint8_t fh = font_aa_height(font_id);
    int32_t tx = 0;
    if (align == GFX_ALIGN_CENTER) {
        tx = ((int32_t)w - (int32_t)tw) / 2;
    } else if (align == GFX_ALIGN_RIGHT) {
        tx = (int32_t)w - (int32_t)tw;
    }
    int32_t ty = ((int32_t)h - (int32_t)fh) / 2;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        uint32_t total = (uint32_t)w * chunk_h;
        for (uint32_t i = 0u; i < total; ++i) {
            g_tile_buf[i] = bg;
        }
        blend_text_into_strip(w, row0, chunk_h, tx, ty, str, fg, font_id);
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

void gfx_draw_text(uint16_t x, uint16_t y, const char *str, uint16_t fg, uint16_t bg, uint8_t font_id) {
    if (str == NULL || *str == '\0') return;
    uint16_t tw = font_aa_measure_text(font_id, str);
    uint8_t fh = font_aa_height(font_id);
    if (tw == 0u || fh == 0u) return;
    if ((uint32_t)x + tw > LCD_WIDTH) {
        if (x >= LCD_WIDTH) return;
        tw = (uint16_t)(LCD_WIDTH - x);
    }
    gfx_draw_text_box(x, y, tw, fh, str, fg, bg, font_id, GFX_ALIGN_LEFT);
}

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
) {
    if (w == 0u || h == 0u) return;
    if (w > LCD_WIDTH) w = LCD_WIDTH;
    if (radius > (uint8_t)(h / 2u)) radius = (uint8_t)(h / 2u);
    if (radius > (uint8_t)(w / 2u)) radius = (uint8_t)(w / 2u);

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    uint8_t iw = 0u;
    uint8_t ih = 0u;
    const uint8_t *ibm = (icon != ICON_NONE) ? icons_aa_get(icon, &iw, &ih) : NULL;
    uint16_t tw = (label != NULL) ? font_aa_measure_text(font_id, label) : 0u;
    uint8_t fh = font_aa_height(font_id);
    uint16_t gap = (ibm != NULL && tw > 0u) ? 4u : 0u;
    uint16_t content_w = (uint16_t)(iw + gap + tw);
    int32_t start_x = ((int32_t)w - (int32_t)content_w) / 2;
    int32_t icon_y = ((int32_t)h - (int32_t)ih) / 2;
    int32_t text_y = ((int32_t)h - (int32_t)fh) / 2;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = eval_round_rect_px(c, gy, w, h, radius, 1u, bg, border, outer_bg);
            }
        }
        if (ibm != NULL) {
            blend_bitmap_into_strip(w, row0, chunk_h, start_x, icon_y, iw, ih, ibm, fg);
        }
        if (label != NULL && tw > 0u) {
            blend_text_into_strip(w, row0, chunk_h, start_x + (int32_t)iw + (int32_t)gap, text_y, label, fg, font_id);
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w == 0u || h == 0u) return;
    if (w > LCD_WIDTH) w = LCD_WIDTH;
    if (radius > (uint8_t)(h / 2u)) radius = (uint8_t)(h / 2u);
    if (radius > (uint8_t)(w / 2u)) radius = (uint8_t)(w / 2u);

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    uint8_t fh = font_aa_height(font_id);
    int32_t ty = ((int32_t)h - (int32_t)fh) / 2;
    int32_t left_x = (int32_t)pad_x;
    uint16_t right_w = (right_text != NULL) ? font_aa_measure_text(font_id, right_text) : 0u;
    int32_t right_x = (int32_t)w - (int32_t)pad_x - (int32_t)right_w;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = eval_round_rect_px(c, gy, w, h, radius, border_w, bg, border, outer_bg);
            }
        }
        if (left_text != NULL && *left_text != '\0') {
            blend_text_into_strip(w, row0, chunk_h, left_x, ty, left_text, fg_left, font_id);
        }
        if (right_text != NULL && *right_text != '\0') {
            blend_text_into_strip(w, row0, chunk_h, right_x, ty, right_text, fg_right, font_id);
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w == 0u || h == 0u) return;
    if (w > 16u) w = 16u;
    uint8_t r = (uint8_t)(w / 2u);
    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t rr = 0u; rr < chunk_h; ++rr) {
            uint16_t gy = (uint16_t)(row0 + rr);
            uint32_t off = (uint32_t)rr * w;
            uint8_t in_thumb = (thumb_h > 0u && gy >= thumb_y_rel && gy < (uint16_t)(thumb_y_rel + thumb_h)) ? 1u : 0u;
            for (uint16_t c = 0u; c < w; ++c) {
                uint16_t px = eval_round_rect_px(c, gy, w, h, r, 0u, track_col, track_col, outer_bg);
                if (in_thumb != 0u) {
                    px = eval_round_rect_px(c, (uint16_t)(gy - thumb_y_rel), w, thumb_h, r, 0u, thumb_col, thumb_col, px);
                }
                g_tile_buf[off + c] = px;
            }
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w < 12u || h < 6u || segments == 0u) return;
    if (w > LCD_WIDTH) w = LCD_WIDTH;
    if (pct > 100u) pct = 100u;

    uint8_t radius = (uint8_t)(h / 2u);
    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    uint32_t inner_x = 3u;
    uint32_t inner_w = (uint32_t)w - 6u;
    uint32_t filled = ((uint32_t)pct * (uint32_t)segments + 50u) / 100u;
    if (pct > 0u && filled == 0u) filled = 1u;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;
        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = eval_round_rect_px(c, gy, w, h, radius, 1u, well_bg, border, outer_bg);
            }
            if (gy >= 3u && gy < (uint16_t)(h - 3u)) {
                for (uint32_t s = 0u; s < segments; ++s) {
                    uint32_t sx0 = inner_x + (s * inner_w) / segments;
                    uint32_t sx1 = inner_x + ((s + 1u) * inner_w) / segments;
                    if (sx1 > sx0 + 2u) sx1 -= 2u; /* 2px clean gap between segments */
                    uint16_t col = dim_seg;
                    if (s < filled) {
                        uint32_t pos = (segments > 1u) ? ((s * 100u) / (segments - 1u)) : 0u;
                        if (pos < 45u) {
                            col = rgb565_lerp(c0, c1, pos, 45u);
                        } else if (pos < 78u) {
                            col = rgb565_lerp(c1, c2, pos - 45u, 33u);
                        } else {
                            col = rgb565_lerp(c2, c3, pos - 78u, 22u);
                        }
                    }
                    for (uint32_t sx = sx0; sx < sx1 && sx < (uint32_t)(w - 3u); ++sx) {
                        g_tile_buf[off + sx] = col;
                    }
                }
            }
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w == 0u || h < 4u || samples == NULL || max_val == 0u) return;
    if (w > 180u) w = 180u;

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;

        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint8_t is_mid = (gy == h / 2u) ? 1u : 0u;
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                g_tile_buf[off + c] = (is_mid != 0u && ((c & 3u) < 2u)) ? grid_col : bg;
            }
        }

        if (count > 0u) {
            uint16_t prev_local = (uint16_t)(h - 1u);
            for (uint16_t px = 0u; px < w; ++px) {
                uint32_t idx_rel = ((uint32_t)px * count) / w;
                uint32_t oldest = (head + 64u - count) & 63u;
                uint32_t idx = (oldest + idx_rel) & 63u;
                uint32_t val = samples[idx];
                if (val > max_val) val = max_val;
                uint16_t py = (uint16_t)((h - 1u) - ((val * (uint32_t)(h - 2u)) / max_val));
                if (px == 0u) prev_local = py;

                /* Subtle shaded area fill under curve */
                for (uint16_t fy = (uint16_t)(py + 1u); fy < h; ++fy) {
                    if (fy >= row0 && fy < (uint16_t)(row0 + chunk_h)) {
                        g_tile_buf[(uint32_t)(fy - row0) * w + px] = fill_col;
                    }
                }

                uint16_t y_lo = (py < prev_local) ? py : prev_local;
                uint16_t y_hi = (py > prev_local) ? py : prev_local;
                if (y_hi + 1u < h) y_hi++; /* Crisp 2px stroke */
                for (uint16_t ly = y_lo; ly <= y_hi; ++ly) {
                    if (ly >= row0 && ly < (uint16_t)(row0 + chunk_h)) {
                        g_tile_buf[(uint32_t)(ly - row0) * w + px] = fg;
                    }
                }
                prev_local = py;
            }
        }
        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}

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
) {
    if (w == 0u || h < 8u || temp_samples == NULL || pwr_samples == NULL || temp_max == 0u) return;
    if (w > 300u) w = 300u;

    uint16_t strip_rows = (uint16_t)(sizeof(g_tile_buf) / (sizeof(uint16_t) * w));
    if (strip_rows == 0u) return;

    uint16_t target_y = 0u;
    uint8_t has_target = 0u;
    if (target_c > 0u) {
        uint32_t tval = (target_c > temp_max) ? temp_max : target_c;
        target_y = (uint16_t)((h - 1u) - ((tval * (uint32_t)(h - 2u)) / temp_max));
        has_target = 1u;
    }

    uint16_t vx1 = (uint16_t)(w / 4u);
    uint16_t vx2 = (uint16_t)(w / 2u);
    uint16_t vx3 = (uint16_t)((3u * (uint32_t)w) / 4u);
    uint16_t hy1 = (uint16_t)(h / 4u);
    uint16_t hy2 = (uint16_t)(h / 2u);
    uint16_t hy3 = (uint16_t)((3u * (uint32_t)h) / 4u);

    for (uint16_t row0 = 0u; row0 < h; row0 = (uint16_t)(row0 + strip_rows)) {
        uint16_t chunk_h = (uint16_t)(h - row0);
        if (chunk_h > strip_rows) chunk_h = strip_rows;

        for (uint16_t r = 0u; r < chunk_h; ++r) {
            uint16_t gy = (uint16_t)(row0 + r);
            uint8_t is_hgrid = (gy == hy1 || gy == hy2 || gy == hy3) ? 1u : 0u;
            uint8_t is_target = (has_target != 0u && gy == target_y) ? 1u : 0u;
            uint32_t off = (uint32_t)r * w;
            for (uint16_t c = 0u; c < w; ++c) {
                uint16_t col = bg;
                if (is_hgrid != 0u && ((c % 6u) == 0u)) {
                    col = grid_col;
                } else if ((c == vx1 || c == vx2 || c == vx3) && ((gy % 6u) == 0u)) {
                    col = grid_col;
                }
                if (is_target != 0u && ((c & 7u) < 4u)) {
                    col = target_col;
                }
                g_tile_buf[off + c] = col;
            }
        }

        if (count > 0u) {
            uint32_t oldest = (head + 64u - count) & 63u;
            uint16_t prev_ty = (uint16_t)(h - 1u);
            uint16_t prev_py = (uint16_t)(h - 1u);

            for (uint16_t px = 0u; px < w; ++px) {
                uint32_t idx_rel = ((uint32_t)px * count) / w;
                uint32_t idx = (oldest + idx_rel) & 63u;

                /* Power area fill + amber outline */
                uint32_t pval = pwr_samples[idx];
                if (pval > 100u) pval = 100u;
                uint16_t py = (uint16_t)((h - 1u) - ((pval * (uint32_t)(h - 2u)) / 100u));
                if (px == 0u) prev_py = py;

                if (pval > 0u) {
                    for (uint16_t fy = py; fy < h; ++fy) {
                        if (fy >= row0 && fy < (uint16_t)(row0 + chunk_h)) {
                            g_tile_buf[(uint32_t)(fy - row0) * w + px] = pwr_fill_col;
                        }
                    }
                }
                uint16_t p_lo = (py < prev_py) ? py : prev_py;
                uint16_t p_hi = (py > prev_py) ? py : prev_py;
                for (uint16_t ly = p_lo; ly <= p_hi; ++ly) {
                    if (ly >= row0 && ly < (uint16_t)(row0 + chunk_h)) {
                        g_tile_buf[(uint32_t)(ly - row0) * w + px] = pwr_col;
                    }
                }
                prev_py = py;

                /* Bold 2px temperature trace on top */
                uint32_t tval = temp_samples[idx];
                if (tval > temp_max) tval = temp_max;
                uint16_t ty = (uint16_t)((h - 1u) - ((tval * (uint32_t)(h - 2u)) / temp_max));
                if (px == 0u) prev_ty = ty;

                uint16_t t_lo = (ty < prev_ty) ? ty : prev_ty;
                uint16_t t_hi = (ty > prev_ty) ? ty : prev_ty;
                if (t_hi + 1u < h) t_hi++;
                for (uint16_t ly = t_lo; ly <= t_hi; ++ly) {
                    if (ly >= row0 && ly < (uint16_t)(row0 + chunk_h)) {
                        g_tile_buf[(uint32_t)(ly - row0) * w + px] = temp_col;
                    }
                }
                prev_ty = ty;
            }
        }

        display_blit_rgb565(x, (uint16_t)(y + row0), w, chunk_h, g_tile_buf);
    }
}
