import type { RgbaImage } from '@fit3/format';
import { describe, expect, test } from 'vitest';

import { downscaled, fittedSize } from '@/lib/downscale';

const PANEL = { width: 256, height: 402 };

function filled(width: number, height: number, rgba: readonly number[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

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

describe('downscaled', () => {
  test('averages the pixels each new pixel covers', () => {
    const image: RgbaImage = {
      width: 2,
      height: 2,
      data: new Uint8ClampedArray([0, 0, 0, 255, 100, 0, 0, 255, 0, 200, 0, 255, 0, 0, 40, 255]),
    };
    expect([...downscaled(image, { width: 1, height: 1 }).data]).toEqual([25, 50, 10, 255]);
  });

  test('keeps a flat colour flat at a ratio that is not whole', () => {
    const out = downscaled(filled(758, 758, [30, 144, 255, 255]), { width: 256, height: 256 });
    expect(out.width).toBe(256);
    expect(new Set(out.data).size).toBeLessThanOrEqual(4);
    expect([...out.data.subarray(-4)]).toEqual([30, 144, 255, 255]);
  });

  test('takes no colour from transparent pixels', () => {
    const image: RgbaImage = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 255, 255]),
    };
    expect([...downscaled(image, { width: 1, height: 1 }).data]).toEqual([0, 0, 255, 128]);
  });
});
