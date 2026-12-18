"""
Generate 4bpp anti-aliased proportional font tables (src/font_aa.h, src/font_aa.c)
and 4bpp anti-aliased vector icon tables (src/icons_aa.h, src/icons_aa.c)
for OpenDWS-200 v1.2.
"""

import math
import os
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_DIR = os.path.join(REPO_ROOT, "src")

# Font specs: (id_name, ttf_path, px_size, variation, line_h, baseline_y, char_range)
# Note: codes 0x7F..0x86 are mapped to U+00B0 ('°') and German umlauts (ÄÖÜäöüß)
SPECIAL_CHARS = {
    "\u00b0": 0x7F,
    "\u00c4": 0x80,  # Ä
    "\u00d6": 0x81,  # Ö
    "\u00dc": 0x82,  # Ü
    "\u00e4": 0x83,  # ä
    "\u00f6": 0x84,  # ö
    "\u00fc": 0x85,  # ü
    "\u00df": 0x86,  # ß
}
ASCII_ALL = [chr(c) for c in range(0x20, 0x7F)] + list(SPECIAL_CHARS.keys())
HERO_CHARS = list(" 0123456789-OPEN!C") + ["\u00b0"]


def load_font(path, size, variation=None):
    f = ImageFont.truetype(path, size)
    if variation:
        try:
            f.set_variation_by_name(variation)
        except Exception:
            pass
    return f


def pack_4bpp(alpha_bytes):
    out = []
    n = len(alpha_bytes)
    for i in range(0, n, 2):
        hi = (alpha_bytes[i] * 15 + 127) // 255
        lo = ((alpha_bytes[i + 1] * 15 + 127) // 255) if (i + 1 < n) else 0
        out.append(((hi & 0x0F) << 4) | (lo & 0x0F))
    return out


def rasterize_font(font, line_h, chars, monospace_digits=True):
    """
    Rasterize each char into a tight bounding box (gw, gh, x_off, y_off, advance).
    Using 4x supersampling produces ultra-clean 4bpp edges at small sizes.
    """
    s = 4
    # Measure common ascent using 'H0°' to align vertically in [0..line_h)
    probe = Image.new("L", (128 * s, 128 * s), 0)
    pd = ImageDraw.Draw(probe)
    # Use a 4x larger font for crisp supersampling
    big_font = load_font(font.path, font.size * s, None)
    try:
        big_font.set_variation_by_axes(font.get_variation_axes())
    except Exception:
        pass
    try:
        # Preserve Bahnschrift SemiBold if set
        if "bahnschrift" in font.path.lower():
            big_font.set_variation_by_name("SemiBold")
    except Exception:
        pass

    ascent, descent = big_font.getmetrics()
    # Center cap-height nicely inside line_h
    ref_bb = pd.textbbox((0, 0), "0H", font=big_font)
    cap_top = ref_bb[1]
    cap_bot = ref_bb[3]
    cap_h = cap_bot - cap_top
    target_h = line_h * s
    y_draw = (target_h - cap_h) // 2 - cap_top

    # Compute uniform digit advance so numbers never jitter horizontally
    digit_adv = 0
    if monospace_digits:
        for ch in "0123456789":
            w = int(round(pd.textlength(ch, font=big_font) / s))
            if w > digit_adv:
                digit_adv = w

    glyphs = {}
    for ch in chars:
        code = SPECIAL_CHARS.get(ch, ord(ch))
        raw_adv = max(1, int(round(pd.textlength(ch, font=big_font) / s)))
        adv = digit_adv if (monospace_digits and ch in "0123456789") else raw_adv

        if ch == " ":
            glyphs[code] = (0, 0, 0, 0, adv, [])
            continue

        cw = max(adv + 6, 16) * s
        ch_h = (line_h + 4) * s
        canvas = Image.new("L", (cw, ch_h), 0)
        cd = ImageDraw.Draw(canvas)
        # Center digits inside uniform digit_adv cell
        dx = 0
        if monospace_digits and ch in "0123456789":
            actual_w = pd.textlength(ch, font=big_font)
            dx = int(round((digit_adv * s - actual_w) / 2.0))
        x_pad = 2 * s
        y_pad = 2 * s
        cd.text((x_pad + dx, y_pad + y_draw), ch, font=big_font, fill=255)

        down = canvas.resize((cw // s, ch_h // s), Image.Resampling.BOX)
        # Crop strictly to non-zero pixels within [0..line_h) vertically
        px = down.load()
        dw, dh = down.size
        min_x, min_y, max_x, max_y = dw, dh, -1, -1
        for yy in range(2, 2 + line_h):
            for xx in range(dw):
                if px[xx, yy] >= 9:  # alpha >= 1/15
                    if xx < min_x: min_x = xx
                    if xx > max_x: max_x = xx
                    if yy < min_y: min_y = yy
                    if yy > max_y: max_y = yy

        if max_x < min_x:
            glyphs[code] = (0, 0, 0, 0, adv, [])
            continue

        gw = max_x - min_x + 1
        gh = max_y - min_y + 1
        x_off = min_x - 2
        y_off = min_y - 2
        alpha = []
        for yy in range(min_y, max_y + 1):
            for xx in range(min_x, max_x + 1):
                alpha.append(px[xx, yy])
        packed = pack_4bpp(alpha)
        glyphs[code] = (gw, gh, x_off, y_off, adv, packed)

    return glyphs


def render_icon_4bpp(kind, w, h):
    """Render clean Lucide-style anti-aliased icon to 4bpp packed alpha array."""
    s = 4
    sw_img, sh_img = w * s, h * s
    tmp = Image.new("L", (sw_img, sh_img), 0)
    d = ImageDraw.Draw(tmp)
    sw = max(2, int(round(min(w, h) * 0.12 * s)))

    def p(nx, ny):
        return (int(round(nx * sw_img)), int(round(ny * sh_img)))

    if kind == "flame":
        pts = [
            p(0.50, 0.08), p(0.68, 0.34), p(0.77, 0.56), p(0.70, 0.80),
            p(0.50, 0.92), p(0.30, 0.80), p(0.23, 0.56), p(0.35, 0.36),
            p(0.42, 0.44), p(0.46, 0.24)
        ]
        d.polygon(pts, fill=255)
        inner = [p(0.50, 0.52), p(0.60, 0.69), p(0.50, 0.83), p(0.40, 0.69)]
        d.polygon(inner, fill=0)
    elif kind == "check":
        d.line([p(0.16, 0.54), p(0.42, 0.78), p(0.86, 0.24)], fill=255, width=int(sw * 1.4), joint="curve")
    elif kind == "usb":
        d.line([p(0.50, 0.88), p(0.50, 0.16)], fill=255, width=sw)
        d.polygon([p(0.50, 0.08), p(0.35, 0.28), p(0.65, 0.28)], fill=255)
        d.line([p(0.50, 0.68), p(0.24, 0.52), p(0.24, 0.36)], fill=255, width=sw, joint="curve")
        d.ellipse([p(0.13, 0.24), p(0.35, 0.46)], fill=255)
        d.line([p(0.50, 0.62), p(0.76, 0.46), p(0.76, 0.34)], fill=255, width=sw, joint="curve")
        d.rectangle([p(0.66, 0.23), p(0.86, 0.41)], fill=255)
        d.ellipse([p(0.37, 0.75), p(0.63, 0.96)], fill=255)
    elif kind == "iron":
        d.line([p(0.14, 0.86), p(0.45, 0.55)], fill=255, width=int(sw * 2.2))
        d.line([p(0.47, 0.53), p(0.72, 0.28)], fill=255, width=int(sw * 1.1))
        d.polygon([p(0.70, 0.30), p(0.88, 0.12), p(0.76, 0.36)], fill=255)
    elif kind == "moon":
        d.ellipse([p(0.14, 0.12), p(0.86, 0.88)], fill=255)
        d.ellipse([p(0.36, 0.06), p(0.96, 0.68)], fill=0)
    elif kind == "bolt":
        pts = [
            p(0.56, 0.06), p(0.20, 0.54), p(0.48, 0.54),
            p(0.38, 0.94), p(0.80, 0.44), p(0.52, 0.44)
        ]
        d.polygon(pts, fill=255)
    elif kind == "alert":
        d.polygon([p(0.50, 0.08), p(0.92, 0.88), p(0.08, 0.88)], outline=255, width=int(sw * 1.15))
        d.line([p(0.50, 0.33), p(0.50, 0.63)], fill=255, width=int(sw * 1.25))
        d.ellipse([p(0.43, 0.70), p(0.57, 0.84)], fill=255)
    elif kind == "lift":
        d.line([p(0.50, 0.72), p(0.50, 0.22)], fill=255, width=int(sw * 1.3))
        d.line([p(0.26, 0.44), p(0.50, 0.20), p(0.74, 0.44)], fill=255, width=int(sw * 1.3), joint="curve")
        d.line([p(0.18, 0.86), p(0.82, 0.86)], fill=255, width=int(sw * 1.2))
    elif kind == "gear":
        d.ellipse([p(0.26, 0.26), p(0.74, 0.74)], outline=255, width=int(sw * 1.2))
        for a in range(0, 360, 45):
            rad = math.radians(a)
            x0 = 0.5 + 0.25 * math.cos(rad)
            y0 = 0.5 + 0.25 * math.sin(rad)
            x1 = 0.5 + 0.43 * math.cos(rad)
            y1 = 0.5 + 0.43 * math.sin(rad)
            d.line([p(x0, y0), p(x1, y1)], fill=255, width=int(sw * 1.3))
    elif kind == "chart":
        d.line([p(0.12, 0.84), p(0.36, 0.52), p(0.56, 0.64), p(0.88, 0.20)], fill=255, width=int(sw * 1.35), joint="curve")
    elif kind == "broken_tip":
        # Soldering iron cartridge with bold X overlay
        d.rounded_rectangle([p(0.04, 0.36), p(0.36, 0.64)], radius=int(0.08 * sh_img), fill=255)
        d.rectangle([p(0.36, 0.42), p(0.48, 0.58)], fill=255)
        d.polygon([p(0.50, 0.44), p(0.82, 0.46), p(0.95, 0.50), p(0.82, 0.54), p(0.50, 0.56)], fill=255)
        # Cut gap + draw bold X
        d.line([p(0.54, 0.16), p(0.88, 0.84)], fill=255, width=int(sw * 1.5))
        d.line([p(0.88, 0.16), p(0.54, 0.84)], fill=255, width=int(sw * 1.5))
    elif kind == "no_tip":
        # Handle on left, gap with vertical dashed break, tip on right
        d.rounded_rectangle([p(0.04, 0.34), p(0.36, 0.66)], radius=int(0.08 * sh_img), fill=255)
        d.rectangle([p(0.36, 0.41), p(0.44, 0.59)], fill=255)
        d.line([p(0.52, 0.22), p(0.52, 0.78)], fill=255, width=int(sw * 0.9))
        d.line([p(0.60, 0.22), p(0.60, 0.78)], fill=255, width=int(sw * 0.9))
        d.polygon([p(0.68, 0.43), p(0.86, 0.45), p(0.96, 0.50), p(0.86, 0.55), p(0.68, 0.57)], fill=255)

    down = tmp.resize((w, h), Image.Resampling.LANCZOS)
    alpha = list(down.getdata())
    return pack_4bpp(alpha)


def format_c_bytes(data, indent="    ", per_line=16):
    lines = []
    for i in range(0, len(data), per_line):
        chunk = data[i : i + per_line]
        lines.append(indent + ", ".join(f"0x{b:02X}u" for b in chunk) + ",")
    return "\n".join(lines)


def generate_fonts():
    font_specs = [
        ("tiny",  r"C:\Windows\Fonts\segoeuib.ttf",    10, None,       12, ASCII_ALL),
        ("ui",    r"C:\Windows\Fonts\segoeuib.ttf",    12, None,       15, ASCII_ALL),
        ("med",   r"C:\Windows\Fonts\segoeuib.ttf",    16, None,       20, ASCII_ALL),
        ("title", r"C:\Windows\Fonts\bahnschrift.ttf", 23, "SemiBold", 26, ASCII_ALL),
        ("hero",  r"C:\Windows\Fonts\bahnschrift.ttf", 52, "SemiBold", 48, HERO_CHARS),
    ]

    all_fonts = []
    total_bytes = 0
    for name, path, px, var, lh, chars in font_specs:
        f = load_font(path, px, var)
        glyphs = rasterize_font(f, lh, chars, monospace_digits=True)
        blob = []
        meta = []
        for code in range(0x20, 0x87):
            if code in glyphs:
                gw, gh, xo, yo, adv, packed = glyphs[code]
                off = len(blob)
                blob.extend(packed)
                meta.append((off, gw, gh, xo, yo, adv))
            else:
                meta.append((0, 0, 0, 0, 0, 0))
        total_bytes += len(blob) + len(meta) * 8
        all_fonts.append((name, lh, meta, blob))
        print(f"Font {name:6s}: line_h={lh:2d}, blob={len(blob):6d} B")

    print(f"Total font data: {total_bytes} B ({total_bytes / 1024:.1f} KB)")

    h_path = os.path.join(SRC_DIR, "font_aa.h")
    with open(h_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(
"""#pragma once

#include <stdint.h>

#define FONT_DEG_CHAR "\\x7F"
#define FONT_DEG_CODE 0x7Fu
#define FONT_AE_UP    "\\x80"
#define FONT_OE_UP    "\\x81"
#define FONT_UE_UP    "\\x82"
#define FONT_AE_LO    "\\x83"
#define FONT_OE_LO    "\\x84"
#define FONT_UE_LO    "\\x85"
#define FONT_SZ       "\\x86"

typedef enum {
    FONT_ID_TINY  = 1, /* 10px proportional bold UI / pills / captions */
    FONT_ID_UI    = 2, /* 12px proportional bold menu / subtitles */
    FONT_ID_MED   = 3, /* 16px proportional bold presets / watt / values */
    FONT_ID_TITLE = 4, /* 23px Bahnschrift SemiBold titles & hero unit */
    FONT_ID_HERO  = 5  /* 52px Bahnschrift SemiBold hero temperature */
} font_id_t;

typedef struct {
    uint16_t offset;
    uint8_t  w;
    uint8_t  h;
    int8_t   x_off;
    int8_t   y_off;
    uint8_t  advance;
} font_aa_glyph_t;

uint8_t font_aa_height(uint8_t font_id);
uint8_t font_aa_advance(uint8_t font_id);
uint16_t font_aa_measure_text(uint8_t font_id, const char *str);
const uint8_t *font_aa_get_glyph(uint8_t font_id, char ch, font_aa_glyph_t *out_meta);
"""
        )

    c_path = os.path.join(SRC_DIR, "font_aa.c")
    with open(c_path, "w", encoding="utf-8", newline="\n") as fc:
        fc.write('#include "font_aa.h"\n\n#include <stddef.h>\n\n')
        for name, lh, meta, blob in all_fonts:
            fc.write(f"static const uint8_t g_font_{name}_data[] = {{\n")
            fc.write(format_c_bytes(blob if blob else [0]))
            fc.write("\n};\n\n")
            fc.write(f"static const font_aa_glyph_t g_font_{name}_meta[103] = {{\n")
            for i, (off, gw, gh, xo, yo, adv) in enumerate(meta):
                fc.write(f"    {{ {off}u, {gw}u, {gh}u, {xo}, {yo}, {adv}u }}, /* 0x{0x20 + i:02X} */\n")
            fc.write("};\n\n")

        fc.write(
"""static void select_font(
    uint8_t font_id,
    const font_aa_glyph_t **out_meta,
    const uint8_t **out_data,
    uint8_t *out_h
) {
    switch (font_id) {
    case FONT_ID_UI:
        *out_meta = g_font_ui_meta;
        *out_data = g_font_ui_data;
        *out_h = 15u;
        break;
    case FONT_ID_MED:
        *out_meta = g_font_med_meta;
        *out_data = g_font_med_data;
        *out_h = 20u;
        break;
    case FONT_ID_TITLE:
        *out_meta = g_font_title_meta;
        *out_data = g_font_title_data;
        *out_h = 26u;
        break;
    case FONT_ID_HERO:
        *out_meta = g_font_hero_meta;
        *out_data = g_font_hero_data;
        *out_h = 48u;
        break;
    case FONT_ID_TINY:
    default:
        *out_meta = g_font_tiny_meta;
        *out_data = g_font_tiny_data;
        *out_h = 12u;
        break;
    }
}

uint8_t font_aa_height(uint8_t font_id) {
    const font_aa_glyph_t *m = NULL;
    const uint8_t *d = NULL;
    uint8_t h = 12u;
    select_font(font_id, &m, &d, &h);
    return h;
}

uint8_t font_aa_advance(uint8_t font_id) {
    font_aa_glyph_t g;
    (void)font_aa_get_glyph(font_id, '0', &g);
    return g.advance;
}

const uint8_t *font_aa_get_glyph(uint8_t font_id, char ch, font_aa_glyph_t *out_meta) {
    const font_aa_glyph_t *table = NULL;
    const uint8_t *data = NULL;
    uint8_t h = 12u;
    select_font(font_id, &table, &data, &h);

    uint8_t uc = (uint8_t)ch;
    if (uc < 0x20u || uc > 0x86u) {
        uc = (uint8_t)' ';
    }
    const font_aa_glyph_t *g = &table[uc - 0x20u];
    if (out_meta != NULL) {
        *out_meta = *g;
    }
    if (g->w == 0u || g->h == 0u) {
        return NULL;
    }
    return &data[g->offset];
}

uint16_t font_aa_measure_text(uint8_t font_id, const char *str) {
    if (str == NULL) return 0u;
    uint16_t w = 0u;
    while (*str != '\\0') {
        font_aa_glyph_t g;
        (void)font_aa_get_glyph(font_id, *str, &g);
        w = (uint16_t)(w + g.advance);
        str++;
    }
    return w;
}
"""
        )


def generate_icons():
    icon_specs = [
        ("ICON_FLAME_12",      "flame",      12, 12),
        ("ICON_CHECK_12",      "check",      12, 12),
        ("ICON_USB_12",        "usb",        12, 12),
        ("ICON_IRON_12",       "iron",       12, 12),
        ("ICON_ALERT_12",      "alert",      12, 12),
        ("ICON_LIFT_12",       "lift",       12, 12),
        ("ICON_CHART_12",      "chart",      12, 12),
        ("ICON_GEAR_16",       "gear",       16, 16),
        ("ICON_MOON_20",       "moon",       20, 20),
        ("ICON_BOLT_32",       "bolt",       32, 32),
        ("ICON_ALERT_32",      "alert",      32, 32),
        ("ICON_BROKEN_TIP_36", "broken_tip", 36, 32),
        ("ICON_NO_TIP_36",     "no_tip",     36, 32),
    ]

    h_path = os.path.join(SRC_DIR, "icons_aa.h")
    with open(h_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(
"""#pragma once

#include <stdint.h>

typedef enum {
    ICON_NONE = 0,
"""
        )
        for i, (cname, _, _, _) in enumerate(icon_specs, start=1):
            fh.write(f"    {cname} = {i},\n")
        fh.write(
"""    ICON_COUNT
} icon_id_t;

const uint8_t *icons_aa_get(icon_id_t id, uint8_t *out_w, uint8_t *out_h);
"""
        )

    c_path = os.path.join(SRC_DIR, "icons_aa.c")
    total = 0
    with open(c_path, "w", encoding="utf-8", newline="\n") as fc:
        fc.write('#include "icons_aa.h"\n\n#include <stddef.h>\n\n')
        for cname, kind, w, h in icon_specs:
            packed = render_icon_4bpp(kind, w, h)
            total += len(packed)
            fc.write(f"static const uint8_t g_{cname.lower()}[] = {{\n")
            fc.write(format_c_bytes(packed))
            fc.write("\n};\n\n")

        fc.write(
"""const uint8_t *icons_aa_get(icon_id_t id, uint8_t *out_w, uint8_t *out_h) {
    switch (id) {
"""
        )
        for cname, _, w, h in icon_specs:
            fc.write(
                f"    case {cname}:\n"
                f"        if (out_w) *out_w = {w}u;\n"
                f"        if (out_h) *out_h = {h}u;\n"
                f"        return g_{cname.lower()};\n"
            )
        fc.write(
"""    default:
        if (out_w) *out_w = 0u;
        if (out_h) *out_h = 0u;
        return NULL;
    }
}
"""
        )
    print(f"Total icon data: {total} B ({total / 1024:.1f} KB)")


if __name__ == "__main__":
    generate_fonts()
    generate_icons()
