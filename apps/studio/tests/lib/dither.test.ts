import type { RgbaImage } from '@fit3/format';
import { describe, expect, test } from 'vitest';

import { ditheredToRgb565 } from '@/lib/dither';
import { filledPanel } from '@/lib/fill';

/** The most rows in a row of the picture that are identical, as a band shows. */
function longestRunOfSameRows({ width, height, data }: RgbaImage): number {
  const rowAt = (y: number) => data.subarray(y * width * 4, (y + 1) * width * 4).join();
  let longest = 1;
  let run = 1;
  for (let y = 1; y < height; y++) {
    run = rowAt(y) === rowAt(y - 1) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

const MAX_SAME_ROWS = 2;

/** What the compiler stores of a channel with `levels` levels, back in 0–255. */
const onLevel = (value: number, levels: number) =>
  Math.round((Math.round((value * levels) / 255) * 255) / levels);

const LEVELS = [31, 63, 31, 255];

/** `image` stored as RGB565 without dithering. */
const storedAsIs = (image: RgbaImage): RgbaImage => ({
  ...image,
  data: image.data.map((value, i) => onLevel(value, LEVELS[i % 4] ?? 255)),
});

describe('ditheredToRgb565', () => {
  test('leaves a gradient with no band of identical rows', () => {
    const gradient = ditheredToRgb565(filledPanel('#ff3d7f', '#1b0b5e'));
    expect(longestRunOfSameRows(gradient)).toBeLessThanOrEqual(MAX_SAME_ROWS);
  });

  test('puts every channel on an exact RGB565 level and keeps alpha', () => {
    const { data } = ditheredToRgb565(filledPanel('#000000', '#ff0000'));
    for (let at = 0; at < data.length; at += 4) {
      LEVELS.slice(0, 3).forEach((level, channel) => {
        const value = data[at + channel] ?? -1;
        if (onLevel(value, level) !== value) throw new Error(`${value} is not on a level`);
      });
      if (data[at + 3] !== 255) throw new Error('alpha changed');
    }
    expect(data.length).toBeGreaterThan(0);
  });

  test('stored without it, the same gradient bands', () => {
    const gradient = storedAsIs(filledPanel('#ff3d7f', '#1b0b5e'));
    expect(longestRunOfSameRows(gradient)).toBeGreaterThan(MAX_SAME_ROWS);
  });
});
