# Fit3 Studio plan

The goal is a static web editor and viewer for Galaxy Fit3 (SM-R390) watch faces. It should be able to build faces like PHOSPHOR end to end, both by hand and with Claude Code driving the same project files from the terminal.

## Decisions (2026-12-09)

- **Audience**:
  - v1 is for the owner only, running locally or on the tailnet.
  - Community publishing comes later, as a Cloudflare static site plus a Worker proxy for the catalogue.
- **AI assist**:
  - There is no in-app chat and no API key.
  - A project is a folder (`face.json` plus assets). Claude Code edits it and runs the CLI.
  - The app opens the same folder (File System Access API) and live-reloads.
  - The app must be fully usable without AI.
- **v1 scope**:
  - a visual editor
  - a faithful preview
  - animation import
  - opening stock faces from the catalogue
- **Stack**: the same as `MicroMouse/Micras/maze-studio`, adapted for a bun workspace:
  - Vite 8, React 19 and the React Compiler
  - TS, Tailwind 4, shadcn (new-york, radix, phosphor icons, Geist)
  - zustand
  - vitest (unit and browser), oxlint and oxfmt
  - PWA later
- **Fidelity**:
  - `tools/emu` (the AZA3 firmware under Unicorn) is the ground truth.
  - The in-browser renderer is our own TS code, kept honest by golden tests against emulator renders.
  - ROM font glyphs are extracted locally from the user's firmware and gitignored, never committed or published.
- **Samsung's files** (decided 2026-12-10, for preservation):
  - Stock faces, the firmware and its font pack are never committed to this repository or bundled into the app.
  - They are preserved in a separate public archive, [fit3-archive](https://github.com/PedroDeSanti/fit3-archive), served with open CORS on its own Pages, updated weekly from Samsung's store and copied to the Internet Archive. If Samsung drops the Fit3, the app keeps working.
  - The app fetches them in order: the archive, then the dev server (the local corpus or Samsung's store), then a file the user picks.

## Packages

| Path | Role |
| --- | --- |
| `packages/format` | `.bin` parse/serialize/validate/codecs (done) |
| `packages/project` | `face.json` schema; compiler project→`.bin` on a stock skeleton; decompiler `.bin`→project; FitFace ZIP export |
| `packages/render` | TS renderer `(face, style, time, values, frame)`→RGBA in RGB565, with ROM-font text; golden-tested against `tools/emu` |
| `apps/studio` | the web app |
| `scripts/fit3.ts` | the CLI for Claude Code and humans: `new`, `build`, `render`, `emu`, `validate`, `export` |

## Slices

Each slice follows the same loop: implement it, have it reviewed independently (PASS or FAIL), fix what the review finds, and close it with `bun run check` green.

1. **Project model and compiler.**
   - The `face.json` schema covers:
     - elements: image, digit Sprite set, value Sprite set, Pair text, Rule bar, Animation
     - data sources
     - AOD
   - The compiler and decompiler, plus the CLI (`build`, `validate`, `export`, `emu`).
   - PHOSPHOR STATUS and LINHAS ported to `face.json`. The CLI rebuilds them with a validated, emulator-identical render.
2. **Renderer.**
   - `packages/render` handles all widget types used by stock faces and ours.
   - It also covers RGB565 output and a ROM font extractor (local, gitignored).
   - Golden tests: TS render vs emulator, on stock faces and PHOSPHOR, within a tolerance.
3. **App shell and viewer.**
   - Open a project folder, a `.bin` or a stock face.
   - The canvas shows the preview at 1×, 2× or 3×, with a time scrubber, value sliders (HR, steps, battery…), animation playback and an AOD toggle.
4. **Editor.**
   - Layers and an inspector (position, data source, assets).
   - Add and remove elements, replace images, AOD editing, undo/redo.
   - Live write-back to the folder.
5. **Assets.**
   - GIF/frame-sequence import into an Animation, with palette quantisation, dithering options and a size/frame budget.
   - Digit and label set generation from bitmap fonts.
6. **Ship.**
   - A validation panel (limits and boot-loop risks).
   - Export to FitFace ZIP and `.bin`.
   - Stock catalogue browser through the dev proxy.
   - An "Emulator check" button that calls the local CLI when it is available.
