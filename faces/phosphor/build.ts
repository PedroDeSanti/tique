// Builds PHOSPHOR v2.2 "PHOSPHOR bitmap" (face 201) on stock face 00069 "Bold digital" as skeleton.
// Usage: node faces/phosphor/render.mjs && bun faces/phosphor/build.ts   (needs corpus/stock from scripts/fetch-stock.ts)
// The jbm variant (202) stopped at v2.1 (git cfbd28f); faces/phosphor-blocos builds on v2.1 too.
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
const DIR = join(HERE, 'out', 'bitmap');
const SKELETON = join(HERE, '../../corpus/stock/SM-R390_00069_256x402.bin');
/** Statusline text: dark ink on the bright P1 bar (render.mjs DARK). */
const DARK = 0xff06220e;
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
  values: Record<'hr' | 'steps', { x: number; y: number }>;
  bg: Box;
  aod: { hour_units: Box; colon: Box; slots: number[]; y: number };
}
const L: Layout = JSON.parse(readFileSync(join(HERE, 'layout.json'), 'utf8'));
const at = (id: string) => L.style[id] ?? fail(`layout.json has no ${id}`);
const png = (f: string) => decodePng(readFileSync(join(DIR, f)));
const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** Weekday name, date Comp, three Arcs, AM/PM and the battery Pair go; highest index first. */
const REMOVED = [13, 12, 9, 8, 7, 6, 5];

function build(): Uint8Array {
  const face = parse(readFileSync(SKELETON));
  keepStyles(face, 1);
  setFaceId(face, 201);
  const style = styles(face)[0]!;
  if (JSON.stringify(shape(style)) !== JSON.stringify(SHIPPED))
    fail(`00069 style0 is ${JSON.stringify(shape(style))}, not the table this recipe expects`);
  for (const i of REMOVED) removeWidget(style, i);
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

  // HR and steps on the statusline: dark ROM text. Align code 1, target 0: panel coordinates,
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
      color: DARK,
      font: VALUE_FONT,
      numberFormat: 0,
      source,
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
if (!emit(DIST, 'PHOSPHOR-bitmap', 'bitmap', 201, build(), parse(readFileSync(SKELETON)), SAMPLE)) {
  console.error('\nFAILED');
  process.exit(1);
}
