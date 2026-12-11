import type { RgbaImage } from '@fit3/format';
import { describe, expect, test } from 'vitest';

import { looksLikePixelArt, resampled } from '@/lib/resample';

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR = [0, 0, 0, 0];

function picture(width: number, row: readonly (readonly number[])[]): RgbaImage {
  return { width, height: row.length / width, data: new Uint8ClampedArray(row.flat()) };
}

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
