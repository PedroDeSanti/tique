/**
 * The Galaxy Fit3 (SM-R390) body around the 256 × 402 panel, to scale, in panel pixels.
 *
 * Samsung's specifications give a 1.6" 256 × 402 AMOLED: √(256² + 402²) = 476.6 px over 1.6" is
 * 297.9 ppi, 0.0853 mm per pixel. The margins from the lit panel to the body's edge come from a
 * photo of the watch lying on a table without its strap, rectified by the panel's straight edges:
 * about 39 px at each side, 37 above and 64 below, so the sides and the top are nearly equal and
 * the bottom is wider. The 101 px above and below together match the official 42.9 mm height; the
 * sides come out about 3 px narrower than the official 28.8 mm width, which likely counts the side
 * button. The corner radii and the metal frame's width, which Samsung does not publish, come from
 * the photos too.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

const MM_PER_INCH = 25.4;
const DIAGONAL_INCHES = 1.6;
const BODY_CORNER_RADIUS_MM = 4.4;
const FRAME_WIDTH_MM = 0.6;

/** The margins from the panel's edges to the body's outer edge, measured on the strapless photo. */
const BODY_MARGIN = { side: 39, top: 37, bottom: 64 } as const;

/** Pixels per inch of the panel. */
export const PANEL_PPI = Math.hypot(PANEL_WIDTH, PANEL_HEIGHT) / DIAGONAL_INCHES;

const pixels = (mm: number) => Math.round((mm * PANEL_PPI) / MM_PER_INCH);

/** How wide the metal frame is around the glass. */
export const FRAME_WIDTH = pixels(FRAME_WIDTH_MM);

/** How far the panel's edges are from the glass's, in whole pixels so that the panel stays sharp. */
export const PANEL_INSET = {
  x: BODY_MARGIN.side - FRAME_WIDTH,
  top: BODY_MARGIN.top - FRAME_WIDTH,
  bottom: BODY_MARGIN.bottom - FRAME_WIDTH,
} as const;

/** The black glass inside the frame, which the panel lights near its middle. */
export const GLASS = {
  width: PANEL_WIDTH + 2 * PANEL_INSET.x,
  height: PANEL_HEIGHT + PANEL_INSET.top + PANEL_INSET.bottom,
  radius: pixels(BODY_CORNER_RADIUS_MM - FRAME_WIDTH_MM),
} as const;

/** The body's outline, the metal frame's outer edge, within a pixel of its true size. */
export const BODY = {
  width: GLASS.width + 2 * FRAME_WIDTH,
  height: GLASS.height + 2 * FRAME_WIDTH,
  radius: pixels(BODY_CORNER_RADIUS_MM),
} as const;

/**
 * The radius of the panel's lit area's rounded corners, measured on both photos: three corners fit
 * 35 to 35.5 px. Stock full-bleed backgrounds blank a smaller corner, about 25 px, as a bleed.
 */
const PANEL_CORNER_RADIUS = 35;

const cornerCut = (row: number) =>
  Math.round(
    PANEL_CORNER_RADIUS -
      Math.sqrt(PANEL_CORNER_RADIUS ** 2 - (PANEL_CORNER_RADIUS - row - 0.5) ** 2)
  );

/** How many pixels the rounded corners hide at each end of a row, counting rows from the edge. */
export const PANEL_CORNER: readonly number[] = Array.from(
  { length: PANEL_CORNER_RADIUS },
  (_, row) => cornerCut(row)
).filter((cut) => cut > 0);
