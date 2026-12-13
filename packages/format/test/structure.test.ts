import { describe, expect, it } from 'vitest';
import {
  addWidget,
  animation,
  appendImages,
  dataSourceId,
  dataSourceName,
  decodeRaster,
  encodeRaster,
  ImageFormat,
  isTimeSeparator,
  keepStyles,
  pair,
  parse,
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
  type PreviewEntry,
  type RgbaImage,
} from '../src/index.ts';
import { readFace } from './corpus.ts';

const solid = (w: number, h: number, rgba: number[]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width: w, height: h, data };
};
const face = (id: string) => parse(readFace(`SM-R390_${id}_256x402.bin`));
const errors = (f: Face) => validate(serialize(f)).filter((i) => i.severity === 'error');
const roundTrips = (f: Face) => {
  const bytes = serialize(f);
  expect(serialize(parse(bytes))).toEqual(bytes);
  return parse(bytes);
};

describe('removeWidget', () => {
  it('cuts a record and renumbers the later global indices', () => {
    const f = face('00069');
    const s = styles(f)[0]!;
    const types = s.widgets.map((w) => w.type);
    removeWidget(s, 7); // the steps Arc
    expect(s.widgets.map((w) => w.type)).toEqual(types.toSpliced(7, 1));
    expect(s.widgets.map((w) => w.globalIndex)).toEqual(s.widgets.map((_, i) => i));
    expect(errors(f)).toEqual([]);
    expect(styles(roundTrips(f))[0]!.widgets).toHaveLength(types.length - 1);
  });

  it('drops the images only the removed widget used and remaps the rest', () => {
    const f = face('00049');
    const s = styles(f)[0]!;
    const before = s.widgets.map((w) =>
      'frames' in w ? w.frames.map((i) => s.images[i]) : 'image' in w ? [s.images[w.image]] : []
    );
    removeWidget(s, 7); // the weather Sprite: 24 frames of its own
    expect(s.images).toHaveLength(11);
    const after = s.widgets.map((w) =>
      'frames' in w ? w.frames.map((i) => s.images[i]) : 'image' in w ? [s.images[w.image]] : []
    );
    expect(after).toEqual(before.toSpliced(7, 1));
    expect(errors(f)).toEqual([]);
    roundTrips(f);
  });

  it('refuses to remove a record a later one is aligned to', () => {
    const s = styles(face('00049'))[0]!; // every record aligns to the background (index 0)
    expect(() => removeWidget(s, 0)).toThrow('aligned to widget 0');
  });
});

describe('keepStyles', () => {
  it('keeps style0 byte-for-byte and points setting and preview at one style', () => {
    const f = face('00069');
    const style0 = serializeEntry(styles(f)[0]!);
    keepStyles(f, 1);
    expect(styles(f)).toHaveLength(1);
    expect(serializeEntry(styles(f)[0]!)).toEqual(style0);
    expect(setting(f)!.styleCount).toBe(1);
    expect(f.entries.find((e) => e.kind === 'preview')).toMatchObject({ frames: [{}] });
    expect(errors(f)).toEqual([]);
    expect(() => keepStyles(f, 2)).toThrow('cannot keep 2 of 1');
    roundTrips(f);
  });
});

describe('building widgets', () => {
  it('appends a Pair and an Animation with their own images, on top', () => {
    const f = face('00069');
    setFaceId(f, 201);
    const s = styles(f)[0]!;
    const n = s.widgets.length;
    const at = addWidget(
      s,
      pair({ source: 41, x: 20, y: 30, width: 40, height: 20, color: 0xff46ff7a, font: 2 })
    );
    const first = appendImages(
      s,
      [0, 1, 2].map((i) => encodeRaster(solid(8, 8, [i * 90, 255, 0, 255]), ImageFormat.Indexed8))
    );
    addWidget(s, animation({ x: 5, y: 6, periodMs: 83, frames: [first, first + 1, first + 2] }));
    expect(at).toBe(n);
    expect(errors(f)).toEqual([]);

    const back = styles(roundTrips(f))[0]!;
    const [p, a] = back.widgets.slice(n);
    expect(p).toMatchObject({
      type: WidgetType.Pair,
      globalIndex: n,
      source: 41,
      color: 0xff46ff7a,
      font: 2,
      alignCode: 0,
      alignTarget: 0xffff,
      dictionaryBase: 0xffff,
    });
    expect(p!.raw).toHaveLength(56);
    expect(a).toMatchObject({ type: WidgetType.Animation, globalIndex: n + 1, repeat: 0xff });
    expect(a!.raw).toHaveLength(0x28 + 12);
    expect(decodeRaster(back.images[first + 2]!).data.subarray(0, 4)).toEqual(
      new Uint8ClampedArray([180, 255, 0, 255])
    );
  });

  it('refuses a widget naming an image that does not exist', () => {
    const s = styles(face('00069'))[0]!;
    expect(() => addWidget(s, animation({ x: 0, y: 0, periodMs: 1, frames: [999] }))).toThrow(
      'no image 999'
    );
  });
});

describe('setPreview', () => {
  it('scales a render into a canonical 178×280 RGB565 frame', () => {
    const f = face('00069');
    setPreview(f, 1, solid(256, 402, [0, 255, 0, 255]));
    const preview = parse(serialize(f)).entries.find(
      (e): e is PreviewEntry => e.kind === 'preview'
    );
    const frame = preview!.frames[1]!;
    expect([frame.width, frame.height, frame.format]).toEqual([178, 280, ImageFormat.RGB565]);
    expect(decodeRaster(frame).data.subarray(0, 4)).toEqual(
      new Uint8ClampedArray([0, 255, 0, 255])
    );
    expect(errors(f)).toEqual([]);
  });
});

describe('data sources', () => {
  it('maps names and ids both ways', () => {
    expect(dataSourceId('Steps')).toBe(29);
    expect(dataSourceName(29)).toBe('Steps');
    expect(dataSourceName(70)).toBe('ActivityGoal4');
    expect(dataSourceName(99)).toBe('source 99');
    for (const name of ['29', 'toString', 'Pulse']) expect(dataSourceId(name)).toBeUndefined();
  });
});

describe('time separator', () => {
  const hourUnits = { x: 60, y: 100, width: 40, height: 60 };
  const minuteTens = { x: 140, y: 100, width: 40, height: 60 };

  it('is a picture between the hour and the minutes, on their row', () => {
    expect(isTimeSeparator({ x: 110, y: 110, width: 20, height: 40 }, hourUnits, minuteTens)).toBe(
      true
    );
  });

  it('is not a background, a picture on another row, nor one past the minutes', () => {
    const notColons = [
      { x: 0, y: 0, width: 256, height: 402 },
      { x: 110, y: 200, width: 20, height: 40 },
      { x: 190, y: 110, width: 20, height: 40 },
    ];
    for (const box of notColons) expect(isTimeSeparator(box, hourUnits, minuteTens)).toBe(false);
  });
});
