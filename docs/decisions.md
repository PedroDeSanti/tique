# Decisions

The choices in force and why, by theme. A new dependency gets its reason here before it lands. How each choice was
reached, and the measurements of the day, are in the git history of this file.

## Dependencies

- **None at runtime.** `@fit3/format` and `@fit3/project` are plain TypeScript.
  - The `face.json` validator is hand-written (`validateProject`): it returns every problem with a JSON path, which
    a schema library would also do, for a dozen element fields.
  - The ZIP writer computes its own CRC-32 so it runs in the browser too.
- **`apps/studio` takes maze-studio's stack at its exact versions**, because that is the look and tooling the owner
  wants: Vite 8 with the React Compiler (`@rolldown/plugin-babel`, `babel-plugin-react-compiler`), React 19,
  Tailwind 4 (`@tailwindcss/vite`, `tw-animate-css`), shadcn new-york primitives over `radix-ui` (with
  `class-variance-authority`, `clsx`, `tailwind-merge`), Geist through `@fontsource-variable`, zustand for state, and
  Vitest browser tests on Playwright (`@vitest/browser-playwright`, `playwright`, `vitest-browser-react`). Icons are
  written from `@phosphor-icons/core` (a devDependency) into `src/ui/icons.tsx` by `bun run icons`, as maze-studio
  does. No `cmdk`: the viewer has no command palette yet.
- **The app imports the packages by name** (`@fit3/format`, `workspace:*`), since it is a workspace member with its own
  `node_modules`; the packages keep their relative imports.
- **Packages import each other by relative path** (`../../format/src/index.ts`). Workspace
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
- **Pictures are squeezed only losslessly, and only when a project adds an element.** The optimizer must draw the
  very pixels the layers draw (`render` compared pixel for pixel, and the firmware emulator), so a face looks on the
  band as in the editor; a lossy squeeze (quantising photos, dropping soft edges) would be a design choice for the
  author, not the compiler. It skips the AOD, whose shape and formats are fixed, and never changes how many widgets or
  images a style has.
- **Picture memory over 800 KiB is a refusal**, lifted only by `allowBigMemory`: the proven ceiling is the vendor
  max (725,188 B), and the 3 MiB heap is shared with LVGL.
- **Rules: conservative edges.** No endpoint's stroke may leave rows 0–401 unless it is a vendor Rule reused
  unchanged; only the flat case is proven to boot-loop, the rest is caution.

## PHOSPHOR

- **Ported, not regenerated.** `projects/phosphor-status` (201) and `projects/phosphor-linhas` (202) hold the
  outputs of the old `faces/phosphor/render.mjs` plus the composed background, AOD digits and shipped preview. `bun fit3
  build --no-optimize` reproduces `design/dl/PHOSPHOR-{bitmap,linhas}.bin` byte for byte (they shipped before the
  lossless picture squeeze); the tests pin their SHA-256.
- **The other PHOSPHOR builds are decompiled.** `projects/phosphor-v3-{a,b,c}`, `phosphor-bloco-{1..5}` and the
  STATUS command-line candidates `phosphor-cmd{1,2,3,4,6}` were decompiled from their `.bin` and rebased on stock
  00069 (no Samsung skeleton is committed). Indexed8 patches that a PNG cannot carry exactly (more than 255 colours
  before quantisation) are stored as their art with `matte`, or as the exact pre-quantisation pixels. Each rebuilds
  its reference byte for byte without the squeeze; the tests pin the SHA-256. `faces/` was deleted after the port; git history keeps the
  scripts (last at 6a6cc74).

## The studio (apps/studio)

- **The browser decodes PNGs itself** (`src/lib/png.ts`, `DecompressionStream`), not through a canvas: a canvas
  premultiplies alpha and rounds translucent colours, so the compiled `.bin` would differ from the CLI's. A test pins
  it to `@fit3/project/node`'s decoder, and another pins the browser compile of PHOSPHOR to the CLI's bytes.
- **A project folder is watched by polling** every file's size and mtime (700 ms). The File System Access API has no
  change events in Chromium yet; a PHOSPHOR-sized folder takes a few milliseconds to list.
- **Samsung data stays on the dev server.** `server/dev-api.ts` exists only under `vite dev` (and the browser tests):
  `/api/fontpack` serves `packages/render/data/fontpack.json` from disk, `/api/stock[/:id]` serves the catalogue and
  containers from `corpus/stock`, then `apps/studio/.cache/stock` (gitignored), then Samsung's store, with the requests
  of `scripts/fetch-stock.ts`. A production build has neither; it asks for a font pack file instead.
- **Layer bounds are recomputed in the app** (`src/lib/layers.ts`) with `@fit3/render`'s placement rules for alignment
  codes 1–3; the renderer does not report the boxes it draws.
