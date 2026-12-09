// Builds PHOSPHOR v3 a/b/c (faces 203/204/205) on stock face 00069 "Bold digital", like ../phosphor/build.ts.
// Usage: node faces/phosphor-v3/render.mjs && bun faces/phosphor-v3/build.ts
//
// Same device-proven edits as v2 (spec §13): one style, widgets removed (§13.4), the shipped digit
// pool resized in place (§13.2), new Sprites and one Animation appended (§13.3). New in v3:
// - the battery Pair is removed and battery % is a Sprite on source 37 with 101 frames. The emulator
//   shows the firmware picks frame floor(value * (frames - 1) / 100): with 101 frames, the value itself.
// - the bg is near-black: v2's tube glow read as bright green on the panel and sank the small text.
// HR and steps stay Pairs in font_2 (Roboto Medium 16, the binding 00069 ships): no per-digit
// source exists for them, and Sprites on 41 and 29 do not follow the value in the emulator.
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
  type SpriteWidget,
} from '../../packages/format/src/index.ts';
import { decodePng } from '../lib/png.ts';
import { blank, blit, renderStyle, type Sample } from '../lib/render.ts';
import { emit, fail, fonts, shape, SHIPPED, tubeGlow } from '../lib/skeleton69.ts';

const HERE = import.meta.dirname;
const DIST = join(HERE, 'dist');
const SKELETON = join(HERE, '../../corpus/stock/SM-R390_00069_256x402.bin');
const GREEN = 0xff46ff7a;
/** Roboto Medium 16 (selector 3): font_2.bin as 00069 binds it; exact in the emulator. */
const VALUE_FONT = 2;
const VALUE_PX = 16;
/** Pixels of an opaque-patch asset fainter than this stay see-through (palette entry 0). */
const CLEAR = 24;

const VARIANTS = [
  { name: 'a', id: 203 },
  { name: 'b', id: 204 },
  { name: 'c', id: 205 },
] as const;

/** 2026-12-09 (Wednesday) 12:01, HR 56, 1029 steps, battery 69 %: the round's sample. */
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
const SAMPLE: Sample = {
  value: (s) => VALUES[s] ?? 0,
  fraction: (s) => ({ 37: 0.69 })[s] ?? 0,
};

interface Item {
  id: string;
  set: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Variant {
  style: Item[];
  values: Record<'hr' | 'steps', { x: number; cy: number }>;
  donut: Box;
  bg: Box;
  aod: (Box & { id: string })[];
}
const layout: { variants: Record<string, Variant> } = JSON.parse(
  readFileSync(join(HERE, 'layout.json'), 'utf8')
);

/** Weekday name, date Comp, three Arcs, AM/PM and the battery Pair go; highest index first. */
const REMOVED = [13, 12, 9, 8, 7, 6, 5];
const rgb565a = (img: RgbaImage) => encodeRaster(img, ImageFormat.RGB565A);
const pad3 = (n: number) => String(n).padStart(3, '0');

function build(variant: (typeof VARIANTS)[number]): Uint8Array {
  const dir = join(HERE, 'out', variant.name);
  const png = (f: string) => decodePng(readFileSync(join(dir, f)));
  const L = layout.variants[variant.name]!;
  const find = (id: string) => L.style.find((i) => i.id === id);
  const at = (id: string) => find(id) ?? fail(`layout.json ${variant.name} has no ${id}`);

  const face = parse(readFileSync(SKELETON));
  keepStyles(face, 1);
  setFaceId(face, variant.id);
  const style = styles(face)[0]!;
  if (JSON.stringify(shape(style)) !== JSON.stringify(SHIPPED))
    fail(`00069 style0 is ${JSON.stringify(shape(style))}, not the table this recipe expects`);
  for (const i of REMOVED) removeWidget(style, i);
  // Left: 0 bg Static, 1-4 time Sprites, 5 Pair steps, 6 Pair calories (→ heart rate).

  // Background: near-black with a faint dithered glow, then labels, rules and the colon.
  const bg = tubeGlow([0, 0, 0], 0.014);
  blit(bg, png('bg.png'), L.bg.x, L.bg.y);
  style.images[0] = encodeRaster(bg, ImageFormat.RGB565);

  // Time: the shipped digit pool (images 1-10, shared by all four Sprites) resized in place.
  for (let d = 0; d < 10; d++) style.images[1 + d] = rgb565a(png(`dig_d${d}.png`));
  ['hour_tens', 'hour_units', 'min_tens', 'min_units'].forEach((id, i) => {
    const w = style.widgets[1 + i]!;
    if (w.type !== WidgetType.Sprite) fail('expected a time Sprite');
    Object.assign(w, { x: at(id).x, y: at(id).y });
  });

  // HR and steps: the shipped Pairs, moved and recoloured; the calories one now reads heart rate.
  // Align code 1, target 0: panel coordinates, left-justified (§8.2). Ink centre is 0.575 em below
  // the box top for Roboto (0.22 em + half of the 0.71 em digit height); +1 as v2 measured.
  const [steps, hr] = style.widgets.slice(5, 7);
  for (const [p, key, width] of [
    [steps, 'steps', 60],
    [hr, 'hr', 32],
  ] as const) {
    const pair = p?.type === WidgetType.Pair ? p : fail('expected a Pair');
    const v = L.values[key];
    Object.assign(pair, {
      alignCode: 1,
      alignTarget: 0,
      x: v.x - 1, // Roboto's ~1 px left bearing
      y: Math.round(v.cy - VALUE_PX * 0.575) + 1,
      width,
      height: 21,
      color: GREEN,
      font: VALUE_FONT,
      numberFormat: 0, // plain: "56", "1029"
      source: key === 'hr' ? 41 : 29,
    });
  }

  const frames = (files: string[], encode = rgb565a) => {
    const first = appendImages(
      style,
      files.map((f) => encode(png(f)))
    );
    return files.map((_, i) => first + i);
  };
  const sprite = (id: string, source: number, f: number[]) =>
    addWidget(style, {
      type: WidgetType.Sprite,
      source,
      globalIndex: 0,
      x: at(id).x,
      y: at(id).y,
      frames: f,
    } satisfies SpriteWidget);
  // Opaque patches pre-blended onto the exact bg beneath, faint pixels see-through (v2's donut recipe):
  // Indexed8 with no partial palette alpha, a fifth of RGB565+A's size for 101 battery frames.
  const under = decodeRaster(style.images[0]);
  const patch = (box: Box) => (art: RgbaImage) => {
    const out = blank(box.w, box.h);
    blit(out, under, -box.x, -box.y);
    blit(out, art, 0, 0);
    for (let p = 3; p < art.data.length; p += 4)
      if (art.data[p]! < CLEAR) out.data.fill(0, p - 3, p + 1);
    return encodeRaster(out, ImageFormat.Indexed8);
  };

  // weekday 0.png is DOM; the source counts from Monday.
  sprite('weekday', 17, frames([1, 2, 3, 4, 5, 6, 0].map((d) => `wd_${d}.png`)));
  const day = frames([...Array(10).keys()].map((d) => `dd_d${d}.png`));
  sprite('day_tens', 19, day);
  sprite('day_units', 20, day);
  const months = frames([...Array(12).keys()].map((m) => `mo_${m}.png`));
  sprite('month', 21, [...months, months[11]!]); // 13th entry: a one-based month 12 still lands on DEZ
  if (find('year_units')) {
    const year = frames([...Array(10).keys()].map((d) => `yr_d${d}.png`));
    ['year_thousands', 'year_hundreds', 'year_tens', 'year_units'].forEach((id, i) =>
      sprite(id, 25 + i, year)
    );
  }
  const bat = at('battery');
  sprite(
    'battery',
    37,
    frames(
      [...Array(101).keys()].map((n) => `bat_${pad3(n)}.png`),
      patch(bat)
    )
  );

  const donutFrames = [...Array(36).keys()].map((i) => patch(L.donut)(png(`donut_${pad3(i)}.png`)));
  const firstDonut = appendImages(style, donutFrames);
  addWidget(
    style,
    animation({
      x: L.donut.x,
      y: L.donut.y,
      periodMs: 83,
      frames: donutFrames.map((_, i) => firstDonut + i),
    })
  );

  // AOD: v2's recipe. Keep its four Sprites and 20 rasters, resized in place, RGB565 on black;
  // hour units' frames carry the colon on their right.
  const a = aod(face)!;
  if (JSON.stringify(shape(a)) !== '[[3,2],[3,3],[3,10],[3,11]]')
    fail(`00069 aod is ${JSON.stringify(shape(a))}`);
  const aat = (id: string) => L.aod.find((i) => i.id === id) ?? fail(`no ${id}`);
  const hu = aat('aod_hour_units');
  const colon = aat('aod_colon');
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
  ['aod_hour_tens', 'aod_hour_units', 'aod_min_tens', 'aod_min_units'].forEach((id, i) => {
    Object.assign(a.widgets[i]!, { x: aat(id).x, y: aat(id).y });
  });

  setPreview(face, 0, renderStyle(style, fonts(face), SAMPLE));
  return serialize(face);
}

mkdirSync(DIST, { recursive: true });
const skeleton = parse(readFileSync(SKELETON));
let failed = false;
for (const v of VARIANTS) {
  const label = `PHOSPHOR-v3-${v.name}`;
  if (
    !emit(DIST, label, v.name, v.id, build(v), skeleton, SAMPLE, [], 'faces/phosphor-v3/build.ts')
  )
    failed = true;
}
if (failed) {
  console.error('\nFAILED');
  process.exit(1);
}
