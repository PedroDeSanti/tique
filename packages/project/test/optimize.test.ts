import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  aod,
  ImageFormat,
  parse,
  pictureMemory,
  serializeEntry,
  styles,
  WidgetType,
  type RgbaImage,
  type StyleEntry,
} from '../../format/src/index.ts';
import { render, type RenderOptions } from '../../render/src/index.ts';
import { stockPath } from '../node/index.ts';
import {
  blankFace,
  compile,
  decompile,
  type Align,
  type Element,
  type Project,
} from '../src/index.ts';

const skeleton = new Uint8Array(readFileSync(stockPath(69)));
const blank = blankFace(decompile(skeleton, { skeleton: 69 }));

/** Times, days of the week, animation frames and battery levels to draw each face at. */
const SCENES: RenderOptions[] = [
  ['00:00:00', '2023-12-25', 0, 0],
  ['01:19:28', '2023-12-26', 1, 12],
  ['10:08:37', '2023-12-27', 2, 25],
  ['12:59:59', '2023-12-28', 3, 37],
  ['15:30:44', '2023-12-29', 5, 50],
  ['19:47:21', '2023-12-30', 7, 75],
  ['23:15:05', '2023-12-31', 11, 100],
].map(([time, date, animFrame, battery]) => ({
  time: String(time),
  date: String(date),
  animFrame: Number(animFrame),
  values: { battery: Number(battery) },
}));

type Pixel = readonly [number, number, number, number];
const CLEAR: Pixel = [0, 0, 0, 0];

/** A `width` × `height` picture whose pixel at (x, y) is `paint(x, y)`. */
function painted(width: number, height: number, paint: (x: number, y: number) => Pixel): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const DOT_FONT = [
  ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
];
const CELL = 10;
const DOT = 8;

/** Digit `n` of a 5 × 7 dot font, each dot an opaque 8-pixel square on a 10-pixel grid. */
const dotDigit = (n: number) =>
  painted(4 * CELL + DOT, 6 * CELL + DOT, (x, y) => {
    const lit =
      x % CELL < DOT &&
      y % CELL < DOT &&
      DOT_FONT[n]![Math.floor(y / CELL)]![Math.floor(x / CELL)] === '1';
    return lit ? [51, 255, 102, 255] : CLEAR;
  });

/** The time in dot digits: four Sprites sharing one set of pictures, as the editor's gallery adds them. */
const dotTime = (): Element[] =>
  (
    [
      ['HourTens', 3],
      ['HourUnits', 10],
      ['MinuteTens', 6],
      ['MinuteUnits', 10],
    ] as const
  ).map(([source, frames], i) => ({
    kind: 'digit',
    id: source,
    source,
    x: 12 + i * 60,
    y: 160,
    images: Array.from({ length: frames }, (_, n) => `dot/${n}.png`),
    format: 'rgb565a',
  }));

const GIF_FRAMES = 8;

/** Frame `n` of a full-panel GIF: a still scene in four colours with a 20-pixel square moving in it. */
const gifFrame = (n: number) =>
  painted(256, 402, (x, y) => {
    const moving = x >= 100 + n * 3 && x < 120 + n * 3 && y >= 300 && y < 320;
    if (moving) return [255, 64, 0, 255];
    return (x >> 5) % 2 === (y >> 5) % 2 ? [20, 30, 120, 255] : [200, 200, 40, 255];
  });

const gif = (): Element => ({
  kind: 'animation',
  id: 'gif',
  x: 0,
  y: 0,
  fps: 10,
  images: Array.from({ length: GIF_FRAMES }, (_, n) => `gif/${n}.png`),
});

/** Day `n` of the week: a bar every day shares, half see-through, over a name that changes. */
const weekdayFrame = (n: number) =>
  painted(80, 40, (x, y) => {
    if (y >= 30 && y < 34 && x >= 10 && x < 70) return [240, 240, 240, 160];
    const name = y >= 8 && y < 24 && x >= 12 && x < 30 + n * 5 && (x + y + n) % 3 !== 0;
    return name ? [255, 176, 0, 255] : CLEAR;
  });

const weekday = (source = 'Weekday'): Element => ({
  kind: 'sprite',
  id: 'weekday',
  source,
  x: 90,
  y: 60,
  images: Array.from({ length: 7 }, (_, n) => `weekday/${n}.png`),
  format: 'rgb565a',
});

/** A 100 × 100 picture lit only in its middle, with see-through margins around it. */
const badgePicture = painted(100, 100, (x, y) =>
  x >= 30 && x < 70 && y >= 40 && y < 60 ? [90, 200, 255, 200] : CLEAR
);

const badge = (align?: Align): Element => ({
  kind: 'image',
  id: 'badge',
  image: 'badge.png',
  x: 140,
  y: 220,
  format: 'rgb565a',
  ...(align === undefined ? {} : { align }),
});

const PICTURES = new Map<string, RgbaImage>([
  ...Array.from({ length: 10 }, (_, n): [string, RgbaImage] => [`dot/${n}.png`, dotDigit(n)]),
  ...Array.from({ length: GIF_FRAMES }, (_, n): [string, RgbaImage] => [
    `gif/${n}.png`,
    gifFrame(n),
  ]),
  ...Array.from({ length: 7 }, (_, n): [string, RgbaImage] => [
    `weekday/${n}.png`,
    weekdayFrame(n),
  ]),
  ['badge.png', badgePicture],
  ['empty.png', painted(1, 1, () => CLEAR)],
]);

const assets = (path: string) => PICTURES.get(path) ?? blank.assets.get(path)!;

/** The blank face (a black background and the AOD) with `elements` added on top. */
const faceWith = (...elements: Element[]): Project => ({
  ...blank.project,
  style: [...blank.project.style, ...elements],
});

const styleOf = (bytes: Uint8Array) => styles(parse(bytes))[0]!;

/**
 * `project` compiled with the optimizer and without it, after checking both draw the same pixels in
 * every scene of `SCENES`.
 */
function compiledBothWays(project: Project): {
  on: StyleEntry;
  off: StyleEntry;
  bytes: Uint8Array;
} {
  const on = compile(project, assets, skeleton).bytes;
  const off = compile(project, assets, skeleton, { optimize: false }).bytes;
  for (const scene of SCENES) {
    const optimized = render(parse(on), scene).rgb565;
    const plain = render(parse(off), scene).rgb565;
    expect(optimized.filter((c, i) => c !== plain[i])).toHaveLength(0);
  }
  return { on: styleOf(on), off: styleOf(off), bytes: on };
}

const framesOf = (style: StyleEntry, id: number) => {
  const w = style.widgets[id]!;
  return 'frames' in w ? w.frames.map((f) => style.images[f]!) : [];
};

describe('optimizing pictures', () => {
  it('store dot digits as Indexed8, which draws their two colours exactly in a third of the bytes', () => {
    const { on, off } = compiledBothWays(faceWith(...dotTime()));
    const digits = [1, 2, 3, 4];
    for (const i of digits)
      expect(new Set(framesOf(on, i).map((r) => r.format))).toEqual(
        new Set([ImageFormat.Indexed8])
      );
    expect(pictureMemory(on)).toBeLessThan(pictureMemory(off) / 2);
  });

  it('store a background of few colours as Indexed8', () => {
    const { on } = compiledBothWays(faceWith(...dotTime()));
    const [background] = on.widgets;
    expect(background?.type === WidgetType.Static && on.images[background.image]!.format).toBe(
      ImageFormat.Indexed8
    );
  });

  it('move what every GIF frame shares into the background and keep only the moving part', () => {
    const { on, off } = compiledBothWays(faceWith(gif()));
    const animation = on.widgets[1]!;
    expect(animation.type === WidgetType.Animation && [animation.x, animation.y]).toEqual([
      100, 300,
    ]);
    expect(new Set(framesOf(on, 1).map((r) => `${r.width}x${r.height}`))).toEqual(
      new Set(['41x20'])
    );
    expect(pictureMemory(on)).toBeLessThan(pictureMemory(off) / 3);
  });

  it('move the bar every weekday shares, blended as the band blends it, and trim the names', () => {
    const { on } = compiledBothWays(faceWith(weekday()));
    const sprite = on.widgets[1]!;
    expect(sprite.type === WidgetType.Sprite && [sprite.x, sprite.y]).toEqual([102, 68]);
    expect(framesOf(on, 1).map((r) => [r.width, r.height])).toEqual(
      Array.from({ length: 7 }, () => [48, 16])
    );
  });

  it('keep the shared pixels of a Sprite that may draw no frame, but trim it', () => {
    const { on } = compiledBothWays(faceWith(weekday('Battery')));
    expect(framesOf(on, 1).map((r) => [r.width, r.height])).toEqual(
      Array.from({ length: 7 }, () => [60, 26])
    );
  });

  it('store few-colour art with partial alpha as Indexed8', () => {
    const { on } = compiledBothWays(faceWith(weekday('Battery')));
    expect(new Set(framesOf(on, 1).map((r) => r.format))).toEqual(new Set([ImageFormat.Indexed8]));
  });

  it('give every frame of a widget one size, even an empty one', () => {
    const hourTens: Element = {
      kind: 'digit',
      id: 'hour-tens',
      source: 'HourTens',
      x: 20,
      y: 40,
      images: ['empty.png', 'dot/1.png', 'dot/2.png'],
      format: 'rgb565a',
    };
    const { on, off } = compiledBothWays(faceWith(hourTens));
    for (const style of [on, off])
      expect(new Set(framesOf(style, 1).map((r) => `${r.width}x${r.height}`)).size).toBe(1);
  });

  it('trim the see-through margins of a still picture over a changing one', () => {
    const { on } = compiledBothWays(faceWith(weekday(), badge()));
    const picture = on.widgets[2]!;
    if (picture.type !== WidgetType.Static) throw new Error('not a Static');
    const raster = on.images[picture.image]!;
    expect([picture.x, picture.y, raster.width, raster.height]).toEqual([170, 260, 40, 20]);
  });

  it('leave whole a picture placed against its width and a Sprite something aligns against', () => {
    const centred = compiledBothWays(faceWith(weekday(), badge('center'))).on;
    const picture = centred.widgets[2]!;
    expect(picture.type === WidgetType.Static && centred.images[picture.image]!.width).toBe(100);
    const against = faceWith(weekday(), badge({ code: 1, target: 1 }));
    expect(framesOf(compiledBothWays(against).on, 1).map((r) => r.width)).toEqual(
      Array.from({ length: 7 }, () => 80)
    );
  });

  it('leave the AOD byte for byte, and a face that adds nothing untouched', () => {
    const { bytes } = compiledBothWays(faceWith(gif(), weekday(), ...dotTime()));
    const before = compile(blank.project, assets, skeleton, { optimize: false }).bytes;
    expect(serializeEntry(aod(parse(bytes))!)).toEqual(serializeEntry(aod(parse(before))!));
    expect(compile(blank.project, assets, skeleton).bytes).toEqual(before);
  });
});
