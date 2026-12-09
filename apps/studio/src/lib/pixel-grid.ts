/**
 * How strong the pixel grid is at a zoom: hidden at low zooms and fading in, as in Photoshop.
 *
 * @module
 */

/** The zoom, in screen pixels per panel pixel, from which the pixel grid shows, as in Photoshop. */
export const GRID_MIN_SCALE = 6;

/** The zoom at which the pixel grid has faded in to full strength. */
const GRID_FULL_SCALE = 12;

/** How strong the grid is on first showing, so that it fades in rather than from nothing. */
const GRID_FIRST_STRENGTH = 0.3;

const GRID_FULL_OPACITY = 0.18;

/**
 * The pixel grid's opacity at `scale` screen pixels per panel pixel: none below
 * {@link GRID_MIN_SCALE}, then fading in to full strength at {@link GRID_FULL_SCALE}.
 */
export function gridOpacity(scale: number): number {
  if (scale < GRID_MIN_SCALE) return 0;
  const progress = Math.min(1, (scale - GRID_MIN_SCALE) / (GRID_FULL_SCALE - GRID_MIN_SCALE));
  const strength = GRID_FIRST_STRENGTH + (1 - GRID_FIRST_STRENGTH) * progress;
  return GRID_FULL_OPACITY * strength;
}

/** Whether the app draws the panel's pixels itself at `scale`, instead of the browser scaling them. */
export const drawsPixelsAt = (scale: number) => scale >= GRID_MIN_SCALE;
