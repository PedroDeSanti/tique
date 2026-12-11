// Rasters as the firmware draws them, and the cheapest raster that draws the same (§7.1). Two
// rasters draw the same when every pixel has the same coverage and, where it is covered at all,
// the same RGB565 colour: an uncovered pixel's colour never reaches the panel (lv map_normal).
import { ImageFormat, type Raster } from '../../format/src/index.ts';
import { lvImage } from '../../render/src/index.ts';
import type { Box } from './flatten.ts';

const OPAQUE = 255;
const PALETTE_ENTRIES = 256;
const PALETTE_BYTES = 1024;
const TRAILER_BYTES = 4;
/** Palette key every uncovered pixel shares. */
const UNCOVERED = -1;

/** A raster's pixels as the LVGL decoder hands them to the draw code: RGB565 colour and coverage. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly color: Uint16Array;
  readonly alpha: Uint8Array;
}

/** A copy of `raster`'s pixels as the firmware draws them (`lvImage`, Indexed8 already looked up). */
export function pixelsOf(raster: Raster): Pixels {
  const { w, h, color, alpha } = lvImage(raster);
  return { width: w, height: h, color: color.slice(), alpha: alpha.slice() };
}

export const rasterBytes = (r: Raster) => r.data.length + r.trailer.length;

const raster = (p: Pixels, format: ImageFormat, data: Uint8Array): Raster => ({
  width: p.width,
  height: p.height,
  format,
  reserved: 0,
  data,
  trailer: new Uint8Array(TRAILER_BYTES),
});

const paletteKey = (p: Pixels, i: number) =>
  p.alpha[i] === 0 ? UNCOVERED : p.alpha[i]! * 0x10000 + p.color[i]!;

/** Each distinct drawn pixel and its palette entry, in first-seen order; `undefined` past 256. */
function paletteOf(p: Pixels): Map<number, number> | undefined {
  const entries = new Map<number, number>();
  for (let i = 0; i < p.alpha.length; i++) {
    const key = paletteKey(p, i);
    if (entries.has(key)) continue;
    if (entries.size === PALETTE_ENTRIES) return undefined;
    entries.set(key, entries.size);
  }
  return entries;
}

/**
 * Indexed8 whose palette holds each RGB565 colour widened so lv_color_make's truncation gives it
 * back exactly: R and B shifted left 3, G left 2, stored B, G, R, A.
 */
function indexed(p: Pixels, palette: Map<number, number>): Raster {
  const data = new Uint8Array(PALETTE_BYTES + p.alpha.length);
  for (const [key, entry] of palette) {
    if (key === UNCOVERED) continue;
    const color = key & 0xffff;
    data.set(
      [(color & 31) << 3, ((color >> 5) & 63) << 2, (color >> 11) << 3, key >> 16],
      entry * 4
    );
  }
  for (let i = 0; i < p.alpha.length; i++) data[PALETTE_BYTES + i] = palette.get(paletteKey(p, i))!;
  return raster(p, ImageFormat.Indexed8, data);
}

/** RGB565, or RGB565 + alpha with uncovered pixels stored black. */
function trueColor(p: Pixels, withAlpha: boolean): Raster {
  const stride = withAlpha ? 3 : 2;
  const data = new Uint8Array(p.alpha.length * stride);
  for (let i = 0; i < p.alpha.length; i++) {
    const shown = p.alpha[i] === 0 ? 0 : p.color[i]!;
    data[i * stride] = shown & 0xff;
    data[i * stride + 1] = shown >> 8;
    if (withAlpha) data[i * stride + 2] = p.alpha[i]!;
  }
  return raster(p, withAlpha ? ImageFormat.RGB565A : ImageFormat.RGB565, data);
}

/**
 * The smallest raster that draws `p` exactly: Indexed8 when it has at most 256 distinct pixels and
 * that is smaller, else RGB565 when every pixel is opaque, else RGB565 + alpha. Indexed8 is only
 * picked with coverage 0 or 255 unless `partialPaletteAlpha`: the band is proven to honour palette
 * alpha 0 (PHOSPHOR's patches), partial palette alpha is untested (§7.1).
 */
export function cheapest(p: Pixels, partialPaletteAlpha: boolean): Raster {
  const count = p.alpha.length;
  const opaque = p.alpha.every((a) => a === OPAQUE);
  const trueColorBytes = (opaque ? 2 : 3) * count;
  const solid = p.alpha.every((a) => a === 0 || a === OPAQUE);
  const palette =
    (solid || partialPaletteAlpha) && PALETTE_BYTES + count < trueColorBytes
      ? paletteOf(p)
      : undefined;
  return palette ? indexed(p, palette) : trueColor(p, !opaque);
}

/** The box of `p`'s covered pixels in its own coordinates; `undefined` when none is covered. */
export function coveredBox(p: Pixels): Box | undefined {
  let box: Box | undefined;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (p.alpha[y * p.width + x] === 0) continue;
      box = box
        ? {
            x1: Math.min(box.x1, x),
            y1: Math.min(box.y1, y),
            x2: Math.max(box.x2, x),
            y2: Math.max(box.y2, y),
          }
        : { x1: x, y1: y, x2: x, y2: y };
    }
  }
  return box;
}

/**
 * The pixels of `p` inside `box` (inclusive, in `p`'s coordinates), uncovered where `box` reaches
 * past `p`: every frame of a widget trimmed to one box keeps one size, which the band needs.
 */
export function cropped(p: Pixels, box: Box): Pixels {
  const width = box.x2 - box.x1 + 1;
  const height = box.y2 - box.y1 + 1;
  const color = new Uint16Array(width * height);
  const alpha = new Uint8Array(width * height);
  const left = Math.max(0, box.x1);
  const right = Math.min(p.width - 1, box.x2);
  for (let y = Math.max(0, box.y1); y <= Math.min(p.height - 1, box.y2); y++) {
    if (left > right) break;
    const from = y * p.width + left;
    const to = (y - box.y1) * width + (left - box.x1);
    color.set(p.color.subarray(from, from + right - left + 1), to);
    alpha.set(p.alpha.subarray(from, from + right - left + 1), to);
  }
  return { width, height, color, alpha };
}
