# Decisions

The choices in force and why, by theme. A new dependency gets its reason here before it lands. How each choice was
reached, and the measurements of the day, are in the git history of this file.

## Dependencies

- **None at runtime.** `@fit3/format` and `@fit3/project` are plain TypeScript.
  - The `face.json` validator is hand-written (`validateProject`): it returns every problem with a JSON path, which
    a schema library would also do, for a dozen element fields.
  - The ZIP writer computes its own CRC-32 so it runs in the browser too.
- **Packages import each other by relative path** (`../../format/src/index.ts`), as `faces/` already did. Workspace
  links would need a `bun install` and project references with emitted declarations; neither buys anything yet.

## The project model

- **A project is a folder:** `face.json` plus `assets/` of PNGs. Claude Code edits it and runs `bun fit3`; the app
  will open the same folder. Frames are numbered PNGs, one file per raster, so a diff shows which frame changed.
- **Semantic, not byte-level.** Elements are kinds (`image`, `digit`, `sprite`, `text`, `rule`, `animation`) with
  sources by name, colours as hex and fonts by ROM selector and size. Byte-level words appear only where a stock face
  needs them to round-trip (`align` as `{ code, target }`, `numberFormat`, `dictionary`).
- **`reuse` is explicit.** An element either writes over a named skeleton widget (keeping its record bytes and raster
  count, the edit proven on the watch) or is appended on top. The compiler never guesses which skeleton widget an
  element should take over. Reused elements come first, in skeleton order, so the list order is the draw order.
- **One style plus the AOD,** as FitFace's custom template ships. The AOD can only be rewritten in place: its shape
  is what the watch has been seen to accept.
- **`keep` for what is not modelled yet** (Hand, Arc, Comp, …), so any stock face opens and rebuilds unchanged.
- **Matte is a compile step, not baked art.** Assets stay the artist's RGBA; the compiler pre-blends them onto the
  background, which keeps the art editable when the background changes.

## Compiling

- **Every safety rule of the PHOSPHOR builds is a refusal,** not a warning: structure against the skeleton, `validate`
  errors and a byte-identical round trip. The rounded-corner check is a warning, because a background may light the
  corners on purpose.
- **Unchanged pixels keep the skeleton's raster bytes.** Re-encoding an `indexed8` raster requantises its palette, so
  only a slot whose pixels or format changed is re-encoded. This makes decompile → compile byte-identical on all 99
  stock faces and on our own.
- **The preview comes from the project when it has one.** Otherwise the CLI renders one with `@fit3/render`
  (with the local font pack when it has been extracted).
- **Picture memory over 800 KiB is a refusal**, lifted only by `allowBigMemory`: the proven ceiling is the vendor
  max (725,188 B), and the 3 MiB heap is shared with LVGL.
- **Rules: conservative edges.** No endpoint's stroke may leave rows 0–401 unless it is a vendor Rule reused
  unchanged; only the flat case is proven to boot-loop, the rest is caution.

## PHOSPHOR

- **Ported, not regenerated.** `projects/phosphor-status` (201) and `projects/phosphor-linhas` (202) hold the
  outputs of `faces/phosphor/render.mjs` plus the composed background, AOD digits and shipped preview. `bun fit3
  build` reproduces `design/dl/PHOSPHOR-{bitmap,linhas}.bin` byte for byte; the tests pin their SHA-256.
  `faces/phosphor/build.ts` stays as the history of how they were made.
