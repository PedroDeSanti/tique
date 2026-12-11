---
name: fit3-face
description: Build or change a Galaxy Fit3 (SM-R390) watch face in this repository with the person watching live in Tique. Use when asked to make, edit, restyle or fix a Fit3 watch face, a face.json project, or its pictures.
---

# Making a Fit3 watch face

A face is a project folder: `face.json` plus the PNGs under `assets/`. You edit the folder and check it with the
`fit3` CLI. The person opens the same folder in Tique and sees every change you save, live. They may also move or
change things in Tique, which writes back to `face.json`. You work together on one folder until the face is the way
they want it.

`packages/project/README.md` is the reference for `face.json`: every element kind and field, `reuse`, image formats,
fonts and the safety rules. Read it before your first edit.

## 1. Set up once

```sh
bun install
bun run fetch-stock 69       # the stock face new projects are built on (from the fit3-archive mirror)
```

Both are safe to run again; `fetch-stock` skips what is already in `corpus/stock`.

## 2. Start a project

```sh
bun fit3 new projects/<name> --name "<Name>" --id <201–250>
```

This copies stock face 69 ("Bold digital") into an editable project:

| Element                   | What it is                                                                        |
| ------------------------- | --------------------------------------------------------------------------------- |
| `w00-static` (image)      | the full-panel background, 256 × 402                                              |
| `w01`–`w04` (digit)       | hour tens, hour units, minute tens, minute units: one opaque picture per digit    |
| `w05-pair-Weekday` (text) | the weekday, in the ROM font MiSans 24                                            |
| `w06`–`w09` (keep)        | the date block and three progress arcs, kept as they are                          |
| `w10`–`w12` (text)        | steps, calories, battery, Roboto Medium 16                                        |
| `w13-pair-AmPm` (text)    | AM/PM, MiSans 40                                                                  |
| `aod`                     | the always-on display: four time digits. It must keep exactly these four elements |

Each picture element states its `format`: `rgb565` is opaque (stock 69's digits are, so a transparent pixel shows as
black), `rgb565a` has alpha. Set `"format": "rgb565a"` on digits you draw over a background.

Keep what you need and restyle it; delete elements you don't need (from `style` only); add new ones at the end of
`style` (without `reuse`): appended elements work on the band (PHOSPHOR's battery and bars are appended). A reused
element must stay the same widget kind: to turn the weekday text into pictures, delete `w05` and append a `sprite`. Each face id from 201 to 250 is a separate slot on the band; the same id replaces the face
already there.

Then tell the person how to watch it: open https://tique.desanti.dev (or `bun run dev`, http://localhost:5317) in
Chrome or Edge, "Open folder", and pick `projects/<name>`.

## 3. The loop

1. **Read `face.json` again before each change.** The person may have moved or changed something in Tique since you
   last read it. Edit only the fields your change needs; never rewrite the file from memory, and never undo what they
   did by hand unless they ask. For many changes at once (removing elements, renaming pictures), a small script that
   reads, changes and writes `face.json` is fine.
2. **Make the pictures with a script**, kept in the project (for example `projects/<name>/art.ts`), so they can be
   regenerated after any change. `encodePng` and `decodePng` from `packages/project/node/index.ts` (in a project
   script, `../../packages/project/node/index.ts`) read and write `{ width, height, data }` RGBA images. The panel is 256 × 402 and shows RGB565 (5-6-5 bits), so plan for banding
   in gradients (dither them) and keep important things off the rounded corners.
3. **Check it**: `bun fit3 validate projects/<name>`. It must report no errors; fix warnings unless you know why they
   are fine. It also prints the picture memory against the 800 KiB limit.
4. **Look at it**: `bun fit3 render projects/<name> -o /tmp/<name>.png`, then open the PNG and look. Check the other
   states too: `--time 23:59`, `--aod`, `--battery 5`, `--steps 12345`. The defaults are 10:08 on Thursday
   2023-12-28, heart rate 89, steps 3457, battery 75. Never claim a face looks right without looking at a render.
5. Tell the person what changed and what to look at in Tique, then ask what to change next.

## 4. What the band allows

- Positions are panel pixels: x 0–255, y 0–401, the origin at the top left. Later elements draw on top.
- A picture may be bigger than the panel or hang off its edges (up to 4096 × 4096): the compiler cuts it to the part
  the panel shows, and only that part counts toward picture memory. The asset stays whole, so moving it later shows
  more. Every frame of a digit, sprite or animation is cut by the same rows and columns; a centred or right-aligned
  image must fit the panel. An element wholly off the panel builds with a warning.
- Pictures that never change (plain `image` elements, not tappable, no `source`, not centred or right-aligned) stacked
  with nothing changing between them are flattened into one picture in the .bin: the ones under the time become the
  background, stored once as `rgb565`. So stacking photos under the time costs one panel (~201 KiB), not one per photo.
  face.json keeps every layer; the editor shows them all. Pictures between changing widgets merge only with the
  pictures next to them, and two see-through pictures over one another above a changing widget stay apart.
- Then every picture is squeezed without changing a pixel the band draws (`bun fit3 build --no-optimize` skips it):
  each raster takes the smallest of `rgb565`, `rgb565a` and `indexed8` that draws it exactly (`indexed8` for up to
  256 colours, soft edges and glow included: dot or pixel digits, flat backgrounds, a glow in one colour); see-through margins are trimmed, all frames of
  a digit, sprite or animation by the same box, moving the element; and what every frame of an animation or a
  time/date digit shares moves into the background, so a full-panel GIF where little moves costs the moving part.
  Not squeezed: the AOD, hands and other rotated or tiled pictures, centred or right-aligned pictures, anything
  another element aligns against, and photos or art with more than 256 colour and coverage pairs. So design for it:
  art in few colours (a glow at a few levels of one colour counts few), and moving parts of a GIF kept small, cost
  far less than their size.
- Frames of one element may differ in size (a 1×1 see-through frame for "no leading zero"): the compiler grows them all to the largest, because the band sizes the widget by the first frame it shows.
- A `digit` needs one picture per value of its source: hour tens 3 (0–2), minute tens 6 (0–5), units 10.
- A reused element keeps its picture count; to change the count, drop `reuse` (the element is appended instead).
- Stock 69's four time digits share one set of pictures: give `w01`–`w04` the same files (`time/0.png` …), or drop
  their `reuse` to give each its own. In the AOD, the two hour digits share one set and the two minute digits
  another; giving all four the same files also works.
- `group` names a layer group in Tique (stock faces group their time digits as `time`); the band never sees it.
  Keep groups when you edit, and keep a group's members next to each other in their list.
- A picture element resized in Tique keeps `originals`: the full pictures its pictures were resampled from. Keep it
  when you move or restyle the element; drop it when you give the element new pictures.
- Index sources start at 0: the weekday's frame 0 is Monday; the month's frame 0 is January.
- A `rule` is centred on its line (`y: 370` with `thickness: 4` covers rows 368–371) and stops before `x2`.
- Text uses ROM fonts: the skeleton's (MiSans 24 and 40, Roboto Medium 16) or any of these, which the compiler binds:
  MiSans (selector 0) at 10, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44 or 48 px; Roboto (1) at 12, 14 or 16, and (4) at 40; Roboto Bold (2) at 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 42, 44 or 48; Roboto Medium (3) at 16, and (11) at 30; Roboto Condensed (5) at 24 or 38; Roboto Thin (7) at 40; Roboto Black (8) at 44; Roboto Bold Italic (9) at 20 or 24; Roboto Italic (10) at 24; Serif Bold (12) at 34. At most 5 fonts in all, so use few. Other sizes fall back to another size or to no font. Numbers are safe
  in any of them; letters may be missing at some sizes in some band languages. For other looks (pixel fonts), draw
  digits as pictures.
- One `animation` per face at most; picture memory under 800 KiB per style and per AOD (`validate` checks it).
- The AOD has the same element kinds but must keep the skeleton's AOD elements, no more and no fewer.

## 5. Finish

```sh
bun fit3 build projects/<name>            # projects/<name>/dist/<faceId>.bin
bun fit3 export projects/<name> --zip     # the FitFace import ZIP
```

If `tools/emu` is set up (`tools/emu/setup.sh`), `bun fit3 emu projects/<name> -o /tmp/emu.png` renders with the
band's own firmware: the ground truth when the render and the band might differ.
