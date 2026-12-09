"""validate.py: render stock faces with the emulator and diff them against each face's own preview.bin (vendor ground truth).

    validate.py <outdir> <face.bin> [<face.bin> ...]

preview.bin holds one 178x280 thumbnail per style, drawn with the demo values 10:08:30, 2023-12-28, 89 bpm, 3457 steps, battery 100 %, 23 degrees.
The render is box-downscaled to 178x280 and compared per pixel; a side-by-side PNG (render | preview | |diff| x4) is written per style."""
import os, struct, sys, calendar
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from fit3emu import render, unpack, to_png


def previews(face: bytes):
    """preview.bin: records {u16 w, u16 h, u16 format, u16 reserved, u32 size} + pixels; formats 0x82 RGB565, 0x80 RGB565+A8, 0x88 IDX8"""
    b = unpack(face)["preview.bin"]; off = 0; out = []
    while off + 12 <= len(b):
        w, h, fmt, _, size = struct.unpack_from("<HHHHI", b, off); d = b[off + 12:off + 12 + size]; off += 12 + size
        if fmt == 0x88:
            pal = np.frombuffer(d[:1024], np.uint8).reshape(256, 4)[:, [2, 1, 0]]; rgb = pal[np.frombuffer(d[1024:1024 + w * h], np.uint8)]
        else:
            st = 2 if fmt == 0x82 else 3; raw = np.frombuffer(d[:w * h * st], np.uint8).reshape(-1, st)
            v = raw[:, 0].astype(np.uint16) | raw[:, 1].astype(np.uint16) << 8
            rgb = np.stack([(v >> 11 & 31) * 255 // 31, (v >> 5 & 63) * 255 // 63, (v & 31) * 255 // 31], 1)
        out.append(rgb.reshape(h, w, 3).astype(np.uint8))
    return out


def compare(face_path, outdir):
    face = open(face_path, "rb").read(); name = os.path.basename(face_path).split("_")[1]; rows = []
    for style, pv in enumerate(previews(face)):
        _, px = render(face, style, epoch=calendar.timegm((2023, 12, 28, 10, 8, 30)), steps=3457, hr=89, battery=100, temp_c=23)
        full = to_png(px, os.path.join(outdir, "%s-s%d.png" % (name, style)))
        small = np.asarray(full.resize((pv.shape[1], pv.shape[0]), Image.BOX)).astype(int); d = np.abs(small - pv.astype(int))
        mae = d.mean(); close = (d.max(2) <= 24).mean() * 100
        psnr = 10 * np.log10(255 ** 2 / max((d ** 2).mean(), 1e-9))
        Image.fromarray(np.concatenate([small, pv, np.clip(d * 4, 0, 255)], 1).astype(np.uint8)).save(os.path.join(outdir, "%s-s%d-vs-preview.png" % (name, style)))
        rows.append((name, style, mae, psnr, close)); print("%s style %d: MAE %.1f/255  PSNR %.1f dB  %.1f%% px within 24" % rows[-1], flush=True)
    return rows


if __name__ == "__main__":
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    rows = [r for f in sys.argv[2:] for r in compare(f, out)]
    print("mean over %d styles: MAE %.1f  PSNR %.1f dB  %.1f%% within 24" % (len(rows), *np.mean([r[2:] for r in rows], 0)))
