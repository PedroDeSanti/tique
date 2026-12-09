# @fit3/format

Read and write Samsung Galaxy Fit3 (SM-R390) watch-face containers (`SM-R390_<id>_256x402.bin`).
Pure TypeScript with no runtime dependencies. It runs in the browser: it uses only `Uint8Array`, `DataView` and `TextEncoder`/`TextDecoder`, never Node's `Buffer`.

The byte-level format is specified in [`research/01-bin-format-spec.md`](../../../research/01-bin-format-spec.md). The comments in the source cite its section numbers (§n). This README does not repeat the spec.

## API

```ts
import {
  parse,
  serialize,
  validate,
  styles,
  aod,
  setting,
  replaceImage,
  setFaceId,
  decodeRaster,
  encodeRaster,
  ImageFormat,
  WidgetType,
  DataSource,
} from '@fit3/format';

const face = parse(bytes); // Face: header, entries in directory order
const s0 = styles(face)[0]!; // StyleEntry: widgets + images
replaceImage(s0, 0, { width, height, data }); // any size; keeps the old format unless given
setFaceId(face, 201); // custom IDs: 201–250
const issues = validate(face); // [{ severity, code, message, path? }]
const out = serialize(face); // offsets, sizes and both CRC layers recomputed
```

- **`parse(bytes) → Face`** returns a typed model. Each entry has a `kind`: `style` (both `styleN.bin` and `aod.bin`), `setting`, `preview`, `fontBinding`, `localeTable` or `raw`. Widgets are a discriminated union over all 17 types, with the field names the spec uses.
- **Image references are indices.** A widget's `image` or `frames` field indexes `style.images`; it is not a byte offset. `serialize` converts the indices back into offsets. So swapping, resizing or appending an image needs no pointer fix-ups.
- **Round trips are exact.** Every record keeps its original bytes in `raw`, and `serialize` writes the typed fields over them, so unread fields survive. `serialize(parse(x))` is byte-identical for all 99 stock faces.
- **`decodeRaster` / `encodeRaster`** convert between a raster and RGBA8888 (`Uint8ClampedArray`, the same layout as `ImageData.data`). Supported formats: RGB565 (`0x82`), RGB565+A (`0x80`), and Indexed8 (`0x88`) with a median-cut quantiser to a 256-colour BGRA palette.
- **`validate(bytes | face)`** checks the §10 limits and the §12 pre-flight list. Given raw bytes, it also checks the CRCs and packing.
  - Errors block: over 4 MiB, face ID outside 1–255, more than 255 Animation/Sprite frames, a flat Rule stroke past the top/bottom edge (this boot-looped a watch), picture memory ≥ 3 MiB, and a broken structure.
  - Warnings: an ID outside 201–250, picture memory over 800 KiB, more than one Animation, unknown alignment codes, dictionary or font indices out of range, and similar.
- **Structural edits** (§13): `removeWidget(style, i)` (refuses if a later record aligns to it; renumbers, drops the images only it used), `appendImages(style, rasters)` + `addWidget(style, w)` (always on top, images after every existing one), `keepStyles(face, n)` (drops styles and their preview frames, as FitFace's custom template does), `setPreview(face, i, render256x402)`. Builders `pair({...})` and `animation({...})` fill the canonical defaults.
- **`DataSource`** is a numeric enum of the §9 live-data IDs. `dataSourceName(29)` returns `'Steps'`.

## Format notes

- Each style's header words (counts, byte sizes, image offset) are derived on write and not stored in the model.
- `globalIndex` is stored as read. Re-index it yourself if you reorder widgets.
- Colour "copy" words (Arc `+0x38`/`+0x46`, Rule `+0x2C`) follow their primary only if they matched it in `raw`.
- `replaceImage` scales a Hand's pivot with its image.
- Per the spec (§13.2), resizing a Sprite by appending private frame copies was ignored by the watch. Prefer replacing frames in place.
- No stock face contains an Animation widget. To get one, append it with `animation()` (§13.3); the tests cover the round trip.

## Scripts (repo root)

- `bun run fetch-stock` downloads the stock catalogue into `corpus/stock/`, which git ignores. Never commit Samsung's files.
- `bun run census` prints every stock face's widgets and data sources, then ranks skeleton candidates.
- `bun run test` runs the corpus round trips, codec tests, validation tests and swap tests. It needs the corpus.
