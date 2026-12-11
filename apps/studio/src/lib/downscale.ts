/**
 * Fitting a picture that is too big for the band inside its limits: the largest size with the same
 * aspect ratio, and the picture shrunk to it by averaging the area each new pixel covers.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Whether `size` fits inside `limit`. */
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

/** The source pixels one target pixel covers along an axis, and how much of each. */
interface Span {
  readonly from: number;
  readonly weights: readonly number[];
}

function spans(source: number, target: number): Span[] {
  const scale = source / target;
  return Array.from({ length: target }, (_, t) => {
    const start = t * scale;
    const end = Math.min(source, start + scale);
    const from = Math.floor(start);
    const weights: number[] = [];
    for (let s = from; s < end; s++) weights.push(Math.min(s + 1, end) - Math.max(s, start));
    return { from, weights };
  });
}

/**
 * `image` shrunk to `size` by area averaging: each new pixel is the mean of the source pixels it
 * covers, weighted by how much of each it covers and by their alpha, so transparent pixels lend no
 * colour to the edges around them.
 */
export function downscaled(image: RgbaImage, size: Size): RgbaImage {
  const columns = spans(image.width, size.width);
  const rows = spans(image.height, size.height);
  const data = new Uint8ClampedArray(size.width * size.height * 4);
  rows.forEach((row, y) =>
    columns.forEach((column, x) => {
      const sum = [0, 0, 0];
      let alpha = 0;
      let area = 0;
      row.weights.forEach((rowWeight, j) =>
        column.weights.forEach((columnWeight, i) => {
          const at = ((row.from + j) * image.width + column.from + i) * 4;
          const weight = rowWeight * columnWeight;
          const opacity = (image.data[at + 3] ?? 0) * weight;
          for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (image.data[at + c] ?? 0) * opacity;
          alpha += opacity;
          area += weight;
        })
      );
      const out = (y * size.width + x) * 4;
      const colour = sum.map((channel) => (alpha > 0 ? channel / alpha : 0));
      data.set([...colour, alpha / area], out);
    })
  );
  return { width: size.width, height: size.height, data };
}
