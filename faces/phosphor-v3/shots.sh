#!/bin/sh
# Renders every PHOSPHOR v3 build through the firmware emulator for the review page:
# main face (1029 and 12345 steps), AOD, battery edge cases, 12 donut frames as a GIF, and 2x copies.
# Usage: faces/phosphor-v3/shots.sh <out-dir>   (after build.ts)
set -eu
here=$(dirname "$(readlink -f "$0")")
emu="$here/../../tools/emu/emu-render"
out=$1
mkdir -p "$out"
base="--time 12:01 --date 2026-12-09 --hr 56"
jobs=""
for v in a b c; do
  bin="$here/dist/PHOSPHOR-v3-$v.bin"
  jobs="$jobs
$bin $base --steps 1029 --battery 69 -o $out/$v.png
$bin $base --steps 12345 --battery 100 -o $out/$v-12345.png
$bin $base --steps 1029 --battery 5 --hr 0 -o $out/$v-low.png
$bin $base --aod -o $out/$v-aod.png"
  # every third donut frame: 12 frames that sweep the whole 36-frame turn
  for k in 0 1 2 3 4 5 6 7 8 9 10 11; do
    jobs="$jobs
$bin $base --steps 1029 --battery 69 --anim-frame $((k * 3)) -o $out/.$v-f$k.png"
  done
done
echo "$jobs" | grep . | xargs -P "$(nproc)" -L 1 "$emu" >/dev/null
"$here/../../tools/emu/.venv/bin/python" -I - "$out" <<'EOF'
import sys, glob, os
from PIL import Image
out = sys.argv[1]
for v in 'abc':
    fs = [Image.open(f'{out}/.{v}-f{k}.png').convert('RGB') for k in range(12)]
    # 3 timer periods of 83 ms per GIF frame
    fs[0].save(f'{out}/{v}-donut.gif', save_all=True, append_images=fs[1:], duration=249, loop=0)
    for k in range(12): os.remove(f'{out}/.{v}-f{k}.png')
for f in glob.glob(f'{out}/*.png'):
    if not f.endswith('@2x.png'):
        im = Image.open(f); im.resize((im.width * 2, im.height * 2), Image.NEAREST).save(f[:-4] + '@2x.png')
EOF
ls "$out"
