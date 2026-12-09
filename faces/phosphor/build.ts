// Builds PHOSPHOR v2.2 on stock face 00069 "Bold digital" as skeleton, in two faces with one top half:
// "PHOSPHOR bitmap" (201, vim statusline block) and "PHOSPHOR linhas" (202, v2.1's terminal rows).
// Usage: node faces/phosphor/render.mjs && bun faces/phosphor/build.ts   (needs corpus/stock from scripts/fetch-stock.ts)
// The jbm variant stopped at v2.1 (git cfbd28f) and 202 went to linhas; faces/phosphor-blocos builds on v2.1.
//
// Every step is a device-proven edit (spec §13): keep one style (FitFace's custom template),
// remove widgets (§13.4), resize the shipped rasters in place without changing their count
// (§13.2), and append new widgets with their own new rasters on top (§13.3).
// Emulator-only so far: the 101-frame battery Sprite (frame = value) and dark Pair text.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addWidget,
  animation,
  aod,
  appendImages,
  decodeRaster,
  encodeRaster,
  ImageFormat,
  keepStyles,
  parse,
  removeWidget,
  serialize,
  setFaceId,
  setPreview,
  styles,
  WidgetType,
  type RgbaImage,
} from '../../packages/format/src/index.ts';
import { decodePng } from '../lib/png.ts';
import { blank, blit, renderStyle, type Sample } from '../lib/render.ts';
import { emit, fail, fonts, shape, SHIPPED, tubeGlow } from '../lib/skeleton69.ts';

const HERE = import.meta.dirname;
const DIST = join(HERE, 'dist');
const SKELETON = join(HERE, '../../corpus/stock/SM-R390_00069_256x402.bin');
/** Statusline text: dark ink on the bright P1 bar (render.mjs DARK). */
const DARK = 0xff06220e;
const GREEN = 0xff46ff7a;
/** Roboto Medium 16 (selector 3): font_2.bin as 00069 binds it. */
const VALUE_FONT = 2;
/** Opaque-patch pixels fainter than this stay see-through (palette entry 0). */
const CLEAR = 24;

/** 2026-12-09 (Wednesday) 12:01, HR 56, 1029 steps, battery 69 %. */
const VALUES: Record<number, number> = {
  2: 1,
  3: 2,
  10: 0,
  11: 1,
  17: 2,
  19: 0,
  20: 9,
  21: 11,
  25: 2,
  26: 0,
  27: 2,
  28: 6,
  29: 1029,
  37: 69,
  41: 56,
};
const SAMPLE: Sample = { value: (s) => VALUES[s] ?? 0, fraction: (s) => ({ 37: 0.69 })[s] ?? 0 };

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Layout {
  style: Record<string, Box>;
  values: Record<'hr' | 'steps', { x: number; y: number }> & { kcal?: { x: number; y: number } };
  bg: Box;
  rule?: { x1: number; x2: number; y: number; th: number };
  aod: { hour_units: Box; colon: Box; slots: number[]; y: number };
}
const LAYOUTS: Record<string, Layout> = JSON.parse(readFileSync(join(HERE, 'layout.json'), 'utf8'));
const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** Weekday name, date Comp, three Arcs, AM/PM and the battery Pair go; highest index first. */
const REMOVED = [13, 12, 9, 8, 7, 6, 5];

function build(name: string, faceId: number): Uint8Array {
  const L = LAYOUTS[name] ?? fail(`layout.json has no ${name}`);
  const at = (k: string) => L.style[k] ?? fail(`layout.json ${name} has no ${k}`);
  const png = (f: string) => decodePng(readFileSync(join(HERE, 'out', name, f)));
  const lin = name === 'linhas';
  const face = parse(readFileSync(SKELETON));
  keepStyles(face, 1);
  setFaceId(face, faceId);
  const style = styles(face)[0]!;
  if (JSON.stringify(shape(style)) !== JSON.stringify(SHIPPED))
    fail(`00069 style0 is ${JSON.stringify(shape(style))}, not the table this recipe expects`);
  // cmd4 keeps 00069's battery Pair (index 12) and turns it into calories (source 48, 31 stock faces ship a Pair on it).
  const kcal = L.values.kcal;
  for (const i of REMOVED) if (!(kcal && i === 12)) removeWidget(style, i);
  // Left: 0 bg Static, 1-4 time Sprites, 5 Pair steps, 6 Pair calories (→ heart rate).

  // Background: v2's dithered tube glow, then prompts, colon and the statusline.
  const bg = tubeGlow();
  blit(bg, png('bg.png'), L.bg.x, L.bg.y);
  style.images[0] = encodeRaster(bg, ImageFormat.RGB565);

  // Time: the shipped digit pool (images 1-10, shared by all four Sprites) resized in place.
  for (let d = 0; d < 10; d++)
    style.images[1 + d] = encodeRaster(png(`dig_d${d}.png`), ImageFormat.RGB565A);
  ['hour_tens', 'hour_units', 'min_tens', 'min_units'].forEach((id, i) => {
    const w = style.widgets[1 + i]!;
    if (w.type !== WidgetType.Sprite) fail('expected a time Sprite');
    Object.assign(w, { x: at(id).x, y: at(id).y });
  });

  // HR and steps: dark ROM text on the statusline, or green in linhas' rows. Align code 1, target 0: panel coordinates,
  // left-justified (§8.2); for Roboto 16 the Pair's y is its ink top (emulator), x - 1 its bearing.
  const [steps, hr] = style.widgets.slice(5, 7);
  for (const [p, key, source, width] of [
    [steps, 'steps', 29, 48],
    [hr, 'hr', 41, 30],
  ] as const) {
    const pair = p?.type === WidgetType.Pair ? p : fail('expected a Pair');
    Object.assign(pair, {
      alignCode: 1,
      alignTarget: 0,
      x: L.values[key].x - 1,
      y: L.values[key].y,
      width,
      height: 21,
      color: lin ? GREEN : DARK,
      font: VALUE_FONT,
      numberFormat: lin && key === 'hr' ? 3 : 0, // linhas: "056" then the baked "bpm"
      source,
    });
  }
  if (kcal) {
    const p = style.widgets[7];
    const pair = p?.type === WidgetType.Pair ? p : fail('expected the battery Pair');
    Object.assign(pair, {
      alignCode: 1,
      alignTarget: 0,
      x: kcal.x - 1,
      y: kcal.y,
      width: 40,
      height: 21,
      color: GREEN,
      font: VALUE_FONT,
      numberFormat: 0,
      source: 48,
    });
  }

  // Opaque patches pre-blended onto the exact bg beneath, faint pixels see-through: Indexed8 with
  // no partial palette alpha (v2's donut recipe, proven on the watch).
  const under = decodeRaster(style.images[0]);
  const opaque = (box: Box) => (art: RgbaImage) => {
    const patch = blank(box.w, box.h);
    blit(patch, under, -box.x, -box.y);
    blit(patch, art, 0, 0);
    for (let p = 3; p < art.data.length; p += 4)
      if (art.data[p]! < CLEAR) patch.data.fill(0, p - 3, p + 1);
    return encodeRaster(patch, ImageFormat.Indexed8);
  };
  const sprite = (id: string, source: number, f: number[]) =>
    addWidget(style, {
      type: WidgetType.Sprite,
      source,
      globalIndex: 0,
      x: at(id).x,
      y: at(id).y,
      frames: f,
    });
  const frames = (
    files: string[],
    encode = (i: RgbaImage) => encodeRaster(i, ImageFormat.RGB565A)
  ) => {
    const first = appendImages(
      style,
      files.map((f) => encode(png(f)))
    );
    return files.map((_, i) => first + i);
  };
  // wd_0.png is DOM; the source counts from Monday (00013 ships MON..SUN).
  sprite('weekday', 17, frames([1, 2, 3, 4, 5, 6, 0].map((d) => `wd_${d}.png`)));
  const day = frames([...Array(10).keys()].map((d) => `dd_d${d}.png`));
  sprite('day_tens', 19, day);
  sprite('day_units', 20, day);
  const months = frames([...Array(12).keys()].map((m) => `mo_${m}.png`));
  sprite('month', 21, [...months, months[11]!]); // 13th entry: a one-based month 12 still lands on DEZ
  const year = frames([...Array(10).keys()].map((d) => `yr_d${d}.png`));
  ['year_thousands', 'year_hundreds', 'year_tens', 'year_units'].forEach((id, i) =>
    sprite(id, 25 + i, year)
  );
  // Battery: Sprite 37 ×101, frame n = n % (the emulator shows frame floor(value*(n-1)/100)); the
  // inverted statusline segment with ROM-captured digits (rom-digits.ts) and '%' right after them.
  sprite(
    'battery',
    37,
    frames(
      [...Array(101).keys()].map((n) => `bat_${pad(n, 3)}.png`),
      opaque(at('battery'))
    )
  );
  if (lin) {
    // v2.1's bars: Sprite 29 / 37 ×11 (firmware-bucketed) over baked brackets, HR a Rule (00107 ships one).
    const bars = frames([...Array(11).keys()].map((n) => `bar_${pad(n, 2)}.png`));
    sprite('bar_steps', 29, bars);
    sprite('bar_batt', 37, bars);
    const r = L.rule ?? fail('linhas has no rule');
    addWidget(style, {
      type: WidgetType.Rule,
      source: 41,
      globalIndex: 0,
      x1: r.x1,
      y1: r.y,
      x2: r.x2,
      y2: r.y,
      color: GREEN,
      thickness: r.th,
      rounded: 0,
    });
  }
  // cmdline candidates: a 9x15 digit pool on proven sources (seconds 14/15 ship in stock 00003)
  const live = [
    ['sec_tens', 14],
    ['sec_units', 15],
    ['lh_tens', 2],
    ['lh_units', 3],
    ['lm_tens', 10],
    ['lm_units', 11],
    ['ls_tens', 14],
    ['ls_units', 15],
  ] as const;
  if (L.style.cl_d0 === undefined && live.some(([k]) => L.style[k])) {
    const pool = frames([...Array(10).keys()].map((d) => `cl_d${d}.png`));
    for (const [k, source] of live) if (L.style[k]) sprite(k, source, pool);
  }
  const donut = at('donut');
  const donutFrames = frames(
    [...Array(36).keys()].map((i) => `donut_${pad(i, 3)}.png`),
    opaque(donut)
  );
  addWidget(style, animation({ x: donut.x, y: donut.y, periodMs: 83, frames: donutFrames }));

  // AOD: keep its four Sprites and 20 rasters; resize them in place, keep RGB565 on black.
  // Hour units' frames carry the colon on their right; hour tens shares those rasters, and
  // its copy of the colon lands under hour units' opaque frame, which draws after it.
  const a = aod(face)!;
  if (JSON.stringify(shape(a)) !== '[[3,2],[3,3],[3,10],[3,11]]')
    fail(`00069 aod is ${JSON.stringify(shape(a))}`);
  const { hour_units: hu, colon } = L.aod;
  for (let d = 0; d < 10; d++) {
    const digit = png(`aod/aod_d${d}.png`);
    const withColon = blank(colon.x + colon.w - hu.x, digit.height);
    blit(withColon, digit, 0, 0);
    blit(withColon, png('aod/aod_colon.png'), colon.x - hu.x, colon.y - hu.y);
    a.images[d] = encodeRaster(withColon, ImageFormat.RGB565);
    const plain = blank(digit.width, digit.height);
    blit(plain, digit, 0, 0);
    a.images[10 + d] = encodeRaster(plain, ImageFormat.RGB565);
  }
  L.aod.slots.forEach((x, i) => Object.assign(a.widgets[i]!, { x, y: L.aod.y }));

  setPreview(face, 0, renderStyle(style, fonts(face), SAMPLE));
  return serialize(face);
}

mkdirSync(DIST, { recursive: true });
const skeleton = parse(readFileSync(SKELETON));
let failed = false;
for (const [name, id] of [
  ['bitmap', 201],
  ['linhas', 202],
  // `bun faces/phosphor/build.ts --cmdline`: the STATUS cmdline candidates, previews only (same face 201)
  ...(process.argv.includes('--cmdline')
    ? [1, 2, 3, 4, 5, 6].map((n) => [`cmd${n}`, 201] as const)
    : []),
] as const)
  if (!emit(DIST, `PHOSPHOR-${name}`, name, id, build(name, id), skeleton, SAMPLE)) failed = true;
if (failed) {
  console.error('\nFAILED');
  process.exit(1);
}
