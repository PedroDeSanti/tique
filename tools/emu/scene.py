"""scene.py: dump the LVGL object tree the firmware builds for a face, as JSON (a debugging aid for @fit3/render).

    .venv/bin/python -I scene.py face.bin [--style N] [--aod] [--time HH:MM[:SS]] [--date YYYY-MM-DD] [--hr N] [--steps N]
                                 [--battery N] [--kcal N] [--anim-frame K]

One line per child of the screen, in draw order: LVGL class (by instance size), coords, the local style properties the
constructor set, and the class fields that decide what is drawn (image source + crc32 of its data, rotation and pivot;
label text and long mode; arc angles and value; line points; bar value). Layouts are LVGL 8.3 with 32-bit lv_coord_t,
LV_USE_USER_DATA and LV_USE_ASSERT_STYLE, as this firmware builds it."""
import argparse, calendar, json, os, struct, sys, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fit3emu import Watch, A, unpack, EVENTS

PROPS = {1: "width", 4: "height", 7: "x", 8: "y", 9: "align", 11: "radius", 16: "padTop", 17: "padBottom", 18: "padLeft",
         19: "padRight", 22: "baseDir", 32: "bgColor", 33: "bgOpa", 40: "bgImgSrc", 41: "bgImgOpa", 70: "imgOpa", 73: "lineWidth",
         76: "lineRounded", 77: "lineColor", 78: "lineOpa", 80: "arcWidth", 81: "arcRounded", 82: "arcColor", 83: "arcOpa",
         84: "arcImgSrc", 85: "textColor", 86: "textOpa", 87: "textFont", 88: "letterSpace", 89: "lineSpace", 91: "textAlign",
         96: "opa", 110: "transformAngle"}
KIND = {96: "img", 88: "label", 80: "arc"}


def style_props(e, st):
    cnt, p1 = e.u8(st + 11), e.u16(st + 8)
    if p1 == 0xFFFF: return {"const": e.u32(st + 4)}
    if cnt == 1: return {PROPS.get(p1, str(p1)): e.u32(st + 4)}
    vp = e.u32(st + 4)
    return {PROPS.get(e.u16(vp + 4 * cnt + 2 * i), str(e.u16(vp + 4 * cnt + 2 * i))): e.u32(vp + 4 * i) for i in range(cnt)}


def img_src(e, src):
    if not src: return None
    hdr = e.u32(src); cf, w, h = hdr & 0x1F, (hdr >> 10) & 0x7FF, (hdr >> 21) & 0x7FF
    size, data = e.u32(src + 4), e.u32(src + 8)
    return {"cf": cf, "w": w, "h": h, "size": size, "crc": zlib.crc32(e.read(data, size)) if size else 0}


def obj(e, o):
    cls = e.u32(o); x1, y1, x2, y2 = struct.unpack("<4i", e.read(o + 20, 16)); isz = (e.u32(cls + 28) >> 4) & 0xFFFF
    d = {"cls": KIND.get(isz, "%#x/%d" % (cls, isz)), "area": [x1, y1, x2, y2], "flags": e.u32(o + 36), "styles": []}
    st = e.u32(o + 12)
    for i in range((e.u16(o + 42) >> 3) & 0x3F):
        s, sel = e.u32(st + 8 * i), e.u32(st + 8 * i + 4)
        d["styles"].append({"selector": sel & 0xFFFFFF, "local": (sel >> 24) & 1, **(style_props(e, s) if (sel >> 24) & 1 else {})})
    if isz == 96:
        d["src"] = img_src(e, e.u32(o + 0x2C)); d["angle"] = e.u16(o + 0x40); d["pivot"] = list(struct.unpack("<2i", e.read(o + 0x44, 8)))
        d["zoom"] = e.u16(o + 0x4C); d["imgBits"] = e.u8(o + 0x4E)
    elif isz == 88:
        d["text"] = e.read(e.u32(o + 0x2C), 256).split(b"\0")[0].decode("utf-8", "replace"); d["longMode"] = e.u8(o + 0x54) & 7
    elif isz == 80:
        d["arc"] = list(struct.unpack("<6H", e.read(o + 0x2C, 12))) + list(struct.unpack("<3i", e.read(o + 0x38, 12)))
    elif isz == 52:                                                # lv_line_t: point_array +44, point_num +48
        pts, n = e.u32(o + 0x2C), e.u16(o + 0x30)
        d["points"] = [list(struct.unpack("<2i", e.read(pts + 8 * i, 8))) for i in range(n)]
    else:
        d["tail"] = e.read(o + 0x2C, 0x40).hex()
    for k in ("arcImgSrc", "bgImgSrc"):
        for s in d["styles"]:
            if k in s: s[k] = img_src(e, s[k])
    return d


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("face"); p.add_argument("--style", type=int, default=0); p.add_argument("--aod", action="store_true")
    p.add_argument("--time", default="10:08"); p.add_argument("--date", default="2023-12-28")
    for k, v in (("hr", 89), ("steps", 3457), ("battery", 75), ("kcal", None), ("anim-frame", 0)): p.add_argument("--" + k, type=int, default=v)
    a = p.parse_args(argv)
    hms = [int(x) for x in a.time.split(":")] + [0]; y, mo, d = (int(x) for x in a.date.split("-"))
    w = Watch(); e = w.e; w.boot("en"); w.install(unpack(open(a.face, "rb").read()), a.style)
    w.set_time(calendar.timegm((y, mo, d, hms[0], hms[1], hms[2])))
    scr = e.call(A["obj_create"], 0)
    e.call(A["set_bg_color"], scr, 0, 0); e.call(A["clear_flag"], scr, 0x10); e.call(A["set_border_side"], scr, 0, 0); e.call(A["set_scrollbar_mode"], scr, 0)
    e.call(A["wf_render"], scr, 0 if a.aod else 1, max_insns=2_000_000_000)
    e.call(A["time_refresh"], max_insns=10**9)
    w.set_health(steps=a.steps, hr=a.hr, battery=a.battery, kcal=a.kcal)
    for ev in EVENTS: e.call(A["broadcast"], ev, max_insns=10**9)
    e.call(A["scr_load"], scr)
    for _ in range(a.anim_frame): w.step()
    sa = e.u32(scr + 8)
    for i in range(e.u32(sa + 4) if sa else 0): print(json.dumps(obj(e, e.u32(e.u32(sa) + 4 * i))))


if __name__ == "__main__":
    main()
