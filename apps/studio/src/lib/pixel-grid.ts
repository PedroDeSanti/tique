/**
 * The pixel grid's look, after Photoshop's: shown above {@link GRID_MIN_SCALE}, and each line
 * lightens a dark pixel and darkens a light one, so it reads evenly over any picture.
 *
 * @module
 */

/** The grid shows strictly above this zoom, in screen pixels per panel pixel, as in Photoshop. */
export const GRID_MIN_SCALE = 5;

/** Whether the pixel grid shows at `scale` screen pixels per panel pixel. */
export const showsGridAt = (scale: number) => scale > GRID_MIN_SCALE;

/** How far a line moves its pixel toward white or black. */
const STRENGTH = 0.25;

/** How much of {@link STRENGTH} a darkening line uses, since white reads stronger. */
const DARKENING_SCALE = 0.64;

/** The line is all white at or below the first luma and all black at or above the second. */
const FADE_LUMA = [0.35, 0.75] as const;

/** The black share is kept to this many steps, so neighbouring pixels share a line colour. */
export const GRID_SHADE_STEPS = 8;

const smoothstep = (x: number) => x * x * (3 - 2 * x);

/**
 * The shade of the grid line over a pixel of 8-bit `red`, `green` and `blue`: 0 for a white line,
 * {@link GRID_SHADE_STEPS} for a black one, smoothly between across the mid-tones.
 */
export function gridShade(red: number, green: number, blue: number): number {
  const luma = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  const fade = Math.min(1, Math.max(0, (luma - FADE_LUMA[0]) / (FADE_LUMA[1] - FADE_LUMA[0])));
  return Math.round(smoothstep(fade) * GRID_SHADE_STEPS);
}

function shadeColour(shade: number): string {
  const blackShare = shade / GRID_SHADE_STEPS;
  const white = STRENGTH * (1 - blackShare);
  const black = STRENGTH * DARKENING_SCALE * blackShare;
  const coverage = white + black;
  const grey = Math.round((white / coverage) * 255);
  return `rgb(${grey} ${grey} ${grey} / ${coverage.toFixed(3)})`;
}

/** The line colour of each shade, a white or black layer over the pixel as one translucent grey. */
export const GRID_LINE_COLOURS: readonly string[] = Array.from(
  { length: GRID_SHADE_STEPS + 1 },
  (_, shade) => shadeColour(shade)
);
