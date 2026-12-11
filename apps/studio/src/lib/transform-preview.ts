/**
 * The cheap preview of a resize being dragged: the selection's pixels stretched over the face
 * drawn without it, before the pictures are resampled.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

import { boxSize } from './layers.ts';
import type { Resize } from './resize.ts';

const PANEL_CHANNELS = 4;

const differsAt = (a: Uint8ClampedArray, b: Uint8ClampedArray, at: number) =>
  a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2];

const sourceOf = (offset: number, length: number, sourceLength: number) =>
  Math.floor(((offset + 0.5) * sourceLength) / length);

const isOnPanel = (x: number, y: number) => x >= 0 && y >= 0 && x < PANEL_WIDTH && y < PANEL_HEIGHT;

/**
 * A cheap preview of `resize` on the panel's RGBA pixels: `shown` is the face, `without` the face
 * drawn without the selection, and the selection is the pixels where they differ, stretched from
 * `resize.from` to `resize.to` by nearest neighbour over `without`.
 */
export function transformedPixels(
  shown: Uint8ClampedArray,
  without: Uint8ClampedArray,
  { from, to }: Resize
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(without);
  const before = boxSize(from);
  const after = boxSize(to);
  for (let y = Math.max(0, to.y1); y <= Math.min(PANEL_HEIGHT - 1, to.y2); y++) {
    const sourceY = from.y1 + sourceOf(y - to.y1, after.height, before.height);
    for (let x = Math.max(0, to.x1); x <= Math.min(PANEL_WIDTH - 1, to.x2); x++) {
      const sourceX = from.x1 + sourceOf(x - to.x1, after.width, before.width);
      const at = (sourceY * PANEL_WIDTH + sourceX) * PANEL_CHANNELS;
      if (isOnPanel(sourceX, sourceY) && differsAt(shown, without, at))
        out.set(shown.subarray(at, at + PANEL_CHANNELS), (y * PANEL_WIDTH + x) * PANEL_CHANNELS);
    }
  }
  return out;
}
