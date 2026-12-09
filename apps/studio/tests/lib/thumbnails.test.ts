import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { describe, expect, test } from 'vitest';

import { cropToBox } from '@/lib/thumbnails';

const BYTES_PER_PIXEL = 4;

/** A panel frame whose every pixel holds its own x and y in red and green. */
function coordinateFrame(): Uint8ClampedArray {
  const frame = new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * BYTES_PER_PIXEL);
  for (let y = 0; y < PANEL_HEIGHT; y++)
    for (let x = 0; x < PANEL_WIDTH; x++)
      frame.set([x, y], (y * PANEL_WIDTH + x) * BYTES_PER_PIXEL);
  return frame;
}

const pixelAt = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => [
  ...rgba.subarray((y * width + x) * BYTES_PER_PIXEL, (y * width + x) * BYTES_PER_PIXEL + 2),
];

describe('cropToBox', () => {
  test('cuts the inclusive box out of the panel', () => {
    const crop = cropToBox(coordinateFrame(), { x1: 10, y1: 20, x2: 13, y2: 22 });
    expect(crop && [crop.width, crop.height]).toEqual([4, 3]);
    expect(crop && pixelAt(crop.rgba, crop.width, 3, 2)).toEqual([13, 22]);
  });

  test('clips a box that leaves the panel, and drops one entirely off it', () => {
    const crop = cropToBox(coordinateFrame(), { x1: 250, y1: -3, x2: 260, y2: 1 });
    expect(crop && [crop.width, crop.height]).toEqual([6, 2]);
    expect(crop && pixelAt(crop.rgba, crop.width, 5, 1)).toEqual([255, 1]);
    expect(cropToBox(coordinateFrame(), { x1: 300, y1: 0, x2: 310, y2: 5 })).toBeNull();
  });
});
