"""roboto_fonts.py: fill the font pack's missing NAND Roboto bindings with fonts rebuilt from the free Roboto TTFs.

    .venv/bin/python -I roboto_fonts.py [-p ../../packages/render/data/fontpack.json]

The watch loads Roboto Regular/Bold/Medium (selectors 1/2/3) at most sizes from NAND files (FONT_ROBOTO_*.bin) that the
OTA package lacks, so extract_fonts.py maps those bindings to -1. The firmware's ROM-compiled Roboto fonts are
lv_font_conv 1.5.3 output of Google's Roboto_Hinted_20120823 release at 2 bpp with the converter's default hinting:
rebuilt that way they match the ROM glyph for glyph, bitmaps and kerning included. This script checks that against
the pack's ROM Roboto fonts first, then converts every missing selector 1/2/3 size the same way (code points
U+0020-U+007A and U+00B0, as the ROM fonts have) and marks the new fonts `"reconstructed": true`. Whether the NAND files
were converted with the same settings is not known, so the renderer reports text in these fonts as approximate.

Run it after extract_fonts.py, which rewrites the whole pack. Needs bunx (for lv_font_conv) and, once, network access
for the Roboto zip (Apache-2.0), cached in out/roboto/."""
import argparse, base64, io, json, os, struct, subprocess, tempfile, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "out", "roboto")
ROBOTO_ZIP = "https://developer.android.com/downloads/design/Roboto_Hinted_20120823.zip"
LV_FONT_CONV = "lv_font_conv@1.5.3"
WEIGHTS = {1: "Regular", 2: "Bold", 3: "Medium"}
"""selector -> Roboto weight"""
CODEPOINTS = [*range(0x20, 0x7B), 0xB0]
KERN_CHARS = range(0x21, 0x7F)
"""the pairs extract_fonts.py records kerning for"""
CALIBRATION = ["1/16", "2/24", "2/48", "3/16"]
"""ROM Roboto bindings the rebuilt fonts must reproduce exactly"""


def roboto_ttf(weight):
    """path of Roboto-<weight>.ttf from the 2012 hinted release, downloading the zip on first use"""
    path = os.path.join(CACHE, "Roboto-%s.ttf" % weight)
    if not os.path.isfile(path):
        os.makedirs(CACHE, exist_ok=True)
        with urllib.request.urlopen(ROBOTO_ZIP) as response: archive = zipfile.ZipFile(io.BytesIO(response.read()))
        for name in WEIGHTS.values(): archive.extract("Roboto-%s.ttf" % name, CACHE)
    return path


def convert(weight, size):
    """lv_font_conv's binary font file for Roboto <weight> at <size> px, uncompressed"""
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "font.bin")
        ranges = ["-r", "0x20-0x7A", "-r", "0xB0"]
        subprocess.run(["bunx", LV_FONT_CONV, "--font", roboto_ttf(weight), *ranges, "--size", str(size), "--bpp", "2",
                        "--format", "bin", "--no-compress", "-o", out], check=True, stdout=subprocess.DEVNULL)
        with open(out, "rb") as fh: return fh.read()


def tables(data):
    """the file's tables by label: each is (u32 size, 4-byte label, body)"""
    found, at = {}, 0
    while at < len(data):
        size, label = struct.unpack_from("<I4s", data, at)
        found[label.decode()] = data[at:at + size]; at += size
    return found


def bits_reader(data, start):
    """read(n, signed=False) over `data` as one MSB-first bit stream from bit `start`"""
    value, total, pos = int.from_bytes(data, "big"), len(data) * 8, [start]

    def read(n, signed=False):
        v = (value >> (total - pos[0] - n)) & ((1 << n) - 1) if n else 0
        pos[0] += n
        return v - (1 << n) if signed and n and v >> (n - 1) else v
    return read


def kern_values(kern, glyph_id_format, glyph_count):
    """(left glyph id, right glyph id) -> FP4.4 kerning value, from a format 0 (pairs) or 3 (classes) kern table"""
    fmt, body = kern[8], kern[12:]
    if fmt == 0:
        count = struct.unpack_from("<I", body)[0]
        id_size = 2 if glyph_id_format else 1
        ids = struct.unpack_from("<%d%s" % (2 * count, "H" if glyph_id_format else "B"), body, 4)
        values = struct.unpack_from("<%db" % count, body, 4 + 2 * count * id_size)
        return {(ids[2 * i], ids[2 * i + 1]): values[i] for i in range(count)}
    map_len, left_classes, right_classes = struct.unpack_from("<HBB", body)
    left, right = body[4:4 + map_len], body[4 + map_len:4 + 2 * map_len]
    values = struct.unpack_from("<%db" % (left_classes * right_classes), body, 4 + 2 * map_len)
    return {(a, b): values[(left[a] - 1) * right_classes + right[b] - 1]
            for a in range(1, glyph_count) for b in range(1, glyph_count) if left[a] and right[b]}


def pack_font(data):
    """an lv_font_conv binary font as a font-pack font, with advances and kerning rounded the way LVGL rounds them"""
    t = tables(data)
    head = t["head"]
    ascent, descent = struct.unpack_from("<Hh", head, 16)
    def_adv, kern_scale = struct.unpack_from("<HH", head, 30)
    loc_format, glyph_id_format, adv_format, bpp, xy_bits, wh_bits, adv_bits = head[34:41]
    loca = t["loca"]
    glyph_count = struct.unpack_from("<I", loca, 8)[0]
    offsets = struct.unpack_from("<%d%s" % (glyph_count, "I" if loc_format else "H"), loca, 12)
    assert glyph_count == len(CODEPOINTS) + 1, "lv_font_conv dropped code points: %d glyphs" % (glyph_count - 1)
    glyf = t["glyf"]
    fp_advance, glyphs = {}, {}
    for gid, cp in enumerate(CODEPOINTS, 1):
        read = bits_reader(glyf[offsets[gid]:offsets[gid + 1] if gid + 1 < glyph_count else len(glyf)], 0)
        adv = read(adv_bits) if adv_bits else def_adv
        x, y, w, h = read(xy_bits, True), read(xy_bits, True), read(wh_bits), read(wh_bits)
        pixels = [read(bpp) for _ in range(w * h)]
        bitmap = int("".join(format(p, "0%db" % bpp) for p in pixels) or "0", 2) << (-len(pixels) * bpp % 8)
        fp_advance[gid] = adv if adv_format else adv * 16
        glyphs[str(cp)] = [(fp_advance[gid] + 8) >> 4, w, h, x, y, bpp,
                           base64.b64encode(bitmap.to_bytes((len(pixels) * bpp + 7) // 8, "big")).decode()]
    gid_of = {cp: gid for gid, cp in enumerate(CODEPOINTS, 1)}
    kerning = kern_values(t["kern"], glyph_id_format, glyph_count) if "kern" in t else {}
    kern = {}
    for left in KERN_CHARS:
        for right in KERN_CHARS:
            fp = kerning.get((gid_of.get(left), gid_of.get(right)), 0)
            if not fp: continue
            delta = ((fp_advance[gid_of[left]] + ((fp * kern_scale) >> 4) + 8) >> 4) - glyphs[str(left)][0]
            if delta: kern["%d,%d" % (left, right)] = delta
    return {"lineHeight": ascent - descent, "baseLine": -descent, "glyphs": glyphs, "kern": kern, "fallback": -1}


def rebuild(binding):
    """the reconstructed font for a "selector/size" binding"""
    selector, size = map(int, binding.split("/"))
    return pack_font(convert(WEIGHTS[selector], size))


def calibration_errors(pack):
    """how the rebuilt fonts differ from the ROM Roboto fonts the pack has; empty when they match"""
    errors = []
    for binding in CALIBRATION:
        rom, rebuilt = pack["fonts"][pack["map"][binding]], rebuild(binding)
        shared = [cp for cp in rom["glyphs"] if cp in rebuilt["glyphs"]]
        errors += ["%s U+%04X" % (binding, int(cp)) for cp in shared if rom["glyphs"][cp] != rebuilt["glyphs"][cp]]
        if rom["kern"]:
            pairs = {k for k in {*rom["kern"], *rebuilt["kern"]} if all(c in shared for c in k.split(","))}
            errors += ["%s kern %s" % (binding, k) for k in pairs if rom["kern"].get(k) != rebuilt["kern"].get(k)]
    return errors


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("-p", "--pack", default=os.path.join(HERE, "..", "..", "packages", "render", "data", "fontpack.json"))
    a = p.parse_args(argv)
    with open(a.pack) as fh: pack = json.load(fh)
    errors = calibration_errors(pack)
    if errors: raise SystemExit("rebuilt Roboto does not match the ROM fonts: %s" % ", ".join(errors[:20]))
    missing = [b for b, index in pack["map"].items() if index < 0 and int(b.split("/")[0]) in WEIGHTS]
    for binding in missing:
        pack["map"][binding] = len(pack["fonts"])
        pack["fonts"].append({**rebuild(binding), "reconstructed": True})
    with open(a.pack, "w") as fh: json.dump(pack, fh, separators=(",", ":"))
    print("calibration: %s match the ROM; rebuilt %d bindings: %s" % (", ".join(CALIBRATION), len(missing),
                                                                       " ".join(missing) or "none"))


if __name__ == "__main__":
    main()
