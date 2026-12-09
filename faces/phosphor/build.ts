// Builds PHOSPHOR (bitmap → face 201, jbm → face 202) on stock face 00069 "Bold digital" as skeleton.
// Usage: bun faces/phosphor/build.ts   (needs corpus/stock from scripts/fetch-stock.ts)
//
// Every step is a device-proven edit (spec §13): keep one style (FitFace's custom template),
// remove widgets (§13.4), resize the shipped rasters in place without changing their count
// (§13.2), and append new widgets with their own new rasters on top (§13.3).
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
  type Face,
  type PairWidget,
  type RgbaImage,
  type SpriteWidget,
} from '../../packages/format/src/index.ts';
import { decodePng } from '../lib/png.ts';
import { blank, blit, renderStyle, type Sample } from '../lib/render.ts';
import { emit, fail, fonts, shape, SHIPPED, tubeGlow } from '../lib/skeleton69.ts';

const HERE = import.meta.dirname;
const DIST = join(HERE, 'dist');
const SKELETON = join(HERE, '../../corpus/stock/SM-R390_00069_256x402.bin');
/** P1 phosphor green, opaque (firmware ignores alpha for text and lines anyway). */
const GREEN = 0xff46ff7a;
/** Roboto Medium 16 (selector 3): font_2.bin, which 00069 already binds for its numeric Pairs. */
const VALUE_FONT = 2;
const VALUE_PX = 16;
/** render.mjs VX (132) minus Roboto's ~1 px left bearing: the one value column, after "] ". */
const VALUE_X = 131;
/** Donut pixels fainter than this are left see-through rather than pre-blended. */
const DONUT_CLEAR = 24;

const VARIANTS = [
  { name: 'bitmap', id: 201 },
  { name: 'jbm', id: 202 },
] as const;

/** 2026-12-09 (Wednesday) 21:47, HR 74, 6412 steps, battery 87 %: the design's sample. */
const VALUES: Record<number, number> = {
  2: 2,
  3: 1,
  10: 4,
  11: 7,
  17: 2,
  19: 0,
  20: 9,
  21: 11,
  25: 2,
  26: 0,
  27: 2,
  28: 6,
  29: 6412,
  37: 87,
  41: 74,
};
const SAMPLE: Sample = {
  value: (s) => VALUES[s] ?? 0,
  // shortcut: firmware owns these ranges; this is FitFace's guess (10k-step goal, HR / 200).
  fraction: (s) => ({ 29: 0.6412, 37: 0.87, 41: 0.37 })[s] ?? 0,
};

interface Item {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Layout {
  variants: Record<string, { style: Item[]; aod: Item[] }>;
}
const layout: Layout = JSON.parse(readFileSync(join(HERE, 'layout.json'), 'utf8'));

/** Weekday name, date Comp, three Arcs, AM/PM and (v2.1) the battery Pair go; highest index first so indices stay valid. */
const REMOVED = [13, 12, 9, 8, 7, 6, 5];

const rgb565a = (img: RgbaImage) => encodeRaster(img, ImageFormat.RGB565A);

function build(variant: (typeof VARIANTS)[number]): { face: Face; bytes: Uint8Array } {
  const dir = join(HERE, 'out', variant.name);
  const png = (f: string) => decodePng(readFileSync(join(dir, f)));
  const items = layout.variants[variant.name]!;
  const at = (id: string, list = items.style) =>
    list.find((i) => i.id === id) ?? fail(`layout.json has no ${id}`);

  const face = parse(readFileSync(SKELETON));
  keepStyles(face, 1);
  setFaceId(face, variant.id);
  const style = styles(face)[0]!;
  if (JSON.stringify(shape(style)) !== JSON.stringify(SHIPPED))
    fail(`00069 style0 is ${JSON.stringify(shape(style))}, not the table this recipe expects`);
  for (const i of REMOVED) removeWidget(style, i);
  // Left: 0 bg Static, 1-4 time Sprites, 5 Pair steps, 6 Pair calories.

  // Rows of the hr/steps/batt block: the lit '#' rows of the full bar give each row's centre.
  const bar10 = png('bar_10.png');
  const litRows = [...Array(bar10.height).keys()].filter((y) =>
    [...Array(bar10.width).keys()].some((x) => bar10.data[(y * bar10.width + x) * 4 + 3]! > 160)
  );
  const litCols = [...Array(bar10.width).keys()].filter((x) =>
    litRows.some((y) => bar10.data[(y * bar10.width + x) * 4 + 3]! > 160)
  );
  const rowMid = (litRows[0]! + litRows.at(-1)!) / 2;
  const rowCentre = (bar: Item) => bar.y + rowMid;

  // Background: dithered tube glow, then the design's text layer and everything static (colon, cursor, HR track).
  const bg = tubeGlow();
  const put = (f: string, x: number, y: number) => blit(bg, png(f), x, y);
  put('bg.png', at('bg').x, at('bg').y);
  put('colon.png', at('colon').x, at('colon').y);
  put('cursor_on.png', at('cursor').x, at('cursor').y);
  put('bar_00.png', at('bar_hr').x, at('bar_hr').y); // the Rule draws over this empty track
  style.images[0] = encodeRaster(bg, ImageFormat.RGB565);

  // Time: the shipped digit pool (images 1-10, shared by all four Sprites) resized in place.
  for (let d = 0; d < 10; d++) style.images[1 + d] = rgb565a(png(`hour_d${d}.png`));
  const time = style.widgets
    .slice(1, 5)
    .map((w) => (w.type === WidgetType.Sprite ? w : fail('expected a time Sprite')));
  ['hour_tens', 'hour_units', 'min_tens', 'min_units'].forEach((id, i) => {
    Object.assign(time[i]!, { x: at(id).x, y: at(id).y });
  });

  // Numbers: the shipped Pairs, moved and recoloured; the calories one now reads heart rate.
  const [steps, hr] = style.widgets
    .slice(5, 7)
    .map((w) => (w.type === WidgetType.Pair ? w : fail('expected a Pair')));
  // Align code 1 → origin at record 0 (the full-panel bg, so panel coordinates) and
  // left-justified text (§8.2). v1 kept 00069's code 0, which centres: steps drifted right.
  // +1: emulator showed the ROM-font baseline 1 px above the labels
  const valueY = (bar: string) => Math.round(rowCentre(at(bar)) - VALUE_PX * (0.22 + 0.71 / 2)) + 1;
  const place = (p: PairWidget, bar: string, width: number, numberFormat: number) =>
    Object.assign(p, {
      alignCode: 1,
      alignTarget: 0,
      x: VALUE_X,
      y: valueY(bar),
      width,
      height: 21,
      color: GREEN,
      font: VALUE_FONT,
      numberFormat,
    });
  place(steps!, 'bar_steps', 60, 0); // up to "12345" (45 px), no suffix
  place(hr!, 'bar_hr', 32, 3); // "074", then the baked "bpm" at render.mjs SX
  hr!.source = 41;

  // New widgets on top, each with its own appended rasters.
  const frames = (files: string[]) => {
    const first = appendImages(
      style,
      files.map((f) => rgb565a(png(f)))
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
  // weekday_0.png is DOM; the source counts from Monday (00013 ships MON..SUN).
  sprite('weekday', 17, frames([1, 2, 3, 4, 5, 6, 0].map((d) => `weekday_${d}.png`)));
  const day = frames([...Array(10).keys()].map((d) => `day_d${d}.png`));
  sprite('day_tens', 19, day);
  sprite('day_units', 20, day);
  const months = frames([...Array(12).keys()].map((m) => `month_${m}.png`));
  // A 13th entry (DEZ again) so a one-based month 12 would still name a real raster, never past the table.
  sprite('month', 21, [...months, months[11]!]);
  ['year_thousands', 'year_hundreds', 'year_tens', 'year_units'].forEach((id, i) =>
    sprite(id, 25 + i, day)
  );
  const bars = frames([...Array(11).keys()].map((n) => `bar_${String(n).padStart(2, '0')}.png`));
  sprite('bar_steps', 29, bars); // Sprite 29 ×11: shipped by 00038, 00058, 00112
  sprite('bar_batt', 37, bars); // Sprite 37 ×11: shipped by 12 stock faces
  // No stock face ships a Sprite on heart rate; 00107 ships a Rule on it, so the HR bar is a Rule.
  const hrBar = at('bar_hr');
  const y = Math.round(rowCentre(hrBar));
  addWidget(style, {
    type: WidgetType.Rule,
    source: 41,
    globalIndex: 0,
    x1: hrBar.x + litCols[0]!,
    y1: y,
    x2: hrBar.x + litCols.at(-1)! + 1,
    y2: y,
    color: GREEN,
    thickness: 5,
    rounded: 0,
  });
  // The donut: faint pixels (alpha < DONUT_CLEAR) are see-through (palette entry 0), so the
  // watch shows its own bg there and no rectangle can appear; the rest is pre-blended onto the
  // exact RGB565 bg beneath and opaque. No partial palette alpha (untested on the watch).
  const under = decodeRaster(style.images[0]);
  const opaque = (box: Item, art: RgbaImage) => {
    const patch = blank(box.w, box.h);
    blit(patch, under, -box.x, -box.y);
    blit(patch, art, 0, 0);
    for (let p = 3; p < art.data.length; p += 4)
      if (art.data[p]! < DONUT_CLEAR) patch.data.fill(0, p - 3, p + 1);
    return encodeRaster(patch, ImageFormat.Indexed8);
  };
  // Battery % (v2.1): Sprite 37 ×101, frame n = n % (the emulator shows frame floor(value*(n-1)/100)).
  // Its digits are the ROM's own Roboto 16 glyphs (rom-digits.ts) in the same box the Pair would
  // use, so they match HR and steps in height, baseline and weight; '%' is baked into bg like 'bpm'.
  // RGB565+A like the other small Sprites (27×21: 1.7 KB a frame); an Indexed8 patch requantised the dithered bg.
  const rom = png('../rom16_digits.png');
  const battery = { x: VALUE_X, y: valueY('bar_batt'), w: 27, h: rom.height };
  const batFrames = [...Array(101).keys()].map((n) => {
    const art = blank(battery.w, battery.h);
    art.data.fill(0);
    // straight copy (blit would premultiply onto the transparent canvas and dim the edges)
    String(n)
      .split('')
      .forEach((ch, i) => {
        for (let row = 0; row < rom.height; row++)
          art.data.set(
            rom.data.subarray(
              (row * rom.width + Number(ch) * 9) * 4,
              (row * rom.width + Number(ch) * 9 + 9) * 4
            ),
            (row * art.width + i * 9) * 4
          );
      });
    return rgb565a(art);
  });
  const firstBat = appendImages(style, batFrames);
  addWidget(style, {
    type: WidgetType.Sprite,
    source: 37,
    globalIndex: 0,
    x: battery.x,
    y: battery.y,
    frames: batFrames.map((_, i) => firstBat + i),
  } satisfies SpriteWidget);
  const donut = at('donut');
  const donutFrames = [...Array(36).keys()].map((i) =>
    opaque(donut, png(`donut_${String(i).padStart(3, '0')}.png`))
  );
  const firstDonut = appendImages(style, donutFrames);
  addWidget(
    style,
    animation({
      x: donut.x,
      y: donut.y,
      periodMs: 83,
      frames: donutFrames.map((_, i) => firstDonut + i),
    })
  );

  // AOD: keep its four Sprites and 20 rasters; resize them in place, keep RGB565 on black.
  // Hour units' frames carry the colon on their right; hour tens shares those rasters, and
  // its copy of the colon lands under hour units' opaque frame, which draws after it.
  const a = aod(face)!;
  if (
    JSON.stringify(shape(a)) !==
    JSON.stringify([
      [3, 2],
      [3, 3],
      [3, 10],
      [3, 11],
    ])
  )
    fail(`00069 aod is ${JSON.stringify(shape(a))}`);
  const hu = at('aod_hour_units', items.aod);
  const colon = at('aod_colon', items.aod);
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
    Object.assign(a.widgets[i]!, { x: at(id, items.aod).x, y: at(id, items.aod).y });
  });

  setPreview(face, 0, renderStyle(style, fonts(face), SAMPLE));
  return { face, bytes: serialize(face) };
}

mkdirSync(DIST, { recursive: true });
const skeleton = parse(readFileSync(SKELETON));
let failed = false;
for (const v of VARIANTS) {
  const { bytes } = build(v);
  const preview = decodePng(readFileSync(join(HERE, `preview-${v.name}.png`)));
  if (!emit(DIST, `PHOSPHOR-${v.name}`, v.name, v.id, bytes, skeleton, SAMPLE, [preview]))
    failed = true;
}
if (failed) {
  console.error('\nFAILED');
  process.exit(1);
}
