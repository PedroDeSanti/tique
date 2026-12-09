#!/bin/sh
# setup.sh: create the venv and fetch the stock R390XXU0AZA3 firmware package (read-only use; nothing is sent to any device).
set -e
d=$(dirname "$(readlink -f "$0")"); fw=${FIT3_FW_DIR:-$d/../../../firmware}
[ -x "$d/.venv/bin/python" ] || python3 -m venv "$d/.venv"
"$d/.venv/bin/pip" install -q unicorn==2.1.4 pillow numpy
mkdir -p "$fw"
if [ ! -f "$fw/stock-aza3.bin" ]; then
  # the package everyone uses (yuriyurin/fit3-flasher hosts it; see research/04-provenance-and-prior-art.md)
  curl -fL -o "$fw/stock-aza3.bin" https://raw.githubusercontent.com/yuriyurin/fit3-flasher/main/firmware/stock-aza3.bin
fi
echo "25e692badec82afe111c517c19c5dbdb1d28c8558c2b027143c43f5c8d05998a  $fw/stock-aza3.bin" | sha256sum -c -
