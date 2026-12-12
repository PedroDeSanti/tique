/**
 * Pixel guardrail without Samsung data: synthetic faces built here, rendered, and pinned by the sha256 of the frame.
 * A refactor of the renderer must leave every hash unchanged.
 *
 * @module
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DataSource,
  ImageFormat,
  WidgetType as T,
  type CompPart,
  type Face,
  type Raster,
  type Widget,
} from '../../format/src/index.ts';
import { render, type RenderOptions } from '../src/index.ts';

const NONE = 0xffff;
const base = { source: 0, globalIndex: 0 };

/**
 * A raster whose pixels come from `px(x, y)` → [rgb565, alpha]. An Indexed8 raster takes only the alpha, as its
 * palette index, and palette entry i is a colour ramp with alpha i.
 */
function raster(
  w: number,
  h: number,
  format: ImageFormat,
  px: (x: number, y: number) => [number, number]
): Raster {
  if (format === ImageFormat.Indexed8) {
    const data = new Uint8Array(1024 + w * h);
    for (let i = 0; i < 256; i++) data.set([i, 255 - i, (i * 7) & 255, i], i * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[1024 + y * w + x] = px(x, y)[1];
    return { width: w, height: h, format, reserved: 0, data, trailer: new Uint8Array(4) };
  }
  const stride = format === ImageFormat.RGB565A ? 3 : 2;
  const data = new Uint8Array(w * h * stride);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [c, a] = px(x, y);
      const o = (y * w + x) * stride;
      data[o] = c & 0xff;
      data[o + 1] = c >> 8;
      if (stride === 3) data[o + 2] = a;
    }
  return { width: w, height: h, format, reserved: 0, data, trailer: new Uint8Array(4) };
}

const rgb = (r: number, g: number, b: number) => ((r & 31) << 11) | ((g & 63) << 5) | (b & 31);
const OPAQUE_GRADIENT_TILE = raster(24, 18, ImageFormat.RGB565, (x, y) => [
  rgb(x, y * 3, 31 - x),
  255,
]);
const SOFT_EDGED_ALPHA_HAND = raster(8, 70, ImageFormat.RGB565A, (x, y) => [
  rgb(31, y % 64, 4),
  x === 0 || x === 7 ? 90 : y < 4 ? 60 * y : 255,
]);
const OPAQUE_HAND = raster(5, 50, ImageFormat.RGB565, (x, y) => [rgb(x * 6, 63 - y, 20), 255]);
const INDEXED_RING_WITH_TRANSPARENT_CORNERS = raster(30, 30, ImageFormat.Indexed8, (x, y) => {
  const distance = Math.hypot(x - 14.5, y - 14.5);
  return [0, distance > 15 ? 0 : distance > 12 ? 128 : Math.min(255, 40 + 8 * x)];
});
const SPRITE_FRAMES = [
  raster(12, 12, ImageFormat.RGB565, () => [rgb(31, 0, 0), 255]),
  raster(12, 12, ImageFormat.RGB565A, (x) => [rgb(0, 63, 0), x * 20]),
  raster(12, 12, ImageFormat.Indexed8, (x, y) => [0, (x + y) * 10]),
];
const BAR_TEXTURE = raster(16, 4, ImageFormat.RGB565, (x, y) => [
  rgb(x * 2, 32 + y * 8, 31 - x),
  255,
]);
const IMAGE_ARC_TEXTURE = raster(60, 60, ImageFormat.RGB565A, (x, y) => [
  rgb(x >> 1, y, 31 - (x >> 1)),
  128 + 2 * y,
]);
const IMAGES: Raster[] = [
  OPAQUE_GRADIENT_TILE,
  SOFT_EDGED_ALPHA_HAND,
  OPAQUE_HAND,
  INDEXED_RING_WITH_TRANSPARENT_CORNERS,
  ...SPRITE_FRAMES,
  BAR_TEXTURE,
  IMAGE_ARC_TEXTURE,
];
/** Index of an image in IMAGES, as widget records refer to it. */
const image = (r: Raster) => IMAGES.indexOf(r);

const part = (p: Partial<CompPart>): CompPart => ({
  source: NONE,
  prefix: NONE,
  suffix: NONE,
  base: NONE,
  numeric: 0,
  numberFormat: 0,
  ...p,
});

/** A background tile, two images aligned against it (top-mid, top-right) and a plain one. */
const STATICS: Widget[] = [
  {
    ...base,
    type: T.Static,
    x: 4,
    y: 4,
    alignCode: 0,
    alignTarget: 0,
    image: image(OPAQUE_GRADIENT_TILE),
    interaction: 0,
  },
  {
    ...base,
    type: T.Static,
    x: 0,
    y: 20,
    alignCode: 2,
    alignTarget: 0,
    image: image(INDEXED_RING_WITH_TRANSPARENT_CORNERS),
    interaction: 0,
  },
  {
    ...base,
    type: T.Static,
    x: -2,
    y: 30,
    alignCode: 3,
    alignTarget: 0,
    image: image(SPRITE_FRAMES[2]!),
    interaction: 0,
  },
  {
    ...base,
    type: T.Static,
    x: 200,
    y: 4,
    alignCode: 0,
    alignTarget: 0,
    image: image(INDEXED_RING_WITH_TRANSPARENT_CORNERS),
    interaction: 0,
  },
];

/** Hands: hour (alpha), minute (opaque), second (alpha) and a battery progress hand. */
const HANDS: Widget[] = [
  {
    ...base,
    source: DataSource.Hour,
    type: T.Hand,
    x: 124,
    y: 130,
    alignCode: 0,
    alignTarget: 0,
    pivotX: 4,
    pivotY: 60,
    startAngle: 0,
    endAngle: 360,
    image: image(SOFT_EDGED_ALPHA_HAND),
  },
  {
    ...base,
    source: DataSource.Minute,
    type: T.Hand,
    x: 126,
    y: 140,
    alignCode: 0,
    alignTarget: 0,
    pivotX: 2,
    pivotY: 45,
    startAngle: 0,
    endAngle: 360,
    image: image(OPAQUE_HAND),
  },
  {
    ...base,
    source: DataSource.Second,
    type: T.Hand,
    x: 124,
    y: 130,
    alignCode: 0,
    alignTarget: 0,
    pivotX: 4,
    pivotY: 60,
    startAngle: 0,
    endAngle: 360,
    image: image(SOFT_EDGED_ALPHA_HAND),
  },
  {
    ...base,
    source: DataSource.Battery,
    type: T.Hand,
    x: 40,
    y: 300,
    alignCode: 0,
    alignTarget: 0,
    pivotX: 2,
    pivotY: 40,
    startAngle: -120,
    endAngle: 120,
    image: image(OPAQUE_HAND),
  },
];

/** Anti-aliased arcs: a wide gap (quarter clipping), a small gap, a full ring and an image arc. */
const ARCS: Widget[] = [
  {
    ...base,
    source: 37,
    type: T.Arc,
    x: 60,
    y: 120,
    width: 136,
    height: 136,
    startAngle: 135,
    endAngle: 405,
    color: 0xff40c0ff,
    thickness: 9,
    rounded: 1,
  },
  {
    ...base,
    source: 0,
    type: T.Arc,
    x: 90,
    y: 150,
    width: 76,
    height: 76,
    startAngle: 300,
    endAngle: 610,
    color: 0xffffa000,
    thickness: 6,
    rounded: 0,
  },
  {
    ...base,
    source: 0,
    type: T.Arc,
    x: 200,
    y: 60,
    width: 9,
    height: 9,
    startAngle: 0,
    endAngle: 360,
    color: 0xffffffff,
    thickness: 2,
    rounded: 1,
  },
  {
    ...base,
    source: 41,
    type: T.ImageArc,
    x: 20,
    y: 40,
    width: 60,
    height: 60,
    thickness: 8,
    orientation: 90,
    startAngle: 30,
    endAngle: 300,
    rounded: 1,
    image: image(IMAGE_ARC_TEXTURE),
  },
];

/** Rules: horizontal, vertical, flat and steep skews, odd and even widths, round caps. */
const RULES: Widget[] = [
  {
    ...base,
    source: 0,
    type: T.Rule,
    x1: 10,
    y1: 270,
    x2: 120,
    y2: 270,
    color: 0xff00ff00,
    thickness: 3,
    rounded: 0,
  },
  {
    ...base,
    source: 0,
    type: T.Rule,
    x1: 245,
    y1: 120,
    x2: 245,
    y2: 260,
    color: 0xffff00ff,
    thickness: 4,
    rounded: 1,
  },
  {
    ...base,
    source: 0,
    type: T.Rule,
    x1: 130,
    y1: 280,
    x2: 240,
    y2: 305,
    color: 0xffffffff,
    thickness: 5,
    rounded: 1,
  },
  {
    ...base,
    source: 0,
    type: T.Rule,
    x1: 240,
    y1: 310,
    x2: 200,
    y2: 395,
    color: 0xff80ff80,
    thickness: 6,
    rounded: 1,
  },
  {
    ...base,
    source: 29,
    type: T.Rule,
    x1: 150,
    y1: 390,
    x2: 30,
    y2: 330,
    color: 0xffff4040,
    thickness: 2,
    rounded: 0,
  },
];

/** Line bars: horizontal rounded, vertical. */
const LINE_BARS: Widget[] = [
  {
    ...base,
    source: 37,
    type: T.LineBar,
    x: 10,
    y: 110,
    width: 90,
    height: 10,
    min: 0,
    max: 100,
    image: image(BAR_TEXTURE),
    thickness: 10,
    rounded: 1,
  },
  {
    ...base,
    source: 41,
    type: T.LineBar,
    x: 230,
    y: 280,
    width: 12,
    height: 70,
    min: 10,
    max: 90,
    image: image(OPAQUE_GRADIENT_TILE),
    thickness: 12,
    rounded: 1,
  },
];

/** Sprites (progress, clock digit) and an animation. */
const SPRITES: Widget[] = [
  { ...base, source: 37, type: T.Sprite, x: 4, y: 380, frames: SPRITE_FRAMES.map(image) },
  { ...base, source: 11, type: T.Sprite, x: 20, y: 380, frames: [4, 5, 6, 4, 5, 6, 4, 5, 6, 4] },
  {
    ...base,
    type: T.Animation,
    x: 36,
    y: 380,
    mode: 0,
    repeat: 0,
    periodMs: 100,
    frames: [6, 5, 4],
  },
];

/** Text with the approximate font: left, centre, right, wrapped, dictionary, Comp, and an inert record. */
const TEXTS: Widget[] = [
  {
    ...base,
    source: 1,
    type: T.Pair,
    x: 70,
    y: 20,
    width: 120,
    height: 40,
    alignCode: 1,
    alignTarget: 0,
    color: 0xffffffff,
    font: 0,
    numberFormat: 2,
    dictionaryBase: NONE,
  },
  {
    ...base,
    source: 41,
    type: T.Pair,
    x: 0,
    y: 60,
    width: 100,
    height: 30,
    alignCode: 2,
    alignTarget: 0,
    color: 0xffff0000,
    font: 1,
    numberFormat: 0,
    dictionaryBase: NONE,
  },
  {
    ...base,
    source: 17,
    type: T.Pair,
    x: 0,
    y: 90,
    width: 60,
    height: 20,
    alignCode: 3,
    alignTarget: 0,
    color: 0xff00ffff,
    font: 0,
    numberFormat: 0,
    dictionaryBase: 0,
  },
  {
    ...base,
    source: 29,
    type: T.Comp,
    x: 100,
    y: 330,
    width: 70,
    height: 50,
    alignCode: 2,
    alignTarget: 0,
    parts: [
      part({ source: 29, prefix: 8, suffix: 9, base: 10, numeric: 1, numberFormat: 6 }),
      part({ source: 21, base: 0 }),
      part({}),
      part({ source: 5, base: 0, prefix: 9 }),
    ],
    color: 0xffc0c0c0,
    rotation: 0,
    font: 1,
    letterSpacing: 2,
    order: 11,
  },
  { ...base, type: T.Inert8 },
];

const WIDGETS: Widget[] = [
  ...STATICS,
  ...HANDS,
  ...ARCS,
  ...RULES,
  ...LINE_BARS,
  ...SPRITES,
  ...TEXTS,
];

const DICT = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
  'DEC',
  'S ',
  ' K',
  'OIZEASGTBP',
  '1432',
];

const face: Face = {
  version: 4,
  headerReserved: new Uint8Array(14),
  entries: [
    {
      kind: 'style',
      path: './x/style0.bin',
      fontCount: 2,
      fontWordRest: 0,
      widgets: WIDGETS,
      images: IMAGES,
    },
    { kind: 'localeTable', path: './x/font_en.bin', header: new Uint8Array(24), items: DICT },
    ...[24, 14].map((pixelSize, n) => ({
      kind: 'fontBinding' as const,
      path: `./x/font_${n}.bin`,
      selector: n,
      role: '',
      pixelSize,
      raw: new Uint8Array(92),
    })),
  ],
};

const CASES: [string, RenderOptions][] = [
  ['default', {}],
  [
    'late',
    {
      time: '23:59:59',
      date: '2024-02-29',
      values: { hr: 0, steps: 98765, battery: 5 },
      goals: { steps: 10000 },
      animFrame: 1,
    },
  ],
  [
    'noon',
    {
      time: '12:34:56',
      date: '2025-07-06',
      values: { hr: 142, steps: 4321, battery: 100 },
      goals: { steps: 8000 },
      animFrame: 5,
    },
  ],
  ['quarter', { time: '03:15:45', values: { hr: 200, battery: 50 } }],
];

const sha = (a: Uint16Array) =>
  createHash('sha256')
    .update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
    .digest('hex');

describe('render() snapshots of a synthetic face', () => {
  it.for(CASES)('%s', ([, opts]) => {
    const out = render(face, { amPm: true, ...opts });
    expect({ sha256: sha(out.rgb565), approximate: out.approximate }).toMatchSnapshot();
  });
});
