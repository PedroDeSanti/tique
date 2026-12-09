/**
 * The Galaxy Fit3 (SM-R390) body around the 256 × 402 panel, to scale, in panel pixels.
 *
 * Source: Samsung's SM-R390 specifications, a 28.8 × 42.9 mm body (10.0 mm deep) around a 1.6"
 * 256 × 402 AMOLED. The diagonal is √(256² + 402²) = 476.6 px over 1.6", so 297.9 ppi and
 * 0.0853 mm per pixel: the active area is 21.8 × 34.3 mm, which leaves 3.5 mm of frame and black
 * glass at each side and 8.6 mm above and below together.
 *
 * Calibrated against a photo of the watch showing a bright full-screen face (1.10 photo pixels per
 * panel pixel): the body measures about 335 × 491 panel pixels around the 256 × 402 active area,
 * within the photo's perspective of the official size, with 39 px of margin at the sides. The
 * margin below the panel is about 1.55 times the margin above it, more than perspective explains
 * (the far end of the panel is only 1 % narrower), so the panel sits higher in the glass. The
 * photo also gives the corner radii and the metal frame's width, which Samsung does not publish.
 *
 * A second photo, of the watch lying on a table without its strap and rectified by the lit
 * panel's edges, gives the vertical margins outright: 37 px above the panel and 64 below, 101 in
 * all as the official height says, and the panel's own rounded corners.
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

/** The share of the vertical margin that is above the panel, measured on the strapless photo. */
const MARGIN_ABOVE_SHARE = 37.2 / 101;

/** Pixels per inch of the panel. */
export const PANEL_PPI = Math.hypot(PANEL_WIDTH, PANEL_HEIGHT) / DIAGONAL_INCHES;

const pixels = (mm: number) => Math.round((mm * PANEL_PPI) / MM_PER_INCH);

/** How wide the metal frame is around the glass. */
export const FRAME_WIDTH = pixels(FRAME_WIDTH_MM);

const verticalMargin = pixels(BODY_HEIGHT_MM) - PANEL_HEIGHT;
const marginAbove = Math.round(verticalMargin * MARGIN_ABOVE_SHARE);

/** How far the panel's edges are from the glass's, in whole pixels so that the panel stays sharp. */
export const PANEL_INSET = {
  x: Math.round((pixels(BODY_WIDTH_MM) - PANEL_WIDTH) / 2) - FRAME_WIDTH,
  top: marginAbove - FRAME_WIDTH,
  bottom: verticalMargin - marginAbove - FRAME_WIDTH,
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
