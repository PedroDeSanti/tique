/**
 * Scaling pictures to a new size: sharp pixels (nearest neighbour) for pixel art, or smooth (the
 * area average when shrinking, bilinear when growing) for photos. Colours are averaged weighted by
 * their alpha, so transparent pixels leave no dark fringe.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';

import type { Size } from './viewport.ts';

/**
 * How a picture is resampled: `sharp` keeps hard pixel edges, `smooth` blends them, and `auto` is
 * sharp for what looks like pixel art.
 */
export type Resampling = 'auto' | 'sharp' | 'smooth';

/** How much a resize stretches each axis. */
export interface Scale {
  readonly x: number;
  readonly y: number;
}

export const fitsIn = (size: Size, limit: Size) =>
  size.width <= limit.width && size.height <= limit.height;

/** The largest size inside `limit` with `size`'s aspect ratio, at least one pixel each way. */
export function fittedSize(size: Size, limit: Size): Size {
  if (fitsIn(size, limit)) return size;
  const scale = Math.min(limit.width / size.width, limit.height / size.height);
  return {
    width: Math.max(1, Math.min(limit.width, Math.round(size.width * scale))),
    height: Math.max(1, Math.min(limit.height, Math.round(size.height * scale))),
  };
}

interface Tap {
  readonly index: number;
  readonly weight: number;
}

const CHANNELS = 4;
const ALPHA = 3;
const OPAQUE = 255;

/** The source pixel each of `to` pixels takes along an axis of `from` pixels, by its centre. */
const nearestTaps = (from: number, to: number): Tap[][] =>
  Array.from({ length: to }, (_, i) => [
    { index: Math.min(from - 1, Math.floor(((i + 0.5) * from) / to)), weight: 1 },
  ]);

/** The source pixels each of `to` pixels covers along an axis of `from`, weighted by coverage. */
function areaTaps(from: number, to: number): Tap[][] {
  const span = from / to;
  return Array.from({ length: to }, (_, i) => {
    const start = i * span;
    const end = start + span;
    const taps: Tap[] = [];
    for (let index = Math.floor(start); index < Math.min(from, Math.ceil(end)); index++) {
      const covered = Math.min(end, index + 1) - Math.max(start, index);
      if (covered > 0) taps.push({ index, weight: covered / span });
    }
    return taps;
  });
}

/** The two source pixels around each of `to` pixels' centres along an axis of `from`. */
function bilinearTaps(from: number, to: number): Tap[][] {
  const last = from - 1;
  return Array.from({ length: to }, (_, i) => {
    const centre = Math.min(last, Math.max(0, ((i + 0.5) * from) / to - 0.5));
    const below = Math.floor(centre);
    const far = centre - below;
    return [
      { index: below, weight: 1 - far },
      { index: Math.min(last, below + 1), weight: far },
    ];
  });
}

const smoothTaps = (from: number, to: number) =>
  to < from ? areaTaps(from, to) : bilinearTaps(from, to);

function resampledBy(
  image: RgbaImage,
  width: number,
  height: number,
  taps: (from: number, to: number) => Tap[][]
): RgbaImage {
  const columns = taps(image.width, width);
  const rows = taps(image.height, height);
  const data = new Uint8ClampedArray(width * height * CHANNELS);
  const sum = new Float64Array(CHANNELS);
  rows.forEach((rowTaps, y) =>
    columns.forEach((columnTaps, x) => {
      sum.fill(0);
      for (const row of rowTaps)
        for (const column of columnTaps) {
          const at = (row.index * image.width + column.index) * CHANNELS;
          const alpha = ((image.data[at + ALPHA] ?? 0) * row.weight * column.weight) / OPAQUE;
          for (let channel = 0; channel < ALPHA; channel++)
            sum[channel] = (sum[channel] ?? 0) + (image.data[at + channel] ?? 0) * alpha;
          sum[ALPHA] = (sum[ALPHA] ?? 0) + alpha;
        }
      const coverage = sum[ALPHA] ?? 0;
      const out = (y * width + x) * CHANNELS;
      for (let channel = 0; channel < ALPHA; channel++)
        data[out + channel] = coverage > 0 ? Math.round((sum[channel] ?? 0) / coverage) : 0;
      data[out + ALPHA] = Math.round(coverage * OPAQUE);
    })
  );
  return { width, height, data };
}

/** `image` scaled to `width` × `height`, sharp or smooth. */
export const resampled = (
  image: RgbaImage,
  width: number,
  height: number,
  resampling: Exclude<Resampling, 'auto'>
): RgbaImage =>
  resampledBy(image, width, height, resampling === 'sharp' ? nearestTaps : smoothTaps);

const PIXEL_ART_COLOURS = 16;

function distinctColours(image: RgbaImage, enough: number): number {
  const colours = new Set<number>();
  const { data } = image;
  for (let at = 0; at < data.length && colours.size <= enough; at += CHANNELS)
    colours.add(
      (data[at] ?? 0) * 0x1000000 +
        (data[at + 1] ?? 0) * 0x10000 +
        (data[at + 2] ?? 0) * 0x100 +
        (data[at + ALPHA] ?? 0)
    );
  return colours.size;
}

const isWholeScale = (scale: number) => Number.isInteger(scale) || Number.isInteger(1 / scale);

/**
 * Whether pictures look like pixel art, to be scaled sharp: they are scaled by whole factors, or
 * each has few distinct colours.
 */
export const looksLikePixelArt = (images: readonly RgbaImage[], scale: Scale) =>
  (isWholeScale(scale.x) && isWholeScale(scale.y)) ||
  images.every((image) => distinctColours(image, PIXEL_ART_COLOURS) <= PIXEL_ART_COLOURS);
