"""Build the Latin and Cyrillic atlases used by the viewer from OFL fonts."""
import os
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import quoteattr
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONT_SIZE = 37
LINE_HEIGHT = 74.00
BASE = 32.56
PAD = 3
ATLAS_SIZE = 1024

TARGETS = (
    ("LatinCyr-DB", "NotoSans.ttf", 600),
    ("LatinCyr-B", "NotoSans.ttf", 700),
    ("LatinCyr-M", "NotoSerif.ttf", 700),
)

EXTRA_CODEPOINTS = [
    9, 10, 13,
    0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x201E,
    0x2022, 0x2026, 0x2116, 0x266A, 0x2605, 0x2606, 0x2665,
    0x2190, 0x2192, 0x25B6, 0x25BC, 0x25B2, 0x21B6, 0x2630, 0x26F6,
    0x3000, 0x0152, 0x0153, 0x0178, 0x014D, 0x016B,
]


def collect_codepoints():
    cps = set(range(32, 127))
    cps.update(range(160, 256))
    cps.update(range(0x0400, 0x0460))
    cps.update(EXTRA_CODEPOINTS)
    return sorted(cps)


def static_font(path, weight=None):
    with TTFont(path) as font:
        style = {axis.axisTag: weight if axis.axisTag == "wght" else axis.defaultValue
                 for axis in font["fvar"].axes} if weight is not None else {}
        if style:
            instantiateVariableFont(font, style, inplace=True)
        buffer = BytesIO()
        font.save(buffer)
        return buffer.getvalue(), set(font.getBestCmap())


def build_atlas(face_name, font_path, weight, fallback_path, out_dir):
    primary, primary_coverage = static_font(font_path, weight)
    symbols, symbols_coverage = static_font(fallback_path)
    font = ImageFont.truetype(BytesIO(primary), FONT_SIZE)
    cps = collect_codepoints()

    # Determine scale so cap height matches FOT-NewRodinProN (~28-30px at size=37)
    # Check 'H' height at FONT_SIZE; if much smaller/larger, adjust render px while keeping BMFont size=37
    scratch = Image.new("L", (160, 160), 0)
    sd = ImageDraw.Draw(scratch)
    sd.text((60, 100), "H", fill=255, font=font, anchor="ls")
    hb = scratch.getbbox()
    h_px = (hb[3] - hb[1]) if hb else 27
    render_px = round(FONT_SIZE * (28.0 / max(1, h_px)))
    render_px = max(28, min(44, render_px))
    font = ImageFont.truetype(BytesIO(primary), render_px)
    fallback_font = ImageFont.truetype(BytesIO(symbols), render_px)

    space_adv = float(font.getlength(" "))
    glyph_records = []

    for cp in cps:
        ch = chr(cp)
        if cp in (9, 10, 13, 32, 160, 0x3000):
            adv = space_adv * (1.5 if cp == 0x3000 else 1.0)
            glyph_records.append((cp, None, 0.0, BASE - PAD, adv))
            continue

        use_font = fallback_font if cp not in primary_coverage and cp in symbols_coverage else font
        if cp not in primary_coverage and cp not in symbols_coverage:
            ch = "?"

        canvas = Image.new("L", (160, 160), 0)
        draw = ImageDraw.Draw(canvas)
        ox, oy = 50, 105
        draw.text((ox, oy), ch, fill=255, font=use_font, anchor="ls")

        bbox = canvas.getbbox()
        adv = float(use_font.getlength(ch))
        if not bbox:
            glyph_records.append((cp, None, 0.0, BASE - PAD, adv))
            continue

        x0 = max(0, bbox[0] - PAD)
        y0 = max(0, bbox[1] - PAD)
        x1 = min(canvas.width, bbox[2] + PAD)
        y1 = min(canvas.height, bbox[3] + PAD)
        crop = canvas.crop((x0, y0, x1, y1))

        xo = float(x0 - ox)
        yo = float(BASE + (y0 - oy))
        glyph_records.append((cp, crop, xo, yo, adv))

    # Pack into atlas (shelf packer)
    atlas_size = ATLAS_SIZE
    while True:
        atlas = Image.new("RGBA", (atlas_size, atlas_size), (255, 255, 255, 0))
        # Reserve a 3x3 transparent patch at bottom-left for whitespace chars
        px, py, row_h = 0, 0, 0
        placed = []
        ok = True
        for cp, crop, xo, yo, adv in glyph_records:
            if crop is None:
                placed.append((cp, 0, atlas_size - 3, 3, 3, xo, yo, adv))
                continue
            gw, gh = crop.size
            if px + gw + 1 > atlas_size:
                px = 0
                py += row_h + 1
                row_h = 0
            if py + gh + 1 > atlas_size - 4:
                ok = False
                break
            rgba = Image.new("RGBA", (gw, gh), (255, 255, 255, 0))
            rgba.putalpha(crop)
            atlas.paste(rgba, (px, py))
            placed.append((cp, px, py, gw, gh, xo, yo, adv))
            px += gw + 1
            if gh > row_h:
                row_h = gh
        if ok:
            break
        atlas_size *= 2

    png_name = f"{face_name}.png"
    fnt_name = f"{face_name}.fnt"
    atlas.save(os.path.join(out_dir, png_name), optimize=True)

    lines = [
        '<?xml version="1.0"?>',
        "<font>",
        f'<info face={quoteattr(face_name)} size="{FONT_SIZE}" bold="0" italic="0" charset="" unicode="1" '
        f'stretchH="100" smooth="1" aa="1" padding="{PAD},{PAD},{PAD},{PAD}" spacing="0,0"/>',
        f'<common lineHeight="{LINE_HEIGHT:.2f}" base="{BASE:.2f}" scaleW="{atlas_size}" scaleH="{atlas_size}" pages="1" packed="0"/>',
        f'<pages><page id="0" file={quoteattr(png_name)}/></pages>',
        f'<chars count="{len(placed)}">',
    ]
    for cp, x, y, w, h, xo, yo, adv in placed:
        lines.append(
            f'<char id="{cp}" x="{x}" y="{y}" width="{w}" height="{h}" '
            f'xoffset="{xo:.2f}" yoffset="{yo:.2f}" xadvance="{adv:.2f}" page="0" chnl="15"/>'
        )
    lines.extend(["</chars>", "</font>"])
    with open(os.path.join(out_dir, fnt_name), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    cyr_advs = [adv for cp, *_rest, adv in placed if 0x0410 <= cp <= 0x044F]
    print(
        f"{face_name}: {len(placed)} glyphs, atlas={atlas_size}x{atlas_size}, "
        f"render_px={render_px}, cyr_xadv=[{min(cyr_advs):.1f}..{max(cyr_advs):.1f}]"
    )


def build_fonts(downloads: Path, output: Path):
    output.mkdir(parents=True, exist_ok=True)
    for face_name, filename, weight in TARGETS:
        build_atlas(face_name, downloads / filename, weight,
                    downloads / "NotoSansSymbols2.ttf", output)
