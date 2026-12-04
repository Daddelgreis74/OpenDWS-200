#pragma once

#include <stdint.h>

typedef enum {
    ICON_NONE = 0,
    ICON_FLAME_12 = 1,
    ICON_CHECK_12 = 2,
    ICON_USB_12 = 3,
    ICON_IRON_12 = 4,
    ICON_ALERT_12 = 5,
    ICON_LIFT_12 = 6,
    ICON_CHART_12 = 7,
    ICON_GEAR_16 = 8,
    ICON_MOON_20 = 9,
    ICON_BOLT_32 = 10,
    ICON_ALERT_32 = 11,
    ICON_BROKEN_TIP_36 = 12,
    ICON_NO_TIP_36 = 13,
    ICON_COUNT
} icon_id_t;

const uint8_t *icons_aa_get(icon_id_t id, uint8_t *out_w, uint8_t *out_h);
