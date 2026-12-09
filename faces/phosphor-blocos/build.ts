// Builds PHOSPHOR blocos 1-5 (faces 206-210): PHOSPHOR v2.1 bitmap with its bottom info block swapped.
// Built against PHOSPHOR v2.1 bitmap (git cfbd28f): faces/phosphor is v2.2 now, so check that out first.
// Usage: bun faces/phosphor/build.ts && node faces/phosphor-blocos/render.mjs && bun faces/phosphor-blocos/build.ts
//
// Everything above the block is v2.1's own widgets and bg rows, untouched. The block's v2.1 widgets
// (two bar Sprites, the HR Rule, the battery Sprite) go; the HR and steps Pairs move. New ones are
// only device-proven kinds: Sprite 37 with 101 frames (frame = value, per the emulator), Sprite 29
// ×11 (bucketed by the firmware against the step goal), and Rule 41.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addWidget,
  appendImages,
  decodeRaster,
  encodeRaster,
  ImageFormat,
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
import { emit, fail, fonts, tubeGlow } from '../lib/skeleton69.ts';

const HERE = import.meta.dirname;
const DIST = join(HERE, 'dist');
const BASE = join(HERE, '../phosphor/dist/PHOSPHOR-bitmap.bin');
const SKELETON = join(HERE, '../../corpus/stock/SM-R390_00069_256x402.bin');
const GREEN = 0xff46ff7a;
/** bg rows from here down are the block's; above stay v2.1's exactly. */
const BLOCK_TOP = 290;
/** Opaque-patch pixels fainter than this stay see-through (v2's donut recipe). */
const CLEAR = 24;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Block {
  blk: Box;
  bat: Box;
  stp?: Box;
  rule?: { x1: number; x2: number; y: number; th: number };
  hr: { x: number; y: number; color?: string };
  steps: { x: number; y: number; color?: string };
}
const layout: Record<string, Block> = JSON.parse(readFileSync(join(HERE, 'layout.json'), 'utf8'));
const argb = (hex?: string) => (hex ? (0xff000000 | parseInt(hex.slice(1), 16)) >>> 0 : GREEN);

const SAMPLE: Sample = {
  value: (s) =>
    ({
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
    })[s] ?? 0,
  fraction: (s) => ({ 37: 0.69, 41: 0.13 })[s] ?? 0,
};

function build(v: number): Uint8Array {
  const dir = join(HERE, 'out', String(v));
  const png = (f: string) => decodePng(readFileSync(join(dir, f)));
  const L = layout[v] ?? fail(`layout.json has no block ${v}`);
  const face = parse(readFileSync(BASE));
  setFaceId(face, 205 + v);
  const style = styles(face)[0]!;
  const kinds = style.widgets.map((w) => `${WidgetType[w.type]}(${w.source})`).join(' ');
  // v2.1 bitmap: ... 15 Sprite(29) bar, 16 Sprite(37) bar, 17 Rule(41), 18 Sprite(37) battery, 19 Animation.
  if (!kinds.endsWith('Sprite(29) Sprite(37) Rule(41) Sprite(37) Animation(0)'))
    fail(`unexpected v2.1 table: ${kinds}`);
  for (const i of [18, 17, 16, 15]) removeWidget(style, i);

  // bg: v2.1's rows above the block, a fresh dithered tube glow below, then the block's static layer.
  const bg = decodeRaster(style.images[0]!);
  const glow = tubeGlow();
  bg.data.set(glow.data.subarray(BLOCK_TOP * 256 * 4), BLOCK_TOP * 256 * 4);
  blit(bg, png('blk.png'), L.blk.x, L.blk.y);
  style.images[0] = encodeRaster(bg, ImageFormat.RGB565);

  const [steps, hr] = style.widgets.slice(5, 7);
  for (const [p, at, source] of [
    [steps, L.steps, 29],
    [hr, L.hr, 41],
  ] as const) {
    const pair = p?.type === WidgetType.Pair ? p : fail('expected a Pair');
    // Pair y = ink top for Roboto 16 here (emulator); x - 1 for its left bearing.
    Object.assign(pair, { x: at.x - 1, y: at.y, color: argb(at.color), numberFormat: 0, source });
  }

  // Opaque Indexed8 patches over the exact new bg, faint pixels see-through.
  const patch = (box: Box) => (art: RgbaImage) => {
    const out = blank(box.w, box.h);
    blit(out, bg, -box.x, -box.y);
    blit(out, art, 0, 0);
    for (let p = 3; p < art.data.length; p += 4)
      if (art.data[p]! < CLEAR) out.data.fill(0, p - 3, p + 1);
    return encodeRaster(out, ImageFormat.Indexed8);
  };
  const sprite = (source: number, box: Box, files: string[]) => {
    const first = appendImages(
      style,
      files.map((f) => patch(box)(png(f)))
    );
    addWidget(style, {
      type: WidgetType.Sprite,
      source,
      globalIndex: 0,
      x: box.x,
      y: box.y,
      frames: files.map((_, i) => first + i),
    });
  };
  // Frame n = n % (the emulator shows frame floor(value * (frames - 1) / 100)).
  sprite(
    37,
    L.bat,
    [...Array(101).keys()].map((n) => `bat_${String(n).padStart(3, '0')}.png`)
  );
  if (L.stp)
    sprite(
      29,
      L.stp,
      [...Array(11).keys()].map((k) => `stp_${String(k).padStart(2, '0')}.png`)
    );
  if (L.rule)
    addWidget(style, {
      type: WidgetType.Rule,
      source: 41,
      globalIndex: 0,
      x1: L.rule.x1,
      y1: L.rule.y,
      x2: L.rule.x2,
      y2: L.rule.y,
      color: GREEN,
      thickness: L.rule.th,
      rounded: 0,
    });
  setPreview(face, 0, renderStyle(style, fonts(face), SAMPLE));
  return serialize(face);
}

mkdirSync(DIST, { recursive: true });
const skeleton = parse(readFileSync(SKELETON));
let failed = false;
for (const v of [1, 2, 3, 4, 5])
  if (
    !emit(
      DIST,
      `PHOSPHOR-bloco-${v}`,
      String(v),
      205 + v,
      build(v),
      skeleton,
      SAMPLE,
      [],
      'faces/phosphor-blocos/build.ts'
    )
  )
    failed = true;
if (failed) {
  console.error('\nFAILED');
  process.exit(1);
}
