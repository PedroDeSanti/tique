# emu-render: the watch's own renderer as a preview oracle

`emu-render` runs the Galaxy Fit3 firmware **R390XXU0AZA3** (the stock main image, in Unicorn) on a face `.bin` and saves the 256×402 RGB565 framebuffer as a PNG. The firmware does all the drawing work:

- the face parser and the 17 widget constructors (dispatch table `0x2c2dfae4`)
- the Comp/Pair formatting and the ROM fonts: MiSans from the English language pack, plus the compiled fonts in flash
- image decoding, Animation timers, LVGL 8's layout and software renderer, and RGB565 output

Python only stands in for the OS. It provides:

- a file system that serves the unpacked face
- the heaps and the tick
- the RTC
- the watch-face manager's "current face/style" record
- the kv settings store (all zeros, so defaults apply)
- the mask-ROM calls: `memset`/`memcpy` are emulated, the rest return 0

```sh
./setup.sh                      # venv + the stock package into ../../../firmware (sha256-checked)
./emu-render face.bin --style 0 --time 10:08 --date 2023-12-28 --hr 89 --steps 3457 --battery 75 -o out.png
./emu-render face.bin --aod -o aod.png
./emu-render face.bin --anim-frame 5 -o f5.png       # Animation widgets advanced 5 timer periods
.venv/bin/python -I validate.py out/validate corpus/stock/SM-R390_00001_256x402.bin ...   # vs preview.bin
```

One render takes about 10 s. Nothing talks to a device.

## Live values

| Injected (flag) | How |
|---|---|
| time, date, weekday (`--time`, `--date`) | The RTC read `0x2c0cb8f4` tail-calls the firmware's own calendar converter. Then the firmware's 1 s refresh `0x2c1028e8` runs. |
| steps, heart rate, battery (`--steps`, `--hr`, `--battery`; `--hr 0` = no reading) | Written into the face data block `0x2010b190`, then every update event is broadcast (`0x2c1084ec`). |
| weather temperature | `render(temp_c=...)` in Python only; `validate.py` uses 23. |

These are **not injected**. Widgets that use them show what the watch shows with no data, usually `--` or 0:

- kcal, distance, active time, floors
- activity goals and their progress arcs
- SpO2, sleep, water
- the weather icon and description
- the world-clock (zone 2) sources
- the 12-hour clock: the kv store is all zeros, so the clock is 24 h

The data-block offsets for the first few are in `fit3emu.py` (`set_health`).

## Limits

- **NAND fonts are missing.** Font selectors 1/2/3 (Roboto Regular/Bold/Medium) at most sizes, and selector 15 (LED), load from `/nand/system/font/FONT_*.bin` on the watch. Those files are not in the OTA package.
  - Without them, LVGL falls back to its default font, and `emu-render` names the affected `font_N.bin` on stderr.
  - Selector 0 (MiSans), and the sizes that map to compiled fonts (for example selector 3 size 16), are exact.
  - Put the watch's font files in `../../../firmware/nand-fonts/` and they load through the firmware's own `fonts_init`.
- **The pixels are pre-panel.** The output is the RGB565 framebuffer, not what the panel or a camera shows.
- **The window around the face is not modelled.** `app_watchface_init` normally adds status icons, the edit/tap overlay and transitions; here the screen is set up the way that window sets it up.
- **No RTOS or interrupts.** Timers run only when `--anim-frame` steps them.
- **Status 1 means a widget failed to build**, for example because of a missing NAND font. It is printed as a warning; the rest of the face still renders.

## Files

- `fit3emu.py`: the harness. Every firmware address it uses is commented.
- `emu_render.py`: the CLI.
- `validate.py`: the preview diff.
- `fw_emu.py`: the Unicorn core, vendored from [yksen/fit3-toolkit](https://github.com/yksen/fit3-toolkit) (Apache-2.0, see `LICENSE.fw_emu`).
- `fwpkg.py`: reads FWD packages; the format comes from fit3-toolkit's `fwx.py`.

Samsung's binaries (the package, the main image, the language pack and the fonts) stay in `../../../firmware/` and are never committed.
