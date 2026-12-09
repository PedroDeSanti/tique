"""emu-render: draw a Galaxy Fit3 face with the watch's own firmware (R390XXU0AZA3) running in Unicorn.

    emu-render <face.bin> [--style N] [--aod] [--time HH:MM[:SS]] [--date YYYY-MM-DD] [--hr 72] [--steps 7500]
               [--battery 75] [--anim-frame K] [--scale S] -o out.png

Defaults are the vendor preview values: 10:08:00, 2023-12-28, 89 bpm, 3457 steps, battery 75 %."""
import argparse, calendar, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fit3emu import render, to_png


def main(argv=None):
    p = argparse.ArgumentParser(prog="emu-render", description=__doc__.split("\n")[0])
    p.add_argument("face"); p.add_argument("-o", "--out", required=True)
    p.add_argument("--style", type=int, default=0); p.add_argument("--aod", action="store_true")
    p.add_argument("--time", default="10:08"); p.add_argument("--date", default="2023-12-28")
    p.add_argument("--hr", type=int, default=89, help="0 = no reading (the face shows its placeholder)")
    p.add_argument("--steps", type=int, default=3457); p.add_argument("--battery", type=int, default=75)
    p.add_argument("--anim-frame", type=int, default=0, help="advance Animation widgets K timer periods")
    p.add_argument("--scale", type=int, default=1, help="nearest-neighbour upscale of the PNG")
    a = p.parse_args(argv)
    hms = [int(x) for x in a.time.split(":")] + [0]; y, mo, d = (int(x) for x in a.date.split("-"))
    if not (0 <= a.hr <= 255 and 0 <= a.battery <= 100 and a.steps >= 0): p.error("hr 0..255, battery 0..100, steps >= 0")
    w, px = render(open(a.face, "rb").read(), a.style, a.aod, calendar.timegm((y, mo, d, hms[0], hms[1], hms[2])),
                   steps=a.steps, hr=a.hr, battery=a.battery, anim_frame=a.anim_frame)
    im = to_png(px, a.out)
    if a.scale > 1:
        from PIL import Image
        im.resize((im.width * a.scale, im.height * a.scale), Image.NEAREST).save(a.out)
    print("wrote %s (%d flushes, %d files read)" % (a.out, w.flushes, len(w.log)))
    if w.missing: print("warning: font_%s.bin use watch-NAND Roboto fonts that are not here; LVGL fell back to its default font (see README)" % ",".join(map(str, w.missing)), file=sys.stderr)
    if w.status: print("warning: the firmware's renderer returned status %d (a widget failed to build; see README limits)" % w.status, file=sys.stderr)


if __name__ == "__main__":
    main()
