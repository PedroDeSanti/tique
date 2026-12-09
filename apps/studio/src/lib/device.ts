/**
 * The Galaxy Fit3 (SM-R390) body around the 256 × 402 panel, to scale, in panel pixels.
 *
 * Samsung's specifications give a 1.6" 256 × 402 AMOLED: √(256² + 402²) = 476.6 px over 1.6" is
 * 297.9 ppi, 0.0853 mm per pixel. The body's outline is fitted by eye on a photo of the watch lying
 * on a table without its strap, rectified by the lit panel's straight edges: 34 px of margin at
 * the sides and on top, 60 below. That front view comes out a little smaller than the official
 * 28.8 × 42.9 mm, whose widest edge sits lower on the rounded sides; the viewer draws what the
 * front shows. The metal frame's width and the panel's corner radius, which Samsung does not
 * publish, come from the photos too.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

const MM_PER_INCH = 25.4;
const DIAGONAL_INCHES = 1.6;
const FRAME_WIDTH_MM = 0.6;

/** The margins from the panel's edges to the body's outer edge, fitted on the strapless photo. */
const BODY_MARGIN = { side: 34, top: 34, bottom: 60 } as const;

/**
 * The radius of the panel's lit area's rounded corners, measured on both photos: three corners fit
 * 35 to 35.5 px. Stock full-bleed backgrounds blank a smaller corner, about 25 px, as a bleed.
 */
const PANEL_CORNER_RADIUS = 35;

/**
 * The radius of the body's outer corners: concentric with the panel's corners across the top
 * margin, which also follows the strapless photo's corners better than the 60 px fitted by eye.
 */
const BODY_RADIUS = PANEL_CORNER_RADIUS + BODY_MARGIN.top;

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
  radius: BODY_RADIUS - FRAME_WIDTH,
} as const;

/** The body's outline, the metal frame's outer edge, as the front of the watch shows it. */
export const BODY = {
  width: GLASS.width + 2 * FRAME_WIDTH,
  height: GLASS.height + 2 * FRAME_WIDTH,
  radius: BODY_RADIUS,
} as const;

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
