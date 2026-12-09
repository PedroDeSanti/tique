/**
 * The Galaxy Fit3 (SM-R390) body around the 256 × 402 panel, to scale, in panel pixels.
 *
 * Source: Samsung's SM-R390 specifications, a 28.8 × 42.9 mm body (10.0 mm deep) around a 1.6"
 * 256 × 402 AMOLED. The diagonal is √(256² + 402²) = 476.6 px over 1.6", so 297.9 ppi and
 * 0.0853 mm per pixel: the active area is 21.8 × 34.3 mm, with 3.5 mm of black glass at each side
 * and 4.3 mm above and below. A photo of the watch on a wrist agrees: its active width is 0.76 of
 * the body's, as here. The same photo gives the corner radii and the metal frame's width, which
 * Samsung does not publish.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

const MM_PER_INCH = 25.4;
const DIAGONAL_INCHES = 1.6;
const BODY_WIDTH_MM = 28.8;
const BODY_HEIGHT_MM = 42.9;
const BODY_CORNER_RADIUS_MM = 4.4;
const FRAME_WIDTH_MM = 0.6;

/** Pixels per inch of the panel. */
export const PANEL_PPI = Math.hypot(PANEL_WIDTH, PANEL_HEIGHT) / DIAGONAL_INCHES;

const pixels = (mm: number) => Math.round((mm * PANEL_PPI) / MM_PER_INCH);

/** How wide the metal frame is around the glass. */
export const FRAME_WIDTH = pixels(FRAME_WIDTH_MM);

/** How far the panel's edges are from the glass's, in whole pixels so that the panel stays sharp. */
export const PANEL_INSET = {
  x: Math.round((pixels(BODY_WIDTH_MM) - PANEL_WIDTH) / 2) - FRAME_WIDTH,
  y: Math.round((pixels(BODY_HEIGHT_MM) - PANEL_HEIGHT) / 2) - FRAME_WIDTH,
} as const;

/** The black glass inside the frame, which the panel lights in its middle. */
export const GLASS = {
  width: PANEL_WIDTH + 2 * PANEL_INSET.x,
  height: PANEL_HEIGHT + 2 * PANEL_INSET.y,
  radius: pixels(BODY_CORNER_RADIUS_MM - FRAME_WIDTH_MM),
} as const;

/** The body's outline, the metal frame's outer edge, within a pixel of its true size. */
export const BODY = {
  width: GLASS.width + 2 * FRAME_WIDTH,
  height: GLASS.height + 2 * FRAME_WIDTH,
  radius: pixels(BODY_CORNER_RADIUS_MM),
} as const;
