param(
    [string]$OutDir = (Join-Path $PSScriptRoot "..\src"),
    [string]$PreviewOut = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-FontOrFallback([string[]]$names, [float]$pxSize, [System.Drawing.FontStyle]$style) {
    foreach ($n in $names) {
        try {
            $f = New-Object System.Drawing.Font($n, $pxSize, $style, [System.Drawing.GraphicsUnit]::Pixel)
            return $f
        } catch {}
    }
    return New-Object System.Drawing.Font("Arial", $pxSize, $style, [System.Drawing.GraphicsUnit]::Pixel)
}

function Measure-AlphaBounds([System.Drawing.Bitmap]$bmp) {
    $w = $bmp.Width
    $h = $bmp.Height
    $minX = $w; $maxX = -1; $minY = $h; $maxY = -1
    for ($y = 0; $y -lt $h; $y++) {
        for ($x = 0; $x -lt $w; $x++) {
            $p = $bmp.GetPixel($x, $y)
            $v = [Math]::Max($p.R, [Math]::Max($p.G, $p.B))
            if ($v -gt 8) {
                if ($x -lt $minX) { $minX = $x }
                if ($x -gt $maxX) { $maxX = $x }
                if ($y -lt $minY) { $minY = $y }
                if ($y -gt $maxY) { $maxY = $y }
            }
        }
    }
    return @{ MinX = $minX; MaxX = $maxX; MinY = $minY; MaxY = $maxY; Empty = ($maxX -lt $minX) }
}

function Rasterize-Glyph {
    param(
        [int]$Code,
        [int]$CellW,
        [int]$CellH,
        [System.Drawing.Font]$Font,
        [float]$BaselineOffsetY = 0.0
    )

    $cell = New-Object System.Drawing.Bitmap($CellW, $CellH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $gc = [System.Drawing.Graphics]::FromImage($cell)
    $gc.Clear([System.Drawing.Color]::Black)
    $gc.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $gc.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

    if ($Code -eq 0x20) {
        $gc.Dispose()
        $cell.Dispose()
        return (New-Object byte[] (($CellW * $CellH) / 2))
    }

    if ($Code -eq 0x7F) {
        # Crisp anti-aliased degree ring in upper area
        $d = [Math]::Max(3.0, [Math]::Round($CellW * 0.44))
        $penW = [Math]::Max(1.1, [Math]::Round($CellH * 0.095, 1))
        $rx = ($CellW - $d) / 2.0
        $ry = [Math]::Max(1.0, [Math]::Round($CellH * 0.14))
        $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, [float]$penW)
        $gc.DrawEllipse($pen, [float]$rx, [float]$ry, [float]$d, [float]$d)
        $pen.Dispose()
    } else {
        $ch = [char]$Code
        $s = [string]$ch
        $tmpW = [Math]::Max(32, $CellW * 3)
        $tmpH = [Math]::Max(32, $CellH * 2)
        $tmp = New-Object System.Drawing.Bitmap($tmpW, $tmpH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $gt = [System.Drawing.Graphics]::FromImage($tmp)
        $gt.Clear([System.Drawing.Color]::Black)
        $gt.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $gt.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

        $sf = New-Object System.Drawing.StringFormat([System.Drawing.StringFormat]::GenericTypographic)
        $sf.FormatFlags = $sf.FormatFlags -bor [System.Drawing.StringFormatFlags]::MeasureTrailingSpaces
        $br = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        $padX = [float]($CellW)
        $padY = [float]([Math]::Round($CellH * 0.25))
        $gt.DrawString($s, $Font, $br, $padX, $padY, $sf)
        $br.Dispose()
        $sf.Dispose()
        $gt.Dispose()

        $b = Measure-AlphaBounds $tmp
        if (-not $b.Empty) {
            $gw = $b.MaxX - $b.MinX + 1
            $gh = $b.MaxY - $b.MinY + 1

            # Determine destination rect: center X, keep consistent vertical baseline via padY
            $scaleX = 1.0
            if ($gw -gt $CellW) {
                $scaleX = ([double]$CellW) / ([double]$gw)
            }
            $dstW = [Math]::Min([float]$CellW, [float]($gw * $scaleX))
            $dstX = ([float]$CellW - $dstW) / 2.0

            $scaleY = 1.0
            $srcY = [float]$b.MinY
            $dstY = [float]($b.MinY - $padY + $BaselineOffsetY)
            $dstH = [float]$gh
            if ($dstY + $dstH -gt $CellH) {
                $shift = ($dstY + $dstH) - $CellH
                $dstY = [Math]::Max(0.0, $dstY - $shift)
            }
            if ($dstY -lt 0.0) {
                $dstY = 0.0
            }
            if ($dstH -gt $CellH) {
                $scaleY = ([double]$CellH) / ([double]$gh)
                $dstH = [float]$CellH
                $dstY = 0.0
            }

            $srcRect = New-Object System.Drawing.RectangleF([float]$b.MinX, [float]$b.MinY, [float]$gw, [float]$gh)
            $dstRect = New-Object System.Drawing.RectangleF([float]$dstX, [float]$dstY, [float]$dstW, [float]$dstH)
            $gc.DrawImage($tmp, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
        }
        $tmp.Dispose()
    }

    # Pack 4bpp (high nibble = even pixel, low nibble = odd pixel)
    $total = $CellW * $CellH
    $bytes = New-Object byte[] ($total / 2)
    $idx = 0
    for ($y = 0; $y -lt $CellH; $y++) {
        for ($x = 0; $x -lt $CellW; $x++) {
            $p = $cell.GetPixel($x, $y)
            $lum = [int][Math]::Round(([Math]::Max($p.R, [Math]::Max($p.G, $p.B)) * 15.0) / 255.0)
            if ($lum -lt 0) { $lum = 0 }
            if ($lum -gt 15) { $lum = 15 }
            $bIdx = $idx -shr 1
            if (($idx % 2) -eq 0) {
                $bytes[$bIdx] = [byte]($lum -shl 4)
            } else {
                $bytes[$bIdx] = [byte]($bytes[$bIdx] -bor $lum)
            }
            $idx++
        }
    }

    $gc.Dispose()
    $cell.Dispose()
    return $bytes
}

$fUi10    = New-FontOrFallback @("Bahnschrift SemiCondensed", "Segoe UI", "Arial") 9.5 ([System.Drawing.FontStyle]::Regular)
$fMed16   = New-FontOrFallback @("Bahnschrift", "Segoe UI", "Arial") 14.5 ([System.Drawing.FontStyle]::Bold)
$fTitle22 = New-FontOrFallback @("Bahnschrift", "Segoe UI", "Arial") 20.0 ([System.Drawing.FontStyle]::Bold)
$fHero34  = New-FontOrFallback @("Bahnschrift", "Segoe UI", "Arial") 34.0 ([System.Drawing.FontStyle]::Bold)

$heroChars = @(' ','0','1','2','3','4','5','6','7','8','9','-','O','P','E','N','!','C',[char]0x7F)

$ui10Glyphs = @()
for ($c = 0x20; $c -le 0x7F; $c++) {
    $ui10Glyphs += ,(Rasterize-Glyph -Code $c -CellW 6 -CellH 10 -Font $fUi10 -BaselineOffsetY 0.5)
}

$med16Glyphs = @()
for ($c = 0x20; $c -le 0x7F; $c++) {
    $med16Glyphs += ,(Rasterize-Glyph -Code $c -CellW 11 -CellH 16 -Font $fMed16 -BaselineOffsetY 0.0)
}

$title22Glyphs = @()
for ($c = 0x20; $c -le 0x5A; $c++) {
    $title22Glyphs += ,(Rasterize-Glyph -Code $c -CellW 16 -CellH 22 -Font $fTitle22 -BaselineOffsetY 0.0)
}
$title22Glyphs += ,(Rasterize-Glyph -Code 0x7F -CellW 16 -CellH 22 -Font $fTitle22 -BaselineOffsetY 0.0)

$hero34Glyphs = @()
foreach ($hc in $heroChars) {
    $hero34Glyphs += ,(Rasterize-Glyph -Code ([int][char]$hc) -CellW 24 -CellH 34 -Font $fHero34 -BaselineOffsetY -1.0)
}

function Format-CArray([string]$name, [object[]]$glyphs, [int]$bytesPerGlyph) {
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("static const uint8_t ${name}[$($glyphs.Count)][$bytesPerGlyph] = {")
    for ($i = 0; $i -lt $glyphs.Count; $i++) {
        $g = [byte[]]$glyphs[$i]
        $hex = ($g | ForEach-Object { "0x{0:X2}u" -f $_ }) -join ", "
        $comma = if ($i -lt ($glyphs.Count - 1)) { "," } else { "" }
        [void]$sb.AppendLine("    { $hex }$comma")
    }
    [void]$sb.AppendLine("};")
    return $sb.ToString()
}

$headerContent = @"
#pragma once

#include <stdint.h>

#define FONT_DEG_CHAR "\x7F"
#define FONT_DEG_CODE 0x7Fu

uint8_t font_aa_advance(uint8_t scale);
uint8_t font_aa_height(uint8_t scale);
const uint8_t *font_aa_glyph(uint8_t scale, char ch, uint8_t *out_w, uint8_t *out_h);
"@

$cSb = New-Object System.Text.StringBuilder
[void]$cSb.AppendLine('#include "font_aa.h"')
[void]$cSb.AppendLine('#include <stddef.h>')
[void]$cSb.AppendLine('')
[void]$cSb.AppendLine('/* Auto-generated by tools/gen_fonts.ps1 (4bpp anti-aliased Sans-Serif) */')
[void]$cSb.AppendLine('')
[void]$cSb.AppendLine((Format-CArray "g_font_ui10" $ui10Glyphs 30))
[void]$cSb.AppendLine((Format-CArray "g_font_med16" $med16Glyphs 88))
[void]$cSb.AppendLine((Format-CArray "g_font_title22" $title22Glyphs 176))
[void]$cSb.AppendLine((Format-CArray "g_font_hero34" $hero34Glyphs 408))

[void]$cSb.AppendLine(@'
uint8_t font_aa_advance(uint8_t scale) {
    switch (scale) {
        case 1u: return 6u;
        case 2u: return 11u;
        case 3u: return 16u;
        case 4u: return 24u;
        default: return 6u;
    }
}

uint8_t font_aa_height(uint8_t scale) {
    switch (scale) {
        case 1u: return 10u;
        case 2u: return 16u;
        case 3u: return 22u;
        case 4u: return 34u;
        default: return 10u;
    }
}

static uint8_t hero_index(uint8_t c) {
    if (c >= (uint8_t)'0' && c <= (uint8_t)'9') {
        return (uint8_t)(1u + (c - (uint8_t)'0'));
    }
    switch (c) {
        case (uint8_t)'-': return 11u;
        case (uint8_t)'O': return 12u;
        case (uint8_t)'P': return 13u;
        case (uint8_t)'E': return 14u;
        case (uint8_t)'N': return 15u;
        case (uint8_t)'!': return 16u;
        case (uint8_t)'C': return 17u;
        case FONT_DEG_CODE: return 18u;
        default: return 0u;
    }
}

const uint8_t *font_aa_glyph(uint8_t scale, char ch, uint8_t *out_w, uint8_t *out_h) {
    uint8_t c = (uint8_t)ch;
    if (scale == 4u) {
        if (out_w != NULL) *out_w = 24u;
        if (out_h != NULL) *out_h = 34u;
        return g_font_hero34[hero_index(c)];
    }
    if (scale == 3u) {
        if (c >= (uint8_t)'a' && c <= (uint8_t)'z') {
            c = (uint8_t)(c - ((uint8_t)'a' - (uint8_t)'A'));
        }
        if (out_w != NULL) *out_w = 16u;
        if (out_h != NULL) *out_h = 22u;
        if (c == FONT_DEG_CODE) {
            return g_font_title22[59u];
        }
        if (c < 0x20u || c > 0x5Au) {
            c = 0x20u;
        }
        return g_font_title22[c - 0x20u];
    }
    if (scale == 2u) {
        if (out_w != NULL) *out_w = 11u;
        if (out_h != NULL) *out_h = 16u;
        if (c < 0x20u || c > 0x7Fu) {
            c = 0x20u;
        }
        return g_font_med16[c - 0x20u];
    }
    if (out_w != NULL) *out_w = 6u;
    if (out_h != NULL) *out_h = 10u;
    if (c < 0x20u || c > 0x7Fu) {
        c = 0x20u;
    }
    return g_font_ui10[c - 0x20u];
}
'@)

[System.IO.File]::WriteAllText((Join-Path $OutDir "font_aa.h"), $headerContent, [System.Text.Encoding]::ASCII)
[System.IO.File]::WriteAllText((Join-Path $OutDir "font_aa.c"), $cSb.ToString(), [System.Text.Encoding]::ASCII)

if ($PreviewOut -ne "") {
    $pw = 400; $ph = 240
    $pb = New-Object System.Drawing.Bitmap($pw, $ph)
    $pg = [System.Drawing.Graphics]::FromImage($pb)
    $pg.Clear([System.Drawing.Color]::FromArgb(255, 11, 16, 27))

    function Draw-AtlasRow([object[]]$glyphs, [int]$cw, [int]$ch, [int]$x0, [int]$y0, [int]$maxPerRow, [System.Drawing.Color]$fg) {
        $bg = [System.Drawing.Color]::FromArgb(255, 20, 29, 46)
        $x = $x0; $y = $y0; $col = 0
        foreach ($g in $glyphs) {
            $idx = 0
            for ($py = 0; $py -lt $ch; $py++) {
                for ($px = 0; $px -lt $cw; $px++) {
                    $b = $g[$idx -shr 1]
                    $a = if (($idx % 2) -eq 0) { ($b -shr 4) -band 0xF } else { $b -band 0xF }
                    $r = [int](($fg.R * $a + $bg.R * (15 - $a) + 7) / 15)
                    $gr = [int](($fg.G * $a + $bg.G * (15 - $a) + 7) / 15)
                    $bl = [int](($fg.B * $a + $bg.B * (15 - $a) + 7) / 15)
                    $pb.SetPixel($x + $px, $y + $py, [System.Drawing.Color]::FromArgb(255, $r, $gr, $bl))
                    $idx++
                }
            }
            $x += $cw + 2
            $col++
            if ($col -ge $maxPerRow) {
                $col = 0
                $x = $x0
                $y += $ch + 2
            }
        }
    }

    Draw-AtlasRow $hero34Glyphs 24 34 8 8 15 ([System.Drawing.Color]::FromArgb(255, 16, 185, 129))
    Draw-AtlasRow $title22Glyphs[0..19] 16 22 8 84 20 ([System.Drawing.Color]::FromArgb(255, 239, 68, 68))
    Draw-AtlasRow $med16Glyphs[16..45] 11 16 8 112 28 ([System.Drawing.Color]::FromArgb(255, 241, 245, 249))
    Draw-AtlasRow $ui10Glyphs[0..95] 6 10 8 154 48 ([System.Drawing.Color]::FromArgb(255, 0, 229, 255))

    $out = New-Object System.Drawing.Bitmap(($pw * 2), ($ph * 2))
    $go = [System.Drawing.Graphics]::FromImage($out)
    $go.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
    $go.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
    $go.DrawImage($pb, 0, 0, ($pw * 2), ($ph * 2))
    $out.Save($PreviewOut, [System.Drawing.Imaging.ImageFormat]::Png)
    $go.Dispose(); $out.Dispose(); $pg.Dispose(); $pb.Dispose()
}

Write-Output "Generated font_aa.h and font_aa.c successfully."
