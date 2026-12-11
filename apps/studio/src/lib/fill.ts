/**
 * Backgrounds drawn in the browser: a whole panel of one colour, or of two blended from top to
 * bottom.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '@fit3/format';

type Rgb = readonly [number, number, number];

/** `#rrggbb`, as a colour input gives it, in its three channels. */
function channelsOf(hex: string): Rgb {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`${hex} is not a #rrggbb colour`);
  return [
    Number.parseInt(match[1] ?? '', 16),
    Number.parseInt(match[2] ?? '', 16),
    Number.parseInt(match[3] ?? '', 16),
  ];
}

const blend = (top: Rgb, bottom: Rgb, share: number): Rgb => [
  Math.round(top[0] + (bottom[0] - top[0]) * share),
  Math.round(top[1] + (bottom[1] - top[1]) * share),
  Math.round(top[2] + (bottom[2] - top[2]) * share),
];

const OPAQUE = 255;

/**
 * A panel-sized picture going from colour `top` on the first row to `bottom` on the last, both
 * `#rrggbb`; one colour when they are the same.
 */
export function filledPanel(top: string, bottom = top): RgbaImage {
  const from = channelsOf(top);
  const to = channelsOf(bottom);
  const data = new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * 4);
  const lastRow = PANEL_HEIGHT - 1;
  for (let row = 0; row < PANEL_HEIGHT; row++) {
    const pixel = [...blend(from, to, row / lastRow), OPAQUE];
    for (let column = 0; column < PANEL_WIDTH; column++)
      data.set(pixel, (row * PANEL_WIDTH + column) * 4);
  }
  return { width: PANEL_WIDTH, height: PANEL_HEIGHT, data };
}
