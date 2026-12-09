// Builds PHOSPHOR (bitmap → face 201, jbm → face 202) on stock face 00069 "Bold digital" as skeleton.
// Usage: bun faces/phosphor/build.ts   (needs corpus/stock from scripts/fetch-stock.ts)
//
// Every step is a device-proven edit (spec §13): keep one style (FitFace's custom template),
// remove widgets (§13.4), resize the shipped rasters in place without changing their count
// (§13.2), and append new widgets with their own new rasters on top (§13.3).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addWidget,
  animation,
  aod,
  appendImages,
  decodeRaster,
  encodeRaster,
  entryName,
  ImageFormat,
  keepStyles,
  parse,
  pictureMemory,
  removeWidget,
  serialize,
  serializeEntry,
  setFaceId,
  setPreview,
  setting,
  styles,
  validate,
  WidgetType,
  type Face,
  type FontBindingEntry,
  type PairWidget,
  type RgbaImage,
  type SpriteWidget,
  type StyleEntry,
} from '../../packages/format/src/index.ts';
import { decodePng, encodePng } from '../lib/png.ts';
import { blank, blit, renderStyle, sideBySide, type Sample } from '../lib/render.ts';
import { zip } from '../lib/zip.ts';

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

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
/**
 * The gallery's bg (#010701 + tubeGlow + scanlines + vignette, CRT "sutil") computed in float
 * and ordered-dithered (4×4 Bayer) onto RGB565 levels: a smooth gradient in RGB565 bands into
 * visible rings on the panel (v1 on the watch), a dithered one cannot.
 */
function tubeGlow(): RgbaImage {
  const out = blank();
  const [W, H] = [256, 402];
  const bgc = [1, 7, 1];
  const on = [0x46, 0xff, 0x7a];
  const levels = [31, 63, 31];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x + 0.5 - W / 2, y + 0.5 - H * 0.46);
      const a = lerp(0.035, 0.035 * 0.25, (r - 10) / (H * 0.6 - 10));
      const d = Math.hypot(x + 0.5 - W / 2, ((y + 0.5 - H / 2) * W) / H);
      const t = (d - W * 0.28) / (W * 0.46);
      const vig = t < 0.55 ? lerp(0, 0.12, t / 0.55) : lerp(0.12, 0.4, (t - 0.55) / 0.45);
      const k = (1 - vig) * (y % 3 === 2 ? 1 - 0.16 : 1);
      const threshold = (BAYER[(y % 4) * 4 + (x % 4)]! + 0.5) / 16;
      const px = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = (bgc[c]! * (1 - a) + on[c]! * a) * k;
        const f = (v * levels[c]!) / 255;
        const level = Math.floor(f) + (f - Math.floor(f) > threshold ? 1 : 0);
        // The exact value RGB565 decodes to, so encoding it again is lossless.
        out.data[px + c] = Math.trunc((level * 255 + levels[c]! / 2) / levels[c]!);
      }
    }
  }
  return out;
}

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

/** 00069 style0 as shipped; the recipe below is written for exactly this table. */
const SHIPPED = [
  [WidgetType.Static, 0],
  [WidgetType.Sprite, 2],
  [WidgetType.Sprite, 3],
  [WidgetType.Sprite, 10],
  [WidgetType.Sprite, 11],
  [WidgetType.Pair, 17],
  [WidgetType.Comp, 0],
  [WidgetType.Arc, 29],
  [WidgetType.Arc, 48],
  [WidgetType.Arc, 37],
  [WidgetType.Pair, 29],
  [WidgetType.Pair, 48],
  [WidgetType.Pair, 37],
  [WidgetType.Pair, 5],
];
/** Weekday name, date Comp, three Arcs and AM/PM go; highest index first so indices stay valid. */
const REMOVED = [13, 9, 8, 7, 6, 5];

const rgb565a = (img: RgbaImage) => encodeRaster(img, ImageFormat.RGB565A);
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const names = (f: Face) => f.entries.map((e) => entryName(e.path));
const shape = (s: StyleEntry) => s.widgets.map((w) => [w.type, w.source]);
const fail = (msg: string): never => {
  throw new Error(msg);
};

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
  // Left: 0 bg Static, 1-4 time Sprites, 5 Pair steps, 6 Pair calories, 7 Pair battery.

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
  const [steps, hr, batt] = style.widgets
    .slice(5, 8)
    .map((w) => (w.type === WidgetType.Pair ? w : fail('expected a Pair')));
  // Align code 1 → origin at record 0 (the full-panel bg, so panel coordinates) and
  // left-justified text (§8.2). v1 kept 00069's code 0, which centres: steps drifted right.
  const place = (p: PairWidget, bar: string, width: number, numberFormat: number) =>
    Object.assign(p, {
      alignCode: 1,
      alignTarget: 0,
      x: VALUE_X,
      y: Math.round(rowCentre(at(bar)) - VALUE_PX * (0.22 + 0.71 / 2)) + 1, // +1: emulator showed the ROM-font baseline 1 px above the labels
      width,
      height: 21,
      color: GREEN,
      font: VALUE_FONT,
      numberFormat,
    });
  place(steps!, 'bar_steps', 60, 0); // up to "12345" (45 px), no suffix
  place(hr!, 'bar_hr', 32, 3); // "074", then the baked "bpm" at render.mjs SX
  place(batt!, 'bar_batt', 32, 3); // "087", then the baked '%' at render.mjs SX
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
  const donut = at('donut');
  const under = decodeRaster(style.images[0]);
  const donutFrames = [...Array(36).keys()].map((i) => {
    const art = png(`donut_${String(i).padStart(3, '0')}.png`);
    const patch = blank(donut.w, donut.h);
    blit(patch, under, -donut.x, -donut.y);
    blit(patch, art, 0, 0);
    for (let p = 3; p < art.data.length; p += 4)
      if (art.data[p]! < DONUT_CLEAR) patch.data.fill(0, p - 3, p + 1);
    return encodeRaster(patch, ImageFormat.Indexed8);
  });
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

const fonts = (face: Face) =>
  face.entries.filter((e): e is FontBindingEntry => e.kind === 'fontBinding');

/** What must not change against the skeleton: header, directory order, bindings, tables, setting. */
function structureDiff(face: Face, skeleton: Face): string[] {
  const out: string[] = [];
  if (face.version !== skeleton.version || !eq(face.headerReserved, skeleton.headerReserved))
    out.push('header constants changed');
  const expected = names(skeleton).filter((n) => !/^style[1-9]\.bin$/.test(n));
  if (JSON.stringify(names(face)) !== JSON.stringify(expected))
    out.push(`directory order ${names(face).join(',')} ≠ ${expected.join(',')}`);
  for (const e of face.entries) {
    if (e.kind !== 'fontBinding' && e.kind !== 'localeTable') continue;
    const s = skeleton.entries.find((x) => entryName(x.path) === entryName(e.path))!;
    if (!eq(serializeEntry(e), serializeEntry(s))) out.push(`${entryName(e.path)} changed`);
  }
  const a = serializeEntry(setting(face)!);
  const b = serializeEntry(setting(skeleton)!);
  const diff = [...a.keys()].filter((i) => a[i] !== b[i]);
  // Allowed: face ID digits (0x10..0x14) and the style count (0x34).
  if (diff.some((i) => !(i >= 0x10 && i < 0x15) && i !== 0x34))
    out.push(`setting.bin differs at ${diff.map((i) => `0x${i.toString(16)}`).join(',')}`);
  for (const [s, k] of [[aod(face)!, aod(skeleton)!]] as const) {
    if (s.widgets.length !== k.widgets.length || s.images.length !== k.images.length)
      out.push('aod widget/image count changed');
    if (s.images.some((r, i) => r.format !== k.images[i]!.format)) out.push('aod formats changed');
    if (s.fontCount !== k.fontCount) out.push('aod font count changed');
  }
  if (styles(face)[0]!.fontCount !== styles(skeleton)[0]!.fontCount)
    out.push('style0 font count changed');
  return out;
}

const describe = (s: StyleEntry) =>
  s.widgets
    .map((w) => {
      const n = 'frames' in w ? `×${w.frames.length}` : '';
      return `${WidgetType[w.type]}(${w.source})${n}`;
    })
    .join(' ');

mkdirSync(DIST, { recursive: true });
const skeleton = parse(readFileSync(SKELETON));
let failed = false;
for (const v of VARIANTS) {
  const { bytes } = build(v);
  const label = `PHOSPHOR-${v.name}`;
  const issues = validate(bytes);
  const back = parse(bytes);
  const roundTrip = serialize(parse(serialize(back)));
  const identical = roundTrip.length === bytes.length && roundTrip.every((x, i) => x === bytes[i]);
  const diff = structureDiff(back, skeleton);
  const five = String(v.id).padStart(5, '0');

  writeFileSync(join(DIST, `${label}.bin`), bytes);
  const project = {
    schema: 1,
    projectName: `PHOSPHOR ${v.name}`,
    faceId: five,
    displayName: `PHOSPHOR ${v.name}`,
    faceName: `PHOSPHOR ${v.name}`,
    styleId: 0,
    selectedStyle: 'style0.bin',
    exportedAtEpochMillis: 0,
    exportedByVersion: 'fit3-studio faces/phosphor/build.ts',
  };
  writeFileSync(
    join(DIST, `${label}.zip`),
    zip([
      [`assets/SM-R390_${five}_256x402.bin`, bytes],
      ['fitface/project.json', new TextEncoder().encode(JSON.stringify(project, null, 2))],
    ])
  );

  // Decode-back check: everything drawn from the parsed output, nothing from the source PNGs.
  const s0 = styles(back)[0]!;
  const a = aod(back)!;
  const preview = back.entries.find((e) => e.kind === 'preview')!;
  const thumb = preview.kind === 'preview' ? preview.frames[0]! : fail('no preview');
  const check = sideBySide([
    renderStyle(s0, fonts(back), SAMPLE),
    renderStyle(a, fonts(back), SAMPLE),
    decodeRaster(thumb),
    decodePng(readFileSync(join(HERE, `preview-${v.name}.png`))),
  ]);
  writeFileSync(join(DIST, `check-${v.name}.png`), encodePng(check));

  console.log(`\n${label}.bin  ${bytes.length} bytes  (face ${five})`);
  console.log(
    `  style0 [${s0.widgets.length} widgets, ${s0.images.length} images, picture memory ${pictureMemory(s0)}]: ${describe(s0)}`
  );
  console.log(
    `  aod    [${a.widgets.length} widgets, ${a.images.length} images, picture memory ${pictureMemory(a)}]: ${describe(a)}`
  );
  console.log(
    `  validate: ${issues.filter((i) => i.severity === 'error').length} errors; warnings: ${
      issues
        .filter((i) => i.severity === 'warning')
        .map((i) => i.code)
        .join(', ') || 'none'
    }`
  );
  console.log(`  round trip byte-identical: ${identical}`);
  console.log(
    `  structure vs 00069: ${diff.length ? diff.join('; ') : 'header, directory order, font bindings, locale tables, setting.bin and AOD shape unchanged'}`
  );
  for (const i of issues) console.log(`    ${i.severity}: ${i.code} ${i.message}`);
  if (issues.some((i) => i.severity === 'error') || !identical || diff.length) failed = true;
}
if (failed) {
  console.error('\nFAILED');
  process.exit(1);
}
