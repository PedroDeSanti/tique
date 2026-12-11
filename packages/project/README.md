# @fit3/project

A Galaxy Fit3 face as a folder you can edit by hand or with an agent: `face.json` (a semantic model) plus `assets/` (PNGs). The compiler turns it into a `.bin` on a stock skeleton, using only the edits proven on the watch. The decompiler turns any `.bin` back into a project.

```
projects/phosphor-linhas/
  face.json
  assets/bg.png  assets/time/0.png … 9.png  assets/battery/000.png … 100.png  assets/donut/000.png …  assets/preview.png
```

The CLI is `bun fit3` (`scripts/fit3.ts`); `bun fit3 help` lists the commands. Byte-level facts cite [`research/01-bin-format-spec.md`](../../../research/01-bin-format-spec.md) (§n).

## API

```ts
import { compile, decompile, validateProject, parseProject, fitfaceZip } from '@fit3/project'; // browser-safe
import { loadProject, saveProject, decodePng, encodePng } from '@fit3/project/node'; // folders and PNGs

const { project, assets, skeleton } = loadProject('projects/phosphor-status');
const { bytes, warnings } = compile(project, assets, skeleton); // throws CompileError { problems }
const { project: p2, assets: a2 } = decompile(bytes, { skeleton: 'skeleton.bin' });
```

- **`validateProject(json) → ProjectIssue[]`** checks what the file alone can tell, with JSON paths (`$.style[3].source`). `parseProject(text)` parses and throws `ProjectError`.
- **`compile(project, assets, skeleton, { renderPreview? })`** returns `{ bytes, face, warnings }`; `allowBigMemory` lifts the 800 KiB refusal. It throws `CompileError` when the schema fails, an asset does not fit its slot, or a safety check fails (below).
- **`decompile(bytes, { skeleton, faceId?, name? })`** returns `{ project, assets }`, where assets is a `Map<path, RgbaImage>`.
- **`fitfaceZip(bytes, faceId, name, tool)`** builds the FitFace import package (`assets/SM-R390_<id>_256x402.bin` plus `fitface/project.json`).

## face.json (version 1)

| Field               | Meaning                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`, `version` | `"fit3-face"`, `1`                                                                                                                                                   |
| `name`              | Display name (FitFace project name; not written into the `.bin`)                                                                                                     |
| `faceId`            | 201–250, the custom range (§11). A new id installs beside the others; the same id replaces                                                                           |
| `skeleton`          | The stock face compiled onto: its id (from `corpus/stock`, see `bun run fetch-stock`) or a `.bin` path in the folder. **69 ("Bold digital") is proven on the watch** |
| `preview`           | Optional picker thumbnail under `assets/`, 178×280 (stored as is) or 256×402 (downsampled). Without it the CLI renders one with `@fit3/render` at 10:08              |
| `style`             | The one selectable style, as an ordered element list. Order is draw order: later is on top                                                                           |
| `aod`               | The always-on display, the same element kinds. It must reuse every skeleton AOD widget; it cannot gain or lose any                                                   |
| `notes`             | Free text                                                                                                                                                            |

Every element has `kind`, a unique `id`, optional `notes`, and optional **`reuse`**. Image paths are relative to `assets/`. Sources are a number or a `DataSource` name (`"Steps"`, `"HourTens"`, …, §9). Colours are `#RRGGBB` or `#AARRGGBB`.

| `kind`      | Widget        | Fields                                                                                                                                                                        |
| ----------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `image`     | Static (1)    | `x, y, image`, optional `align`, `interaction`, `source`, `format`                                                                                                            |
| `digit`     | Sprite (3)    | `source, x, y, images` (1–10): frame i shows when the digit is i                                                                                                              |
| `sprite`    | Sprite (3)    | `source, x, y, images` (1–255), value-indexed (below)                                                                                                                         |
| `text`      | Pair (5)      | `source, x, y, width, height, font: { selector, size, binding? }, color, align, numberFormat`, optional `dictionary`                                                          |
| `rule`      | Rule (7)      | `source, x, y, x2, y2, thickness, color, rounded`: a line from (x, y) towards (x2, y2) by the source's percentage; the stroke is centred on the line and the end is exclusive |
| `animation` | Animation (4) | `x, y, images` (1–255), `fps`: the record stores round(1000 / fps) ms per frame                                                                                               |
| `keep`      | any           | `reuse, type`: a skeleton widget kept byte for byte (Hand, Arc, Comp, ImageArc, LineBar, …)                                                                                   |

- **`reuse: n`** writes the element over widget n of the skeleton's style0 (or AOD) table, keeping its record bytes and raster slots: the device-proven edit (§13.1/§13.2). The element must be the same widget type as widget n (a reused `text` stays a `text`); for another kind, drop `reuse` and append it.
  - A reused element keeps its image count; the watch ignored Sprites resized by appending frames (§13.2).
  - Reused elements come first, in skeleton order. Elements without `reuse` are appended on top (§13.3). Skeleton widgets nobody reuses are removed (§13.4).
  - Reused Sprites that share rasters in the skeleton (00069's time digits share one pool) must give them the same images.
- **`group`** names a layer group in the editor (Tique): elements that share it move and fold together, and must sit next to each other in their list. The compiler ignores it, so the band never sees groups. Keep an element's `group` when you edit it.
- **`originals`** (image, digit, sprite, animation) lists, frame for frame, the full pictures that a resize in Tique resampled the element's pictures from. Each later resize resamples from them again, never from a resampled copy, so shrinking and growing back loses nothing; at 100% the element shows the originals themselves and `originals` goes away. The compiler ignores it. When you give an element new pictures, drop its `originals`.
- **Value-indexed Sprites.** For index sources the frame is the value: weekday 0 = Monday, month zero-based (frame = month − 1), AM/PM, weather icon. For progress sources (steps 29, battery 37, HR 41, kcal 48, …) the firmware shows frame `floor(v·(N−1)/100)` of the percentage v (emulator). With N = 101, the frame is the battery %.
- **`format`**: `rgb565` (opaque), `rgb565a` (alpha), `indexed8` (palette) (§7.1). If omitted, a reused slot keeps the skeleton's format; a new image is `rgb565a` (`rgb565` for an `image`). Pixels identical to the skeleton raster keep its bytes.
- **`matte: true`** pre-blends each image onto the background beneath it (the list's first element, a full-panel image), makes pixels with alpha < 24 transparent, and encodes `indexed8`. This is the opaque-patch recipe proven for PHOSPHOR's donut and battery.
- **Pictures past the panel** are cut when compiling: an image, digit, sprite or animation whose pictures hang past the 256×402 panel gets only the part the panel shows, with x/y moved to that part's corner, so a big photo zoomed into stays within the picture memory budget, which counts the cut size. face.json and the assets keep the whole picture, so moving the element later shows more of it. Every frame loses the same rows and columns at the top and left, since the firmware draws each frame from the one corner; a frame wholly off the panel while others show is refused. An element wholly off the panel compiles with a warning and keeps one pixel per frame, where it is. Left whole: the skeleton's own pictures (stock faces hang some past the edges), rasters a reused widget shares with another, and nothing is cut from a centred or right-aligned `image` (it is refused instead, since its place depends on its width). Assets may be up to 4096×4096.
- **Every frame of a widget gets one size**: frames of a digit, sprite or animation smaller than the largest are grown with see-through pixels at the right and bottom when compiling. The band sizes a picture widget once, by the frame it shows first, so a larger frame later is clipped and a smaller one leaves the old frame's pixels behind (seen on the band and in the emulator). Skeleton pictures and rasters shared with another widget are left as they are.
- **Still pictures are flattened** in the .bin, never in face.json: an `image` whose pixels hang on nothing but its picture (panel coordinates, not centred or right-aligned, no `interaction`, no `source`) is still. Still pictures drawn one after another, with no changing widget between them, become one picture, since the band never shows the layers under the top one. The run under every changing widget becomes the background: its composite over the black panel is opaque, so it is stored as `rgb565` and replaces the background's pixels. A run between changing widgets becomes one picture over the union of its boxes, cut to the panel, `rgb565` where every pixel is opaque and `rgb565a` otherwise. The composite blends as the firmware does (`packages/render`: RGB565 mix with its rounding), so the flattened face draws pixel for pixel what the layers draw; where two see-through layers overlap over changing pixels no single layer can draw them, and that run stays layered. Digits, sprites, animations, text, rules, arcs, hands and kept skeleton widgets are never touched. Nothing is flattened unless the project adds an element of its own to the style, so a stock face decompiled and compiled back stays byte for byte. The first picture of a run keeps its record and gets the composite, the others are dropped; a run stays layered when the first one's raster is shared with a widget outside the run, when a dropped picture is an alignment target, or when one picture would not hold less memory. Picture memory, `validate` and the editor count the flattened face; the editor still shows and edits every layer (the `uncut` face).
- **Pictures are squeezed losslessly** after flattening (`optimize.ts`, on by default; `optimize: false` / `bun fit3 build --no-optimize` gives the earlier bytes, which the PHOSPHOR builds pin). The band draws exactly the same pixels: two rasters count as equal when every pixel has the same coverage and, where covered, the same RGB565 colour as the firmware decodes it (Indexed8 palette entries truncated by `lv_color_make`). Picture memory is Σ per widget of its largest raster + 64 (`pictureMemory`), so every step shrinks rasters, never the widget count or a widget's image count. In order:
  - **Shared frame pixels move into the background.** For an `animation`, or a `digit`/`sprite` of the time or date (which always draws a frame), the pixels identical in every frame (same coverage, same colour) move into the background, the still picture at widget 0, and become see-through in the frames. A pixel moves only where, for every widget drawing those rasters, it lands on an opaque background pixel with nothing drawn between them (every widget between is a picture of known box that does not cover it); the background then takes what the frame leaves there, its colour or its colour mixed over the background with the firmware's RGB565 mix. Only done when the frames and background then hold less.
  - **Pictures are trimmed** to the union of the parts their frames cover, and the widget moves by the trimmed corner: the firmware draws every frame of a Sprite or Animation from the widget's one x/y (§8.3), so all frames take the same box. Widgets that share rasters (stock time digits) are trimmed together and move together. This also trims the see-through margins of a still picture left apart. Left whole: centred or right-aligned pictures, tappable or sourced Statics, any widget that something aligns against, and anything sharing a raster with one of them.
  - **Every raster takes its cheapest exact format**: `indexed8` when it has at most 256 distinct pixels and that is smaller (1,024 palette bytes + 1 per pixel), else `rgb565` when every pixel is opaque, else `rgb565a`; a raster keeps its bytes unless the new one is strictly smaller. Palette alpha works on the band at every level, partial included (face 231's coverage swatches fade on the band), so soft edges and glow in few colours are `indexed8` too. A dot-digit time goes from 3 to about 1.3 bytes a pixel and a black or few-colour background from 201 to 101 KiB.
  - **Not optimised**: the AOD (its formats and shape are fixed, `structureDiff`); Hands, arcs and bars and any raster they share (they rotate or tile their pictures, which reads the colours of uncovered pixels); a Sprite of another source keeps its shared pixels (the band may draw none of its frames, e.g. with no reading), though it is still trimmed; pictures with many colours and soft edges everywhere, like photos and PHOSPHOR's glowing digits, which no lossless step shrinks; identical rasters are not merged, since picture memory counts each widget's largest raster whatever it shares, and an image count below the skeleton's is unproven on the band (§13.2, §17). Nothing is squeezed unless the project adds an element of its own, as for flattening.
- **`align`** (§8.2): `left`, `center` or `right` are codes 1/2/3 against record 0 (a full-panel background), so x/y are panel coordinates. For text the code also justifies the text in its box. `{ code, target }` writes the raw words.
- **`font`** names one of the skeleton's `font_N.bin` bindings by ROM selector (0 MiSans, 1/2/3 Roboto Regular/Bold/Medium) and pixel size. 00069 binds MiSans 24 and 40, and Roboto Medium 16. Text may also ask for any ROM font the firmware draws at its own size without the band's NAND fonts (MiSans (selector 0) at 10, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44 or 48 px; Roboto (1) at 12, 14 or 16, and (4) at 40; Roboto Bold (2) at 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 42, 44 or 48; Roboto Medium (3) at 16, and (11) at 30; Roboto Condensed (5) at 24 or 38; Roboto Thin (7) at 40; Roboto Black (8) at 44; Roboto Bold Italic (9) at 20 or 24; Roboto Italic (10) at 24; Serif Bold (12) at 34 px): the compiler appends a `font_N.bin` binding for each size the skeleton lacks and makes every style load them all, up to 5 bindings in all (the most a stock face has). Other sizes fall back to another size of the family, or, for some Roboto sizes, to no font at all. Glyphs depend on the band's language pack: digits are in every pack at every size, letters are not. For Roboto 16, a Pair's `y` is the ink top and `x` is the ink left − 1 (emulator).
- **`numberFormat`**: 0/1 `%d`, 2..8 zero-padded to that many digits.

### Example

```json
{
  "format": "fit3-face",
  "version": 1,
  "name": "PHOSPHOR linhas",
  "faceId": 202,
  "skeleton": 69,
  "preview": "preview.png",
  "style": [
    {
      "kind": "image",
      "id": "bg",
      "reuse": 0,
      "x": 0,
      "y": 0,
      "image": "bg.png",
      "format": "rgb565"
    },
    {
      "kind": "digit",
      "id": "hour_tens",
      "reuse": 1,
      "source": "HourTens",
      "x": 0,
      "y": 19,
      "images": ["time/0.png", "time/1.png", "time/2.png"],
      "format": "rgb565a"
    },
    {
      "kind": "text",
      "id": "hr",
      "reuse": 11,
      "source": "HeartRate",
      "x": 133,
      "y": 318,
      "width": 30,
      "height": 21,
      "font": { "selector": 3, "size": 16 },
      "color": "#46ff7a",
      "align": "left",
      "numberFormat": 3
    },
    {
      "kind": "sprite",
      "id": "battery",
      "source": "Battery",
      "x": 134,
      "y": 358,
      "images": ["battery/000.png", "…", "battery/100.png"],
      "matte": true
    },
    {
      "kind": "rule",
      "id": "hr_bar",
      "source": "HeartRate",
      "x": 62,
      "y": 324,
      "x2": 122,
      "y2": 324,
      "thickness": 5,
      "color": "#46ff7a",
      "rounded": false
    },
    {
      "kind": "animation",
      "id": "donut",
      "x": 34,
      "y": 142,
      "images": ["donut/000.png", "…"],
      "fps": 12,
      "matte": true
    }
  ],
  "aod": [
    {
      "kind": "digit",
      "id": "aod_hour_tens",
      "reuse": 0,
      "source": "HourTens",
      "x": 29,
      "y": 174,
      "images": ["aod/hour/0.png", "aod/hour/1.png", "aod/hour/2.png"],
      "format": "rgb565"
    }
  ]
}
```

The full files are in [`projects/phosphor-status`](../../projects/phosphor-status/face.json) (face 201) and [`projects/phosphor-linhas`](../../projects/phosphor-linhas/face.json) (face 202). Both compile byte-identically to the files shipped to the watch.

## Safety rules (the compiler refuses otherwise)

- Keep one style (FitFace's custom template) and the skeleton's header, directory order, font bindings, locale tables and `setting.bin`. Only the face id, style count and default style may change.
- Leave the AOD's widget count, raster count, raster formats and font count unchanged.
- Pass `validate` (§10–§12) with no errors. That rules out over 4 MiB, picture memory ≥ 3 MiB, more than 255 frames, and a flat Rule stroke past the top/bottom edge (which boot-looped a watch).
- Stricter than `validate`: picture memory over 800 KiB per style/AOD is refused (vendor max is 725,188 B and the heap is shared with LVGL) unless `allowBigMemory` / `--allow-big-memory`; a Pair font index past the style's bindings is refused.
- No Rule stroke may leave rows 0–401 at either endpoint, at any slope. Only a vendor Rule reused with its geometry unchanged is exempt (00066 and 00089 ship such diagonals).
- On disk (`loadProject`): the skeleton and every asset path must stay inside the project folder, and PNGs must be valid, at most 1024×1608, with exactly the pixel data their header needs (bounded inflate).
- Round-trip byte-identically through parse and serialize.
- Use one Animation per face: several drift apart on the watch.

## Decompile

Every widget becomes an element that reuses itself. Compiling the result onto the same bytes gives the same face back, byte for byte. The tests check this on PHOSPHOR and a sample of stock faces; it holds for all 99 stock faces. The CLI keeps a stock face's corpus id as the skeleton; it copies any other `.bin` into the folder as `skeleton.bin`. What does not round-trip semantically:

- Only style0 and the AOD are kept; other styles are dropped, as the compiler always keeps one.
- A decompiled custom face is its own skeleton. Its appended widgets come back as reused ones, so they keep their image counts. Rebuilding it on 00069 means rewriting the elements without `reuse`.
- Every picture's `format` is written out, so you can see which slots are opaque (`rgb565`) and which have alpha.
- `matte` cannot be recovered. The baked patches come back as plain `indexed8` images.
- Hand, Arc, Comp, ImageArc, LineBar, Complication and inert widgets come back as `keep`, with no editable fields yet.
- Unread record bytes (Sprite alignment junk, Pair `+0x29/+0x2B/+0x2E`, Rule's jump flag, Animation mode/repeat) live in the skeleton, not in face.json.
- Hour and minute digits that sit next to each other come back in the group `time`, in style0 and the AOD separately.
- `digit` and `sprite` are the same widget. The decompiler picks `digit` for up to 10 frames on a Tens/Units/Hundreds/Thousands source.
