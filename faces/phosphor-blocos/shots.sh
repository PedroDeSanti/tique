#!/bin/sh
# Renders PHOSPHOR blocos 1-5 through the firmware emulator at the round's values, 1x and 2x.
# Usage: faces/phosphor-blocos/shots.sh <out-dir>   (after build.ts)
set -eu
here=$(dirname "$(readlink -f "$0")")
out=$1
mkdir -p "$out"
for v in 1 2 3 4 5; do
  for s in "1029 69" "12345 15" "1029 5"; do
    set -- $s
    echo "$here/dist/PHOSPHOR-bloco-$v.bin --time 12:01 --date 2026-12-09 --hr 56 --steps $1 --battery $2 --scale 2 -o $out/$v-$1-$2.png"
  done
done | xargs -P "$(nproc)" -L 1 "$here/../../tools/emu/emu-render" >/dev/null
ls "$out"
