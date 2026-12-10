# Agents in this repository

Tique is a web editor for Galaxy Fit3 watch faces (`README.md`, `docs/PLAN.md`).

- **Making or changing a watch face**: follow `.claude/skills/fit3-face/SKILL.md`. A face is a folder with
  `face.json`; the `fit3` CLI (`bun fit3 help`) builds, validates and renders it, and the person watches it live in
  Tique.
- **Working on Tique itself**: `bun run check` (lint, format, typecheck, tests and build) must pass. Code reads like
  prose: doc comments are fine, inline comments are not (name a helper or a variable instead), no casts, strict
  TypeScript, and stock shadcn components in the app.
- **Commits**: Conventional Commits in English, with a scope, on one line, with no body and no co-author trailer.
- **Samsung's files** (stock faces, firmware, glyphs) are never committed here; they come from the
  [fit3-archive](https://github.com/PedroDeSanti/fit3-archive) mirror. Never send anything to a band without the
  owner's OK.
