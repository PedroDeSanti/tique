import { describe, expect, it } from 'vitest';
import {
  decodeRaster,
  encodeRaster,
  ImageFormat,
  parse,
  replaceImage,
  serialize,
  setFaceId,
  setting,
  styles,
  validate,
  WidgetType,
  type AnimationWidget,
  type Face,
  type RgbaImage,
} from '../src/index.ts';
import { corpusFiles, readFace } from './corpus.ts';

const SKELETON = 'SM-R390_00046_256x402.bin';

function solid(w: number, h: number, rgba: [number, number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width: w, height: h, data };
}

const errors = (bytes: Uint8Array) => validate(bytes).filter((i) => i.severity === 'error');

describe('image swap', () => {
  it('replaces images with other sizes and formats and re-parses cleanly', () => {
    expect(corpusFiles()).toContain(SKELETON);
    const original = parse(readFace(SKELETON));
    const face = parse(readFace(SKELETON));
    const style = styles(face)[0]!;
    // Swap the first image (bigger, new format) and one in the middle (smaller).
    const mid = Math.floor(style.images.length / 2);
    const big = solid(256, 402, [10, 200, 30, 255]);
    const small = solid(7, 5, [255, 0, 0, 128]);
    replaceImage(style, 0, big, ImageFormat.Indexed8);
    replaceImage(style, mid, small, ImageFormat.RGB565A);
    setFaceId(face, 201);

    const bytes = serialize(face);
    expect(errors(bytes)).toEqual([]);
    const again = parse(bytes);
    expect(serialize(again)).toEqual(bytes);
    const s2 = styles(again)[0]!;
    expect(s2.images[0]!.format).toBe(ImageFormat.Indexed8);
    expect(decodeRaster(s2.images[0]!).data).toEqual(big.data);
    expect(decodeRaster(s2.images[mid]!).data.subarray(0, 4)).toEqual(
      new Uint8ClampedArray([255, 0, 0, 128])
    );
    // Every other image and every widget's image references are unchanged.
    const s0 = styles(original)[0]!;
    const untouched = (s: typeof s0) =>
      s.images.filter((_, i) => i !== 0 && i !== mid).map((r) => r.data);
    expect(untouched(s2)).toEqual(untouched(s0));
    expect(
      s2.widgets.map((w) => ('frames' in w ? w.frames : 'image' in w ? w.image : null))
    ).toEqual(s0.widgets.map((w) => ('frames' in w ? w.frames : 'image' in w ? w.image : null)));
    expect(setting(again)!.faceId).toBe('00201');
    expect(again.entries.every((e) => e.path.startsWith('./SM-R390_00201_256x402/'))).toBe(true);
  });

  it('round-trips an appended Animation widget', () => {
    const face = parse(readFace(SKELETON));
    const style = styles(face)[0]!;
    const first = style.images.length;
    for (let i = 0; i < 3; i++)
      style.images.push(encodeRaster(solid(20, 20, [i * 80, 0, 0, 255]), ImageFormat.RGB565));
    const anim: AnimationWidget = {
      type: WidgetType.Animation,
      source: 0,
      globalIndex: style.widgets.length,
      x: 10,
      y: 20,
      mode: 0,
      repeat: 0xff,
      periodMs: 100,
      frames: [first, first + 1, first + 2, first + 1],
    };
    style.widgets.push(anim);
    const bytes = serialize(face);
    expect(errors(bytes)).toEqual([]);
    const back = styles(parse(bytes))[0]!.widgets.at(-1)!;
    expect(back).toMatchObject({ ...anim, raw: expect.any(Uint8Array) });
  });
});

const fresh = () => parse(readFace(SKELETON));
const codes = (face: Face) => validate(face).map((i) => `${i.severity}:${i.code}`);

describe('validation', () => {
  it('passes a stock face with only the not-custom-ID warning', () => {
    expect(codes(fresh())).toEqual(['warning:face_id_not_custom']);
  });

  it('accepts custom IDs 201–250 quietly and rejects IDs outside 1–255', () => {
    const face = fresh();
    setFaceId(face, 230);
    expect(codes(face)).toEqual([]);
    setting(face)!.faceId = '00300';
    expect(codes(face)).toContain('error:face_id_range');
    expect(() => setFaceId(face, 0)).toThrow('not in 1–255');
  });

  it('rejects containers over 4 MiB', () => {
    const face = fresh();
    const s = styles(face)[0]!;
    s.images.push(encodeRaster(solid(1024, 1100, [1, 2, 3, 255]), ImageFormat.RGB565A));
    expect(codes(face)).toContain('error:too_large');
  });

  it('warns past 800 KiB of picture memory', () => {
    const face = fresh();
    const s = styles(face)[0]!;
    const i = s.images.push(encodeRaster(solid(400, 800, [1, 2, 3, 255]), ImageFormat.RGB565A)) - 1;
    const st = s.widgets.find((w) => w.type === WidgetType.Static)!;
    s.widgets.push({ ...st, raw: undefined, image: i, globalIndex: s.widgets.length });
    expect(codes(face)).toContain('warning:picture_memory');
  });

  it('rejects Animation tables past 255 frames and a zero period', () => {
    const face = fresh();
    const s = styles(face)[0]!;
    const anim: AnimationWidget = {
      type: WidgetType.Animation,
      source: 0,
      globalIndex: s.widgets.length,
      x: 0,
      y: 0,
      mode: 0,
      repeat: 1,
      periodMs: 0,
      frames: [0],
    };
    s.widgets.push(anim);
    expect(codes(face)).toContain('error:animation_period');
    anim.periodMs = 50;
    anim.frames = Array.from({ length: 256 }, () => 0);
    expect(codes(face)).toContain('error:serialize');
  });

  it('flags a flat Rule whose stroke crosses the top edge (boot loop)', () => {
    const face = fresh();
    const s = styles(face)[0]!;
    s.widgets.push({
      type: WidgetType.Rule,
      source: 29,
      globalIndex: s.widgets.length,
      x1: 10,
      y1: 0,
      x2: 200,
      y2: 0,
      color: 0xffffffff,
      thickness: 4,
      rounded: 0,
    });
    expect(codes(face)).toContain('error:rule_edge');
  });

  it('reports a style count mismatch and a dangling image reference', () => {
    const face = fresh();
    setting(face)!.styleCount = 9;
    const s = styles(face)[0]!;
    const st = s.widgets.find((w) => w.type === WidgetType.Static)!;
    st.image = 9999;
    const c = codes(face);
    expect(c).toContain('error:style_count');
    expect(c).toContain('error:serialize');
  });

  it('catches corrupted bytes: CRC and packing', () => {
    const bytes = readFace(SKELETON);
    bytes[bytes.length - 5]! ^= 0xff;
    const c = validate(bytes).map((i) => i.code);
    expect(c).toContain('bad_container_crc');
    expect(c).toContain('bad_entry_crc');
  });
});
