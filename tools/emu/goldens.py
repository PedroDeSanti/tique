"""goldens.py: render a list of cases with the firmware (fit3emu.render), in parallel, as raw RGB565 goldens for @fit3/render's tests.

    .venv/bin/python -I goldens.py <cases.json> <out dir> [--only NAME ...] [-j N]

cases.json: [{"name", "face" (path relative to cases.json), "style"?, "aod"?, "time"? "HH:MM[:SS]", "date"? "YYYY-MM-DD",
              "hr"?, "steps"?, "battery"?, "kcal"?, "animFrame"?}]. Defaults are emu-render's (10:08, 2023-12-28, 89, 3457, 75).
Writes <name>.rgb565 (256*402 u16 little endian, the framebuffer) and <name>.json (missing font bindings, firmware status).
The goldens are renders of Samsung firmware and faces: keep them out of git."""
import argparse, calendar, json, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def one(job):
    case, base, out = job
    from fit3emu import render
    import struct
    hms = [int(x) for x in case.get("time", "10:08").split(":")] + [0]
    y, mo, d = (int(x) for x in case.get("date", "2023-12-28").split("-"))
    face = open(os.path.join(base, case["face"]), "rb").read()
    w, px = render(face, case.get("style", 0), case.get("aod", False), calendar.timegm((y, mo, d, hms[0], hms[1], hms[2])),
                   steps=case.get("steps", 3457), hr=case.get("hr", 89), battery=case.get("battery", 75), kcal=case.get("kcal"),
                   anim_frame=case.get("animFrame", 0))
    with open(os.path.join(out, case["name"] + ".rgb565"), "wb") as f: f.write(struct.pack("<%dH" % len(px), *px))
    with open(os.path.join(out, case["name"] + ".json"), "w") as f: json.dump({"missingFonts": w.missing, "status": w.status}, f)
    return case["name"], w.missing, w.status


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("cases"); p.add_argument("out"); p.add_argument("--only", nargs="*"); p.add_argument("-j", type=int, default=os.cpu_count())
    a = p.parse_args(argv)
    cases = json.load(open(a.cases)); base = os.path.dirname(os.path.abspath(a.cases))
    if a.only: cases = [c for c in cases if c["name"] in a.only]
    cases = [c for c in cases if os.path.isfile(os.path.join(base, c["face"])) or print("skip %s: no %s" % (c["name"], c["face"]))]
    os.makedirs(a.out, exist_ok=True)
    with Pool(a.j) as pool:
        for name, missing, status in pool.imap_unordered(one, [(c, base, a.out) for c in cases]):
            print("%s%s%s" % (name, " missing fonts %s" % missing if missing else "", " status %d" % status if status else ""))


if __name__ == "__main__":
    main()
