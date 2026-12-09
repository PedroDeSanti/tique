# Renders the STATUS cmdline candidates (bun faces/phosphor/build.ts --cmdline) for design/gallery/phosphor-cmdline.html:
# 12:01:37 so the seconds show, kcal 234 (emu-render has no --kcal flag). Usage: tools/emu/.venv/bin/python -I faces/phosphor/cmdline-shots.py N <out-dir>
import sys, calendar
sys.path.insert(0, __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '../../tools/emu'))
from fit3emu import render, to_png
from PIL import Image
n, out = sys.argv[1], sys.argv[2]
face = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'dist/PHOSPHOR-cmd%s.bin' % n), 'rb').read()
w, px = render(face, 0, False, calendar.timegm((2026, 12, 9, 12, 1, 37)), steps=1029, hr=56, battery=69, kcal=234)
im = to_png(px, '%s/%s.png' % (out, n)).convert('RGB')
im.resize((512, 804), Image.NEAREST).save('%s/%s.png' % (out, n))
im.crop((0, 268, 256, 402)).resize((512, 268), Image.NEAREST).save('%s/%s-baixo.png' % (out, n))
