/**
 * How strong the pixel grid is at a zoom: hidden at low zooms and fading in, as in Photoshop.
 *
 * @module
 */

import { CRISP_MIN_SCALE } from './viewport';

/** The zoom from which the pixel grid shows, as in Photoshop; pixels are drawn crisp from there. */
export const GRID_MIN_SCALE = CRISP_MIN_SCALE;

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
