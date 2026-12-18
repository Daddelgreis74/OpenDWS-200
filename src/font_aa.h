#pragma once

#include <stdint.h>

#define FONT_DEG_CHAR "\x7F"
#define FONT_DEG_CODE 0x7Fu
#define FONT_AE_UP    "\x80"
#define FONT_OE_UP    "\x81"
#define FONT_UE_UP    "\x82"
#define FONT_AE_LO    "\x83"
#define FONT_OE_LO    "\x84"
#define FONT_UE_LO    "\x85"
#define FONT_SZ       "\x86"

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
