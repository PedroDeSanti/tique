# Fit3 Studio

The web app: a faithful viewer of Galaxy Fit3 faces (Slice 3 of [`docs/PLAN.md`](../../docs/PLAN.md)). Editing comes
next.

```sh
bun run dev            # http://localhost:5317 (from the repo root: bun run dev)
bun run dev --host <ip> # the same, listening on one address, e.g. a private network's
bun run check          # lint, format, typecheck, unit + browser tests, build
bun scripts/screenshots.ts <dir>   # screenshots of the running dev server
```

- **Open** a project folder (Chrome/Edge; compiled in the browser with `@fit3/project` and reloaded when a file
  changes), a `.bin` (picker or drop), or a stock face by id or name from
  the [fit3-archive](https://github.com/PedroDeSanti/fit3-archive) mirror (the dev server's Samsung proxy after it).
- **Preview** in a bezel, zoomed and panned freely (zoom menu, wheel, pinch; right-, middle- or Space-drag pans),
  with the corner mask, a pixel grid above 500%, a pixel readout and per-layer hide and solo (Alt-click or long-press
  an eye); time and date or the live clock; HR, steps, steps goal, battery and calories; each animation at its own fps; the AOD.
- **Fonts**: the ROM font pack comes from the fit3-archive mirror, else the dev server's extracted
  `packages/render/data/fontpack.json`, else a file you pick. Without one, text is drawn approximately and the status says so.
- Keys: Space play/pause, ←/→ step, 0 fit, 1/2/3/4/8 zoom to 100–800%, +/− zoom, A AOD, M mask, O active area,
  G grid.

`src/lib` is framework free (loaders, the zustand store); `src/ui` is React; `server/` is the dev API. Unit tests that
need the local corpus skip without it. The browser tests compile PHOSPHOR STATUS onto stock face 69, which the dev
API takes from `corpus/stock`, its cache or Samsung's store, and fail with that reason when none has it.
