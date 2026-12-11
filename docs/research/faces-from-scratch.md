# Faces from scratch

Can Tique build a Galaxy Fit3 `.bin` with no stock face as its skeleton? **On the host, yes.** A face made in Python
with no Samsung bytes parses in Tique and round-trips byte for byte. The firmware's own extractor, `setting.bin`
reader and style renderer (all run in Unicorn) accept it and draw it with status 0. What is still missing is a watch
install, plus the few constants that compile now gets from the skeleton without knowing it.

Everything here is host-only. Nothing was sent to a band. The scratch scripts are in the session scratchpad
(`research-scratch/scratch_face.py`, `install_emu.py`, `mutate.py`, `trace_reads.py`, and `scratch/canon.ts`). They
are not committed.

## Findings

### What compile writes itself and what it copies from the skeleton

Written from first principles on every compile:

- **Container.** The magic, payload size, entry count, every offset and size, the entry CRCs and the header CRC
  (`packages/format/src/container.ts:300-322`).
- **Style headers.** The widget count, widget bytes, image bytes and image offset (`container.ts:143-169`).
- **Pointers and indices.** Every raster pointer is recomputed from image indices (`container.ts:144-151`,
  `widgets.ts:254,265`), and every record's size and global index too (`widgets.ts:249-250`).
- **Appended rasters** (`image.ts:71`: reserved 0, trailer 4 zero bytes).
- **Records of appended widgets**, built from zeros by `fresh()` (`packages/project/src/compile.ts:276-311`).

Copied from the skeleton (`compile.ts:122-126`, guarded by `structureDiff`, `compile.ts:395-421`):

| Copied | Where | Needed for a from-scratch face? |
| --- | --- | --- |
| Header version and `0x12..0x1F` | `container.ts:296,306,309` | No. It is the constant 4 plus zeros, and the extractor reads neither (below). |
| Directory names and order | `structureDiff`, `compile.ts:399-401` | No. The extractor goes by path, and "setting.bin first" extracts and renders the same. |
| `setting.bin` raw: `LQ_WF`, struct magic, version 40000/40001, `0x36/0x37`, name slots | `container.ts:185-192`, `compile.ts:390,407-411` | Only `+0x10/+0x30/+0x34..0x37` are read. The reader is `0x2c0ffc48`, which reads the face ID with atoi, the version as `%d`, the style count, the default style and `0x36/0x37`. A canonical 256-byte record reproduces PHOSPHOR's apart from the stale name slots. |
| `preview.bin` frame when the project has no preview | `compile.ts:250-251` | No. `setPreview` already writes one, at `edit.ts:440-467`. |
| `font_N.bin` raw (the 72 selector bytes, role, size) | `container.ts:205-211`, `compile.ts:402-406` | No, if we write byte 1 = selector and the rest 0. Across 198 corpus bindings, every one with other language bytes set also has byte 1 ≠ 0, and byte 1 wins. |
| `font_<locale>.bin` | `compile.ts:402-406` | Only for Pair/Comp dictionary text. Writing a new one is untested. |
| AOD entirely (shape, formats, font count) | `compile.ts:146-149,412-417` | Yes, today. The AOD can only be rewritten in place. |
| style0 font word, so `fontCount` = the skeleton's 3 bindings | `compile.ts:418-419` | Yes. Bindings cannot be added. |
| The record bytes of reused widgets that are never read | `widgets.ts:243-245`, README "Decompile" | No. See the trace below. |

**Scratch-equivalence census** (`scratch/canon.ts`). It takes each face, rebuilds every non-pixel byte from first
principles (canonical setting and bindings, records with no `raw`, zero reserved and trailers) and diffs the result
against the original.

- **PHOSPHOR 201/202** (device-proven). Only these bytes differ: the name slot, one binding's language byte 46, Pair
  `+0x29/+0x2B/+0x2E` and AOD Sprite `+0x1E`.
- **All 99 stock faces.** The differences fall into the same classes, plus:
  - Comp `+0x54`
  - Sprite `+0x1C`
  - Rule `+0x20..0x27`
  - Arc `+0x2C..0x33/+0x3C`
  - ImageArc `+0x30/+0x38`
  - LineBar `+0x28`

**Firmware read trace** (`trace_reads.py`). It hooks memory reads on the widget table during `wf_render` and every
update event, over 8 stock faces and 2 scratch faces. It shows which record offsets the renderer reads:

| Type | Reads | Not read (safe to zero) |
| --- | --- | --- |
| 1 Static | 0x00-05, 0x0C-0F, 0x18-27 | 0x08, 0x10-17 |
| 3 Sprite | 0x00-07, 0x0C-0D, 0x18-1B, 0x20, 0x24+ | 0x1C-1F (the "alignment junk") |
| 4 Animation | 0x00-03, 0x0C-0D, 0x18-1B, 0x20-2B+ | source, 0x1C |
| 5 Pair | 0x00-0D, 0x18-28, 0x2A, 0x2C-2D | 0x29, 0x2B, 0x2E-37 |
| 6 Arc | …, 0x28-2B, 0x34-37, **0x3C-3D**, 0x40-41, 0x44-45 | 0x2C-33, 0x38-3B, 0x46 |
| 7 Rule | 0x18-1F, 0x28-2B, 0x30-32 | 0x20-27, 0x2C-2F |
| 9 Complication | 0x00-07, 0x0C-11, 0x18-1B | the rest |
| 13 Comp | 0x18-2D, parts, 0x58-5E, 0x60, 0x62-63 | 0x54-57, 0x5F, 0x61 |
| 16 ImageArc | 0x18-1F, 0x24-2D, **0x34-3B** | 0x20-23, 0x30-33 |
| 17 LineBar | 0x18-1F, 0x24-27, 0x2C-31 | 0x20-23, 0x28-2B |
| 8/10/11/12/14/15 | 0x00-03, 0x0C-0D | everything else |

**Render check.** The emulator rendered the original and the canonical face (`scratch/pxdiff.py`, style0 and AOD):

- PHOSPHOR, 00096 (Comp, Pair, Sprite junk) and 00120 (Rule, LineBar) are pixel-identical.
- **00069 differs by 1,586 px, and its status goes from 0 to 2.** **00028 differs by 9,312 px.** In both, zeroing
  wiped a read sentinel: Arc `+0x3C = 0xFFFF` (the vector path) and ImageArc `+0x38 = 0x0000FFFF`.
- 00049's status goes from 1 to 3 with no pixel change (it also has an Arc).

So a writer built from zeros is safe for types 1, 3, 4, 5, 7, 9 and 13. For 6 and 16 it needs the sentinels, which
`LAYOUTS` does not model (`widgets.ts:85-99,133-144`). For 17, `+0x28` is not read but the vendor value is
`0x0000FFFF`, so keep it.

### The firmware's own parser

- **Extractor `0x2c108d68`.** It checks only these three things:
  - the size (`size − 0x18561 < 0x3E7AA0`, at `0x2c108dac-dc0`)
  - the magic `lqsw` **or** `oppo` (at `0x2c108e22-e38`, strings at `0x2c2dfc67`)
  - an entry count ≠ 0 (at `0x2c108e76`)

  Then it copies each entry by path, offset and size (`0x2c108eb8-f94`, copy at `0x2c108b80`). It does **not** check
  the version, the payload size, the CRCs, packing or order.
- **Paths are not sanitised.** In the emulator, a `../../../system/evil.bin` entry was written outside the face
  folder. That is a band-side risk worth knowing, not a format need.
- **Setting reader `0x2c0ffbe0` / `0x2c0ffc48`.** These are the results of the earlier run's mutations:
  - With no `LQ_WF` and no magic, the face still installs.
  - A 200-byte `setting.bin` gives error 5.
  - With no `setting.bin`, the node has id 0.
  - A style count of 0 is accepted.
- **Style renderer.** It ignores the style magic and `+0x0C/+0x14` (both still render). It also behaves this way:
  - a widget count of 0 gives status 3, and nothing is drawn
  - font count 0 gives status 1
  - type 18 gives status 1, and the rest still draws
  - with no `aod.bin`, the AOD gives status 3
  - with no `preview.bin`, the face still extracts and renders; only the picker reads it, from `0x2c1db694`, which is
    not emulated
- **Raster format byte.** Only the low nibble matters (`fmt_probe.py`): 0x80/0x84 decode as LVGL cf 5, 0x82/0x8B/0x02
  as cf 4, and 0x88 as cf 10.

### Scratch faces built so far

| File | Content | Tique `parse→serialize` | `validate` | decompile→compile | Emulator |
| --- | --- | --- | --- | --- | --- |
| `face_min.bin` | bg Static + 4 digit Sprites; AOD 4 Sprites; MiSans 20 binding | byte-identical | clean | byte-identical | s0/AOD status 0 |
| `face_text.bin` | + Pair steps (source 29, font 0) | byte-identical | clean | byte-identical | status 0 |
| `face_nofont.bin` | no `font_0.bin`, font count 0 | byte-identical | 2× `font_count` warnings | byte-identical | status 1 |
| `exotic2.bin` | Animation, type 9, inert 8/10/11/12/14/15 (the first `exotic.bin` had wrong record sizes) | byte-identical | clean | identical apart from the face ID | s0/AOD status 0 |

## Gaps

| Gap | Today | Evidence level | Closes it |
| --- | --- | --- | --- |
| A from-scratch container installs on a watch | never tried | host emulator only | E6 |
| What happens after extraction (file receiver ID parse `0x2c111438`, `wf_table` registration, picker reading `preview.bin`) | not emulated; the harness writes `wf_table` itself (`tools/emu/fit3emu.py:244-250`) | static reading | E3 |
| Compile with no skeleton (`skeleton: none`) | skeleton required (`compile.ts:115,122`) | — | E1 |
| New `font_N.bin` bindings (any selector or size) | refused; the binding set and font count are locked (`compile.ts:402-406,418`) | the emulator renders MiSans exactly; Roboto needs NAND fonts | E1, E4 |
| New locale tables / dictionary text | copied only | the r390 mechanism is untested on a device | E4 |
| AOD with any shape | must reuse every skeleton widget (`compile.ts:146-149`) | the emulator draws scratch AODs at status 0 | E1, E6 |
| Appending Hand, Arc, Comp, ImageArc, LineBar | `keep` only, not in `KIND_TYPE` (`compile.ts:82-89`) | layouts known; Arc and ImageArc sentinels proven read (trace and render diff) | E2 |
| Appended Pair (text) | allowed but never shipped by Tique | `fresh` Pair has zero unread bytes, and the emulator draws it | E6 |
| Device-proven appends | Static (FitFace), Sprite, Rule and Animation (PHOSPHOR 201/202, `projects/phosphor-linhas/face.json`) | D | — |
| The real image-count rule (private Sprite frame copies were ignored) | unexplained (spec §13.2, §17.2) | D | E6 variant |
| Picture-memory ceiling, frame/heap limits | 800 KiB refusal | U | E5 |
| `face_nofont` status 1 on a device: black or rejected? | unknown | emulator only | E6 |
| Another firmware build reading today's unread bytes | AZA3 only | — | E3 on a newer image |

## Next experiments, ranked

1. **E1: compile without a skeleton (host).** Add a scratch base to `@fit3/project`: canonical `setting.bin`, one
   preview frame, the `font_N.bin` bindings the project's text needs, style0 and an AOD built from elements with no
   `reuse`. The pass/fail checks are:
   - **(a)** byte-identical `serialize(parse(x))`
   - **(b)** `validate` clean
   - **(c)** decompile→compile byte-identical
   - **(d)** `emu-render` pixel-equal to the same project compiled on 69. Rebuild PHOSPHOR this way: its art is all
     appended or reused Static/Sprite/Pair/Rule/Animation, so only the fixed constants should differ.
2. **E2: complete the zero-writer for every type (host).** Add Arc `+0x3C=0xFFFF`, ImageArc `+0x30/+0x38=0x0000FFFF`
   and LineBar `+0x28=0x0000FFFF` to `LAYOUTS` as constants. Then rerun `canon.ts` over all 99 faces and
   `pxdiff.py` on 00028, 00049 and 00069 until every face renders pixel-equal with `raw` dropped. After that, "keep"
   becomes "appendable" for those types.
3. **E3: emulate install end to end (host).** Chain `install_emu.py` (extractor plus setting reader) into the
   filename parse `0x2c111438`, the `wf_table` add path (`0x2c100e80..0x2c100f0c`) and the picker
   (`app_watchface_preview_init 0x2c1dbf3c`, which reads `preview.bin`). Do this for a scratch face and for 201,
   then diff the RAM records.
4. **E4: fonts and text (host).** In the emulator, bind every selector and size combination in a scratch face, with
   and without NAND fonts, and add a new `font_en.bin` with a Pair dictionary label. This shows which bindings build
   (status 0) and which glyphs draw.
5. **E5: limits (host).** Step the widget count, the Animation frame count and picture memory upward in the
   emulator's heap 3. Record the first allocation failure (status bit 1) and compare it against the 800 KiB policy.
6. **E6: the device ladder (needs the owner's OK; not done here).** Send them in this order, stopping at the first
   failure:
   1. `face_min` as id 230
   2. `face_text`
   3. a scratch PHOSPHOR from E1
   4. a scratch face with an appended Arc from E2

   Each must first pass E1's checks and E3.

**Run emulator jobs one at a time** (about 60 MB and 10–40 s each). The earlier run ran mutations in parallel and
exhausted RAM. Heavier batches go to `ssh omarchy`.
