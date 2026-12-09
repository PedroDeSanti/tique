// Shared by the faces built on stock face 00069 "Bold digital" (PHOSPHOR v2 and v3): the dithered CRT
// background and the bin/zip/check output with its report (structure check: @fit3/project structureDiff).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aod,
  decodeRaster,
  parse,
  pictureMemory,
  serialize,
  styles,
  validate,
  WidgetType,
  type Face,
  type FontBindingEntry,
  type RgbaImage,
  type StyleEntry,
} from '../../packages/format/src/index.ts';
import { encodePng } from './png.ts';
import { fitfaceZip, structureDiff } from '../../packages/project/src/index.ts';
import { blank, renderStyle, sideBySide, type Sample } from './render.ts';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/**
 * The gallery's bg (base colour + tubeGlow + scanlines + vignette, CRT "sutil") computed in float
 * and ordered-dithered (4×4 Bayer) onto RGB565 levels: a smooth gradient in RGB565 bands into
 * visible rings on the panel (v1 on the watch), a dithered one cannot.
 */
export function tubeGlow(base = [1, 7, 1], glow = 0.035): RgbaImage {
  const out = blank();
  const [W, H] = [256, 402];
  const on = [0x46, 0xff, 0x7a];
  const levels = [31, 63, 31];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x + 0.5 - W / 2, y + 0.5 - H * 0.46);
      const a = lerp(glow, glow * 0.25, (r - 10) / (H * 0.6 - 10));
      const d = Math.hypot(x + 0.5 - W / 2, ((y + 0.5 - H / 2) * W) / H);
      const t = (d - W * 0.28) / (W * 0.46);
      const vig = t < 0.55 ? lerp(0, 0.12, t / 0.55) : lerp(0.12, 0.4, (t - 0.55) / 0.45);
      const k = (1 - vig) * (y % 3 === 2 ? 1 - 0.16 : 1);
      const threshold = (BAYER[(y % 4) * 4 + (x % 4)]! + 0.5) / 16;
      const px = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = (base[c]! * (1 - a) + on[c]! * a) * k;
        const f = (v * levels[c]!) / 255;
        const level = Math.floor(f) + (f - Math.floor(f) > threshold ? 1 : 0);
        // The exact value RGB565 decodes to, so encoding it again is lossless.
        out.data[px + c] = Math.trunc((level * 255 + levels[c]! / 2) / levels[c]!);
      }
    }
  }
  return out;
}

/** 00069 style0 as shipped; the recipes are written for exactly this table. */
export const SHIPPED = [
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

export const shape = (s: StyleEntry) => s.widgets.map((w) => [w.type, w.source]);
export const fail = (msg: string): never => {
  throw new Error(msg);
};
export const fonts = (face: Face) =>
  face.entries.filter((e): e is FontBindingEntry => e.kind === 'fontBinding');

const describe = (s: StyleEntry) =>
  s.widgets
    .map((w) => {
      const n = 'frames' in w ? `×${w.frames.length}` : '';
      return `${WidgetType[w.type]}(${w.source})${n}`;
    })
    .join(' ');

/**
 * Writes `<label>.bin`, `<label>.zip` (FitFace import layout) and `check-<name>.png` (decode-back:
 * everything drawn from the parsed output, plus `extra`), prints the report, and returns false
 * if validation, the byte-identical round trip or the structure check failed.
 */
export function emit(
  dist: string,
  label: string,
  name: string,
  id: number,
  bytes: Uint8Array,
  skeleton: Face,
  sample: Sample,
  extra: RgbaImage[] = [],
  tool = 'faces/phosphor/build.ts'
): boolean {
  const issues = validate(bytes);
  const back = parse(bytes);
  const roundTrip = serialize(parse(serialize(back)));
  const identical = roundTrip.length === bytes.length && roundTrip.every((x, i) => x === bytes[i]);
  const diff = structureDiff(back, skeleton);
  const five = String(id).padStart(5, '0');

  writeFileSync(join(dist, `${label}.bin`), bytes);
  writeFileSync(join(dist, `${label}.zip`), fitfaceZip(bytes, id, label.replace('-', ' '), tool));

  const s0 = styles(back)[0]!;
  const a = aod(back)!;
  const preview = back.entries.find((e) => e.kind === 'preview')!;
  const thumb = preview.kind === 'preview' ? preview.frames[0]! : fail('no preview');
  const check = sideBySide([
    renderStyle(s0, fonts(back), sample),
    renderStyle(a, fonts(back), sample),
    decodeRaster(thumb),
    ...extra,
  ]);
  writeFileSync(join(dist, `check-${name}.png`), encodePng(check));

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
  return !(issues.some((i) => i.severity === 'error') || !identical || diff.length);
}
