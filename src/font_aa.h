#pragma once

#include <stdint.h>

#define FONT_DEG_CHAR "\x7F"
#define FONT_DEG_CODE 0x7Fu

uint8_t font_aa_advance(uint8_t scale);
uint8_t font_aa_height(uint8_t scale);
const uint8_t *font_aa_glyph(uint8_t scale, char ch, uint8_t *out_w, uint8_t *out_h);