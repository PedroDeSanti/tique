import { describe, expect, it } from 'vitest';
import {
  crc16,
  decodeRaster,
  encodeRaster,
  ImageFormat,
  parse,
  type RgbaImage,
} from '../src/index.ts';
import { corpusFiles, readFace } from './corpus.ts';

const FORMATS = [ImageFormat.RGB565, ImageFormat.RGB565A, ImageFormat.Indexed8];

function gradient(w: number, h: number, alpha = (_x: number, _y: number) => 255): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      data.set(
        [(x * 255) / w, (y * 255) / h, ((x + y) * 127) / (w + h), alpha(x, y)],
        (y * w + x) * 4
      );
    }
  }
  return { width: w, height: h, data };
}

const visible = (d: Uint8ClampedArray) => d.map((v, i, a) => (a[i - (i % 4) + 3] ? v : 0));

describe('crc16', () => {
  it('matches the CRC-16/CCITT-FALSE check value', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });
});

describe('codecs', () => {
  it.each(FORMATS)('format 0x%s: decode∘encode is stable after one pass', (format) => {
    const once = decodeRaster(
      encodeRaster(
        gradient(37, 23, (x) => (x % 3 ? 255 : 0)),
        format
      )
    );
    const twice = decodeRaster(encodeRaster(once, format));
    expect(twice.data).toEqual(once.data);
  });

  it('RGB565 keeps 8-bit colour within 565 precision', () => {
    const src = gradient(64, 64);
    const out = decodeRaster(encodeRaster(src, ImageFormat.RGB565)).data;
    for (let i = 0; i < src.data.length; i += 4) {
      expect(Math.abs(out[i]! - src.data[i]!)).toBeLessThanOrEqual(4);
      expect(Math.abs(out[i + 1]! - src.data[i + 1]!)).toBeLessThanOrEqual(2);
    }
  });

  it('RGB565+A keeps alpha exactly', () => {
    const src = gradient(16, 16, (x, y) => (x * 16 + y) & 0xff);
    const out = decodeRaster(encodeRaster(src, ImageFormat.RGB565A)).data;
    for (let i = 3; i < src.data.length; i += 4) expect(out[i]).toBe(src.data[i]);
  });

  it('Indexed8 is lossless at ≤256 colours, transparency included', () => {
    const src = gradient(16, 16, (x) => (x < 4 ? 0 : 255));
    for (let i = 0; i < src.data.length; i += 4)
      if (src.data[i + 3] === 0) src.data.fill(0, i, i + 4);
    const r = encodeRaster(src, ImageFormat.Indexed8);
    expect(r.data.length).toBe(1024 + 256);
    expect(decodeRaster(r).data).toEqual(src.data);
  });

  it('Indexed8 median cut approximates a many-colour image', () => {
    const src = gradient(256, 200);
    const out = decodeRaster(encodeRaster(src, ImageFormat.Indexed8)).data;
    let err = 0;
    for (let i = 0; i < src.data.length; i++) err += Math.abs(out[i]! - src.data[i]!);
    expect(err / src.data.length).toBeLessThan(4);
  });

  it('Indexed8 keeps palette entry 0 clear for transparent pixels in a many-colour image', () => {
    const src = gradient(256, 200);
    // A transparent band plus near-black opaque pixels that median cut could merge with it.
    for (let i = 0; i < src.data.length; i += 4) {
      const y = Math.floor(i / 4 / 256);
      if (y < 20) src.data.fill(0, i, i + 4);
      else if (y < 40) src.data.set([1, 2, 1, 255], i);
    }
    const r = encodeRaster(src, ImageFormat.Indexed8);
    expect([...r.data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    expect(r.data.subarray(1024, 1024 + 256 * 20).every((p) => p === 0)).toBe(true);
    const out = decodeRaster(r).data;
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(i < 256 * 20 * 4 ? 0 : 255);
  });

  it('re-encodes every stock raster of one face to the identical bytes or pixels', () => {
    const [first] = corpusFiles();
    expect(first).toBeDefined();
    const face = parse(readFace(first!));
    for (const e of face.entries) {
      if (e.kind !== 'style') continue;
      for (const r of e.images) {
        const pixels = decodeRaster(r);
        const again = encodeRaster(pixels, r.format);
        // Fully transparent pixels carry no colour once re-encoded; opaque RGB565 is bit-exact.
        expect(visible(decodeRaster(again).data)).toEqual(visible(pixels.data));
        expect(r.format !== ImageFormat.RGB565 || Buffer.compare(again.data, r.data) === 0).toBe(
          true
        );
      }
    }
  });
});
