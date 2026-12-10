# Tique

Design, preview and build custom watch faces for the Samsung Galaxy Fit3 (SM-R390), pixel for pixel.

Tique opens a face as a project folder (`face.json` plus its pictures), a compiled `.bin` or a stock face, and shows
it on the band's 256 × 402 panel to scale: zoom down to single pixels with a Photoshop-style grid, scrub the time,
drag the heart rate, steps and battery, play the animations and switch to always-on. A CLI builds the same folders
into `.bin` files, so a face can be made by hand, in the app, or by an AI agent editing the files.

## Try it

The app is published from `main` at https://pedrodesanti.github.io/tique/, and each pull request gets a preview
under `pr-preview/pr-<n>/`. The published app opens `.bin` files; stock faces, and the projects built on them,
need the dev server below, which fetches them from Samsung's store.

## Run it

```sh
bun install
bun run dev        # the web app on http://localhost:5317
bun run check      # lint, format, typecheck, tests and build
bun run fit3 help  # the CLI: build, validate, render, export
```

Opening a project folder needs a Chromium browser (the File System Access API).

## Layout

| Path | What it is |
| --- | --- |
| `apps/studio` | the web app |
| `packages/format` | the `.bin` format: parse, serialize, validate, image codecs |
| `packages/project` | the `face.json` project, its compiler to `.bin` and decompiler back |
| `packages/render` | the renderer the preview uses, tested against the watch's own firmware |
| `tools/emu` | the watch's firmware run in an emulator, as the reference for the renderer |
| `projects`, `faces` | faces made with it, such as PHOSPHOR STATUS and LINHAS |
| `docs/PLAN.md` | where it is going |

## No Samsung data

This repository holds no Samsung firmware, stock faces or fonts. The tools fetch or extract them on your own machine
from your own copies, and keep them out of git (`corpus/`, `packages/render/data/`). Tique is a fan project, not
made, endorsed or supported by Samsung. Galaxy and Galaxy Fit are trademarks of Samsung Electronics.

Flashing faces you made to a watch is at your own risk.

## License

[MIT](LICENSE). `tools/emu/fw_emu.py` is under the Apache License 2.0 ([`tools/emu/LICENSE.fw_emu`](tools/emu/LICENSE.fw_emu)).
