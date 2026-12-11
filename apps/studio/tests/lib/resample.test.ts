import type { RgbaImage } from '@fit3/format';
import { describe, expect, test } from 'vitest';

import { fittedSize, looksLikePixelArt, resampled } from '@/lib/resample';

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR = [0, 0, 0, 0];

function picture(width: number, row: readonly (readonly number[])[]): RgbaImage {
  return { width, height: row.length / width, data: new Uint8ClampedArray(row.flat()) };
}

function filled(width: number, height: number, rgba: readonly number[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

const PANEL = { width: 256, height: 402 };

const pixels = (image: RgbaImage) =>
  Array.from({ length: image.width * image.height }, (_, i) => [
    ...image.data.subarray(i * 4, i * 4 + 4),
  ]);

describe('resampling', () => {
  test('sharp pixels copy each source pixel into whole blocks', () => {
    const doubled = resampled(picture(2, [RED, BLUE, BLUE, RED]), 4, 4, 'sharp');
    expect(doubled).toMatchObject({ width: 4, height: 4 });
    expect(pixels(doubled).slice(0, 8)).toEqual([RED, RED, BLUE, BLUE, RED, RED, BLUE, BLUE]);
    expect(pixels(doubled).slice(8)).toEqual([BLUE, BLUE, RED, RED, BLUE, BLUE, RED, RED]);
  });

  test('sharp pixels shrink by taking the pixel under each centre', () => {
    const halved = resampled(picture(4, [RED, BLUE, RED, BLUE]), 2, 1, 'sharp');
    expect(pixels(halved)).toEqual([BLUE, BLUE]);
  });

  test('smooth shrinking averages the area each pixel covers', () => {
    const halved = resampled(picture(2, [RED, BLUE]), 1, 1, 'smooth');
    expect(pixels(halved)).toEqual([[128, 0, 128, 255]]);
  });

  test('smooth shrinking averages every pixel a new pixel covers, in both directions', () => {
    const square = picture(2, [
      [0, 0, 0, 255],
      [100, 0, 0, 255],
      [0, 200, 0, 255],
      [0, 0, 40, 255],
    ]);
    expect(pixels(resampled(square, 1, 1, 'smooth'))).toEqual([[25, 50, 10, 255]]);
  });

  test('smooth shrinking keeps a flat colour flat at a ratio that is not whole', () => {
    const out = resampled(filled(758, 758, [30, 144, 255, 255]), 256, 256, 'smooth');
    expect(new Set(pixels(out).map(String))).toEqual(new Set(['30,144,255,255']));
  });

  test('smooth shrinking leaves no dark fringe where it averages in transparency', () => {
    const halved = resampled(picture(2, [RED, CLEAR]), 1, 1, 'smooth');
    expect(pixels(halved)).toEqual([[255, 0, 0, 128]]);
  });

  test('smooth growing blends neighbours bilinearly and keeps the edges', () => {
    const grown = resampled(picture(2, [RED, BLUE]), 4, 1, 'smooth');
    expect(pixels(grown)).toEqual([RED, [191, 0, 64, 255], [64, 0, 191, 255], BLUE]);
  });

  test('pictures scaled by whole factors or drawn in few colours look like pixel art', () => {
    const gradient = picture(
      32,
      Array.from({ length: 32 }, (_, i) => [i * 8, 0, 0, 255])
    );
    expect(looksLikePixelArt([gradient], { x: 2, y: 2 })).toBe(true);
    expect(looksLikePixelArt([gradient], { x: 0.5, y: 1 })).toBe(true);
    expect(looksLikePixelArt([gradient], { x: 1.5, y: 1.5 })).toBe(false);
    expect(looksLikePixelArt([picture(2, [RED, BLUE])], { x: 1.5, y: 1.5 })).toBe(true);
  });
});

describe('fittedSize', () => {
  test('keeps a size that fits', () => {
    expect(fittedSize({ width: 251, height: 242 }, PANEL)).toEqual({ width: 251, height: 242 });
  });

  test('shrinks a square to the panel width', () => {
    expect(fittedSize({ width: 758, height: 758 }, PANEL)).toEqual({ width: 256, height: 256 });
  });

  test('shrinks a tall picture to the panel height, keeping its aspect ratio', () => {
    expect(fittedSize({ width: 300, height: 1206 }, PANEL)).toEqual({ width: 100, height: 402 });
  });

  test('never goes below one pixel', () => {
    expect(fittedSize({ width: 10_000, height: 2 }, PANEL)).toEqual({ width: 256, height: 1 });
  });
});
