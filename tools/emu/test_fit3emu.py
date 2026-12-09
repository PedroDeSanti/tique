"""test_fit3emu.py: the oracle against vendor ground truth (skips without the firmware package or the stock corpus).
    .venv/bin/python -I test_fit3emu.py

The bounds leave headroom over what the emulator measures against the vendor previews: MAE 3.6-5.9, 97-98 % of the
pixels within 24."""
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fit3emu import FW_DIR, unpack
FACE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "corpus", "stock", "SM-R390_00001_256x402.bin")
if not (os.path.isfile(FACE) and os.path.isfile(os.path.join(FW_DIR, "stock-aza3.bin"))): sys.exit(print("SKIP: needs corpus/stock and setup.sh") or 0)
files = unpack(open(FACE, "rb").read())
assert {"style0.bin", "aod.bin", "preview.bin", "setting.bin"} <= files.keys(), sorted(files)
from validate import compare
rows = compare(FACE, tempfile.mkdtemp())
assert all(mae < 8 and close > 95 for _, _, mae, _, close in rows), rows
print("PASS")
