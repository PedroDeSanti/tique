/**
 * Ordered dithering towards the band's 16-bit colour (RGB565), so a smooth gradient does not
 * break into bands of one colour each.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';

/** The 4×4 Bayer matrix, its thresholds 0–15 in row order. */
const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The highest level of the red, green and blue channels in RGB565. */
const LEVELS = [31, 63, 31];

/** `value` (0–255) moved to one of the channel's `levels`, up or down as `threshold` (0–1) says. */
function ditheredChannel(value: number, levels: number, threshold: number): number {
  const scaled = (value * levels) / 255;
  const below = Math.floor(scaled);
  const level = scaled - below > threshold ? below + 1 : below;
  return Math.round((level * 255) / levels);
}

/**
 * `image` with every colour channel on an exact RGB565 level, picked by an ordered 4×4 Bayer
 * dither so that, seen from afar, each pixel keeps its colour. Alpha is kept.
 */
export function ditheredToRgb565({ width, height, data }: RgbaImage): RgbaImage {
  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const threshold = ((BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16;
      const at = (y * width + x) * 4;
      LEVELS.forEach((levels, channel) => {
        out[at + channel] = ditheredChannel(data[at + channel] ?? 0, levels, threshold);
      });
    }
  return { width, height, data: out };
}
