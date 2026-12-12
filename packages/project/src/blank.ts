// A blank face: a skeleton emptied down to a background of one colour, and that background's
// picture, plain or blended from top to bottom.
import { PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '../../format/src/index.ts';
import type { Decompiled } from './decompile.ts';
import { picturesOf, type Project } from './schema.ts';

/** A colour's red, green and blue channels, 0–255. */
export type Rgb = readonly [number, number, number];

/** The alpha of a pixel that hides what is under it. */
export const OPAQUE = 255;

const BYTES_PER_PIXEL = 4;

/** A `#rrggbb` colour's red, green and blue channels. */
export function channelsOf(hex: string): Rgb {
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

/**
 * A panel-sized picture going from colour `top` on the first row to `bottom` on the last, both
 * `#rrggbb`; one colour when they are the same.
 */
export function filledPanel(top: string, bottom = top): RgbaImage {
  const from = channelsOf(top);
  const to = channelsOf(bottom);
  const data = new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * BYTES_PER_PIXEL);
  const lastRow = PANEL_HEIGHT - 1;
  for (let row = 0; row < PANEL_HEIGHT; row++) {
    const pixel = [...blend(from, to, row / lastRow), OPAQUE];
    for (let column = 0; column < PANEL_WIDTH; column++)
      data.set(pixel, (row * PANEL_WIDTH + column) * BYTES_PER_PIXEL);
  }
  return { width: PANEL_WIDTH, height: PANEL_HEIGHT, data };
}

const BACKGROUND = 'background.png';
const BLACK = '#000000';

/**
 * `skeleton` decompiled, made blank: of its style only the bottom picture, plain black, and the
 * always-on display as it is, since the band will not take one without its widgets. No thumbnail,
 * so the compiler renders one. Throws when the style does not start with a picture.
 */
export function blankFace({ project, assets }: Decompiled): Decompiled {
  const [background] = project.style;
  if (background?.kind !== 'image')
    throw new Error(`the skeleton of ${project.name} does not start with a picture`);
  const { preview: _renderedByTheCompiler, ...withoutPreview } = project;
  const blank: Project = {
    ...withoutPreview,
    style: [{ ...background, id: 'background', image: BACKGROUND }],
  };
  const aodPictures = blank.aod.flatMap(picturesOf).flatMap((path): [string, RgbaImage][] => {
    const picture = assets.get(path);
    return picture ? [[path, picture]] : [];
  });
  return { project: blank, assets: new Map([[BACKGROUND, filledPanel(BLACK)], ...aodPictures]) };
}
