# Tique plan

Tique is a web editor and viewer for Galaxy Fit3 (SM-R390) watch faces, published at https://tique.desanti.dev.

## Goals (2026-12-10)

1. **Anyone can make a face by clicking.** Open Tique, create a new face and add what you want until it looks right:
   - a background picture;
   - the time, in a style picked from a gallery;
   - the date, battery, steps, calories or heart rate, each from the gallery too.

   Everything can be moved and rearranged. If no style in the gallery fits, you make your own (digits 0–9 from your
   pictures or from a font), and it joins the gallery. What you make can later be shared with everyone else.
2. **Anyone can make a face with an AI agent.** The repository teaches an agent (a skill) how to build a face. The
   agent edits the project folder, the app shows each change live, and you can fix things by hand and ask the agent to
   carry on from there, until the face is the way you want it.

## Decisions

- **Projects**:
  - A project is a folder: `face.json` plus its pictures.
  - On a computer, the app opens the folder (File System Access API), saves each edit to it and reloads when a file
    changes, so an agent and a person can work on the same face at once.
  - Without a folder (a phone, or someone who only wants to click), the project lives in the browser (OPFS), and "Save
    to a folder" moves it to disk later.
  - The Samsung skeleton a face is compiled on is chosen for the user; they never need to know it exists.
- **AI assist**: no chat inside the app and no API key. The agent works on the folder through the CLI and a skill in
  this repository. The app must be fully usable without AI.
- **Stack**: the same as `MicroMouse/Micras/maze-studio`, adapted for a bun workspace:
  - Vite 8, React 19 and the React Compiler
  - TS, Tailwind 4, shadcn (new-york, radix, phosphor icons, Geist)
  - zustand
  - vitest (unit and browser), oxlint and oxfmt
  - PWA later
- **Fidelity**:
  - `tools/emu` (the AZA3 firmware under Unicorn) is the ground truth.
  - The in-browser renderer is our own TS code, kept honest by golden tests against emulator renders.
- **Samsung's files** (decided 2026-12-10, for preservation):
  - Stock faces, the firmware and its font pack are never committed to this repository or bundled into the app.
  - They are preserved in a separate public archive, [fit3-archive](https://github.com/PedroDeSanti/fit3-archive),
    served with open CORS on its own Pages, updated weekly from Samsung's store and copied to the Internet Archive. If
    Samsung drops the Fit3, the app keeps working.
  - The app fetches them in order: the archive, then the dev server (the local corpus or Samsung's store), then a file
    the user picks.
- **Hosting** (2026-12-10): Cloudflare Pages, `main` at tique.desanti.dev and each pull request at
  `pr-<n>.tique-6oz.pages.dev`, an origin of its own, so nobody wanders into a preview and a preview never shares the
  app's folders, OPFS or storage.

## Packages

| Path | Role |
| --- | --- |
| `packages/format` | `.bin` parse, serialize, validate, codecs |
| `packages/project` | the `face.json` schema; the compiler to `.bin` on a stock skeleton; the decompiler back; FitFace ZIP export |
| `packages/render` | the renderer `(face, style, time, values, frame)` → RGB565, with ROM-font text, golden-tested against `tools/emu` |
| `apps/studio` | the web app |
| `scripts/fit3.ts` | the CLI for agents and people: `new`, `decompile`, `build`, `validate`, `export`, `emu` |

## Done

1. **Project model and compiler**, with PHOSPHOR STATUS and LINHAS ported to `face.json`.
2. **Renderer**, golden-tested against the emulator on stock faces and PHOSPHOR.
3. **App shell and viewer**: a folder, a `.bin` or a stock face, with the time, values, animations and AOD.
4. **Editor** (in review): select, drag, nudge and type positions; data sources; replace, add and remove pictures; undo
   and redo; saving to the folder.
5. **Export** (in review): FitFace ZIP and `.bin`.
6. **Stock faces and fonts from the archive** (in review).

## Next

Each step follows the same loop: build it, review it independently (including the code-quality and comment passes),
fix what the review finds, and close it with `bun run check` green and screenshots in the pull request.

1. **The agent skill.** `AGENTS.md` and a skill that teach an agent the `face.json` format, the band's limits, the CLI,
   rendering a PNG to look at, and the loop of edit, validate, render and look; and to keep what the person changed by
   hand. Proven by asking a fresh agent to build a face from nothing with only the skill. The CLI gains what that shows
   is missing, such as `render` to PNG and validation messages that say what to do.
2. **Layer groups**, as in Photoshop: the parts of the time (hour and minute digits, the colon) move together, fold in
   the layers list and can be opened to change one part. Groups live only in `face.json`; the compiler flattens them
   into the band's widgets. Also from Photoshop: align and distribute, guides, lock and hide.
3. **The widget gallery.** "Add the time" (or the date, battery, steps, calories, heart rate) opens the styles, and
   each one adds a group. Styles come from:
   - text in the ROM fonts (free and exact);
   - digit sets of the stock faces, from the archive;
   - digits drawn from bitmap fonts.
4. **A new face in the browser**: "New face" with no folder (OPFS), and "Save to a folder".
5. **Your own styles**: digits 0–9 from your pictures or a font become a style in your gallery; a group can be
   exported and imported as one file. Also GIF and frame-sequence import into an Animation, with palette quantisation,
   dithering options and a size and frame budget.
6. **Sharing**: a community repository of styles (each a folder, added by pull request, no Samsung art), which the app
   lists like the archive. A "Publish" button with a Worker and storage comes only if there are people to need it.
7. **Installing on the band**: first, a clear guide in the app for installing the `.bin` with the
   [Fit3 App](https://github.com/yuriyurin/Fit3-App) (on Android, shared straight to it). Then the research below.

## Research

- **Installing from the browser.** The Fit3 App sends commands over BLE and the face itself over a Bluetooth Classic
  RFCOMM channel. Web Bluetooth covers BLE on Chrome for Android and desktop; Web Serial reaches RFCOMM services on
  desktop Chrome since 117, and on Android it is unconfirmed. A proof of concept first only reads the installed faces,
  then sends one; nothing is sent to a band without the owner's OK at each step.
- **Faces from scratch**: build a `.bin` with no stock skeleton, tracing in the emulator what the firmware reads; it
  may also show features the stock faces never use.
- **Fonts per language**: the 69 language packs carry fonts some faces use, so a band set to another language may draw
  text differently; find which languages change the faces' fonts and extract a font pack for each.
