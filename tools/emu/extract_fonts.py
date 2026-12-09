"""extract_fonts.py: pull the ROM font glyphs the firmware draws watch-face text with into a FontPack JSON (for @fit3/render).

    .venv/bin/python -I extract_fonts.py [-o ../../packages/render/data/fontpack.json]

The firmware itself resolves every (selector, pixel size) font binding: we write a fake font_N.bin record into the style
font table and call its resolver (font_for_style, 0x2c103d78), exactly as a Pair/Comp constructor does. Each distinct
lv_font_t it returns is then queried through its own callbacks (lv_font_t +0 get_glyph_dsc, +4 get_glyph_bitmap), so
compiled fonts, the language pack's MiSans and (if present in ../../../firmware/nand-fonts) the NAND Roboto fonts all
come out the same way. Bitmaps keep LVGL's packed form (MSB-first, rows not byte-aligned, `bpp` bits per pixel).
Kerning is stored as the change in advance for a following character, over printable ASCII pairs.

The output is Samsung's glyph data: it is written under packages/render/data/ (gitignored). Never commit it."""
import argparse, base64, json, os, struct, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fit3emu import Watch, A, FW_DIR

HERE = os.path.dirname(os.path.abspath(__file__))
SELECTORS = range(16)
SIZES = range(1, 129)
CHARS = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC, 0x2103]
KERN_CHARS = range(0x21, 0x7F)
LV_FONT_FALLBACK = 24
"""offset of lv_font_t.fallback"""


def install_probe_binding(e):
    """make the style font table hold one binding, font_0, whose record we rewrite per query; returns the record"""
    rec = e.alloc(92, 0); table = A["style_fonts"]
    e.write(table, bytes([1])); e.w32(table + 4, rec)
    return rec


def with_fallbacks(e, fonts):
    """the fonts plus every font on their lv_font_t.fallback chains, sorted"""
    seen, todo = set(), list(fonts)
    while todo:
        f = todo.pop()
        if f in seen: continue
        seen.add(f)
        if e.u32(f + LV_FONT_FALLBACK): todo.append(e.u32(f + LV_FONT_FALLBACK))
    return sorted(seen)


def is_cmap_hole(adv, bw, bh, bpp):
    """a code point the cmap does not really cover: its descriptor decodes to garbage"""
    return max(adv, bw, bh) > 255 or bpp not in (1, 2, 3, 4, 8)


def has_kerning(e, f):
    """whether the font's lv_font_fmt_txt_dsc_t has a kern_dsc"""
    return bool(e.u32(e.u32(f + 20) + 12))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("-o", "--out", default=os.path.join(HERE, "..", "..", "packages", "render", "data", "fontpack.json"))
    p.add_argument("--lang", default="en")
    a = p.parse_args(argv)
    t0 = time.time()
    w = Watch(); w.boot(a.lang); e = w.e
    rec = install_probe_binding(e)
    ptr_of = {}
    for sel in SELECTORS:
        for size in SIZES:
            r = bytearray(92); r[1] = sel; struct.pack_into("<I", r, 0x58, size); e.write(rec, r)
            ptr_of[(sel, size)] = e.call(A["font_for_style"], 0, max_insns=50_000_000)
    ptrs = with_fallbacks(e, [p_ for p_ in ptr_of.values() if p_])
    index = {p_: i for i, p_ in enumerate(ptrs)}

    def pack_index(ptr):
        """index into the pack's fonts; -1 for a NAND font that is not here (the firmware returns NULL)"""
        return index[ptr] if ptr else -1
    dsc = e.alloc(0x20, 0)

    def glyph(font, cp, nxt=0):
        e.write(dsc, bytes(0x20))
        if not e.call(e.u32(font) & ~1, font, dsc, cp, nxt): return None
        adv, bw, bh = struct.unpack_from("<HHH", e.read(dsc + 4, 6)); ox, oy = struct.unpack_from("<hh", e.read(dsc + 10, 4))
        return adv, bw, bh, ox, oy, e.u8(dsc + 14) & 0x0F

    fonts = []
    for f in ptrs:
        glyphs = {}
        for cp in CHARS:
            g = glyph(f, cp)
            if g is None: continue
            adv, bw, bh, ox, oy, bpp = g
            if is_cmap_hole(adv, bw, bh, bpp): continue
            bits = b""
            if bw and bh:
                bm = e.call(e.u32(f + 4) & ~1, f, cp)
                if bm: bits = e.read(bm, (bw * bh * bpp + 7) // 8)
            glyphs[str(cp)] = [adv, bw, bh, ox, oy, bpp, base64.b64encode(bits).decode()]
        kern = {}
        if has_kerning(e, f):
            have = [c for c in KERN_CHARS if str(c) in glyphs]
            for c in have:
                base = glyphs[str(c)][0]
                for n in have:
                    g = glyph(f, c, n)
                    if g and g[0] != base: kern["%d,%d" % (c, n)] = g[0] - base
        fonts.append({"lineHeight": e.i32(f + 8), "baseLine": e.i32(f + 12), "glyphs": glyphs, "kern": kern,
                      "fallback": index.get(e.u32(f + LV_FONT_FALLBACK), -1)})
    pack = {
        "format": "fit3-fontpack", "version": 1, "firmware": "R390XXU0AZA3", "lang": a.lang,
        "nandFonts": os.path.isdir(os.path.join(FW_DIR, "nand-fonts")),
        "map": {"%d/%d" % binding: pack_index(ptr) for binding, ptr in ptr_of.items()},
        "fonts": fonts,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w") as fh: json.dump(pack, fh, separators=(",", ":"))
    print("wrote %s: %d fonts, %d glyphs, %d kerning pairs, %d missing bindings (%.0f s)" % (
        a.out, len(fonts), sum(len(f_["glyphs"]) for f_ in fonts), sum(len(f_["kern"]) for f_ in fonts),
        sum(1 for v in ptr_of.values() if not v), time.time() - t0))


if __name__ == "__main__":
    main()
