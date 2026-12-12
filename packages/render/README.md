# @fit3/render

A pure TypeScript renderer for Galaxy Fit3 faces that runs in the browser. It ports the parts of LVGL 8.3 that the firmware's face widgets use, so the output matches the watch pixel for pixel. The only runtime dependency is `@fit3/format`.

```ts
import { render } from '@fit3/render';

const out = render(face, {
  style: 0,
  time: '23:59:30',
  date: '2024-02-29',
  values: { hr: 120, battery: 40 },
  fonts,
});
out.rgba; // Uint8ClampedArray, 256×402, ready for ImageData
out.rgb565; // Uint16Array, the framebuffer the watch would show
out.approximate; // reasons the image may differ from the watch ([] = faithful)
```

`RenderOptions`: `style` (an index into `styles(face)`), `aod`, `time` (`HH:MM[:SS]`), `date` (`YYYY-MM-DD`), `values` (`hr`, `steps`, `battery`, `kcal`, `temperature`), `goals` (default 0, as on the emulator), `animFrame`, `fonts` (a FontPack) and `locale`. Defaults match the emulator: 10:08:00 on 2023-12-28, HR 89, 3457 steps and 75 % battery.

## Coverage

The renderer handles these widgets: Static, Hand, Sprite, Pair and Comp text (turned Comp text too), Rule, LineBar, vector Arc, ImageArc and Animation. It follows the firmware's object tree order and clipping, the alignment codes, the RGB565 `lv_color_mix` blending and the AA of the radius, line and angle masks. It also covers image transforms (+0x80 pivot rounding), label wrap clipping (`line_height/4` ext draw size) and the placeholder box for missing glyphs.

## Fonts (FontPack)

Text glyphs come from the firmware ROM, which is Samsung data and is never committed. Extract them locally:

```sh
cd tools/emu && .venv/bin/python -I extract_fonts.py   # → packages/render/data/fontpack.json (gitignored)
```

The format is JSON: `{format: 'fit3-fontpack', version: 1, firmware, lang, nandFonts, map, fonts}`.

- `map["selector/size"]` gives a font index, or −1 when the firmware has no font for that binding.
- Each font is `{lineHeight, baseLine, glyphs, kern, fallback?}`.
- `glyphs[codepoint]` is `[advance, w, h, ox, oy, bpp, base64 bitmap]`, packed as LVGL packs it.
- `kern["a,b"]` is the change in advance.
- `reconstructed: true` marks a font rebuilt from Roboto (below), not read from the watch.

The watch loads Roboto Regular/Bold/Medium (selectors 1/2/3) at most sizes from NAND files the OTA package lacks, so those bindings map to −1. The ROM's own Roboto fonts are `lv_font_conv` 1.5.3 output of Google's `Roboto_Hinted_20120823` release at 2 bpp with default hinting, and rebuilding them that way matches them exactly: every glyph's metrics and bitmap, the kerning, the line height and the baseline. To fill the missing bindings, run this after `extract_fonts.py`:

```sh
cd tools/emu && .venv/bin/python -I roboto_fonts.py   # needs bunx; downloads the Apache-2.0 Roboto zip once
```

The script first checks its output against the ROM Roboto fonts, then rebuilds U+0020–U+007A and U+00B0 for each missing size. Nobody knows if the NAND files were built with the same settings, so `render` draws these fonts but adds an entry to `approximate`.

Without a pack, `render` draws a 3×5 block stand-in and adds an entry to `approximate`.

## Goldens

```sh
cd tools/emu && .venv/bin/python -I goldens.py ../../packages/render/test/cases.json ../../packages/render/data/goldens
```

`test/golden.test.ts` compares each case with the emulator framebuffer. A case is skipped when its goldens, its faces or the font pack are missing. Once `data/goldens/` exists (or with `FIT3_REQUIRE_GOLDENS=1`), a missing input fails the case instead. The NAND fonts are absent from the emulator, so the firmware draws text bound to them in LVGL's default font. The test masks every box such a label can occupy, and the rest of the frame must match within 0.2 %. `test/render.test.ts` needs no Samsung data and always runs.

## Fidelity

The table shows the share of pixels that differ from the firmware: first any difference, then differences of more than one RGB565 step.

| Set                                                                           | Cases | Any difference | More than one step |
| ----------------------------------------------------------------------------- | ----- | -------------- | ------------------ |
| PHOSPHOR (bitmap, linhas): default, 2359, 1234, 0001, anim 1/5, AOD           | 16    | 0 %            | 0 %                |
| Stock faces with all fonts available, normal + AOD                            | 21    | 0 %            | 0 %                |
| Stock hand faces 00046, 00094                                                 | 3     | ≤ 0.013 %      | 0 %                |
| Stock faces using NAND fonts (absent here): outside the masked NULL-font text | 14    | ≤ 0.18 %       | ≤ 0.18 %           |

Rendering one face takes about 2–8 ms.

## Known gaps

- Hand AA is off by 1–2 levels on a few pixels.
- Turned Comp text is drawn the way `refr_obj` draws a transformed object (a transparent layer turned about the label's centre). Like the hands, its AA edges can be off by 1–2 levels on a few pixels.
- NAND Roboto fonts are only extracted when `firmware/nand-fonts` exists.
- There is no data for weather or other sources not listed in `values`, so those draw as 0. Zone 2 sources and complication type 9 are not drawn.
- Distance text lacks the firmware's unit suffix (`0` vs `0m`, 00028). The distance format and AmPm without a dictionary (`a.m.`/`p.m.`) are guesses.
