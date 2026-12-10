/**
 * The Galaxy Fit3 (SM-R390) body around the 256 × 402 panel, to scale, in panel pixels.
 *
 * The body's outline is fitted by eye on a photo of the watch lying on a table without its strap,
 * rectified by the lit panel's straight edges: 34 px of margin at the sides and on top, 60 below.
 * That front view comes out a little smaller than the official 28.8 × 42.9 mm, whose widest edge
 * sits lower on the rounded sides; the viewer draws what the front shows. Samsung publishes no
 * radius, so the corners come from the photos too.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

/** The margins from the panel's edges to the body's outer edge, fitted on the strapless photo. */
const BODY_MARGIN = { side: 34, top: 34, bottom: 60 } as const;

/** The radius of the body's outer corners, fitted by eye on the strapless photo with the margins. */
const BODY_RADIUS = 60;

/** The radius of the panel's lit area's rounded corners: three corners on both photos fit 35 px. */
const PANEL_CORNER_RADIUS = 35;

/** How wide the metal frame is around the glass: about 0.6 mm at the panel's 302 ppi. */
export const FRAME_WIDTH = 7;

/** The panel's top-left corner in the body. */
export const PANEL_ORIGIN = { x: BODY_MARGIN.side, y: BODY_MARGIN.top } as const;

/** The body's outline, the metal frame's outer edge, as the front of the watch shows it. */
export const BODY = {
  width: PANEL_WIDTH + 2 * BODY_MARGIN.side,
  height: PANEL_HEIGHT + BODY_MARGIN.top + BODY_MARGIN.bottom,
  radius: BODY_RADIUS,
} as const;

/** The black glass inside the frame, which the panel lights near its middle. */
export const GLASS = {
  width: BODY.width - 2 * FRAME_WIDTH,
  height: BODY.height - 2 * FRAME_WIDTH,
  radius: BODY_RADIUS - FRAME_WIDTH,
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
