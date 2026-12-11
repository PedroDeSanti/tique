/**
 * Layer thumbnails: each widget rendered alone and cropped to the box it was drawn in, cached per
 * face, style and font pack so that the preview's frames never render them again.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH, type Face } from '@fit3/format';
import { render, type Area, type FontPack } from '@fit3/render';

import { boxAround } from './layers.ts';

/** An RGBA crop of the panel, laid out like `ImageData.data`. */
export interface Thumbnail {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

const BYTES_PER_PIXEL = 4;
const PANEL = { x1: 0, y1: 0, x2: PANEL_WIDTH - 1, y2: PANEL_HEIGHT - 1 } as const;

const NO_FONT_PACK = {};
const cache = new WeakMap<
  Face,
  WeakMap<FontPack | typeof NO_FONT_PACK, Map<string, Thumbnail | null>>
>();

function onPanel(box: Area): Area | null {
  const clipped = {
    x1: Math.max(box.x1, PANEL.x1),
    y1: Math.max(box.y1, PANEL.y1),
    x2: Math.min(box.x2, PANEL.x2),
    y2: Math.min(box.y2, PANEL.y2),
  };
  return clipped.x1 <= clipped.x2 && clipped.y1 <= clipped.y2 ? clipped : null;
}

/** The part of a panel-sized RGBA frame inside the inclusive `box`, or `null` off the panel. */
export function cropToBox(rgba: Uint8ClampedArray, box: Area): Thumbnail | null {
  const area = onPanel(box);
  if (!area) return null;
  const width = area.x2 - area.x1 + 1;
  const height = area.y2 - area.y1 + 1;
  const crop = new Uint8ClampedArray(width * height * BYTES_PER_PIXEL);
  for (let row = 0; row < height; row++) {
    const start = ((area.y1 + row) * PANEL_WIDTH + area.x1) * BYTES_PER_PIXEL;
    crop.set(rgba.subarray(start, start + width * BYTES_PER_PIXEL), row * width * BYTES_PER_PIXEL);
  }
  return { width, height, rgba: crop };
}

function renderAlone(
  face: Face,
  aod: boolean,
  fonts: FontPack | undefined,
  indices: readonly number[]
) {
  const alone = render(face, {
    aod,
    ...(fonts ? { fonts } : {}),
    visible: (i) => indices.includes(i),
  });
  const box = boxAround(indices.map((index) => alone.boxes[index] ?? null));
  return box ? cropToBox(alone.rgba, box) : null;
}

/**
 * The layers at `indices` of style 0 drawn alone and cropped to `box`: for layers the renderer
 * gives no box of their own, such as progress lines.
 */
export function thumbnailIn(
  face: Face,
  fonts: FontPack | undefined,
  indices: readonly number[],
  box: Area
): Thumbnail | null {
  const alone = render(face, { ...(fonts ? { fonts } : {}), visible: (i) => indices.includes(i) });
  return cropToBox(alone.rgba, box);
}

/**
 * The layers at `indices` of the shown style (one layer, or a group's members) drawn alone at the
 * default preview and the first animation frame, cropped to the box around them; `null` when they
 * have no box on the panel.
 */
export function layerThumbnail(
  face: Face,
  aod: boolean,
  fonts: FontPack | undefined,
  indices: readonly number[]
): Thumbnail | null {
  const byFonts = cache.get(face) ?? new WeakMap();
  cache.set(face, byFonts);
  const thumbnails = byFonts.get(fonts ?? NO_FONT_PACK) ?? new Map<string, Thumbnail | null>();
  byFonts.set(fonts ?? NO_FONT_PACK, thumbnails);
  const key = `${aod ? 'aod' : 'style'} ${indices.join(',')}`;
  if (!thumbnails.has(key)) thumbnails.set(key, renderAlone(face, aod, fonts, indices));
  return thumbnails.get(key) ?? null;
}
